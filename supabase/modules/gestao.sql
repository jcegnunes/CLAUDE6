-- =========================================================================
-- MÓDULO GESTÃO - ORÇAMENTOS, PRECIFICAÇÃO, FINANCEIRO, CONCILIAÇÃO, DRE E DIÁRIAS
--
-- Módulo independente: cria/altera só a tabela gestao_records e as regras de
-- acesso abaixo. Requer o schema.sql da plataforma (empresas, usuários e
-- funções de acesso jvm_*).
--
-- IDEMPOTENTE: execute no SQL Editor do Supabase DEPOIS do schema.sql,
-- quantas vezes for necessário, sem apagar dados.
--
-- Um registro por linha: "collection" diz o tipo (quotes, entries, workers,
-- categories, settings...) e o registro completo vai em payload.
-- Os clientes NÃO ficam aqui: são os da tabela clients (módulo "gestao").
-- Acesso: só administrador e administrativo da empresa, com o módulo Gestão
-- liberado (dados financeiros não aparecem para técnicos).
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.gestao_records (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  collection TEXT NOT NULL,
  payload JSONB,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gestao_records_company ON public.gestao_records (company_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_gestao_records_collection ON public.gestao_records (company_id, collection);

DO $$
DECLARE
  t TEXT := 'gestao_records';
  acesso TEXT := '(SELECT public.jvm_can_use_module(''gestao'')) AND ((SELECT public.jvm_my_role()) IN (''admin'', ''administrativo'') OR (SELECT public.jvm_is_master()))';
  p RECORD;
BEGIN
  EXECUTE format('DROP TRIGGER IF EXISTS jvm_set_updated_at ON public.%I', t);
  EXECUTE format('CREATE TRIGGER jvm_set_updated_at BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t);
  EXECUTE format('DROP TRIGGER IF EXISTS jvm_block_demo ON public.%I', t);
  EXECUTE format('CREATE TRIGGER jvm_block_demo BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.jvm_block_demo_data()', t);

  FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
  END LOOP;
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
  EXECUTE format($p$CREATE POLICY jvm_select ON public.%I FOR SELECT TO authenticated
    USING ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master())) AND %s)$p$, t, acesso);
  EXECUTE format($p$CREATE POLICY jvm_insert ON public.%I FOR INSERT TO authenticated
    WITH CHECK ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
                AND (SELECT public.jvm_can_write()) AND %s)$p$, t, acesso);
  EXECUTE format($p$CREATE POLICY jvm_update ON public.%I FOR UPDATE TO authenticated
    USING ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master())) AND %s)
    WITH CHECK ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
                AND (SELECT public.jvm_can_write()) AND %s)$p$, t, acesso, acesso);
  EXECUTE format($p$CREATE POLICY jvm_delete ON public.%I FOR DELETE TO authenticated
    USING (((company_id = (SELECT public.jvm_my_company()) AND (SELECT public.jvm_is_admin()))
           OR (SELECT public.jvm_is_master())) AND (SELECT public.jvm_can_use_module('gestao')))$p$, t);
END $$;

