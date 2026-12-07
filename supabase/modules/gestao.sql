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
