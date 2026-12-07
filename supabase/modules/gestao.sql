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