-- =========================================================================
-- NFS-e NACIONAL (Emissor Nacional / Sefin Nacional)
--
-- Uma linha por empresa: ambiente (2 = homologação, 1 = produção), série e
-- próximo número da DPS em cada ambiente, e o certificado A1 (.pfx + senha)
-- criptografados. O certificado NUNCA volta para o navegador: só a Edge
-- Function "nfse-nacional" (chave service_role) lê o material para assinar
-- e fazer a conexão TLS com a Receita.
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.jvm_private_secrets (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
ALTER TABLE public.jvm_private_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.jvm_private_secrets FROM PUBLIC, anon, authenticated;
INSERT INTO public.jvm_private_secrets (name, value)
VALUES ('gestao_nfse_key', encode(extensions.gen_random_bytes(32), 'hex'))
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.gestao_nfse_config (
  company_id TEXT PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  ambiente SMALLINT NOT NULL DEFAULT 2 CHECK (ambiente IN (1, 2)),
  serie TEXT NOT NULL DEFAULT '1',
  prox_hom BIGINT NOT NULL DEFAULT 1 CHECK (prox_hom >= 1),
  prox_prod BIGINT NOT NULL DEFAULT 1 CHECK (prox_prod >= 1),
  sig_alg TEXT NOT NULL DEFAULT 'sha1' CHECK (sig_alg IN ('sha1', 'sha256')),
  pfx_enc BYTEA,
  password_enc BYTEA,
  holder_name TEXT,
  holder_doc TEXT,
  valid_to TIMESTAMPTZ,
  cert_updated_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  updated_by UUID
);
ALTER TABLE public.gestao_nfse_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gestao_nfse_config FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.jvm_gestao_nfse_key()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT value FROM public.jvm_private_secrets WHERE name = 'gestao_nfse_key'
$$;
REVOKE ALL ON FUNCTION public.jvm_gestao_nfse_key() FROM PUBLIC, anon, authenticated;

-- Quem usa a NFS-e: administrador/administrativo com o módulo Gestão
CREATE OR REPLACE FUNCTION public.jvm_gestao_nfse_pode()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.jvm_my_company() IS NOT NULL AND public.jvm_can_use_module('gestao')
     AND (public.jvm_my_role() IN ('admin', 'administrativo') OR public.jvm_is_master())
$$;
REVOKE ALL ON FUNCTION public.jvm_gestao_nfse_pode() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_nfse_pode() TO authenticated;

-- Resumo (sem o certificado): ambiente, série, próximos números, titular e validade
CREATE OR REPLACE FUNCTION public.jvm_gestao_nfse_config()
RETURNS JSON LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.gestao_nfse_config%ROWTYPE;
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() THEN
    RAISE EXCEPTION 'Sem acesso à NFS-e.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.gestao_nfse_config WHERE company_id = public.jvm_my_company();
  IF NOT FOUND THEN
    RETURN json_build_object('companyId', public.jvm_my_company(), 'ambiente', 2, 'serie', '1', 'proxHom', 1, 'proxProd', 1, 'sigAlg', 'sha1', 'temCertificado', false);
  END IF;
  RETURN json_build_object('companyId', r.company_id, 'ambiente', r.ambiente, 'serie', r.serie, 'proxHom', r.prox_hom, 'proxProd', r.prox_prod,
    'sigAlg', r.sig_alg, 'temCertificado', r.pfx_enc IS NOT NULL, 'holderName', r.holder_name, 'holderDoc', r.holder_doc,
    'validTo', r.valid_to, 'certUpdatedAt', r.cert_updated_at, 'lastUsedAt', r.last_used_at);
END;
$$;

-- Ambiente, série, numeração e algoritmo: só o administrador
CREATE OR REPLACE FUNCTION public.jvm_gestao_nfse_salvar_config(p_ambiente SMALLINT, p_serie TEXT, p_prox_hom BIGINT, p_prox_prod BIGINT, p_sig_alg TEXT)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() OR NOT (public.jvm_is_admin() OR public.jvm_is_master()) THEN
    RAISE EXCEPTION 'Somente o administrador altera a configuração da NFS-e.' USING ERRCODE = '42501';
  END IF;
  IF p_ambiente NOT IN (1, 2) OR COALESCE(p_serie, '') !~ '^([0-9]{1,4}|[0-8][0-9]{4})$'
     OR COALESCE(p_prox_hom, 0) < 1 OR COALESCE(p_prox_prod, 0) < 1 OR p_sig_alg NOT IN ('sha1', 'sha256') THEN
    RAISE EXCEPTION 'Configuração da NFS-e inválida.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.gestao_nfse_config AS c (company_id, ambiente, serie, prox_hom, prox_prod, sig_alg, updated_at, updated_by)
  VALUES (public.jvm_my_company(), p_ambiente, p_serie, p_prox_hom, p_prox_prod, p_sig_alg, NOW(), auth.uid())
  ON CONFLICT (company_id) DO UPDATE SET ambiente = EXCLUDED.ambiente, serie = EXCLUDED.serie, prox_hom = EXCLUDED.prox_hom,
    prox_prod = EXCLUDED.prox_prod, sig_alg = EXCLUDED.sig_alg, updated_at = NOW(), updated_by = auth.uid();
  RETURN public.jvm_gestao_nfse_config();
END;
$$;

-- Certificado A1 (conferido no aparelho com a senha antes de enviar): só o administrador
CREATE OR REPLACE FUNCTION public.jvm_gestao_nfse_salvar_certificado(p_pfx_base64 TEXT, p_password TEXT, p_holder_name TEXT, p_holder_doc TEXT, p_valid_to TIMESTAMPTZ)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_key TEXT := public.jvm_gestao_nfse_key();
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() OR NOT (public.jvm_is_admin() OR public.jvm_is_master()) THEN
    RAISE EXCEPTION 'Somente o administrador cadastra o certificado da NFS-e.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_pfx_base64, '') = '' OR length(p_pfx_base64) > 200000 OR COALESCE(p_password, '') = '' THEN
    RAISE EXCEPTION 'Arquivo ou senha do certificado inválidos.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.gestao_nfse_config AS c (company_id, pfx_enc, password_enc, holder_name, holder_doc, valid_to, cert_updated_at, updated_at, updated_by)
  VALUES (public.jvm_my_company(), extensions.pgp_sym_encrypt(p_pfx_base64, v_key), extensions.pgp_sym_encrypt(p_password, v_key),
          p_holder_name, regexp_replace(COALESCE(p_holder_doc, ''), '\D', '', 'g'), p_valid_to, NOW(), NOW(), auth.uid())
  ON CONFLICT (company_id) DO UPDATE SET pfx_enc = EXCLUDED.pfx_enc, password_enc = EXCLUDED.password_enc,
    holder_name = EXCLUDED.holder_name, holder_doc = EXCLUDED.holder_doc, valid_to = EXCLUDED.valid_to,
    cert_updated_at = NOW(), updated_at = NOW(), updated_by = auth.uid();
  RETURN public.jvm_gestao_nfse_config();
END;
$$;

CREATE OR REPLACE FUNCTION public.jvm_gestao_nfse_remover_certificado()
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() OR NOT (public.jvm_is_admin() OR public.jvm_is_master()) THEN
    RAISE EXCEPTION 'Somente o administrador remove o certificado da NFS-e.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.gestao_nfse_config SET pfx_enc = NULL, password_enc = NULL, holder_name = NULL, holder_doc = NULL,
    valid_to = NULL, cert_updated_at = NOW(), updated_at = NOW(), updated_by = auth.uid()
   WHERE company_id = public.jvm_my_company();
  RETURN public.jvm_gestao_nfse_config();
END;
$$;

-- Reserva o próximo número da DPS no ambiente atual (chamada pela Edge Function com o login do usuário)
CREATE OR REPLACE FUNCTION public.jvm_gestao_nfse_reservar()
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.gestao_nfse_config%ROWTYPE;
  v_n BIGINT;
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() OR NOT public.jvm_can_write() THEN
    RAISE EXCEPTION 'Sem permissão para emitir NFS-e.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.gestao_nfse_config WHERE company_id = public.jvm_my_company() FOR UPDATE;
  IF NOT FOUND OR r.pfx_enc IS NULL THEN
    RAISE EXCEPTION 'Cadastre o certificado A1 da empresa em Parâmetros da Gestão → NFS-e.' USING ERRCODE = '22023';
  END IF;
  IF r.valid_to IS NOT NULL AND r.valid_to < NOW() THEN
    RAISE EXCEPTION 'O certificado A1 da empresa venceu em %.', to_char(r.valid_to, 'DD/MM/YYYY') USING ERRCODE = '22023';
  END IF;
  IF r.ambiente = 1 THEN
    v_n := r.prox_prod;
    UPDATE public.gestao_nfse_config SET prox_prod = prox_prod + 1, last_used_at = NOW() WHERE company_id = r.company_id;
  ELSE
    v_n := r.prox_hom;
    UPDATE public.gestao_nfse_config SET prox_hom = prox_hom + 1, last_used_at = NOW() WHERE company_id = r.company_id;
  END IF;
  RETURN json_build_object('companyId', r.company_id, 'ambiente', r.ambiente, 'serie', r.serie, 'nDPS', v_n,
    'sigAlg', r.sig_alg, 'holderDoc', r.holder_doc);
END;
$$;

-- Devolve o número se a DPS foi rejeitada e ninguém reservou outro depois
CREATE OR REPLACE FUNCTION public.jvm_gestao_nfse_liberar(p_ambiente SMALLINT, p_ndps BIGINT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() THEN
    RAISE EXCEPTION 'Sem acesso à NFS-e.' USING ERRCODE = '42501';
  END IF;
  IF p_ambiente = 1 THEN
    UPDATE public.gestao_nfse_config SET prox_prod = p_ndps WHERE company_id = public.jvm_my_company() AND prox_prod = p_ndps + 1;
  ELSE
    UPDATE public.gestao_nfse_config SET prox_hom = p_ndps WHERE company_id = public.jvm_my_company() AND prox_hom = p_ndps + 1;
  END IF;
END;
$$;

-- Arquivo + senha do certificado: SOMENTE a Edge Function (service_role)
CREATE OR REPLACE FUNCTION public.jvm_gestao_nfse_material(p_company TEXT)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_key TEXT := public.jvm_gestao_nfse_key();
  r public.gestao_nfse_config%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.gestao_nfse_config WHERE company_id = p_company;
  IF NOT FOUND OR r.pfx_enc IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN json_build_object('pfx', extensions.pgp_sym_decrypt(r.pfx_enc, v_key),
    'password', extensions.pgp_sym_decrypt(r.password_enc, v_key), 'sigAlg', r.sig_alg, 'ambiente', r.ambiente);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_gestao_nfse_config() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_gestao_nfse_salvar_config(SMALLINT, TEXT, BIGINT, BIGINT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_gestao_nfse_salvar_certificado(TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_gestao_nfse_remover_certificado() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_gestao_nfse_reservar() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_gestao_nfse_liberar(SMALLINT, BIGINT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_gestao_nfse_material(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_nfse_config() TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_nfse_salvar_config(SMALLINT, TEXT, BIGINT, BIGINT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_nfse_salvar_certificado(TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_nfse_remover_certificado() TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_nfse_reservar() TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_nfse_liberar(SMALLINT, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_nfse_material(TEXT) TO service_role;

-- =========================================================================
-- APROVAÇÃO DO ORÇAMENTO POR LINK (assinatura do cliente)
--
-- O sistema gera um link único (token aleatório) com a proposta congelada:
-- resumo + PDF. O cliente abre o link SEM login, confere, assina na tela e
-- aprova ou recusa. A resposta fica aqui e o sistema da empresa aplica no
-- orçamento na próxima sincronização (aprovar cria a obra, como na tela).
--
-- A tabela é fechada: ninguém lê ou grava direto. O acesso é só pelas funções:
-- - empresa (admin/administrativo com o módulo Gestão): criar, cancelar,
--   listar respostas e marcar como aplicada;
-- - cliente (anon): ver e responder UM link pelo token, só enquanto pendente
--   e dentro da validade. Nunca lista links nem vê dados internos.
-- Registro da assinatura: nome, CPF/CNPJ, imagem da assinatura, data/hora,
-- IP, navegador e o código (SHA-256) da proposta que foi aprovada.
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.gestao_quote_links (
  token TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  quote_id TEXT NOT NULL,
  numero TEXT NOT NULL,
  snapshot JSONB NOT NULL,
  pdf TEXT,
  doc_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovado', 'recusado', 'cancelado')),
  signer_name TEXT,
  signer_doc TEXT,
  signer_email TEXT,
  signature TEXT,
  reason TEXT,
  signer_ip TEXT,
  signer_agent TEXT,
  responded_at TIMESTAMPTZ,
  applied_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gestao_quote_links_quote ON public.gestao_quote_links (company_id, quote_id);
CREATE INDEX IF NOT EXISTS idx_gestao_quote_links_resp ON public.gestao_quote_links (company_id, status) WHERE applied_at IS NULL;
ALTER TABLE public.gestao_quote_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gestao_quote_links FROM PUBLIC, anon, authenticated;

-- Empresa: cria o link (os pendentes anteriores do mesmo orçamento são cancelados)
CREATE OR REPLACE FUNCTION public.jvm_gestao_link_criar(p_token TEXT, p_quote_id TEXT, p_numero TEXT, p_snapshot JSONB, p_pdf TEXT, p_expires_at TIMESTAMPTZ)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_company TEXT := public.jvm_my_company();
  v_hash TEXT;
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() OR NOT public.jvm_can_write() THEN
    RAISE EXCEPTION 'Sem acesso aos orçamentos da Gestão.' USING ERRCODE = '42501';
  END IF;
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,80}$' THEN
    RAISE EXCEPTION 'Código do link inválido.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(trim(p_quote_id), '') = '' OR COALESCE(trim(p_numero), '') = '' OR p_snapshot IS NULL THEN
    RAISE EXCEPTION 'Orçamento incompleto.' USING ERRCODE = '22023';
  END IF;
  IF length(p_snapshot::text) > 200000 OR length(COALESCE(p_pdf, '')) > 8000000 THEN
    RAISE EXCEPTION 'Proposta grande demais para o link (PDF acima de 6 MB).' USING ERRCODE = '22023';
  END IF;
  IF p_expires_at IS NULL OR p_expires_at < NOW() THEN
    RAISE EXCEPTION 'A proposta já venceu: ajuste a validade antes de enviar o link.' USING ERRCODE = '22023';
  END IF;
  v_hash := encode(extensions.digest(convert_to(p_snapshot::text || COALESCE(p_pdf, ''), 'UTF8'), 'sha256'), 'hex');
  UPDATE public.gestao_quote_links SET status = 'cancelado'
   WHERE company_id = v_company AND quote_id = p_quote_id AND status = 'pendente';
  INSERT INTO public.gestao_quote_links (token, company_id, quote_id, numero, snapshot, pdf, doc_hash, expires_at, created_by)
  VALUES (p_token, v_company, p_quote_id, trim(p_numero), p_snapshot, p_pdf, v_hash, p_expires_at, auth.uid()::text);
  RETURN json_build_object('token', p_token, 'docHash', v_hash, 'expiresAt', p_expires_at);
END;
$$;

-- Empresa: cancela o link pendente do orçamento (ex.: orçamento alterado)
CREATE OR REPLACE FUNCTION public.jvm_gestao_link_cancelar(p_quote_id TEXT)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() OR NOT public.jvm_can_write() THEN
    RAISE EXCEPTION 'Sem acesso aos orçamentos da Gestão.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.gestao_quote_links SET status = 'cancelado'
   WHERE company_id = public.jvm_my_company() AND quote_id = p_quote_id AND status = 'pendente';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

-- Empresa: respostas dos clientes ainda não aplicadas nos orçamentos
CREATE OR REPLACE FUNCTION public.jvm_gestao_link_respostas()
RETURNS JSON LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() THEN
    RAISE EXCEPTION 'Sem acesso aos orçamentos da Gestão.' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT json_agg(json_build_object(
      'token', l.token, 'quoteId', l.quote_id, 'numero', l.numero, 'status', l.status,
      'nome', l.signer_name, 'documento', l.signer_doc, 'email', l.signer_email, 'assinatura', l.signature,
      'motivo', l.reason, 'ip', l.signer_ip, 'navegador', l.signer_agent, 'respondidoEm', l.responded_at,
      'docHash', l.doc_hash
    ) ORDER BY l.responded_at)
      FROM public.gestao_quote_links l
     WHERE l.company_id = public.jvm_my_company() AND l.status IN ('aprovado', 'recusado') AND l.applied_at IS NULL
  ), '[]'::json);
END;
$$;

-- Empresa: resposta aplicada no orçamento (não volta mais na lista)
CREATE OR REPLACE FUNCTION public.jvm_gestao_link_aplicado(p_token TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() OR NOT public.jvm_can_write() THEN
    RAISE EXCEPTION 'Sem acesso aos orçamentos da Gestão.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.gestao_quote_links SET applied_at = NOW()
   WHERE token = p_token AND company_id = public.jvm_my_company() AND applied_at IS NULL;
  RETURN FOUND;
END;
$$;

-- Cliente (sem login): a proposta do link. Situação "expirado" quando venceu sem resposta.
CREATE OR REPLACE FUNCTION public.jvm_gestao_link_ver(p_token TEXT)
RETURNS JSON LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.gestao_quote_links%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.gestao_quote_links WHERE token = p_token;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN json_build_object(
    'numero', r.numero, 'snapshot', CASE WHEN r.status = 'cancelado' THEN NULL ELSE r.snapshot END, 'temPdf', r.pdf IS NOT NULL AND r.status <> 'cancelado',
    'status', CASE WHEN r.status = 'pendente' AND r.expires_at < NOW() THEN 'expirado' ELSE r.status END,
    'expiraEm', r.expires_at, 'respondidoEm', r.responded_at, 'nome', r.signer_name, 'docHash', r.doc_hash);
END;
$$;

-- Cliente (sem login): o PDF da proposta (base64)
CREATE OR REPLACE FUNCTION public.jvm_gestao_link_pdf(p_token TEXT)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT pdf FROM public.gestao_quote_links WHERE token = p_token AND status <> 'cancelado'
$$;

-- Cliente (sem login): aprova (com assinatura) ou recusa (com motivo). Só uma vez.
CREATE OR REPLACE FUNCTION public.jvm_gestao_link_responder(p_token TEXT, p_aprovar BOOLEAN, p_nome TEXT, p_documento TEXT,
  p_email TEXT, p_assinatura TEXT, p_motivo TEXT, p_navegador TEXT)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.gestao_quote_links%ROWTYPE;
  v_doc TEXT := regexp_replace(COALESCE(p_documento, ''), '\D', '', 'g');
  v_headers JSON;
  v_ip TEXT;
BEGIN
  SELECT * INTO r FROM public.gestao_quote_links WHERE token = p_token FOR UPDATE;
  IF NOT FOUND OR r.status = 'cancelado' THEN
    RAISE EXCEPTION 'Este link não é mais válido. Peça um novo link à empresa.' USING ERRCODE = '22023';
  END IF;
  IF r.status <> 'pendente' THEN
    RAISE EXCEPTION 'Esta proposta já foi respondida.' USING ERRCODE = '22023';
  END IF;
  IF r.expires_at < NOW() THEN
    RAISE EXCEPTION 'A validade desta proposta terminou. Peça uma proposta atualizada à empresa.' USING ERRCODE = '22023';
  END IF;
  IF length(trim(COALESCE(p_nome, ''))) < 3 OR length(p_nome) > 120 THEN
    RAISE EXCEPTION 'Informe o nome completo de quem responde.' USING ERRCODE = '22023';
  END IF;
  IF length(COALESCE(p_email, '')) > 160 OR length(COALESCE(p_motivo, '')) > 2000 OR length(COALESCE(p_navegador, '')) > 400 THEN
    RAISE EXCEPTION 'Dados muito longos.' USING ERRCODE = '22023';
  END IF;
  IF p_aprovar THEN
    IF length(v_doc) NOT IN (11, 14) THEN
      RAISE EXCEPTION 'Informe o CPF ou o CNPJ de quem aprova.' USING ERRCODE = '22023';
    END IF;
    IF p_assinatura IS NULL OR p_assinatura !~ '^data:image/png;base64,' OR length(p_assinatura) < 200 OR length(p_assinatura) > 400000 THEN
      RAISE EXCEPTION 'Faça a assinatura no quadro para aprovar.' USING ERRCODE = '22023';
    END IF;
  END IF;
  BEGIN
    v_headers := NULLIF(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN OTHERS THEN
    v_headers := NULL;
  END;
  v_ip := trim(split_part(COALESCE(v_headers->>'x-forwarded-for', v_headers->>'x-real-ip', ''), ',', 1));
  UPDATE public.gestao_quote_links SET
    status = CASE WHEN p_aprovar THEN 'aprovado' ELSE 'recusado' END,
    signer_name = trim(p_nome), signer_doc = NULLIF(v_doc, ''), signer_email = NULLIF(trim(COALESCE(p_email, '')), ''),
    signature = CASE WHEN p_aprovar THEN p_assinatura END, reason = NULLIF(trim(COALESCE(p_motivo, '')), ''),
    signer_ip = NULLIF(left(v_ip, 64), ''), signer_agent = NULLIF(left(COALESCE(p_navegador, ''), 400), ''), responded_at = NOW()
   WHERE token = p_token;
  RETURN json_build_object('status', CASE WHEN p_aprovar THEN 'aprovado' ELSE 'recusado' END, 'respondidoEm', NOW(), 'docHash', r.doc_hash);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_gestao_link_criar(TEXT, TEXT, TEXT, JSONB, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_gestao_link_cancelar(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_gestao_link_respostas() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_gestao_link_aplicado(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_gestao_link_ver(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.jvm_gestao_link_pdf(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.jvm_gestao_link_responder(TEXT, BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_link_criar(TEXT, TEXT, TEXT, JSONB, TEXT, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_link_cancelar(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_link_respostas() TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_link_aplicado(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_link_ver(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_link_pdf(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_link_responder(TEXT, BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- =========================================================================
-- Gestão: envio da proposta por e-mail (servidor Node "nfse-server", rota /api/email)
-- A função do servidor não aceita conteúdo livre: só envia a proposta de um
-- link de aprovação PENDENTE da própria empresa, com o PDF guardado no link.
-- Cada envio fica registrado; limite de 40 e-mails por hora por empresa.
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.gestao_quote_emails (
  id BIGSERIAL PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  token TEXT NOT NULL REFERENCES public.gestao_quote_links(token) ON DELETE CASCADE,
  para TEXT NOT NULL,
  enviado_por TEXT,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gestao_quote_emails_company ON public.gestao_quote_emails (company_id, criado_em);
ALTER TABLE public.gestao_quote_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gestao_quote_emails FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.jvm_gestao_link_email(p_token TEXT, p_para TEXT)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_company TEXT := public.jvm_my_company();
  l public.gestao_quote_links%ROWTYPE;
  v_para TEXT := lower(trim(COALESCE(p_para, '')));
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() OR NOT public.jvm_can_write() THEN
    RAISE EXCEPTION 'Sem acesso aos orçamentos da Gestão.' USING ERRCODE = '42501';
  END IF;
  IF v_para !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' OR length(v_para) > 200 THEN
    RAISE EXCEPTION 'E-mail do cliente inválido.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO l FROM public.gestao_quote_links WHERE token = p_token AND company_id = v_company;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Link de aprovação não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF l.status <> 'pendente' OR l.expires_at < NOW() THEN
    RAISE EXCEPTION 'O link de aprovação não está mais valendo: gere um novo.' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.gestao_quote_emails WHERE company_id = v_company AND criado_em > NOW() - INTERVAL '1 hour') >= 40 THEN
    RAISE EXCEPTION 'Limite de 40 e-mails por hora atingido. Tente mais tarde.' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.gestao_quote_emails (company_id, token, para, enviado_por) VALUES (v_company, l.token, v_para, auth.uid()::text);
  RETURN json_build_object('numero', l.numero, 'snapshot', l.snapshot, 'pdf', l.pdf, 'docHash', l.doc_hash, 'expiraEm', l.expires_at, 'para', v_para, 'company', v_company);
END $$;
REVOKE ALL ON FUNCTION public.jvm_gestao_link_email(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_link_email(TEXT, TEXT) TO authenticated;

-- =========================================================================
-- Gestão: e-mail de envio da empresa (Google Workspace / Gmail, por SMTP)
-- O administrador cadastra o e-mail e a SENHA DE APP do Google; a senha fica
-- criptografada (mesma chave do certificado A1) e NUNCA volta para a tela:
-- só o servidor de envio (service_role) lê, para entrar no smtp.gmail.com.
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.gestao_email_config (
  company_id TEXT PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  nome TEXT,
  password_enc BYTEA,
  testado_em TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  updated_by UUID
);
ALTER TABLE public.gestao_email_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gestao_email_config FROM PUBLIC, anon, authenticated;

-- Resumo (sem a senha)
CREATE OR REPLACE FUNCTION public.jvm_gestao_email_config()
RETURNS JSON LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.gestao_email_config%ROWTYPE;
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() THEN
    RAISE EXCEPTION 'Sem acesso à Gestão.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.gestao_email_config WHERE company_id = public.jvm_my_company();
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN json_build_object('email', r.email, 'nome', r.nome, 'temSenha', r.password_enc IS NOT NULL,
    'testadoEm', r.testado_em, 'atualizadoEm', r.updated_at);
END $$;

-- Cadastrar/alterar (só o administrador). Senha vazia mantém a gravada.
CREATE OR REPLACE FUNCTION public.jvm_gestao_email_salvar(p_email TEXT, p_nome TEXT, p_senha TEXT)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_key TEXT := public.jvm_gestao_nfse_key();
  v_email TEXT := lower(trim(COALESCE(p_email, '')));
  v_senha TEXT := regexp_replace(COALESCE(p_senha, ''), '\s', '', 'g');
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() OR NOT (public.jvm_is_admin() OR public.jvm_is_master()) THEN
    RAISE EXCEPTION 'Somente o administrador cadastra o e-mail de envio.' USING ERRCODE = '42501';
  END IF;
  IF v_email !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' OR length(v_email) > 200 THEN
    RAISE EXCEPTION 'E-mail inválido.' USING ERRCODE = '22023';
  END IF;
  IF v_senha <> '' AND v_senha !~ '^[A-Za-z]{16}$' THEN
    RAISE EXCEPTION 'A senha de app do Google tem 16 letras (ex.: abcd efgh ijkl mnop).' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.gestao_email_config AS c (company_id, email, nome, password_enc, testado_em, updated_at, updated_by)
  VALUES (public.jvm_my_company(), v_email, NULLIF(trim(COALESCE(p_nome, '')), ''),
          CASE WHEN v_senha = '' THEN NULL ELSE extensions.pgp_sym_encrypt(v_senha, v_key) END, NULL, NOW(), auth.uid())
  ON CONFLICT (company_id) DO UPDATE SET
    email = EXCLUDED.email, nome = EXCLUDED.nome,
    password_enc = CASE WHEN v_senha = '' AND c.email = EXCLUDED.email THEN c.password_enc ELSE EXCLUDED.password_enc END,
    testado_em = CASE WHEN v_senha = '' AND c.email = EXCLUDED.email THEN c.testado_em ELSE NULL END,
    updated_at = NOW(), updated_by = auth.uid();
  RETURN public.jvm_gestao_email_config();
END $$;

CREATE OR REPLACE FUNCTION public.jvm_gestao_email_remover()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.jvm_gestao_nfse_pode() OR NOT (public.jvm_is_admin() OR public.jvm_is_master()) THEN
    RAISE EXCEPTION 'Somente o administrador remove o e-mail de envio.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.gestao_email_config WHERE company_id = public.jvm_my_company();
END $$;

-- E-mail + senha: SOMENTE o servidor de envio (service_role)
CREATE OR REPLACE FUNCTION public.jvm_gestao_email_material(p_company TEXT)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_key TEXT := public.jvm_gestao_nfse_key();
  r public.gestao_email_config%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.gestao_email_config WHERE company_id = p_company;
  IF NOT FOUND OR r.password_enc IS NULL THEN RETURN NULL; END IF;
  RETURN json_build_object('email', r.email, 'nome', r.nome, 'senha', extensions.pgp_sym_decrypt(r.password_enc, v_key));
END $$;

-- O servidor marca o teste que deu certo
CREATE OR REPLACE FUNCTION public.jvm_gestao_email_testado(p_company TEXT)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.gestao_email_config SET testado_em = NOW() WHERE company_id = p_company
$$;

REVOKE ALL ON FUNCTION public.jvm_gestao_email_config() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_gestao_email_salvar(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_gestao_email_remover() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_gestao_email_material(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jvm_gestao_email_testado(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_email_config() TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_email_salvar(TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_email_remover() TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_email_material(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.jvm_gestao_email_testado(TEXT) TO service_role;
