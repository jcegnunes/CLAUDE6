-- =========================================================================
-- RECRIAR O BANCO DE DADOS DO ZERO   (APAGA TUDO - IRREVERSÍVEL)
--
-- 1. Apaga TODAS as tabelas do schema "public" (do app e de outros sistemas),
--    com todos os dados, além das funções e gatilhos antigos.
-- 2. Cria tudo novo no padrão deste projeto (mesmo conteúdo do schema.sql).
-- 3. No final, crie o primeiro usuário (seção "PRIMEIRO USUÁRIO").
--
-- Antes de executar: feche/atualize todas as versões antigas do app.
-- Fotos antigas: apague em Storage > jvm-evidencias (selecionar tudo > Delete).
-- =========================================================================

-- -------------------------------------------------------------------------
-- PARTE 1 - APAGAR TUDO
-- -------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  -- Views
  FOR r IN SELECT table_name FROM information_schema.views WHERE table_schema = 'public' LOOP
    EXECUTE format('DROP VIEW IF EXISTS public.%I CASCADE', r.table_name);
    RAISE NOTICE 'View apagada: %', r.table_name;
  END LOOP;

  -- Tabelas
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('DROP TABLE IF EXISTS public.%I CASCADE', r.tablename);
    RAISE NOTICE 'Tabela apagada: %', r.tablename;
  END LOOP;

  -- Funções criadas no schema public (as de extensões são preservadas)
  FOR r IN
    SELECT p.oid::regprocedure::text AS assinatura
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s CASCADE', r.assinatura);
    RAISE NOTICE 'Função apagada: %', r.assinatura;
  END LOOP;
END $$;

-- -------------------------------------------------------------------------
-- PARTE 2 - CRIAR TUDO NOVO (padrão deste projeto)
-- -------------------------------------------------------------------------
-- =========================================================================
-- DIELECTRIC LAB - ESQUEMA SUPABASE (POSTGRESQL) - BANCO ÚNICO DA PLATAFORMA
-- Projeto: cdtbzbshylrcprvmjpgc  |  https://cdtbzbshylrcprvmjpgc.supabase.co
--
-- Este script é IDEMPOTENTE: pode ser executado quantas vezes for necessário
-- no SQL Editor do Supabase. Em bancos já existentes ele apenas aplica as
-- migrações (novas colunas, índices, gatilhos, Realtime e Storage) sem apagar
-- nenhum dado.
--
-- Sincronização v6.1:
--   * payload JSONB  -> cópia fiel do registro (nenhum campo do ensaio se perde)
--   * deleted_at     -> exclusão lógica propagada para todos os dispositivos
--   * updated_at     -> definido SEMPRE pelo servidor (cursor de pull incremental)
--   * Realtime       -> alterações chegam aos outros dispositivos em segundos
--   * Storage        -> fotos dos ensaios no bucket público "jvm-evidencias"
--
-- Segurança v7:
--   * login pelo Supabase Auth (contas criadas a partir de public.users)
--   * cada usuário só lê/grava dados da própria empresa (Row Level Security)
--   * a chave pública do app não acessa as tabelas diretamente
-- =========================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- -------------------------------------------------------------------------
-- 1. companies (Empresas / Laboratórios)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  legal_name TEXT,
  cnpj TEXT,
  inscricao_estadual TEXT,
  city TEXT,
  state TEXT,
  cep TEXT,
  phone TEXT,
  email TEXT,
  logo_url TEXT,
  technical_responsible TEXT,
  active BOOLEAN DEFAULT true,
  lab_info JSONB,
  payload JSONB,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------------------
-- 2. users (Usuários / Técnicos / RTs)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  company_name TEXT,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL,
  cargo TEXT,
  registration_number TEXT,
  crea_or_cft TEXT,
  phone TEXT,
  password_hash TEXT,
  active BOOLEAN DEFAULT true,
  is_master_admin BOOLEAN DEFAULT false,
  signature_url TEXT,
  custom_settings JSONB,
  payload JSONB,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------------------
-- 3. clients (Clientes tomadores de serviço)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clients (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  razao_social TEXT NOT NULL,
  nome_fantasia TEXT,
  cnpj TEXT NOT NULL,
  inscricao_estadual TEXT,
  email TEXT,
  telefone TEXT,
  contato_responsavel TEXT,
  endereco TEXT,
  cidade TEXT,
  estado TEXT,
  cep TEXT,
  data_cadastro TIMESTAMPTZ DEFAULT NOW(),
  status TEXT DEFAULT 'ativo',
  observacoes TEXT,
  payload JSONB,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------------------
-- 4. equipment (EPI / EPC)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.equipment (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  uuid TEXT UNIQUE NOT NULL,
  client_id TEXT REFERENCES public.clients(id) ON DELETE SET NULL,
  client_name TEXT,
  service_order_id TEXT,
  service_order_number TEXT,
  type TEXT NOT NULL,
  tag TEXT NOT NULL,
  serial_number TEXT,
  ca_number TEXT,
  asset_number TEXT,
  manufacturer TEXT,
  model TEXT,
  dielectric_class TEXT DEFAULT '0',
  size_or_length TEXT,
  glove_length_mm INTEGER,
  blanket_type TEXT,
  blanket_style TEXT,
  blanket_dimensions TEXT,
  matting_surface TEXT,
  matting_thickness_mm NUMERIC(6,2),
  matting_dimensions TEXT,
  ladder_type TEXT,
  ladder_rungs_count INTEGER,
  ladder_length_extended_m NUMERIC(6,2),
  ladder_load_capacity_kg INTEGER,
  isolated_tools JSONB,
  status TEXT DEFAULT 'em_uso',
  collaborator_name TEXT,
  collaborator_registration TEXT,
  collaborator_sector TEXT,
  last_test_date DATE,
  next_test_due_date DATE,
  retest_interval_months INTEGER DEFAULT 6,
  qr_code TEXT,
  payload JSONB,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------------------
-- 5. service_orders (Ordens de Serviço)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_orders (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  os_number TEXT NOT NULL,
  client_id TEXT REFERENCES public.clients(id) ON DELETE SET NULL,
  client_name TEXT NOT NULL,
  status TEXT DEFAULT 'aberta',
  priority TEXT DEFAULT 'normal',
  opened_at TIMESTAMPTZ DEFAULT NOW(),
  scheduled_for DATE,
  completed_at TIMESTAMPTZ,
  technician_id TEXT,
  technician_name TEXT,
  technician_cft_crea TEXT,
  art_number TEXT,
  service_location TEXT,
  scope_description TEXT,
  equipment_ids JSONB DEFAULT '[]'::jsonb,
  total_items INTEGER DEFAULT 0,
  approved_items INTEGER DEFAULT 0,
  reproved_items INTEGER DEFAULT 0,
  technical_notes TEXT,
  payload JSONB,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------------------
-- 6. test_records (Ensaios, Laudos e Certificados)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.test_records (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  uuid TEXT UNIQUE NOT NULL,
  test_number TEXT NOT NULL,
  report_number TEXT NOT NULL,
  certificate_number TEXT,
  validation_code TEXT UNIQUE NOT NULL,
  document_hash TEXT NOT NULL,
  client_id TEXT REFERENCES public.clients(id) ON DELETE SET NULL,
  client_name TEXT NOT NULL,
  equipment_id TEXT REFERENCES public.equipment(id) ON DELETE SET NULL,
  equipment_tag TEXT NOT NULL,
  equipment_type TEXT NOT NULL,
  equipment_class TEXT NOT NULL,
  equipment_serial TEXT,
  equipment_ca TEXT,
  collaborator_name TEXT,
  collaborator_registration TEXT,
  collaborator_sector TEXT,
  service_order_id TEXT,
  service_order_number TEXT,
  art_number TEXT,
  technician_id TEXT,
  technician_name TEXT,
  technician_cft_or_crea TEXT,
  tech_responsible_id TEXT,
  tech_responsible_name TEXT,
  tech_responsible_crea TEXT,
  test_date DATE NOT NULL,
  test_time TEXT,
  location TEXT,
  norm_code TEXT NOT NULL,
  procedure_code TEXT,
  applied_class TEXT NOT NULL,
  applied_voltage_kv NUMERIC(8,2) NOT NULL,
  voltage_type TEXT DEFAULT 'AC',
  application_duration_seconds INTEGER NOT NULL,
  measured_leakage_current_ma NUMERIC(8,3) NOT NULL,
  leakage_current_limit_ma NUMERIC(8,3) NOT NULL,
  current_unit TEXT DEFAULT 'mA',
  withstand_without_puncture BOOLEAN NOT NULL DEFAULT true,
  glove_length_mm INTEGER,
  matting_surface TEXT,
  matting_thickness_mm NUMERIC(6,2),
  isolated_tools JSONB,
  tools_evaluation JSONB,
  environmental JSONB,
  visual_inspection JSONB,
  visual_inspection_passed BOOLEAN DEFAULT true,
  instruments_used JSONB,
  result TEXT NOT NULL,
  result_rationale TEXT,
  approved_opinion TEXT,
  reproved_opinion TEXT,
  technical_notes TEXT,
  retest_due_date DATE,
  technician_signature JSONB,
  tech_responsible_signature JSONB,
  client_signature JSONB,
  photos JSONB DEFAULT '[]'::jsonb,
  payload JSONB,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------------------
-- 7. lab_instruments (Instrumentos do laboratório)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lab_instruments (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  manufacturer TEXT,
  model TEXT,
  serial_number TEXT,
  tag TEXT,
  calibration_cert_number TEXT,
  calibration_date DATE,
  calibration_expiry_date DATE,
  calibration_lab TEXT,
  resolution TEXT,
  accuracy TEXT,
  operational_status TEXT DEFAULT 'ativo',
  payload JSONB,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------------------
-- 8. norms (Normas e critérios técnicos) - antes só existiam no Firebase
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.norms (
  id TEXT PRIMARY KEY,
  norm_code TEXT,
  norm_name TEXT,
  dielectric_class TEXT,
  payload JSONB NOT NULL,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------------------
-- 9. consolidated_reports (Relatórios Técnicos / Dossiês)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.consolidated_reports (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  report_code TEXT,
  client_id TEXT,
  client_name TEXT,
  emission_date DATE,
  payload JSONB NOT NULL,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------------------
-- 10. audit_logs (Trilha de auditoria)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  action TEXT,
  user_name TEXT,
  entity_type TEXT,
  entity_id TEXT,
  description TEXT,
  date_time TIMESTAMPTZ,
  payload JSONB NOT NULL,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- =========================================================================
-- MIGRAÇÃO PARA BANCOS JÁ EXISTENTES (versões anteriores do app)
-- =========================================================================
-- Garante TODAS as colunas usadas pelo app em tabelas criadas por versões antigas
-- (sem NOT NULL/UNIQUE/FK para não falhar com dados já existentes)
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS legal_name TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS cnpj TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS inscricao_estadual TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS state TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS cep TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS technical_responsible TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS active BOOLEAN DEFAULT true;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS lab_info JSONB;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS payload JSONB;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS device_id TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS company_id TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS company_name TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS role TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS cargo TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS registration_number TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS crea_or_cft TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS password_hash TEXT;
-- validade do acesso da empresa (Gestão de Acessos; vazio = sem vencimento)
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS access_expires_at DATE;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS active BOOLEAN DEFAULT true;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_master_admin BOOLEAN DEFAULT false;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS signature_url TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS custom_settings JSONB;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS payload JSONB;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS device_id TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS company_id TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS razao_social TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS nome_fantasia TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS cnpj TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS inscricao_estadual TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS telefone TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS contato_responsavel TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS endereco TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS cidade TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS estado TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS cep TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS data_cadastro TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'ativo';
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS observacoes TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS payload JSONB;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS device_id TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS company_id TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS uuid TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS client_id TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS client_name TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS service_order_id TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS service_order_number TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS type TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS tag TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS serial_number TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS ca_number TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS asset_number TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS manufacturer TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS model TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS dielectric_class TEXT DEFAULT '0';
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS size_or_length TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS glove_length_mm INTEGER;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS blanket_type TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS blanket_style TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS blanket_dimensions TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS matting_surface TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS matting_thickness_mm NUMERIC(6,2);
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS matting_dimensions TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS ladder_type TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS ladder_rungs_count INTEGER;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS ladder_length_extended_m NUMERIC(6,2);
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS ladder_load_capacity_kg INTEGER;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS isolated_tools JSONB;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'em_uso';
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS collaborator_name TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS collaborator_registration TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS collaborator_sector TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS last_test_date DATE;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS next_test_due_date DATE;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS retest_interval_months INTEGER DEFAULT 6;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS qr_code TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS payload JSONB;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS device_id TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS company_id TEXT;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS os_number TEXT;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS client_id TEXT;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS client_name TEXT;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'aberta';
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS priority TEXT DEFAULT 'normal';
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS opened_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS scheduled_for DATE;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS technician_id TEXT;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS technician_name TEXT;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS technician_cft_crea TEXT;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS art_number TEXT;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS service_location TEXT;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS scope_description TEXT;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS equipment_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS total_items INTEGER DEFAULT 0;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS approved_items INTEGER DEFAULT 0;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS reproved_items INTEGER DEFAULT 0;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS technical_notes TEXT;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS payload JSONB;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS device_id TEXT;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS company_id TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS uuid TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS test_number TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS report_number TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS certificate_number TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS validation_code TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS document_hash TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS client_id TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS client_name TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS equipment_id TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS equipment_tag TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS equipment_type TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS equipment_class TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS equipment_serial TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS equipment_ca TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS collaborator_name TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS collaborator_registration TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS collaborator_sector TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS service_order_id TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS service_order_number TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS art_number TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS technician_id TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS technician_name TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS technician_cft_or_crea TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS tech_responsible_id TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS tech_responsible_name TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS tech_responsible_crea TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS test_date DATE;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS test_time TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS location TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS norm_code TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS procedure_code TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS applied_class TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS applied_voltage_kv NUMERIC(8,2);
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS voltage_type TEXT DEFAULT 'AC';
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS application_duration_seconds INTEGER;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS measured_leakage_current_ma NUMERIC(8,3);
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS leakage_current_limit_ma NUMERIC(8,3);
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS current_unit TEXT DEFAULT 'mA';
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS withstand_without_puncture BOOLEAN DEFAULT true;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS glove_length_mm INTEGER;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS matting_surface TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS matting_thickness_mm NUMERIC(6,2);
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS isolated_tools JSONB;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS tools_evaluation JSONB;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS environmental JSONB;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS visual_inspection JSONB;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS visual_inspection_passed BOOLEAN DEFAULT true;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS instruments_used JSONB;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS result TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS result_rationale TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS approved_opinion TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS reproved_opinion TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS technical_notes TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS retest_due_date DATE;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS technician_signature JSONB;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS tech_responsible_signature JSONB;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS client_signature JSONB;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS photos JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS payload JSONB;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS device_id TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS company_id TEXT;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS type TEXT;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS manufacturer TEXT;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS model TEXT;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS serial_number TEXT;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS tag TEXT;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS calibration_cert_number TEXT;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS calibration_date DATE;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS calibration_expiry_date DATE;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS calibration_lab TEXT;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS resolution TEXT;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS accuracy TEXT;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS operational_status TEXT DEFAULT 'ativo';
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS payload JSONB;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS device_id TEXT;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.norms ADD COLUMN IF NOT EXISTS norm_code TEXT;
ALTER TABLE public.norms ADD COLUMN IF NOT EXISTS norm_name TEXT;
ALTER TABLE public.norms ADD COLUMN IF NOT EXISTS dielectric_class TEXT;
ALTER TABLE public.norms ADD COLUMN IF NOT EXISTS payload JSONB;
ALTER TABLE public.norms ADD COLUMN IF NOT EXISTS device_id TEXT;
ALTER TABLE public.norms ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.norms ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.norms ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.consolidated_reports ADD COLUMN IF NOT EXISTS company_id TEXT;
ALTER TABLE public.consolidated_reports ADD COLUMN IF NOT EXISTS report_code TEXT;
ALTER TABLE public.consolidated_reports ADD COLUMN IF NOT EXISTS client_id TEXT;
ALTER TABLE public.consolidated_reports ADD COLUMN IF NOT EXISTS client_name TEXT;
ALTER TABLE public.consolidated_reports ADD COLUMN IF NOT EXISTS emission_date DATE;
ALTER TABLE public.consolidated_reports ADD COLUMN IF NOT EXISTS payload JSONB;
ALTER TABLE public.consolidated_reports ADD COLUMN IF NOT EXISTS device_id TEXT;
ALTER TABLE public.consolidated_reports ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.consolidated_reports ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.consolidated_reports ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS company_id TEXT;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS action TEXT;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS user_name TEXT;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS entity_type TEXT;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS entity_id TEXT;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS date_time TIMESTAMPTZ;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS payload JSONB;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS device_id TEXT;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['companies','users','clients','equipment','service_orders','test_records','lab_instruments','norms','consolidated_reports','audit_logs']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS payload JSONB', t);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS device_id TEXT', t);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ', t);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW()', t);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (updated_at)', 'idx_' || t || '_updated_at', t);
  END LOOP;
END $$;

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS lab_info JSONB;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS company_id TEXT;
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS company_id TEXT;
ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS company_id TEXT;
ALTER TABLE public.test_records ADD COLUMN IF NOT EXISTS company_id TEXT;
ALTER TABLE public.lab_instruments ADD COLUMN IF NOT EXISTS company_id TEXT;

-- Numeração de laudo/ensaio/OS é gerada offline em cada dispositivo: a
-- restrição UNIQUE fazia o Supabase REJEITAR ensaios legítimos de outro
-- tablet com o mesmo número. A unicidade forte fica no validation_code/uuid.
ALTER TABLE public.test_records DROP CONSTRAINT IF EXISTS test_records_test_number_key;
ALTER TABLE public.test_records DROP CONSTRAINT IF EXISTS test_records_report_number_key;
ALTER TABLE public.service_orders DROP CONSTRAINT IF EXISTS service_orders_os_number_key;


-- =========================================================================
-- COMPATIBILIDADE COM TABELAS CRIADAS POR OUTROS SISTEMAS
-- Se uma tabela já existia com colunas próprias OBRIGATÓRIAS (ex.: "numero_os"
-- criada por outro app), o app web não as preenche e o banco recusava a
-- gravação (erro 23502). Aqui essas colunas extras deixam de ser obrigatórias
-- (nenhum dado é apagado) e as equivalentes conhecidas são preenchidas.
-- =========================================================================
DO $$
DECLARE
  r RECORD;
  spec RECORD;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
    ('companies', ARRAY['id', 'name', 'legal_name', 'cnpj', 'inscricao_estadual', 'city', 'state', 'cep', 'phone', 'email', 'logo_url', 'technical_responsible', 'active', 'lab_info', 'payload', 'device_id', 'deleted_at', 'created_at', 'updated_at']),
    ('users', ARRAY['id', 'company_id', 'company_name', 'name', 'email', 'role', 'cargo', 'registration_number', 'crea_or_cft', 'phone', 'password_hash', 'active', 'is_master_admin', 'signature_url', 'custom_settings', 'payload', 'device_id', 'deleted_at', 'created_at', 'updated_at', 'username']),
    ('clients', ARRAY['id', 'company_id', 'razao_social', 'nome_fantasia', 'cnpj', 'inscricao_estadual', 'email', 'telefone', 'contato_responsavel', 'endereco', 'cidade', 'estado', 'cep', 'data_cadastro', 'status', 'observacoes', 'payload', 'device_id', 'deleted_at', 'created_at', 'updated_at']),
    ('equipment', ARRAY['id', 'company_id', 'uuid', 'client_id', 'client_name', 'service_order_id', 'service_order_number', 'type', 'tag', 'serial_number', 'ca_number', 'asset_number', 'manufacturer', 'model', 'dielectric_class', 'size_or_length', 'glove_length_mm', 'blanket_type', 'blanket_style', 'blanket_dimensions', 'matting_surface', 'matting_thickness_mm', 'matting_dimensions', 'ladder_type', 'ladder_rungs_count', 'ladder_length_extended_m', 'ladder_load_capacity_kg', 'isolated_tools', 'status', 'collaborator_name', 'collaborator_registration', 'collaborator_sector', 'last_test_date', 'next_test_due_date', 'retest_interval_months', 'qr_code', 'payload', 'device_id', 'deleted_at', 'created_at', 'updated_at']),
    ('service_orders', ARRAY['id', 'company_id', 'os_number', 'client_id', 'client_name', 'status', 'priority', 'opened_at', 'scheduled_for', 'completed_at', 'technician_id', 'technician_name', 'technician_cft_crea', 'art_number', 'service_location', 'scope_description', 'equipment_ids', 'total_items', 'approved_items', 'reproved_items', 'technical_notes', 'payload', 'device_id', 'deleted_at', 'created_at', 'updated_at']),
    ('test_records', ARRAY['id', 'company_id', 'uuid', 'test_number', 'report_number', 'certificate_number', 'validation_code', 'document_hash', 'client_id', 'client_name', 'equipment_id', 'equipment_tag', 'equipment_type', 'equipment_class', 'equipment_serial', 'equipment_ca', 'collaborator_name', 'collaborator_registration', 'collaborator_sector', 'service_order_id', 'service_order_number', 'art_number', 'technician_id', 'technician_name', 'technician_cft_or_crea', 'tech_responsible_id', 'tech_responsible_name', 'tech_responsible_crea', 'test_date', 'test_time', 'location', 'norm_code', 'procedure_code', 'applied_class', 'applied_voltage_kv', 'voltage_type', 'application_duration_seconds', 'measured_leakage_current_ma', 'leakage_current_limit_ma', 'current_unit', 'withstand_without_puncture', 'glove_length_mm', 'matting_surface', 'matting_thickness_mm', 'isolated_tools', 'tools_evaluation', 'environmental', 'visual_inspection', 'visual_inspection_passed', 'instruments_used', 'result', 'result_rationale', 'approved_opinion', 'reproved_opinion', 'technical_notes', 'retest_due_date', 'technician_signature', 'tech_responsible_signature', 'client_signature', 'photos', 'payload', 'device_id', 'deleted_at', 'created_at', 'updated_at']),
    ('lab_instruments', ARRAY['id', 'company_id', 'name', 'type', 'manufacturer', 'model', 'serial_number', 'tag', 'calibration_cert_number', 'calibration_date', 'calibration_expiry_date', 'calibration_lab', 'resolution', 'accuracy', 'operational_status', 'payload', 'device_id', 'deleted_at', 'created_at', 'updated_at']),
    ('norms', ARRAY['id', 'norm_code', 'norm_name', 'dielectric_class', 'payload', 'device_id', 'deleted_at', 'created_at', 'updated_at', 'company_id', 'norm_id']),
    ('consolidated_reports', ARRAY['id', 'company_id', 'report_code', 'client_id', 'client_name', 'emission_date', 'payload', 'device_id', 'deleted_at', 'created_at', 'updated_at']),
    ('audit_logs', ARRAY['id', 'company_id', 'action', 'user_name', 'entity_type', 'entity_id', 'description', 'date_time', 'payload', 'device_id', 'deleted_at', 'created_at', 'updated_at'])
    ) AS x(tbl, cols)
  LOOP
    FOR r IN
      SELECT c.column_name
        FROM information_schema.columns c
       WHERE c.table_schema = 'public'
         AND c.table_name = spec.tbl
         AND c.is_nullable = 'NO'
         AND c.column_default IS NULL
         AND NOT (c.column_name = ANY (spec.cols))
    LOOP
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I DROP NOT NULL', spec.tbl, r.column_name);
      RAISE NOTICE 'Coluna extra %.% deixou de ser obrigatória', spec.tbl, r.column_name;
    END LOOP;
  END LOOP;
END $$;


-- -------------------------------------------------------------------------
-- ÍNDICES
-- -------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_companies_cnpj ON public.companies(cnpj);
CREATE INDEX IF NOT EXISTS idx_users_email ON public.users(email);
CREATE INDEX IF NOT EXISTS idx_users_company ON public.users(company_id);
CREATE INDEX IF NOT EXISTS idx_clients_cnpj ON public.clients(cnpj);
CREATE INDEX IF NOT EXISTS idx_clients_company ON public.clients(company_id);
CREATE INDEX IF NOT EXISTS idx_equipment_tag ON public.equipment(tag);
CREATE INDEX IF NOT EXISTS idx_equipment_client ON public.equipment(client_id);
CREATE INDEX IF NOT EXISTS idx_equipment_company ON public.equipment(company_id);
CREATE INDEX IF NOT EXISTS idx_so_number ON public.service_orders(os_number);
CREATE INDEX IF NOT EXISTS idx_so_company ON public.service_orders(company_id);
CREATE INDEX IF NOT EXISTS idx_test_number ON public.test_records(test_number);
CREATE INDEX IF NOT EXISTS idx_test_report_number ON public.test_records(report_number);
CREATE INDEX IF NOT EXISTS idx_test_cert_number ON public.test_records(certificate_number);
CREATE INDEX IF NOT EXISTS idx_test_validation_code ON public.test_records(validation_code);
CREATE INDEX IF NOT EXISTS idx_test_equipment ON public.test_records(equipment_id);
CREATE INDEX IF NOT EXISTS idx_test_company ON public.test_records(company_id);
CREATE INDEX IF NOT EXISTS idx_test_date ON public.test_records(test_date);
CREATE INDEX IF NOT EXISTS idx_lab_inst_company ON public.lab_instruments(company_id);
CREATE INDEX IF NOT EXISTS idx_reports_company ON public.consolidated_reports(company_id);
CREATE INDEX IF NOT EXISTS idx_audit_company ON public.audit_logs(company_id);

-- -------------------------------------------------------------------------
-- updated_at SEMPRE pelo relógio do servidor (INSERT e UPDATE).
-- É o cursor do pull incremental: relógio errado no tablet não perde dados.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['companies','users','clients','equipment','service_orders','test_records','lab_instruments','norms','consolidated_reports','audit_logs']
  LOOP
    -- remove gatilhos antigos (somente BEFORE UPDATE) das versões anteriores
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'trigger_' || t || '_updated', t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'jvm_set_updated_at', t);
    EXECUTE format('CREATE TRIGGER jvm_set_updated_at BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t);
  END LOOP;
END $$;
DROP TRIGGER IF EXISTS trigger_so_updated ON public.service_orders;
DROP TRIGGER IF EXISTS trigger_test_updated ON public.test_records;
DROP TRIGGER IF EXISTS trigger_instruments_updated ON public.lab_instruments;

-- -------------------------------------------------------------------------
-- REALTIME: publica as tabelas para atualização instantânea entre dispositivos
-- -------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;
  FOREACH t IN ARRAY ARRAY['companies','clients','equipment','service_orders','test_records','lab_instruments','norms','consolidated_reports']
  LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $$;

-- =========================================================================
-- SEGURANÇA v7 — LOGIN PELO SUPABASE AUTH + ISOLAMENTO POR EMPRESA (RLS)
--
-- * O login é feito pelo Supabase Auth. Cada linha de public.users com senha
--   ganha automaticamente uma conta de login (auth.users) com a MESMA senha.
-- * A chave pública do app (anon) NÃO lê nem grava nenhuma tabela. Só pode:
--     - descobrir o e-mail de login a partir do nome de usuário;
--     - consultar UM certificado pelo código de validação (portal do QR Code);
--     - enviar fotos da câmera remota para a pasta "camera-remota" do Storage.
-- * Usuários logados só enxergam e gravam dados da PRÓPRIA empresa.
--   O administrador master (is_master_admin) enxerga todas as empresas.
-- * Perfil "cliente" só consulta: não grava ensaios, EPIs, clientes etc.
-- * Normas: a versão oficial é comum a todas as empresas. Quando uma empresa
--   edita/cria/exclui uma norma, a alteração vale SOMENTE para ela.
--
-- COMO CADASTRAR / TROCAR SENHA (SQL Editor):
--   UPDATE public.users SET password_hash = 'NovaSenha@2026'
--    WHERE email = 'tecnico@empresa.com.br';
--   -> a senha é criptografada e a conta de login é criada/atualizada.
-- COMO DEFINIR UM NOME DE USUÁRIO (opcional, além do e-mail):
--   UPDATE public.users SET username = 'joao.nunes' WHERE email = '...';
-- COMO BLOQUEAR UM USUÁRIO (encerra também as sessões abertas):
--   UPDATE public.users SET active = false WHERE email = '...';
--
-- IMPORTANTE: no painel do Supabase, desative o cadastro público:
--   Authentication > Sign In / Providers > "Allow new users to sign up" = OFF
-- =========================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS username TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS auth_user_id UUID;
-- Módulos que o usuário pode usar (ex.: {ensaios,treinamentos}); NULL = todos
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS allowed_modules TEXT[];
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique
  ON public.users (lower(username))
  WHERE username IS NOT NULL AND username <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_auth_user
  ON public.users (auth_user_id)
  WHERE auth_user_id IS NOT NULL;

-- Quem criou a empresa (permite o "Cadastre sua empresa" do primeiro acesso)
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS created_by UUID;

-- Normas por empresa:
--   company_id NULO  -> versão oficial (comum a todas as empresas)
--   company_id       -> versão da empresa (substitui a oficial só para ela)
--   norm_id          -> id da norma no app (o mesmo nas duas versões)
ALTER TABLE public.norms ADD COLUMN IF NOT EXISTS company_id TEXT REFERENCES public.companies(id) ON DELETE CASCADE;
ALTER TABLE public.norms ADD COLUMN IF NOT EXISTS norm_id TEXT;
UPDATE public.norms SET norm_id = id WHERE norm_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_norms_company ON public.norms(company_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_norms_company_norm
  ON public.norms (company_id, norm_id)
  WHERE company_id IS NOT NULL;

-- Tapetes isolantes (ASTM D178-22): limite de corrente de fuga fixo de 100 mA
-- para todas as classes (a norma não estipula valor). Corrige normas já gravadas
-- (oficiais e das empresas); ensaios e laudos já emitidos NÃO são alterados.
UPDATE public.norms
   SET payload = jsonb_set(jsonb_set(payload, '{maxLeakageCurrent}', '100'::jsonb), '{currentUnit}', '"mA"'::jsonb)
 WHERE payload->'applicableEquipmentTypes' ? 'tapete_isolante'
   AND (CASE WHEN COALESCE(payload->>'maxLeakageCurrent', '') ~ '^[0-9]+(\.[0-9]+)?$'
             THEN (payload->>'maxLeakageCurrent')::numeric <> 100
             ELSE true END
        OR COALESCE(payload->>'currentUnit', '') <> 'mA');

-- Bastões de manobra, varas telescópicas e bastões de resgate: ABNT NBR 11854 a
-- 50 kV, corrente de fuga em µA pelo diâmetro (Ø 32 mm 5; 38 mm 6; 51 mm 8;
-- 64 mm 10 µA; o app aplica o limite do diâmetro informado no ensaio). Só troca
-- a norma antiga (100 kV / mA); norma já ajustada pela empresa fica como está.
-- Ensaios e laudos já emitidos NÃO são alterados.
UPDATE public.norms
   SET payload = payload || jsonb_build_object(
         'normCode', 'ABNT NBR 11854',
         'normName', 'Bastões de Manobra, Varas Telescópicas e Bastões de Resgate (50 kV — NBR 11854)',
         'editionOrVersion', 'Tabela de corrente de fuga — 50 kV',
         'testVoltage_kV', 50,
         'voltageType', 'AC',
         'testDurationSeconds', 60,
         'maxLeakageCurrent', 5,
         'currentUnit', 'uA',
         'notes', 'ABNT NBR 11854 — ensaio a 50 kV CA. Corrente de fuga máxima pelo diâmetro do bastão: Ø 32 mm 5 µA; Ø 38 mm 6 µA; Ø 51 mm 8 µA; Ø 64 mm 10 µA (a 100 kV: 10, 12, 15 e 20 µA). O limite aplicado no ensaio é o do diâmetro informado.')
 WHERE (payload->'applicableEquipmentTypes' ? 'bastao_manobra' OR payload->'applicableEquipmentTypes' ? 'vara_manobra')
   AND (CASE WHEN COALESCE(payload->>'testVoltage_kV', '') ~ '^[0-9]+(\.[0-9]+)?$'
             THEN (payload->>'testVoltage_kV')::numeric = 100
             ELSE false END)
   AND COALESCE(payload->>'currentUnit', 'mA') = 'mA';

-- Calçado de segurança dielétrico: corrente de fuga máxima de 0,5 mA (era 3,5 mA).
-- Só troca a norma ainda com 3,5 mA; norma ajustada pela empresa fica como está.
-- Ensaios e laudos já emitidos NÃO são alterados.
UPDATE public.norms
   SET payload = payload || jsonb_build_object(
         'maxLeakageCurrent', 0.5,
         'notes', 'Ensaio com esferas metálicas no interior e cuba de água externa a 14 kV CA por 1 minuto. Corrente de fuga máxima: 0,5 mA.')
 WHERE payload->'applicableEquipmentTypes' ? 'bota_dielétrica'
   AND (CASE WHEN COALESCE(payload->>'maxLeakageCurrent', '') ~ '^[0-9]+(\.[0-9]+)?$'
             THEN (payload->>'maxLeakageCurrent')::numeric = 3.5
             ELSE false END)
   AND COALESCE(payload->>'currentUnit', 'mA') = 'mA';

-- Ponteiras de prova e cabos de ensaio (até 1 kV): ABNT NBR 6881 a 1,2 kV, aprovação
-- sem perfuração e limite de fuga de 5,0 mA adotado pelo laboratório (normas da
-- predefinição antiga IEC 61010-031 a 5 kV ou da NBR 6881 a 2,5 kV / 1,0 mA).
-- Norma ajustada pela empresa e ensaios já emitidos NÃO mudam.
UPDATE public.norms
   SET payload = payload || jsonb_build_object(
         'normCode', 'ABNT NBR 6881',
         'normName', 'Ponteiras de Prova e Cabos de Ensaio (1,2 kV — NBR 6881)',
         'testVoltage_kV', 1.2,
         'maxLeakageCurrent', 5.0,
         'notes', 'ABNT NBR 6881 — ensaio de tensão aplicada em ponteiras de prova e cabos de ensaio (até 1 kV) a 1,2 kV CA por 1 minuto. A tensão é elevada a partir de no máximo 20 % da tensão nominal (0,2 kV), atingindo 1,2 kV em 10 s a 60 s, e reduzida até no máximo 20 % da tensão nominal antes de desligar e aterrar. Critério da norma (item 4.3): sem perfuração total ou parcial da isolação. A norma não estipula corrente de fuga; limite adotado pelo laboratório: 5,0 mA.')
 WHERE payload->'applicableEquipmentTypes' ? 'ponteira_prova'
   AND (   (COALESCE(payload->>'normCode', '') LIKE '%61010%'
            AND COALESCE(payload->>'testVoltage_kV', '') IN ('5', '5.0'))
        OR (COALESCE(payload->>'normCode', '') LIKE '%6881%'
            AND COALESCE(payload->>'testVoltage_kV', '') = '2.5'
            AND COALESCE(payload->>'maxLeakageCurrent', '') IN ('1', '1.0')));

-- Detector de tensão por indução: tabela de 1 kV a 50 kV (era até 60 kV).
-- Ensaios e laudos já emitidos NÃO são alterados.
UPDATE public.norms
   SET payload = payload || jsonb_build_object(
         'normName', 'Detector de Tensão por Indução (1 kV a 50 kV)',
         'testVoltage_kV', 50,
         'nominalVoltageMaxAC_kV', 50,
         'nominalVoltageMaxDC_kV', 50,
         'notes', 'Classe 1 kV a 50 kV. Em cada tensão da tabela (1; 2; 5; 8; 13,8; 19; 24; 34,5; 43 e 50 kV) registra-se a distância (cm) em que o detector sinaliza a presença de tensão; o laudo traz a tabela Distância × Tensão e o gráfico. Aprovado quando o detector sinaliza em todas as tensões, conforme as especificações do fabricante.')
 WHERE COALESCE(norm_id, id) = 'norm-detector-inducao'
   AND COALESCE(payload->>'testVoltage_kV', '') IN ('60', '60.0');

-- Funções antigas de login (senha conferida com a chave pública): removidas
DROP FUNCTION IF EXISTS public.jvm_login(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.jvm_set_initial_password(TEXT, TEXT);

-- -------------------------------------------------------------------------
-- Funções auxiliares: quem é o usuário logado
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jvm_my_company()
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  -- empresa com acesso vencido: o usuário não enxerga nem grava dados dela (master nunca vence)
  SELECT u.company_id FROM public.users u
    LEFT JOIN public.companies c ON c.id = u.company_id
   WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND u.active IS NOT FALSE
     AND (u.is_master_admin IS TRUE OR c.access_expires_at IS NULL OR c.access_expires_at >= CURRENT_DATE)
   LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.jvm_my_role()
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.role FROM public.users u
   WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND u.active IS NOT FALSE
   LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.jvm_is_master()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT u.is_master_admin FROM public.users u
     WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND u.active IS NOT FALSE
     LIMIT 1
  ), false)
$$;

CREATE OR REPLACE FUNCTION public.jvm_is_admin()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.jvm_is_master() OR COALESCE(public.jvm_my_role() = 'admin', false)
$$;

-- Perfis que podem gravar dados (o perfil "cliente" só consulta)
CREATE OR REPLACE FUNCTION public.jvm_can_write()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.jvm_is_master()
      OR COALESCE(public.jvm_my_role() IN ('admin', 'responsavel_tecnico', 'tecnico', 'administrativo'), false)
$$;

-- Pasta da empresa no Storage (mesma regra de nome usada pelo app)
CREATE OR REPLACE FUNCTION public.jvm_storage_folder()
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT regexp_replace(COALESCE(public.jvm_my_company(), ''), '[^a-zA-Z0-9_-]', '_', 'g')
$$;

-- Acesso ao módulo (ensaios, treinamentos...): administradores acessam todos;
-- os demais, os liberados no cadastro (allowed_modules vazio = todos)
CREATE OR REPLACE FUNCTION public.jvm_can_use_module(p_module TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  -- liberado para o usuário (admin: todos; vazio: todos) E ligado para a empresa (lab_info.enabledModules)
  SELECT public.jvm_is_master() OR COALESCE((
    SELECT (u.role = 'admin' OR u.allowed_modules IS NULL OR p_module = ANY (u.allowed_modules))
           AND COALESCE(c.lab_info -> 'enabledModules' -> p_module, 'true'::jsonb) <> 'false'::jsonb
      FROM public.users u
      LEFT JOIN public.companies c ON c.id = u.company_id
     WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND u.active IS NOT FALSE
     LIMIT 1), false)
$$;

DO $$
DECLARE
  f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['jvm_my_company()','jvm_my_role()','jvm_is_master()','jvm_is_admin()','jvm_can_write()','jvm_storage_folder()','jvm_can_use_module(text)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;

-- -------------------------------------------------------------------------
-- Senhas: criptografadas automaticamente (bcrypt)
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jvm_hash_user_password()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.password_hash IS NULL OR NEW.password_hash = '') THEN
    -- o app nunca apaga a senha por engano
    NEW.password_hash := OLD.password_hash;
  ELSIF NEW.password_hash IS NOT NULL AND NEW.password_hash <> ''
        AND NEW.password_hash !~ '^\$2[aby]\$' THEN
    NEW.password_hash := crypt(NEW.password_hash, gen_salt('bf', 10));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS jvm_hash_password ON public.users;
CREATE TRIGGER jvm_hash_password
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.jvm_hash_user_password();

-- -------------------------------------------------------------------------
-- Proteção dos campos de permissão em public.users (gravações pelo app)
-- Quem não tem permissão não consegue se promover: o valor antigo é mantido
-- (sem erro, para não travar a fila de sincronização de aparelhos antigos).
-- Gravações feitas no SQL Editor / painel não passam por estas regras.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jvm_guard_users()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_master BOOLEAN;
  v_admin BOOLEAN;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  v_master := public.jvm_is_master();
  v_admin := public.jvm_is_admin();

  IF TG_OP = 'INSERT' THEN
    NEW.auth_user_id := NULL;
    IF NOT v_master THEN NEW.is_master_admin := false; END IF;
    IF NEW.role = 'admin' AND NOT v_admin THEN NEW.role := 'tecnico'; END IF;
    RETURN NEW;
  END IF;

  NEW.auth_user_id := OLD.auth_user_id;
  IF NOT v_master THEN
    NEW.is_master_admin := OLD.is_master_admin;
  END IF;
  IF NOT v_admin THEN
    NEW.role := OLD.role;
    NEW.active := OLD.active;
    NEW.allowed_modules := OLD.allowed_modules;
    NEW.email := OLD.email;
    NEW.username := OLD.username;
    NEW.deleted_at := OLD.deleted_at;
  END IF;

  IF NEW.company_id IS DISTINCT FROM OLD.company_id AND NOT v_master THEN
    -- Única troca permitida: primeiro acesso, o próprio usuário (ainda sem
    -- empresa) se vincula à empresa que ele mesmo acabou de cadastrar.
    IF NOT (OLD.company_id IS NULL
            AND OLD.auth_user_id = auth.uid()
            AND EXISTS (SELECT 1 FROM public.companies c
                         WHERE c.id = NEW.company_id AND c.created_by = auth.uid())) THEN
      NEW.company_id := OLD.company_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS jvm_guard_users ON public.users;
CREATE TRIGGER jvm_guard_users
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.jvm_guard_users();

CREATE OR REPLACE FUNCTION public.jvm_guard_companies()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid();
  ELSE
    NEW.created_by := OLD.created_by;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS jvm_guard_companies ON public.companies;
CREATE TRIGGER jvm_guard_companies
  BEFORE INSERT OR UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.jvm_guard_companies();

-- -------------------------------------------------------------------------
-- Conta de login (auth.users) sincronizada com public.users
-- * senha cadastrada no SQL Editor  -> cria/atualiza a conta de login
-- * e-mail alterado                 -> e-mail de login alterado
-- * active = false ou excluído      -> login bloqueado e sessões encerradas
-- Pelo app (chave pública/usuário logado) só o bloqueio e o e-mail de contas
-- já vinculadas são propagados: o app nunca cria nem vincula contas.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jvm_sync_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  -- Gravação vinda do app: só bloqueio/e-mail de contas já vinculadas. As funções
  -- de administração (jvm_admin_*) liberam a criação com jvm.trusted_auth_sync.
  v_from_api BOOLEAN := COALESCE(auth.role(), '') IN ('anon', 'authenticated')
                        AND COALESCE(current_setting('jvm.trusted_auth_sync', true), '') <> 'on';
  v_email TEXT := lower(trim(COALESCE(NEW.email, '')));
  v_uid UUID := NEW.auth_user_id;
  v_has_pwd BOOLEAN := COALESCE(NEW.password_hash ~ '^\$2[aby]\$', false);
  v_blocked BOOLEAN := (NEW.active IS FALSE OR NEW.deleted_at IS NOT NULL);
BEGIN
  IF to_regclass('auth.users') IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.auth_user_id IS NOT NULL
     AND NEW.email IS NOT DISTINCT FROM OLD.email
     AND NEW.password_hash IS NOT DISTINCT FROM OLD.password_hash
     AND NEW.active IS NOT DISTINCT FROM OLD.active
     AND NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at THEN
    RETURN NEW;
  END IF;

  IF v_uid IS NULL THEN
    IF v_from_api OR NOT v_has_pwd OR v_email = '' THEN
      RETURN NEW;
    END IF;
    -- conta de login já existente com este e-mail (ex.: banco recriado)
    SELECT id INTO v_uid FROM auth.users WHERE lower(email) = v_email LIMIT 1;
    IF v_uid IS NULL THEN
      v_uid := gen_random_uuid();
      INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change_token_new, email_change
      ) VALUES (
        '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
        v_email, NEW.password_hash, NOW(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('name', NEW.name), NOW(), NOW(),
        '', '', '', ''
      );
      INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      VALUES (v_uid::text, v_uid,
              jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true),
              'email', NOW(), NOW(), NOW());
    END IF;
    NEW.auth_user_id := v_uid;
  END IF;

  UPDATE auth.users
     SET email = CASE WHEN v_email <> '' THEN v_email ELSE email END,
         encrypted_password = CASE WHEN v_has_pwd AND NOT v_from_api THEN NEW.password_hash ELSE encrypted_password END,
         banned_until = CASE WHEN v_blocked THEN 'infinity'::timestamptz ELSE NULL END,
         updated_at = NOW()
   WHERE id = v_uid;

  IF v_email <> '' THEN
    UPDATE auth.identities
       SET identity_data = identity_data || jsonb_build_object('email', v_email),
           updated_at = NOW()
     WHERE user_id = v_uid AND provider = 'email';
  END IF;

  IF v_blocked THEN
    DELETE FROM auth.sessions WHERE user_id = v_uid;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_sync_auth_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS jvm_sync_auth ON public.users;
CREATE TRIGGER jvm_sync_auth
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.jvm_sync_auth_user();

-- Migração: senhas antigas em texto puro são criptografadas...
UPDATE public.users
   SET password_hash = password_hash
 WHERE password_hash IS NOT NULL
   AND password_hash <> ''
   AND password_hash !~ '^\$2[aby]\$';

-- ...e todo usuário com senha ganha a conta de login (mesma senha de antes)
UPDATE public.users
   SET password_hash = password_hash
 WHERE auth_user_id IS NULL
   AND deleted_at IS NULL
   AND password_hash ~ '^\$2[aby]\$';

-- -------------------------------------------------------------------------
-- CADASTRO DE USUÁRIOS PELO APP (somente administrador da empresa)
-- O usuário criado fica SEMPRE vinculado à empresa de quem cadastra.
-- A senha é gravada pelo servidor (criptografada) e a conta de login é
-- criada na hora. Técnicos sem acesso ao sistema continuam sendo cadastrados
-- normalmente pelo app (sem senha) e podem receber acesso depois.
-- -------------------------------------------------------------------------
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS has_login BOOLEAN
  GENERATED ALWAYS AS (auth_user_id IS NOT NULL) STORED;

CREATE OR REPLACE FUNCTION public.jvm_validate_new_password(p_password TEXT)
RETURNS VOID
LANGUAGE plpgsql IMMUTABLE
AS $$
BEGIN
  IF p_password IS NULL OR length(p_password) < 8 THEN
    RAISE EXCEPTION 'A senha deve ter pelo menos 8 caracteres.' USING ERRCODE = '22023';
  END IF;
  IF p_password !~ '[A-Za-z]' OR p_password !~ '[0-9]' THEN
    RAISE EXCEPTION 'A senha deve ter letras e números.' USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.jvm_admin_create_user(
  p_name TEXT,
  p_email TEXT,
  p_username TEXT,
  p_role TEXT,
  p_password TEXT,
  p_cargo TEXT DEFAULT NULL,
  p_registration TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company TEXT := public.jvm_my_company();
  v_company_name TEXT;
  v_email TEXT := lower(trim(COALESCE(p_email, '')));
  v_username TEXT := NULLIF(lower(trim(COALESCE(p_username, ''))), '');
  v_id TEXT := 'usr-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  u public.users%ROWTYPE;
BEGIN
  IF v_company IS NULL OR NOT public.jvm_is_admin() THEN
    RAISE EXCEPTION 'Somente o administrador da empresa pode cadastrar usuários com acesso.' USING ERRCODE = '42501';
  END IF;
  IF trim(COALESCE(p_name, '')) = '' THEN
    RAISE EXCEPTION 'Informe o nome do usuário.' USING ERRCODE = '22023';
  END IF;
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR v_email LIKE '%@sem-email.local' THEN
    RAISE EXCEPTION 'Informe um e-mail válido (ele será usado no login).' USING ERRCODE = '22023';
  END IF;
  IF v_username IS NOT NULL AND v_username !~ '^[a-z0-9._-]{3,40}$' THEN
    RAISE EXCEPTION 'Nome de usuário inválido: use de 3 a 40 letras, números, ponto, hífen ou sublinhado.' USING ERRCODE = '22023';
  END IF;
  IF p_role NOT IN ('admin', 'responsavel_tecnico', 'tecnico', 'administrativo', 'cliente') THEN
    RAISE EXCEPTION 'Perfil inválido: %', p_role USING ERRCODE = '22023';
  END IF;
  PERFORM public.jvm_validate_new_password(p_password);
  IF EXISTS (SELECT 1 FROM public.users WHERE lower(email) = v_email) THEN
    RAISE EXCEPTION 'Já existe um usuário com este e-mail.' USING ERRCODE = '23505';
  END IF;
  IF v_username IS NOT NULL AND EXISTS (SELECT 1 FROM public.users WHERE lower(username) = v_username) THEN
    RAISE EXCEPTION 'Este nome de usuário já está em uso.' USING ERRCODE = '23505';
  END IF;

  SELECT name INTO v_company_name FROM public.companies WHERE id = v_company;

  -- libera a criação da conta de login nesta transação (ver jvm_sync_auth_user)
  PERFORM set_config('jvm.trusted_auth_sync', 'on', true);
  INSERT INTO public.users (id, company_id, company_name, name, email, username, role, cargo,
                            registration_number, crea_or_cft, phone, active, is_master_admin, password_hash)
  VALUES (v_id, v_company, v_company_name, trim(p_name), v_email, v_username, p_role, NULLIF(trim(p_cargo), ''),
          NULLIF(trim(p_registration), ''), NULLIF(trim(p_registration), ''), NULLIF(trim(p_phone), ''),
          true, false, p_password)
  RETURNING * INTO u;
  PERFORM set_config('jvm.trusted_auth_sync', 'off', true);

  RETURN json_build_object('ok', true, 'user', to_jsonb(u) - 'password_hash' - 'auth_user_id');
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_admin_create_user(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_admin_create_user(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- Define/troca a senha de um usuário da empresa. Dá acesso ao sistema a um
-- técnico cadastrado sem senha (informando e-mail e, se quiser, usuário).
CREATE OR REPLACE FUNCTION public.jvm_admin_set_password(
  p_user_id TEXT,
  p_password TEXT,
  p_email TEXT DEFAULT NULL,
  p_username TEXT DEFAULT NULL
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company TEXT := public.jvm_my_company();
  v_master BOOLEAN := public.jvm_is_master();
  v_email TEXT := NULLIF(lower(trim(COALESCE(p_email, ''))), '');
  v_username TEXT := NULLIF(lower(trim(COALESCE(p_username, ''))), '');
  t public.users%ROWTYPE;
  u public.users%ROWTYPE;
BEGIN
  IF v_company IS NULL OR NOT public.jvm_is_admin() THEN
    RAISE EXCEPTION 'Somente o administrador da empresa pode definir senhas.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO t FROM public.users WHERE id = p_user_id AND deleted_at IS NULL;
  IF NOT FOUND OR (t.company_id IS DISTINCT FROM v_company AND NOT v_master) THEN
    RAISE EXCEPTION 'Usuário não encontrado nesta empresa.' USING ERRCODE = '42501';
  END IF;
  IF t.is_master_admin AND NOT v_master THEN
    RAISE EXCEPTION 'A senha do administrador da plataforma só pode ser alterada por ele.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.jvm_validate_new_password(p_password);

  v_email := COALESCE(v_email, lower(t.email));
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR v_email LIKE '%@sem-email.local' THEN
    RAISE EXCEPTION 'Informe um e-mail válido para o login deste usuário.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.users WHERE lower(email) = v_email AND id <> t.id) THEN
    RAISE EXCEPTION 'Já existe um usuário com este e-mail.' USING ERRCODE = '23505';
  END IF;
  IF v_username IS NOT NULL THEN
    IF v_username !~ '^[a-z0-9._-]{3,40}$' THEN
      RAISE EXCEPTION 'Nome de usuário inválido: use de 3 a 40 letras, números, ponto, hífen ou sublinhado.' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.users WHERE lower(username) = v_username AND id <> t.id) THEN
      RAISE EXCEPTION 'Este nome de usuário já está em uso.' USING ERRCODE = '23505';
    END IF;
  END IF;

  PERFORM set_config('jvm.trusted_auth_sync', 'on', true);
  UPDATE public.users
     SET password_hash = p_password,
         email = v_email,
         username = COALESCE(v_username, username),
         active = true
   WHERE id = t.id
  RETURNING * INTO u;
  PERFORM set_config('jvm.trusted_auth_sync', 'off', true);

  RETURN json_build_object('ok', true, 'user', to_jsonb(u) - 'password_hash' - 'auth_user_id');
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_admin_set_password(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_admin_set_password(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- -------------------------------------------------------------------------
-- Funções chamadas pelo app
-- -------------------------------------------------------------------------
-- Login por nome de usuário: devolve o e-mail de login. Para quem digita o
-- próprio e-mail, devolve o texto digitado (não revela se a conta existe).
CREATE OR REPLACE FUNCTION public.jvm_login_email(p_login TEXT)
RETURNS TEXT
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_login TEXT := lower(trim(COALESCE(p_login, '')));
  v_email TEXT;
BEGIN
  IF v_login = '' THEN
    RETURN NULL;
  END IF;
  IF position('@' IN v_login) > 0 THEN
    RETURN v_login;
  END IF;
  SELECT lower(u.email) INTO v_email
    FROM public.users u
   WHERE u.deleted_at IS NULL
     AND u.auth_user_id IS NOT NULL
     AND u.username IS NOT NULL
     AND lower(u.username) = v_login
   LIMIT 1;
  RETURN v_email;
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_login_email(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.jvm_login_email(TEXT) TO anon, authenticated;

-- Perfil do usuário logado (sem a senha)
CREATE OR REPLACE FUNCTION public.jvm_me()
RETURNS JSON
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u public.users%ROWTYPE;
  v_exp DATE;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN json_build_object('ok', false, 'error', 'Sessão inválida. Entre novamente.');
  END IF;
  SELECT * INTO u FROM public.users
   WHERE auth_user_id = auth.uid() AND deleted_at IS NULL
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'error', 'Usuário não cadastrado no sistema. Contate o administrador.');
  END IF;
  IF u.active IS FALSE THEN
    RETURN json_build_object('ok', false, 'error', 'Usuário inativo. Contate o administrador.');
  END IF;
  IF u.is_master_admin IS NOT TRUE AND u.company_id IS NOT NULL THEN
    SELECT access_expires_at INTO v_exp FROM public.companies WHERE id = u.company_id;
    IF v_exp IS NOT NULL AND v_exp < CURRENT_DATE THEN
      RETURN json_build_object('ok', false, 'error',
        'O acesso da empresa venceu em ' || to_char(v_exp, 'DD/MM/YYYY') || '. Contate o administrador da plataforma para renovar.');
    END IF;
  END IF;
  RETURN json_build_object('ok', true, 'user', to_jsonb(u) - 'password_hash');
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_me() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_me() TO authenticated;

-- Portal público /validar/CODIGO: devolve UM ensaio pelo código de validação
-- (o código aleatório impresso no QR Code). Números de laudo/certificado são
-- sequenciais e por isso NÃO são aceitos aqui.
-- Só os campos do CERTIFICADO saem do banco (LGPD): fotos, dados do
-- colaborador, assinaturas do técnico/cliente, medições detalhadas e
-- observações internas ficam restritos a quem tem login na empresa.
CREATE OR REPLACE FUNCTION public.jvm_validar_certificado(p_code TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code TEXT := upper(trim(COALESCE(p_code, '')));
  t public.test_records%ROWTYPE;
  c public.companies%ROWTYPE;
  v_public_keys TEXT[] := ARRAY[
    'id', 'uuid', 'companyId', 'companyName', 'testNumber', 'reportNumber', 'certificateNumber',
    'validationCode', 'clientName', 'equipmentTag', 'equipmentType', 'equipmentClass',
    'equipmentSerial', 'equipmentCa', 'testDate', 'normCode', 'appliedClass', 'appliedVoltage_kV',
    'voltageType', 'applicationDurationSeconds', 'result', 'retestDueDate', 'techResponsibleId',
    'techResponsibleName', 'techResponsibleCrea', 'gloveLength_mm', 'blanketType', 'blanketStyle',
    'blanketDimensions', 'mattingSurface', 'mattingThickness_mm', 'isolatedTools'
  ];
  v_payload JSONB;
BEGIN
  IF length(v_code) < 6 THEN
    RETURN NULL;
  END IF;
  SELECT * INTO t FROM public.test_records
   WHERE validation_code = v_code AND deleted_at IS NULL
   ORDER BY updated_at DESC
   LIMIT 1;
  IF NOT FOUND THEN
    PERFORM pg_sleep(0.3);
    RETURN NULL;
  END IF;
  SELECT * INTO c FROM public.companies WHERE id = t.company_id;

  SELECT COALESCE(jsonb_object_agg(e.key, e.value), '{}'::jsonb) INTO v_payload
    FROM jsonb_each(COALESCE(t.payload, '{}'::jsonb)) e
   WHERE e.key = ANY (v_public_keys);
  IF v_payload = '{}'::jsonb THEN
    -- registro antigo sem cópia completa: monta pelos campos da tabela
    v_payload := jsonb_strip_nulls(jsonb_build_object(
      'id', t.id, 'companyId', t.company_id, 'testNumber', t.test_number, 'reportNumber', t.report_number,
      'certificateNumber', t.certificate_number, 'validationCode', t.validation_code,
      'clientName', t.client_name, 'equipmentTag', t.equipment_tag, 'equipmentType', t.equipment_type,
      'equipmentClass', t.equipment_class, 'equipmentSerial', t.equipment_serial, 'equipmentCa', t.equipment_ca,
      'testDate', t.test_date, 'normCode', t.norm_code, 'appliedClass', t.applied_class,
      'appliedVoltage_kV', t.applied_voltage_kv, 'voltageType', t.voltage_type, 'result', t.result,
      'retestDueDate', t.retest_due_date, 'techResponsibleId', t.tech_responsible_id,
      'techResponsibleName', t.tech_responsible_name, 'techResponsibleCrea', t.tech_responsible_crea,
      'gloveLength_mm', t.glove_length_mm, 'mattingSurface', t.matting_surface,
      'mattingThickness_mm', t.matting_thickness_mm, 'isolatedTools', t.isolated_tools
    ));
  END IF;

  RETURN json_build_object(
    'test', jsonb_build_object(
      'id', t.id,
      'company_id', t.company_id,
      'updated_at', t.updated_at,
      -- assinatura do Responsável Técnico: impressa no certificado
      'tech_responsible_signature', t.tech_responsible_signature,
      'payload', v_payload
    ),
    'company', CASE WHEN c.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', c.id, 'name', c.name, 'legal_name', c.legal_name, 'cnpj', c.cnpj, 'lab_info', c.lab_info
    ) END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_validar_certificado(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.jvm_validar_certificado(TEXT) TO anon, authenticated;

-- -------------------------------------------------------------------------
-- NUMERAÇÃO SEM DUPLICIDADE ENTRE APARELHOS
-- Cada aparelho reserva uma faixa de números (ensaio, laudo, certificado, OS)
-- quando está online e a usa depois, mesmo sem internet. A sequência é
-- contínua por empresa e tipo (o mês aparece só no formato do número).
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.number_sequences (
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  last_value BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (company_id, kind)
);
ALTER TABLE public.number_sequences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.number_sequences FROM anon, authenticated;

-- Maior sequência já usada (mesma regra do app): número após o mês atual
-- ("LAU-2609-0012" -> 12) ou dígitos finais ("ENS-2608-0045" -> 45)
CREATE OR REPLACE FUNCTION public.jvm_number_sequence(p_number TEXT, p_period TEXT)
RETURNS BIGINT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT COALESCE(
    substring(p_number FROM '(?:20' || p_period || '|' || p_period || ')[-_]?(\d{1,9})'),
    substring(p_number FROM '(\d{1,9})$')
  )::BIGINT
$$;

CREATE OR REPLACE FUNCTION public.jvm_reserve_numbers(p_kind TEXT, p_period TEXT, p_quantity INTEGER, p_local_max BIGINT DEFAULT 0)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company TEXT := public.jvm_my_company();
  v_used BIGINT := 0;
  v_last BIGINT;
BEGIN
  IF v_company IS NULL OR NOT public.jvm_can_write() OR NOT public.jvm_can_use_module('ensaios') THEN
    RAISE EXCEPTION 'Sem permissão para reservar numeração.' USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('test', 'report', 'certificate', 'os') THEN
    RAISE EXCEPTION 'Tipo de numeração inválido: %', p_kind USING ERRCODE = '22023';
  END IF;
  IF p_period IS NULL OR p_period !~ '^\d{4}$' THEN
    RAISE EXCEPTION 'Período inválido: %', p_period USING ERRCODE = '22023';
  END IF;
  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 200 THEN
    RAISE EXCEPTION 'Quantidade inválida: %', p_quantity USING ERRCODE = '22023';
  END IF;

  -- Números já gravados no banco (inclusive os de versões anteriores do app)
  IF p_kind = 'os' THEN
    SELECT COALESCE(max(public.jvm_number_sequence(os_number, p_period)), 0) INTO v_used
      FROM public.service_orders WHERE company_id = v_company;
  ELSIF p_kind = 'test' THEN
    SELECT COALESCE(max(public.jvm_number_sequence(test_number, p_period)), 0) INTO v_used
      FROM public.test_records WHERE company_id = v_company;
  ELSIF p_kind = 'report' THEN
    SELECT COALESCE(max(public.jvm_number_sequence(report_number, p_period)), 0) INTO v_used
      FROM public.test_records WHERE company_id = v_company;
  ELSE
    SELECT COALESCE(max(public.jvm_number_sequence(certificate_number, p_period)), 0) INTO v_used
      FROM public.test_records WHERE company_id = v_company;
  END IF;

  INSERT INTO public.number_sequences (company_id, kind, last_value)
  VALUES (v_company, p_kind, 0)
  ON CONFLICT (company_id, kind) DO NOTHING;

  -- Bloqueia a linha: dois aparelhos reservando ao mesmo tempo recebem faixas diferentes
  SELECT last_value INTO v_last
    FROM public.number_sequences
   WHERE company_id = v_company AND kind = p_kind
   FOR UPDATE;

  v_last := GREATEST(v_last, v_used, COALESCE(p_local_max, 0));

  UPDATE public.number_sequences
     SET last_value = v_last + p_quantity, updated_at = NOW()
   WHERE company_id = v_company AND kind = p_kind;

  RETURN json_build_object('start', v_last + 1, 'end', v_last + p_quantity);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_reserve_numbers(TEXT, TEXT, INTEGER, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_reserve_numbers(TEXT, TEXT, INTEGER, BIGINT) TO authenticated;

-- -------------------------------------------------------------------------
-- CONFLITO DE EDIÇÃO ENTRE APARELHOS
-- O app envia em base_updated_at a versão do servidor em que a edição se
-- baseou. Se o registro foi alterado depois disso por OUTRO aparelho, a
-- gravação é recusada (código JV409) e o app pede para escolher a versão.
-- -------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['clients','equipment','service_orders','test_records','lab_instruments','consolidated_reports']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS base_updated_at TIMESTAMPTZ', t);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.jvm_check_conflict()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.base_updated_at IS NOT NULL
     AND OLD.updated_at IS NOT NULL
     AND OLD.updated_at > NEW.base_updated_at
     AND OLD.device_id IS DISTINCT FROM NEW.device_id THEN
    RAISE EXCEPTION 'Conflito de edição: o registro % foi alterado em outro aparelho.', OLD.id
      USING ERRCODE = 'JV409';
  END IF;
  -- a coluna só transporta a versão de base: não fica gravada
  NEW.base_updated_at := NULL;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['clients','equipment','service_orders','test_records','lab_instruments','consolidated_reports']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS jvm_check_conflict ON public.%I', t);
    EXECUTE format('CREATE TRIGGER jvm_check_conflict BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.jvm_check_conflict()', t);
  END LOOP;
END $$;

-- -------------------------------------------------------------------------
-- ROW LEVEL SECURITY
-- Remove TODAS as políticas antigas destas tabelas (inclusive as liberadas
-- "Permitir acesso completo" e as criadas por outros sistemas).
-- -------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
  p RECORD;
  m TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['companies','users','clients','equipment','service_orders','test_records','lab_instruments','norms','consolidated_reports','audit_logs']
  LOOP
    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
    END LOOP;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    -- a chave pública não acessa nenhuma tabela diretamente
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
  END LOOP;

  -- Dados da empresa (mesmas regras para todas estas tabelas). Clientes são
  -- comuns a todos os módulos; as demais exigem acesso ao módulo Ensaios de EPI.
  FOREACH t IN ARRAY ARRAY['clients','equipment','service_orders','test_records','lab_instruments','consolidated_reports']
  LOOP
    -- OS e instrumentos: comuns aos módulos Ensaios de EPI e SPDA
    m := CASE WHEN t = 'clients' THEN 'true'
              WHEN t IN ('service_orders', 'lab_instruments') THEN '((SELECT public.jvm_can_use_module(''ensaios'')) OR (SELECT public.jvm_can_use_module(''spda'')))'
              ELSE '(SELECT public.jvm_can_use_module(''ensaios''))' END;
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format($p$CREATE POLICY jvm_select ON public.%I FOR SELECT TO authenticated
      USING ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master())) AND %s)$p$, t, m);
    EXECUTE format($p$CREATE POLICY jvm_insert ON public.%I FOR INSERT TO authenticated
      WITH CHECK ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
                  AND (SELECT public.jvm_can_write()) AND %s)$p$, t, m);
    EXECUTE format($p$CREATE POLICY jvm_update ON public.%I FOR UPDATE TO authenticated
      USING ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master())) AND %s)
      WITH CHECK ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
                  AND (SELECT public.jvm_can_write()) AND %s)$p$, t, m, m);
    EXECUTE format($p$CREATE POLICY jvm_delete ON public.%I FOR DELETE TO authenticated
      USING (((company_id = (SELECT public.jvm_my_company()) AND (SELECT public.jvm_is_admin()))
             OR (SELECT public.jvm_is_master())) AND %s)$p$, t, m);
  END LOOP;
END $$;

-- Auditoria: grava e consulta a própria empresa; registros não são alterados
GRANT SELECT, INSERT ON public.audit_logs TO authenticated;
REVOKE UPDATE, DELETE ON public.audit_logs FROM authenticated;
CREATE POLICY jvm_select ON public.audit_logs FOR SELECT TO authenticated
  USING (company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()));
CREATE POLICY jvm_insert ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()));

-- Empresas
GRANT SELECT, INSERT, UPDATE, DELETE ON public.companies TO authenticated;
CREATE POLICY jvm_select ON public.companies FOR SELECT TO authenticated
  USING (id = (SELECT public.jvm_my_company())
         OR created_by = auth.uid()
         OR (SELECT public.jvm_is_master()));
-- Cadastro de empresa: somente quem ainda não tem empresa (primeiro acesso)
CREATE POLICY jvm_insert ON public.companies FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.jvm_can_write())
              AND ((SELECT public.jvm_my_company()) IS NULL
                   OR id = (SELECT public.jvm_my_company())
                   OR (SELECT public.jvm_is_master())));
CREATE POLICY jvm_update ON public.companies FOR UPDATE TO authenticated
  USING (id = (SELECT public.jvm_my_company())
         OR created_by = auth.uid()
         OR (SELECT public.jvm_is_master()))
  WITH CHECK ((SELECT public.jvm_can_write())
              AND (id = (SELECT public.jvm_my_company())
                   OR created_by = auth.uid()
                   OR (SELECT public.jvm_is_master())));
CREATE POLICY jvm_delete ON public.companies FOR DELETE TO authenticated
  USING ((SELECT public.jvm_is_master()));

-- Usuários: a coluna de senha e o vínculo de login nunca são lidos/gravados pelo app
REVOKE ALL ON public.users FROM authenticated;
GRANT SELECT (
  id, company_id, company_name, name, email, username, role, cargo,
  registration_number, crea_or_cft, phone, active, is_master_admin,
  signature_url, custom_settings, payload, device_id, deleted_at,
  created_at, updated_at, has_login, allowed_modules
) ON public.users TO authenticated;
GRANT INSERT (
  id, company_id, company_name, name, email, username, role, cargo,
  registration_number, crea_or_cft, phone, active, is_master_admin,
  signature_url, custom_settings, payload, device_id, deleted_at, allowed_modules
) ON public.users TO authenticated;
GRANT UPDATE (
  id, company_id, company_name, name, email, username, role, cargo,
  registration_number, crea_or_cft, phone, active, is_master_admin,
  signature_url, custom_settings, payload, device_id, deleted_at, allowed_modules
) ON public.users TO authenticated;
GRANT DELETE ON public.users TO authenticated;

CREATE POLICY jvm_select ON public.users FOR SELECT TO authenticated
  USING (company_id = (SELECT public.jvm_my_company())
         OR auth_user_id = auth.uid()
         OR (SELECT public.jvm_is_master()));
CREATE POLICY jvm_insert ON public.users FOR INSERT TO authenticated
  WITH CHECK ((company_id = (SELECT public.jvm_my_company()) AND (SELECT public.jvm_can_write()))
              OR (SELECT public.jvm_is_master()));
CREATE POLICY jvm_update ON public.users FOR UPDATE TO authenticated
  USING (company_id = (SELECT public.jvm_my_company())
         OR auth_user_id = auth.uid()
         OR (SELECT public.jvm_is_master()))
  WITH CHECK ((company_id = (SELECT public.jvm_my_company()) AND (SELECT public.jvm_can_write()))
              OR auth_user_id = auth.uid()
              OR (SELECT public.jvm_is_master()));
CREATE POLICY jvm_delete ON public.users FOR DELETE TO authenticated
  USING ((company_id = (SELECT public.jvm_my_company()) AND (SELECT public.jvm_is_admin()))
         OR (SELECT public.jvm_is_master()));

-- Normas técnicas: todos leem a versão oficial e a da própria empresa.
-- Admin/RT gravam somente versões da própria empresa; a versão oficial só é
-- alterada pelo SQL Editor (ou pelo administrador master).
GRANT SELECT, INSERT, UPDATE, DELETE ON public.norms TO authenticated;
CREATE POLICY jvm_select ON public.norms FOR SELECT TO authenticated
  USING (company_id IS NULL
         OR company_id = (SELECT public.jvm_my_company())
         OR (SELECT public.jvm_is_master()));
CREATE POLICY jvm_insert ON public.norms FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.jvm_is_master())
              OR (company_id = (SELECT public.jvm_my_company())
                  AND COALESCE((SELECT public.jvm_my_role()) IN ('admin', 'responsavel_tecnico'), false)));
CREATE POLICY jvm_update ON public.norms FOR UPDATE TO authenticated
  USING ((SELECT public.jvm_is_master())
         OR company_id = (SELECT public.jvm_my_company()))
  WITH CHECK ((SELECT public.jvm_is_master())
              OR (company_id = (SELECT public.jvm_my_company())
                  AND COALESCE((SELECT public.jvm_my_role()) IN ('admin', 'responsavel_tecnico'), false)));
CREATE POLICY jvm_delete ON public.norms FOR DELETE TO authenticated
  USING ((SELECT public.jvm_is_master())
         OR (company_id = (SELECT public.jvm_my_company()) AND (SELECT public.jvm_is_admin())));

-- A tabela de usuários fica fora do Realtime
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime DROP TABLE public.users;
EXCEPTION WHEN others THEN NULL;
END $$;

-- -------------------------------------------------------------------------
-- CÂMERA REMOTA (celular sem login envia fotos para o computador)
-- O computador (usuário logado) abre uma sessão com validade de 4 horas. O
-- celular só consegue enviar fotos para a pasta de uma sessão aberta e ainda
-- válida: ninguém de fora usa o armazenamento do laboratório.
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.camera_sessions (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE CASCADE,
  created_by UUID,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.camera_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.camera_sessions FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.jvm_open_camera_session(p_id TEXT)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company TEXT := public.jvm_my_company();
  v_expires TIMESTAMPTZ := NOW() + INTERVAL '4 hours';
BEGIN
  IF v_company IS NULL OR NOT public.jvm_can_write() THEN
    RAISE EXCEPTION 'Sem permissão para abrir sessão de câmera.' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL OR p_id !~ '^JVM-CAM-[A-Z0-9]{12}$' THEN
    RAISE EXCEPTION 'Código de sessão inválido.' USING ERRCODE = '22023';
  END IF;
  -- limpeza das sessões vencidas há mais de 1 dia
  DELETE FROM public.camera_sessions WHERE expires_at < NOW() - INTERVAL '1 day';
  INSERT INTO public.camera_sessions (id, company_id, created_by, expires_at)
  VALUES (p_id, v_company, auth.uid(), v_expires)
  ON CONFLICT (id) DO UPDATE SET expires_at = EXCLUDED.expires_at
   WHERE public.camera_sessions.company_id = v_company;
  RETURN v_expires;
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_open_camera_session(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_open_camera_session(TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.jvm_camera_session_valid(p_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.camera_sessions WHERE id = p_id AND expires_at > NOW())
$$;

REVOKE ALL ON FUNCTION public.jvm_camera_session_valid(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.jvm_camera_session_valid(TEXT) TO anon, authenticated;

-- -------------------------------------------------------------------------
-- STORAGE: fotos/evidências dos ensaios (bucket "jvm-evidencias")
-- * Leitura pública pela URL da foto (usada nos laudos e no portal do QR Code)
-- * Envio/alteração: só usuário logado, na pasta da própria empresa
-- * Câmera remota (celular sem login): só ENVIA imagens para
--   "camera-remota/<sessão>/", e somente enquanto a sessão estiver válida
-- -------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('jvm-evidencias', 'jvm-evidencias', true, 10485760, ARRAY['image/*'])
ON CONFLICT (id) DO UPDATE
  SET public = true,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "jvm_evidencias_select" ON storage.objects;
DROP POLICY IF EXISTS "jvm_evidencias_insert" ON storage.objects;
DROP POLICY IF EXISTS "jvm_evidencias_update" ON storage.objects;
DROP POLICY IF EXISTS "jvm_evidencias_camera_insert" ON storage.objects;

CREATE POLICY "jvm_evidencias_select" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'jvm-evidencias'
         AND ((storage.foldername(name))[1] = (SELECT public.jvm_storage_folder())
              OR (SELECT public.jvm_is_master())));
CREATE POLICY "jvm_evidencias_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'jvm-evidencias'
              AND (SELECT public.jvm_can_write())
              AND ((storage.foldername(name))[1] = (SELECT public.jvm_storage_folder())
                   OR (SELECT public.jvm_is_master())));
CREATE POLICY "jvm_evidencias_update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'jvm-evidencias'
         AND ((storage.foldername(name))[1] = (SELECT public.jvm_storage_folder())
              OR (SELECT public.jvm_is_master())))
  WITH CHECK (bucket_id = 'jvm-evidencias'
              AND ((storage.foldername(name))[1] = (SELECT public.jvm_storage_folder())
                   OR (SELECT public.jvm_is_master())));
CREATE POLICY "jvm_evidencias_camera_insert" ON storage.objects FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'jvm-evidencias'
              AND (storage.foldername(name))[1] = 'camera-remota'
              AND public.jvm_camera_session_valid((storage.foldername(name))[2]));

-- =========================================================================
-- BLOQUEIO DE DADOS DE DEMONSTRAÇÃO
-- Versões antigas do app (prévia do AI Studio, sites/celulares desatualizados)
-- reenviam as empresas de demonstração a cada abertura e "repovoam" o banco
-- mesmo depois de zerado. Estas gravações passam a ser recusadas.
-- =========================================================================
CREATE OR REPLACE FUNCTION public.jvm_block_demo_data()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_company TEXT;
BEGIN
  IF TG_TABLE_NAME = 'companies' THEN
    v_company := NEW.id;
  ELSE
    v_company := to_jsonb(NEW) ->> 'company_id';
  END IF;

  IF v_company IN ('comp-jvm', 'comp-voltsafe', 'comp-altatensao') THEN
    RAISE EXCEPTION 'Dados de demonstração bloqueados (empresa %). Atualize o app para a versão mais recente.', v_company
      USING ERRCODE = 'P0001';
  END IF;

  IF TG_TABLE_NAME = 'users'
     AND NEW.id IN ('usr-master-admin-001', 'usr-1', 'usr-2', 'usr-3', 'usr-4', 'usr-5', 'usr-6') THEN
    RAISE EXCEPTION 'Usuário de demonstração bloqueado (%). Atualize o app para a versão mais recente.', NEW.id
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['companies','users','clients','equipment','service_orders','test_records','lab_instruments','consolidated_reports','audit_logs']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS jvm_block_demo ON public.%I', t);
    EXECUTE format('CREATE TRIGGER jvm_block_demo BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.jvm_block_demo_data()', t);
  END LOOP;
END $$;

-- -------------------------------------------------------------------------
-- DADOS INICIAIS: nenhum. O banco começa vazio.
-- Crie o primeiro usuário com o comando abaixo (ajuste os dados). A conta de
-- login é criada automaticamente com a senha informada. No primeiro acesso,
-- ele cadastra a própria empresa pela tela do sistema.
-- is_master_admin = true dá acesso a TODAS as empresas do banco: use apenas
-- para o administrador da plataforma.
--
--   INSERT INTO public.users (id, name, email, username, role, is_master_admin, password_hash)
--   VALUES ('usr-admin', 'Seu Nome', 'voce@suaempresa.com.br', 'admin',
--           'admin', true, 'SuaSenhaForte');
-- -------------------------------------------------------------------------

-- =========================================================================
-- FIM DO SCRIPT
-- =========================================================================

-- =========================================================================
-- MÓDULO GESTÃO DE ACESSOS (só o administrador master)
--
-- - Validade do acesso por empresa (companies.access_expires_at): vencida, os
--   usuários da empresa não entram (jvm_me) e o banco não mostra nem grava dados
--   dela (jvm_my_company devolve vazio). Master nunca é bloqueado.
-- - Módulos por empresa (lab_info.enabledModules) valem também NO BANCO
--   (jvm_can_use_module), não só no menu.
-- - Funções do master: empresas (módulos e validade) e usuários (bloqueio,
--   perfil e módulos liberados). Os pedidos de conta ficam em cadastro.sql.
--
-- As três funções de acesso abaixo (jvm_my_company, jvm_can_use_module e
-- jvm_me) são as MESMAS do schema.sql desta versão: executar qualquer um dos
-- dois arquivos deixa o banco igual.
--
-- IDEMPOTENTE: execute no SQL Editor do Supabase DEPOIS do schema.sql.
-- =========================================================================

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS access_expires_at DATE;

-- -------------------------------------------------------------------------
-- Funções de acesso (iguais às do schema.sql)
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jvm_my_company()
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  -- empresa com acesso vencido: o usuário não enxerga nem grava dados dela (master nunca vence)
  SELECT u.company_id FROM public.users u
    LEFT JOIN public.companies c ON c.id = u.company_id
   WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND u.active IS NOT FALSE
     AND (u.is_master_admin IS TRUE OR c.access_expires_at IS NULL OR c.access_expires_at >= CURRENT_DATE)
   LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.jvm_can_use_module(p_module TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  -- liberado para o usuário (admin: todos; vazio: todos) E ligado para a empresa (lab_info.enabledModules)
  SELECT public.jvm_is_master() OR COALESCE((
    SELECT (u.role = 'admin' OR u.allowed_modules IS NULL OR p_module = ANY (u.allowed_modules))
           AND COALESCE(c.lab_info -> 'enabledModules' -> p_module, 'true'::jsonb) <> 'false'::jsonb
      FROM public.users u
      LEFT JOIN public.companies c ON c.id = u.company_id
     WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND u.active IS NOT FALSE
     LIMIT 1), false)
$$;

CREATE OR REPLACE FUNCTION public.jvm_me()
RETURNS JSON
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u public.users%ROWTYPE;
  v_exp DATE;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN json_build_object('ok', false, 'error', 'Sessão inválida. Entre novamente.');
  END IF;
  SELECT * INTO u FROM public.users
   WHERE auth_user_id = auth.uid() AND deleted_at IS NULL
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'error', 'Usuário não cadastrado no sistema. Contate o administrador.');
  END IF;
  IF u.active IS FALSE THEN
    RETURN json_build_object('ok', false, 'error', 'Usuário inativo. Contate o administrador.');
  END IF;
  IF u.is_master_admin IS NOT TRUE AND u.company_id IS NOT NULL THEN
    SELECT access_expires_at INTO v_exp FROM public.companies WHERE id = u.company_id;
    IF v_exp IS NOT NULL AND v_exp < CURRENT_DATE THEN
      RETURN json_build_object('ok', false, 'error',
        'O acesso da empresa venceu em ' || to_char(v_exp, 'DD/MM/YYYY') || '. Contate o administrador da plataforma para renovar.');
    END IF;
  END IF;
  RETURN json_build_object('ok', true, 'user', to_jsonb(u) - 'password_hash');
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_me() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_me() TO authenticated;
REVOKE ALL ON FUNCTION public.jvm_my_company() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_my_company() TO authenticated;
REVOKE ALL ON FUNCTION public.jvm_can_use_module(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_can_use_module(TEXT) TO authenticated;

-- -------------------------------------------------------------------------
-- Empresas (master)
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jvm_master_companies()
RETURNS JSON
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.jvm_is_master() THEN
    RAISE EXCEPTION 'Somente o administrador master gerencia as empresas.' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT json_agg(json_build_object(
      'id', c.id, 'name', c.name, 'legalName', c.legal_name, 'cnpj', c.cnpj, 'city', c.city, 'state', c.state,
      'email', c.email, 'phone', c.phone, 'createdAt', c.created_at, 'accessExpiresAt', c.access_expires_at,
      'enabledModules', COALESCE(c.lab_info -> 'enabledModules', '{}'::jsonb),
      'users', (SELECT count(*) FROM public.users u WHERE u.company_id = c.id AND u.deleted_at IS NULL),
      'usersWithLogin', (SELECT count(*) FROM public.users u WHERE u.company_id = c.id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL)
    ) ORDER BY lower(c.name))
      FROM public.companies c
     WHERE c.deleted_at IS NULL
  ), '[]'::json);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_master_companies() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_master_companies() TO authenticated;

-- módulos ligados (ex.: {"spda": true, "treinamentos": false}) e validade (NULL = sem vencimento)
CREATE OR REPLACE FUNCTION public.jvm_master_set_company(p_company_id TEXT, p_enabled_modules JSONB, p_expires_at DATE)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mods JSONB := COALESCE(p_enabled_modules, '{}'::jsonb);
BEGIN
  IF NOT public.jvm_is_master() THEN
    RAISE EXCEPTION 'Somente o administrador master gerencia as empresas.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(v_mods) <> 'object' THEN
    RAISE EXCEPTION 'Módulos inválidos.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.companies
     SET lab_info = COALESCE(lab_info, '{}'::jsonb)
                    || jsonb_build_object('enabledModules', COALESCE(lab_info -> 'enabledModules', '{}'::jsonb) || v_mods),
         access_expires_at = p_expires_at
   WHERE id = p_company_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  RETURN json_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_master_set_company(TEXT, JSONB, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_master_set_company(TEXT, JSONB, DATE) TO authenticated;

-- -------------------------------------------------------------------------
-- Usuários (master)
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jvm_master_users(p_company_id TEXT DEFAULT NULL)
RETURNS JSON
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.jvm_is_master() THEN
    RAISE EXCEPTION 'Somente o administrador master gerencia os usuários.' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT json_agg(json_build_object(
      'id', u.id, 'name', u.name, 'email', u.email, 'username', u.username, 'role', u.role,
      'active', u.active IS NOT FALSE, 'isMasterAdmin', u.is_master_admin IS TRUE,
      'hasLogin', u.auth_user_id IS NOT NULL, 'allowedModules', u.allowed_modules,
      'companyId', u.company_id, 'companyName', COALESCE(c.name, u.company_name), 'createdAt', u.created_at
    ) ORDER BY lower(COALESCE(c.name, u.company_name, '')), lower(u.name))
      FROM public.users u
      LEFT JOIN public.companies c ON c.id = u.company_id
     WHERE u.deleted_at IS NULL AND (p_company_id IS NULL OR u.company_id = p_company_id)
  ), '[]'::json);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_master_users(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_master_users(TEXT) TO authenticated;

-- bloquear/desbloquear, perfil e módulos liberados (NULL = todos). Bloquear encerra as sessões abertas.
CREATE OR REPLACE FUNCTION public.jvm_master_set_user(p_user_id TEXT, p_active BOOLEAN, p_role TEXT, p_allowed_modules TEXT[])
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u public.users%ROWTYPE;
BEGIN
  IF NOT public.jvm_is_master() THEN
    RAISE EXCEPTION 'Somente o administrador master gerencia os usuários.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO u FROM public.users WHERE id = p_user_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF p_role NOT IN ('admin', 'responsavel_tecnico', 'tecnico', 'administrativo', 'cliente') THEN
    RAISE EXCEPTION 'Perfil inválido: %', p_role USING ERRCODE = '22023';
  END IF;
  IF u.auth_user_id = auth.uid() AND p_active IS FALSE THEN
    RAISE EXCEPTION 'Você não pode bloquear o seu próprio acesso.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.users
     SET active = COALESCE(p_active, true), role = p_role, allowed_modules = p_allowed_modules
   WHERE id = p_user_id;
  RETURN json_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_master_set_user(TEXT, BOOLEAN, TEXT, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_master_set_user(TEXT, BOOLEAN, TEXT, TEXT[]) TO authenticated;

-- -------------------------------------------------------------------------
-- Excluir (master). Exclusão lógica (deleted_at): some das listas e o acesso
-- é bloqueado na hora (sessões encerradas), mas nada é apagado do banco.
-- O e-mail de um usuário excluído continua reservado (como na exclusão pelo
-- administrador da empresa).
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jvm_master_delete_user(p_user_id TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u public.users%ROWTYPE;
BEGIN
  IF NOT public.jvm_is_master() THEN
    RAISE EXCEPTION 'Somente o administrador master exclui usuários.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO u FROM public.users WHERE id = p_user_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF u.auth_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Você não pode excluir o seu próprio usuário.' USING ERRCODE = '22023';
  END IF;
  IF u.is_master_admin IS TRUE THEN
    RAISE EXCEPTION 'Não é possível excluir um administrador master.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.users SET deleted_at = NOW(), active = false WHERE id = p_user_id;
  RETURN json_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_master_delete_user(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_master_delete_user(TEXT) TO authenticated;

-- Excluir a empresa exclui também todos os usuários dela (os dados ficam guardados no banco)
CREATE OR REPLACE FUNCTION public.jvm_master_delete_company(p_company_id TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_users INTEGER;
BEGIN
  IF NOT public.jvm_is_master() THEN
    RAISE EXCEPTION 'Somente o administrador master exclui empresas.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = p_company_id AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Empresa não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM public.users WHERE company_id = p_company_id AND deleted_at IS NULL
              AND (is_master_admin IS TRUE OR auth_user_id = auth.uid())) THEN
    RAISE EXCEPTION 'Não é possível excluir a empresa de um administrador master (ou a sua própria).' USING ERRCODE = '22023';
  END IF;
  UPDATE public.users SET deleted_at = NOW(), active = false
   WHERE company_id = p_company_id AND deleted_at IS NULL;
  GET DIAGNOSTICS v_users = ROW_COUNT;
  UPDATE public.companies SET deleted_at = NOW() WHERE id = p_company_id;
  RETURN json_build_object('ok', true, 'users', v_users);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_master_delete_company(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_master_delete_company(TEXT) TO authenticated;

-- -------------------------------------------------------------------------
-- Módulos da empresa: só o master muda (Gestão de Acessos). O administrador da
-- empresa não liga módulos sozinho, nem por versões antigas do app: a gravação
-- mantém os módulos que estavam. Na criação da empresa (1º acesso de uma conta
-- aprovada), ela começa só com os módulos liberados para o usuário.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jvm_my_allowed_modules()
RETURNS TEXT[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.allowed_modules FROM public.users u
   WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL
   LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.jvm_my_allowed_modules() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_my_allowed_modules() TO authenticated;

CREATE OR REPLACE FUNCTION public.jvm_guard_company_modules()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_allowed TEXT[];
  v_info JSONB := COALESCE(NEW.lab_info, '{}'::jsonb);
BEGIN
  -- SQL Editor e funções do master (SECURITY DEFINER) passam direto
  IF current_user NOT IN ('anon', 'authenticated') OR public.jvm_is_master() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.lab_info IS NOT NULL AND OLD.lab_info ? 'enabledModules' THEN
      NEW.lab_info := jsonb_set(v_info, '{enabledModules}', OLD.lab_info -> 'enabledModules');
    ELSIF NEW.lab_info IS NOT NULL THEN
      NEW.lab_info := v_info - 'enabledModules';
    END IF;
    RETURN NEW;
  END IF;

  -- INSERT: conta com módulos definidos (aprovada pelo "Criar conta") cria a empresa só com eles
  v_allowed := public.jvm_my_allowed_modules();
  IF v_allowed IS NOT NULL THEN
    NEW.lab_info := v_info || jsonb_build_object('enabledModules', jsonb_build_object(
      'ensaios', 'ensaios' = ANY (v_allowed),
      'treinamentos', 'treinamentos' = ANY (v_allowed),
      'spda', 'spda' = ANY (v_allowed),
      'gestao', 'gestao' = ANY (v_allowed)));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS jvm_guard_company_modules ON public.companies;
CREATE TRIGGER jvm_guard_company_modules BEFORE INSERT OR UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.jvm_guard_company_modules();

-- =============================================================================
-- Licença do APP em um único aparelho (por usuário e por aplicativo)
-- Executar UMA vez no SQL Editor do Supabase (depois de acessos.sql). Pode ser executado de novo.
--
-- O APP JVM SPDA manda um ID fixo do celular (ANDROID_ID, não muda ao reinstalar o app).
-- - 1º login do usuário no APP: o aparelho fica registrado.
-- - Login em outro celular: recusado, com o modelo e a data do aparelho registrado.
-- - Troca de celular: o administrador master libera em Acessos → Usuários → "Liberar aparelho";
--   o próximo login fixa o aparelho novo (o antigo é desconectado na próxima conferência).
-- - Administrador master não tem limite. A plataforma web não tem limite.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.jvm_user_devices (
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  app TEXT NOT NULL,
  device_id TEXT NOT NULL,
  device_name TEXT,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, app)
);

-- só pelas funções abaixo
ALTER TABLE public.jvm_user_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.jvm_user_devices FROM PUBLIC, anon, authenticated;

-- Confere (e na primeira vez registra) o aparelho do usuário logado.
-- {ok:true, registered:true|false} ou {ok:false, error, deviceName, registeredAt}
CREATE OR REPLACE FUNCTION public.jvm_device_check(p_app TEXT, p_device_id TEXT, p_device_name TEXT DEFAULT NULL)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u public.users%ROWTYPE;
  d public.jvm_user_devices%ROWTYPE;
  v_app TEXT := lower(trim(COALESCE(p_app, '')));
  v_dev TEXT := trim(COALESCE(p_device_id, ''));
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN json_build_object('ok', false, 'error', 'Sessão inválida. Entre novamente.');
  END IF;
  IF v_app = '' OR length(v_dev) < 8 OR length(v_dev) > 128 THEN
    RETURN json_build_object('ok', false, 'error', 'Identificação do aparelho inválida.');
  END IF;
  SELECT * INTO u FROM public.users WHERE auth_user_id = auth.uid() AND deleted_at IS NULL LIMIT 1;
  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'error', 'Usuário não cadastrado no sistema.');
  END IF;
  IF u.is_master_admin IS TRUE THEN
    RETURN json_build_object('ok', true, 'registered', false, 'unlimited', true);
  END IF;

  INSERT INTO public.jvm_user_devices (user_id, app, device_id, device_name)
  VALUES (u.id, v_app, v_dev, left(p_device_name, 120))
  ON CONFLICT (user_id, app) DO NOTHING;

  SELECT * INTO d FROM public.jvm_user_devices WHERE user_id = u.id AND app = v_app;
  IF d.device_id = v_dev THEN
    UPDATE public.jvm_user_devices
       SET last_seen_at = NOW(), device_name = COALESCE(left(p_device_name, 120), device_name)
     WHERE user_id = u.id AND app = v_app;
    RETURN json_build_object('ok', true, 'registered', true);
  END IF;
  RETURN json_build_object(
    'ok', false,
    'error', 'Esta licença do aplicativo já está em uso em outro celular'
      || COALESCE(' (' || d.device_name || ')', '')
      || ', desde ' || to_char(d.registered_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY')
      || '. Para usar este celular, peça ao administrador para liberar o aparelho.',
    'deviceName', d.device_name,
    'registeredAt', d.registered_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_device_check(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_device_check(TEXT, TEXT, TEXT) TO authenticated;

-- Master: aparelhos registrados (de todos ou de uma empresa)
CREATE OR REPLACE FUNCTION public.jvm_master_devices(p_company_id TEXT DEFAULT NULL)
RETURNS JSON
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.jvm_is_master() THEN
    RAISE EXCEPTION 'Somente o administrador master gerencia os aparelhos.' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT json_agg(json_build_object(
      'userId', d.user_id, 'app', d.app, 'deviceName', d.device_name,
      'registeredAt', d.registered_at, 'lastSeenAt', d.last_seen_at
    ) ORDER BY d.registered_at)
      FROM public.jvm_user_devices d
      JOIN public.users u ON u.id = d.user_id
     WHERE p_company_id IS NULL OR u.company_id = p_company_id
  ), '[]'::json);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_master_devices(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_master_devices(TEXT) TO authenticated;

-- Master: libera o aparelho (o próximo login no APP registra o celular novo)
CREATE OR REPLACE FUNCTION public.jvm_master_release_device(p_user_id TEXT, p_app TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n INT;
BEGIN
  IF NOT public.jvm_is_master() THEN
    RAISE EXCEPTION 'Somente o administrador master libera aparelhos.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.jvm_user_devices WHERE user_id = p_user_id AND app = lower(trim(COALESCE(p_app, '')));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN json_build_object('ok', true, 'released', n > 0);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_master_release_device(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_master_release_device(TEXT, TEXT) TO authenticated;

-- =========================================================================
-- CADASTRO PÚBLICO COM APROVAÇÃO ("Criar conta")
--
-- Qualquer pessoa pode PEDIR uma conta pela tela de login (plataforma web ou
-- APP JVM SPDA). O pedido fica "pendente" e NÃO dá acesso a nada. Só um
-- administrador master aprova (cria o usuário administrador da nova empresa,
-- que cadastra a empresa no primeiro acesso) ou recusa.
--
-- - A senha é gravada no pedido já criptografada (bcrypt); ninguém a vê.
-- - A tabela de pedidos não é lida nem gravada diretamente: só pelas funções.
-- - O cadastro público do Supabase Auth continua DESLIGADO.
-- - O pedido informa os MÓDULOS de interesse (Ensaios de EPI, Treinamentos, SPDA).
--   Empresa e CNPJ/CPF são opcionais (a conta é liberada para o e-mail de quem pediu).
-- - Aprovar já CRIA a empresa (pessoa jurídica, ou pessoa física com o nome da
--   pessoa e o CPF) com os dados do pedido e só os módulos pedidos ligados, e o
--   usuário entra direto na plataforma (sem a tela "Cadastre sua empresa"). Os
--   demais dados (endereço, RT, logotipo) ficam em Configurações.
--
-- IDEMPOTENTE: execute no SQL Editor do Supabase DEPOIS do schema.sql.
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.account_requests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  username TEXT,
  phone TEXT,
  company_name TEXT,
  cnpj TEXT,
  module TEXT,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendente',
  decision_note TEXT,
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  user_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'account_requests_status_check') THEN
    ALTER TABLE public.account_requests
      ADD CONSTRAINT account_requests_status_check CHECK (status IN ('pendente', 'aprovado', 'recusado'));
  END IF;
END $$;

-- um pedido pendente por e-mail
ALTER TABLE public.account_requests ADD COLUMN IF NOT EXISTS modules TEXT[];
ALTER TABLE public.account_requests ALTER COLUMN company_name DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_account_requests_pending_email
  ON public.account_requests (lower(email)) WHERE status = 'pendente';
CREATE INDEX IF NOT EXISTS idx_account_requests_status ON public.account_requests (status, created_at);

-- acesso só pelas funções abaixo
ALTER TABLE public.account_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_requests FROM PUBLIC, anon, authenticated;

-- -------------------------------------------------------------------------
-- Pedir conta (sem login)
-- -------------------------------------------------------------------------
-- versão anterior (um módulo só, empresa obrigatória)
DROP FUNCTION IF EXISTS public.jvm_request_account(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.jvm_request_account(
  p_name TEXT,
  p_email TEXT,
  p_password TEXT,
  p_modules TEXT[],
  p_company_name TEXT DEFAULT NULL,
  p_cnpj TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_username TEXT DEFAULT NULL
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_email TEXT := lower(trim(COALESCE(p_email, '')));
  v_username TEXT := NULLIF(lower(trim(COALESCE(p_username, ''))), '');
  v_cnpj TEXT := NULLIF(regexp_replace(COALESCE(p_cnpj, ''), '\D', '', 'g'), '');
  v_id TEXT := 'req-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  v_modules TEXT[];
BEGIN
  IF length(trim(COALESCE(p_name, ''))) < 3 OR length(p_name) > 120 THEN
    RAISE EXCEPTION 'Informe o seu nome completo.' USING ERRCODE = '22023';
  END IF;
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR length(v_email) > 160 THEN
    RAISE EXCEPTION 'Informe um e-mail válido (ele será usado no login).' USING ERRCODE = '22023';
  END IF;
  IF length(COALESCE(p_company_name, '')) > 160 THEN
    RAISE EXCEPTION 'Nome da empresa muito longo.' USING ERRCODE = '22023';
  END IF;
  SELECT array_agg(DISTINCT m ORDER BY m) INTO v_modules
    FROM unnest(COALESCE(p_modules, ARRAY[]::TEXT[])) AS m
   WHERE m IN ('ensaios', 'treinamentos', 'spda', 'gestao');
  IF v_modules IS NULL OR cardinality(v_modules) = 0 THEN
    RAISE EXCEPTION 'Escolha pelo menos um módulo de interesse.' USING ERRCODE = '22023';
  END IF;
  IF v_cnpj IS NOT NULL AND length(v_cnpj) NOT IN (11, 14) THEN
    RAISE EXCEPTION 'CNPJ (ou CPF) inválido.' USING ERRCODE = '22023';
  END IF;
  IF v_username IS NOT NULL AND v_username !~ '^[a-z0-9._-]{3,40}$' THEN
    RAISE EXCEPTION 'Nome de usuário inválido: use de 3 a 40 letras, números, ponto, hífen ou sublinhado.' USING ERRCODE = '22023';
  END IF;
  PERFORM public.jvm_validate_new_password(p_password);
  IF length(p_password) > 72 THEN
    RAISE EXCEPTION 'A senha deve ter no máximo 72 caracteres.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM public.users WHERE lower(email) = v_email) THEN
    RAISE EXCEPTION 'Já existe uma conta com este e-mail. Use "Entrar" ou "Esqueci minha senha".' USING ERRCODE = '23505';
  END IF;
  IF v_username IS NOT NULL AND EXISTS (SELECT 1 FROM public.users WHERE lower(username) = v_username) THEN
    RAISE EXCEPTION 'Este nome de usuário já está em uso.' USING ERRCODE = '23505';
  END IF;
  IF EXISTS (SELECT 1 FROM public.account_requests WHERE lower(email) = v_email AND status = 'pendente') THEN
    RAISE EXCEPTION 'Já existe um pedido de conta com este e-mail aguardando aprovação.' USING ERRCODE = '23505';
  END IF;
  -- proteção contra pedidos em massa
  IF (SELECT count(*) FROM public.account_requests WHERE created_at > NOW() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'Muitos pedidos de conta agora. Tente novamente mais tarde.' USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.account_requests (id, name, email, username, phone, company_name, cnpj, modules, password_hash)
  VALUES (v_id, trim(p_name), v_email, v_username, NULLIF(trim(COALESCE(p_phone, '')), ''),
          NULLIF(trim(COALESCE(p_company_name, '')), ''), v_cnpj, v_modules, crypt(p_password, gen_salt('bf', 10)));

  RETURN json_build_object('ok', true, 'id', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_request_account(TEXT, TEXT, TEXT, TEXT[], TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.jvm_request_account(TEXT, TEXT, TEXT, TEXT[], TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- -------------------------------------------------------------------------
-- Pedidos (só administrador master)
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jvm_list_account_requests(p_status TEXT DEFAULT 'pendente')
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.jvm_is_master() THEN
    RAISE EXCEPTION 'Somente o administrador master vê os pedidos de conta.' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT json_agg(json_build_object(
      'id', r.id, 'name', r.name, 'email', r.email, 'username', r.username, 'phone', r.phone,
      'companyName', r.company_name, 'cnpj', r.cnpj, 'module', r.module,
      'modules', COALESCE(to_jsonb(r.modules), CASE WHEN r.module IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(r.module) END),
      'status', r.status,
      'decisionNote', r.decision_note, 'decidedAt', r.decided_at, 'createdAt', r.created_at
    ) ORDER BY r.created_at DESC)
      FROM public.account_requests r
     WHERE p_status IS NULL OR r.status = p_status
  ), '[]'::json);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_list_account_requests(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_list_account_requests(TEXT) TO authenticated;

-- Aprovar (cria o usuário administrador da nova empresa, sem empresa vinculada:
-- no primeiro acesso ele cadastra a empresa) ou recusar.
CREATE OR REPLACE FUNCTION public.jvm_decide_account_request(p_id TEXT, p_approve BOOLEAN, p_note TEXT DEFAULT NULL)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.account_requests%ROWTYPE;
  v_me TEXT;
  v_user_id TEXT;
  v_company_id TEXT;
  v_company_name TEXT;
  v_doc TEXT;
  v_pf BOOLEAN;
  v_mods TEXT[];
BEGIN
  IF NOT public.jvm_is_master() THEN
    RAISE EXCEPTION 'Somente o administrador master aprova pedidos de conta.' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_me FROM public.users WHERE auth_user_id = auth.uid() LIMIT 1;
  SELECT * INTO r FROM public.account_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF r.status <> 'pendente' THEN
    RAISE EXCEPTION 'Este pedido já foi %.', r.status USING ERRCODE = '22023';
  END IF;

  IF NOT p_approve THEN
    UPDATE public.account_requests
       SET status = 'recusado', decision_note = NULLIF(trim(COALESCE(p_note, '')), ''), decided_by = v_me, decided_at = NOW()
     WHERE id = p_id;
    RETURN json_build_object('ok', true, 'status', 'recusado');
  END IF;

  IF EXISTS (SELECT 1 FROM public.users WHERE lower(email) = lower(r.email)) THEN
    RAISE EXCEPTION 'Já existe um usuário com o e-mail %.', r.email USING ERRCODE = '23505';
  END IF;
  IF r.username IS NOT NULL AND EXISTS (SELECT 1 FROM public.users WHERE lower(username) = lower(r.username)) THEN
    RAISE EXCEPTION 'O nome de usuário % já está em uso.', r.username USING ERRCODE = '23505';
  END IF;

  v_user_id := 'usr-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  v_company_id := 'comp-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  v_mods := COALESCE(r.modules, CASE WHEN r.module IS NULL THEN NULL ELSE ARRAY[r.module] END);
  -- pessoa física: CPF informado, ou nem empresa nem documento (a conta é da pessoa)
  v_pf := (r.cnpj IS NOT NULL AND length(r.cnpj) = 11) OR (r.cnpj IS NULL AND r.company_name IS NULL);
  v_company_name := COALESCE(NULLIF(trim(COALESCE(r.company_name, '')), ''), r.name);
  v_doc := CASE
    WHEN r.cnpj IS NOT NULL AND length(r.cnpj) = 14 THEN regexp_replace(r.cnpj, '^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$', '\1.\2.\3/\4-\5')
    WHEN r.cnpj IS NOT NULL AND length(r.cnpj) = 11 THEN regexp_replace(r.cnpj, '^(\d{3})(\d{3})(\d{3})(\d{2})$', '\1.\2.\3-\4')
    ELSE '' END;

  -- empresa já criada com os dados do pedido e só os módulos pedidos ligados
  INSERT INTO public.companies (id, name, legal_name, cnpj, email, phone, active, lab_info)
  VALUES (v_company_id, v_company_name, v_company_name, v_doc, lower(r.email), r.phone, true,
          jsonb_strip_nulls(jsonb_build_object(
            'name', v_company_name, 'legalName', v_company_name, 'cnpj', v_doc,
            'email', lower(r.email), 'phone', r.phone,
            'personType', CASE WHEN v_pf THEN 'pf' ELSE 'pj' END,
            'enabledModules', CASE WHEN v_mods IS NULL THEN NULL ELSE jsonb_build_object(
              'ensaios', 'ensaios' = ANY (v_mods), 'treinamentos', 'treinamentos' = ANY (v_mods), 'spda', 'spda' = ANY (v_mods), 'gestao', 'gestao' = ANY (v_mods)) END)));

  -- libera a criação da conta de login nesta transação (ver jvm_sync_auth_user)
  PERFORM set_config('jvm.trusted_auth_sync', 'on', true);
  INSERT INTO public.users (id, company_id, company_name, name, email, username, role, phone, active, is_master_admin, password_hash, allowed_modules)
  VALUES (v_user_id, v_company_id, v_company_name, r.name, lower(r.email), r.username, 'admin', r.phone, true, false, r.password_hash, v_mods);
  PERFORM set_config('jvm.trusted_auth_sync', 'off', true);

  UPDATE public.account_requests
     SET status = 'aprovado', decision_note = NULLIF(trim(COALESCE(p_note, '')), ''), decided_by = v_me,
         decided_at = NOW(), user_id = v_user_id,
         password_hash = '-'  -- a senha agora vale só na conta de login
   WHERE id = p_id;

  RETURN json_build_object('ok', true, 'status', 'aprovado', 'userId', v_user_id, 'companyId', v_company_id);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_decide_account_request(TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_decide_account_request(TEXT, BOOLEAN, TEXT) TO authenticated;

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

-- =============================================================================
-- Novos acessos só com liberação do administrador master
-- Executar UMA vez no SQL Editor do Supabase (depois de acessos.sql). Pode ser executado de novo.
--
-- Quando alguém que NÃO é master:
--   - cadastra um usuário com acesso (senha) — jvm_admin_create_user;
--   - dá acesso a um usuário que não tinha login — jvm_admin_set_password;
--   - reativa um usuário inativo (tela da empresa, troca de senha ou sincronização);
-- o usuário fica INATIVO e "aguardando liberação do master" (não consegue entrar).
-- O master libera em Acessos → Usuários (Desbloquear acesso + Salvar).
-- Usuários que já existem não mudam. Bloquear continua permitido ao admin da empresa.
-- =============================================================================

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS awaiting_master BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.jvm_master_approval()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- SQL Editor (sem login) e o administrador master decidem
  IF auth.uid() IS NULL OR public.jvm_is_master() THEN
    IF TG_OP = 'UPDATE' AND NEW.active IS TRUE AND OLD.active IS NOT TRUE THEN
      NEW.awaiting_master := false; -- liberado
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- usuário novo com senha = com acesso ao sistema
    IF COALESCE(NEW.password_hash, '') <> '' THEN
      NEW.active := false;
      NEW.awaiting_master := true;
    ELSE
      NEW.awaiting_master := false;
    END IF;
    RETURN NEW;
  END IF;

  NEW.awaiting_master := OLD.awaiting_master; -- só o master muda
  IF NEW.active IS TRUE AND OLD.active IS NOT TRUE THEN
    -- reativação pedida pela empresa: fica aguardando o master
    NEW.active := false;
    NEW.awaiting_master := true;
  ELSIF OLD.auth_user_id IS NULL
        AND COALESCE(NEW.password_hash, '') <> ''
        AND NEW.password_hash IS DISTINCT FROM OLD.password_hash THEN
    -- primeiro acesso de um usuário que não tinha login
    NEW.active := false;
    NEW.awaiting_master := true;
  END IF;
  RETURN NEW;
END;
$$;

-- "jvm_aa_" roda antes dos outros gatilhos (ordem alfabética): o jvm_sync_auth já vê o usuário inativo
DROP TRIGGER IF EXISTS jvm_aa_master_approval ON public.users;
CREATE TRIGGER jvm_aa_master_approval
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.jvm_master_approval();

-- Lista do master com "aguardando liberação"
CREATE OR REPLACE FUNCTION public.jvm_master_users(p_company_id TEXT DEFAULT NULL)
RETURNS JSON
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.jvm_is_master() THEN
    RAISE EXCEPTION 'Somente o administrador master gerencia os usuários.' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT json_agg(json_build_object(
      'id', u.id, 'name', u.name, 'email', u.email, 'username', u.username, 'role', u.role,
      'active', u.active IS NOT FALSE, 'isMasterAdmin', u.is_master_admin IS TRUE,
      'hasLogin', u.auth_user_id IS NOT NULL, 'allowedModules', u.allowed_modules,
      'companyId', u.company_id, 'companyName', COALESCE(c.name, u.company_name), 'createdAt', u.created_at,
      'awaitingMaster', u.awaiting_master IS TRUE
    ) ORDER BY u.awaiting_master DESC, lower(COALESCE(c.name, u.company_name, '')), lower(u.name))
      FROM public.users u
      LEFT JOIN public.companies c ON c.id = u.company_id
     WHERE u.deleted_at IS NULL AND (p_company_id IS NULL OR u.company_id = p_company_id)
  ), '[]'::json);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_master_users(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_master_users(TEXT) TO authenticated;

-- =============================================================================
-- Usuário excluído libera o e-mail (e o nome de usuário) para um novo cadastro
-- Executar UMA vez no SQL Editor do Supabase (depois de liberacao.sql). Pode ser executado de novo.
--
-- Ao excluir (master, empresa ou sincronização), o registro continua no banco (histórico:
-- laudos, ensaios e certificados mantêm o nome), mas:
--   - o e-mail vira "excluido.<id>@sem-email.local" (o original fica em deleted_email, só consulta);
--   - o nome de usuário é apagado;
--   - a conta de login antiga troca de e-mail junto (jvm_sync_auth) e continua bloqueada.
-- Assim "Criar conta", o cadastro pela empresa e a aprovação do master aceitam o mesmo e-mail:
-- é criado um usuário NOVO (sem herdar perfil, assinatura nem empresa do antigo).
-- No fim, libera também os e-mails de quem já tinha sido excluído.
-- =============================================================================

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS deleted_email TEXT;

CREATE OR REPLACE FUNCTION public.jvm_release_deleted_email()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL
     AND COALESCE(NEW.email, '') NOT LIKE 'excluido.%@sem-email.local' THEN
    NEW.deleted_email := COALESCE(NEW.deleted_email, NEW.email);
    NEW.email := 'excluido.' || NEW.id || '@sem-email.local';
    NEW.username := NULL;
    -- sem conta de login vinculada: não cria uma para o endereço interno
    IF NEW.auth_user_id IS NULL THEN
      NEW.password_hash := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- ordem alfabética dos gatilhos: depois de jvm_guard_users/jvm_hash_password e ANTES de jvm_sync_auth
-- (que leva o e-mail novo para a conta de login e a mantém bloqueada)
DROP TRIGGER IF EXISTS jvm_release_email ON public.users;
CREATE TRIGGER jvm_release_email
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.jvm_release_deleted_email();

-- quem já foi excluído antes deste script
UPDATE public.users
   SET email = email
 WHERE deleted_at IS NOT NULL
   AND COALESCE(email, '') NOT LIKE 'excluido.%@sem-email.local';

-- =========================================================================
-- MÓDULO SPDA - INSPEÇÃO E ENSAIOS DE SPDA (ABNT NBR 5419:2026)
--
-- Módulo independente: cria/altera só a tabela spda_inspections e as regras
-- de acesso abaixo. Usado pela plataforma web (módulo SPDA) e pelo APP JVM SPDA.
-- Requer o schema.sql da plataforma (empresas, usuários e regras de acesso).
--
-- IDEMPOTENTE: execute no SQL Editor do Supabase DEPOIS do schema.sql,
-- quantas vezes for necessário, sem apagar dados.
--
-- Fotos e croquis das inspeções vão para o bucket "jvm-evidencias", na pasta
-- da empresa (mesmas regras das fotos dos ensaios); a inspeção guarda o endereço.
-- =========================================================================

-- -------------------------------------------------------------------------
-- Inspeções (registro completo em payload; colunas para consulta)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.spda_inspections (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  number TEXT,
  laudo_number TEXT,
  client_id TEXT,
  client_name TEXT,
  service_order_id TEXT,
  building_name TEXT,
  city TEXT,
  inspection_date DATE,
  status TEXT DEFAULT 'rascunho',
  result TEXT,
  technician_name TEXT,
  payload JSONB,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  base_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_spda_inspections_company ON public.spda_inspections (company_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_spda_inspections_client ON public.spda_inspections (company_id, client_id);

-- -------------------------------------------------------------------------
-- Data de alteração pelo servidor, conflito entre aparelhos, bloqueio de
-- dados de demonstração e acesso por empresa + módulo SPDA
-- -------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT := 'spda_inspections';
  p RECORD;
BEGIN
  EXECUTE format('DROP TRIGGER IF EXISTS jvm_set_updated_at ON public.%I', t);
  EXECUTE format('CREATE TRIGGER jvm_set_updated_at BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t);
  EXECUTE format('DROP TRIGGER IF EXISTS jvm_check_conflict ON public.%I', t);
  EXECUTE format('CREATE TRIGGER jvm_check_conflict BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.jvm_check_conflict()', t);
  EXECUTE format('DROP TRIGGER IF EXISTS jvm_block_demo ON public.%I', t);
  EXECUTE format('CREATE TRIGGER jvm_block_demo BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.jvm_block_demo_data()', t);

  FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
  END LOOP;
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
  EXECUTE format($p$CREATE POLICY jvm_select ON public.%I FOR SELECT TO authenticated
    USING ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
           AND (SELECT public.jvm_can_use_module('spda')))$p$, t);
  EXECUTE format($p$CREATE POLICY jvm_insert ON public.%I FOR INSERT TO authenticated
    WITH CHECK ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
                AND (SELECT public.jvm_can_write()) AND (SELECT public.jvm_can_use_module('spda')))$p$, t);
  EXECUTE format($p$CREATE POLICY jvm_update ON public.%I FOR UPDATE TO authenticated
    USING ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
           AND (SELECT public.jvm_can_use_module('spda')))
    WITH CHECK ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
                AND (SELECT public.jvm_can_write()) AND (SELECT public.jvm_can_use_module('spda')))$p$, t);
  EXECUTE format($p$CREATE POLICY jvm_delete ON public.%I FOR DELETE TO authenticated
    USING (((company_id = (SELECT public.jvm_my_company()) AND (SELECT public.jvm_is_admin()))
           OR (SELECT public.jvm_is_master())) AND (SELECT public.jvm_can_use_module('spda')))$p$, t);
END $$;

-- -------------------------------------------------------------------------
-- Ordens de serviço e instrumentos: comuns aos módulos Ensaios de EPI e SPDA
-- (a inspeção SPDA usa a OS e os instrumentos calibrados da empresa).
-- Mesmas regras do schema.sql, aceitando também quem só tem o módulo SPDA.
-- -------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
  m TEXT := '((SELECT public.jvm_can_use_module(''ensaios'')) OR (SELECT public.jvm_can_use_module(''spda'')))';
BEGIN
  FOREACH t IN ARRAY ARRAY['service_orders','lab_instruments']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS jvm_select ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS jvm_insert ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS jvm_update ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS jvm_delete ON public.%I', t);
    EXECUTE format($p$CREATE POLICY jvm_select ON public.%I FOR SELECT TO authenticated
      USING ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master())) AND %s)$p$, t, m);
    EXECUTE format($p$CREATE POLICY jvm_insert ON public.%I FOR INSERT TO authenticated
      WITH CHECK ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
                  AND (SELECT public.jvm_can_write()) AND %s)$p$, t, m);
    EXECUTE format($p$CREATE POLICY jvm_update ON public.%I FOR UPDATE TO authenticated
      USING ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master())) AND %s)
      WITH CHECK ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
                  AND (SELECT public.jvm_can_write()) AND %s)$p$, t, m, m);
    EXECUTE format($p$CREATE POLICY jvm_delete ON public.%I FOR DELETE TO authenticated
      USING (((company_id = (SELECT public.jvm_my_company()) AND (SELECT public.jvm_is_admin()))
             OR (SELECT public.jvm_is_master())) AND %s)$p$, t, m);
  END LOOP;
END $$;

-- =========================================================================
-- MÓDULO TREINAMENTOS - CERTIFICADOS DE TREINAMENTO (NR-10, NR-35, ...)
--
-- Módulo independente: só cria/altera as tabelas training_* e as funções
-- jvm_training_*. Pode ser executado e alterado sem mexer nos ensaios.
-- Requer o schema.sql da plataforma (empresas, usuários e regras de acesso).
--
-- IDEMPOTENTE: execute no SQL Editor do Supabase DEPOIS do schema.sql,
-- quantas vezes for necessário, sem apagar dados.
-- =========================================================================

-- -------------------------------------------------------------------------
-- Cursos (nome, norma, carga horária, validade, conteúdo programático)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.training_courses (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  code TEXT,
  name TEXT NOT NULL,
  norm_reference TEXT,
  workload_hours NUMERIC,
  validity_months INTEGER,
  active BOOLEAN DEFAULT TRUE,
  payload JSONB,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  base_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------------------
-- Instrutores (qualificação, registro profissional e assinatura)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.training_instructors (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  qualification TEXT,
  registration TEXT,
  active BOOLEAN DEFAULT TRUE,
  payload JSONB,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  base_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------------------
-- Turmas (curso, datas, local, instrutores e alunos com presença e nota)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.training_classes (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  class_number TEXT,
  course_id TEXT,
  course_name TEXT,
  client_id TEXT,
  client_name TEXT,
  start_date DATE,
  end_date DATE,
  location TEXT,
  status TEXT DEFAULT 'planejada',
  payload JSONB,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  base_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- -------------------------------------------------------------------------
-- Certificados emitidos (um por aluno aprovado ou emissão individual)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.training_certificates (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  certificate_number TEXT,
  validation_code TEXT,
  class_id TEXT,
  course_id TEXT,
  course_name TEXT,
  participant_name TEXT NOT NULL,
  participant_cpf TEXT,
  participant_company TEXT,
  issue_date DATE,
  expiry_date DATE,
  status TEXT DEFAULT 'valido',
  payload JSONB,
  device_id TEXT,
  deleted_at TIMESTAMPTZ,
  base_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_training_courses_company ON public.training_courses (company_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_training_instructors_company ON public.training_instructors (company_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_training_classes_company ON public.training_classes (company_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_training_certificates_company ON public.training_certificates (company_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_training_certificates_expiry ON public.training_certificates (company_id, expiry_date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_training_certificates_code
  ON public.training_certificates (validation_code) WHERE validation_code IS NOT NULL;

-- -------------------------------------------------------------------------
-- Data de alteração definida pelo servidor, conflito entre aparelhos,
-- bloqueio de dados de demonstração e regras de acesso por empresa
-- (as mesmas funções usadas pelas demais tabelas da plataforma)
-- -------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
  p RECORD;
BEGIN
  FOREACH t IN ARRAY ARRAY['training_courses','training_instructors','training_classes','training_certificates']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS jvm_set_updated_at ON public.%I', t);
    EXECUTE format('CREATE TRIGGER jvm_set_updated_at BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t);
    EXECUTE format('DROP TRIGGER IF EXISTS jvm_check_conflict ON public.%I', t);
    EXECUTE format('CREATE TRIGGER jvm_check_conflict BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.jvm_check_conflict()', t);
    EXECUTE format('DROP TRIGGER IF EXISTS jvm_block_demo ON public.%I', t);
    EXECUTE format('CREATE TRIGGER jvm_block_demo BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.jvm_block_demo_data()', t);

    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
    END LOOP;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    -- só quem tem acesso ao módulo Treinamentos (cadastro do usuário)
    EXECUTE format($p$CREATE POLICY jvm_select ON public.%I FOR SELECT TO authenticated
      USING ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
             AND (SELECT public.jvm_can_use_module('treinamentos')))$p$, t);
    EXECUTE format($p$CREATE POLICY jvm_insert ON public.%I FOR INSERT TO authenticated
      WITH CHECK ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
                  AND (SELECT public.jvm_can_write()) AND (SELECT public.jvm_can_use_module('treinamentos')))$p$, t);
    EXECUTE format($p$CREATE POLICY jvm_update ON public.%I FOR UPDATE TO authenticated
      USING ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
             AND (SELECT public.jvm_can_use_module('treinamentos')))
      WITH CHECK ((company_id = (SELECT public.jvm_my_company()) OR (SELECT public.jvm_is_master()))
                  AND (SELECT public.jvm_can_write()) AND (SELECT public.jvm_can_use_module('treinamentos')))$p$, t);
    EXECUTE format($p$CREATE POLICY jvm_delete ON public.%I FOR DELETE TO authenticated
      USING (((company_id = (SELECT public.jvm_my_company()) AND (SELECT public.jvm_is_admin()))
             OR (SELECT public.jvm_is_master())) AND (SELECT public.jvm_can_use_module('treinamentos')))$p$, t);
  END LOOP;
END $$;

-- -------------------------------------------------------------------------
-- NUMERAÇÃO (turmas TUR-AAMM-0001 e certificados TRE-AAMM-0001)
-- Mesma regra dos ensaios: cada aparelho reserva uma faixa quando online.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jvm_training_reserve_numbers(p_kind TEXT, p_period TEXT, p_quantity INTEGER, p_local_max BIGINT DEFAULT 0)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company TEXT := public.jvm_my_company();
  v_kind TEXT;
  v_used BIGINT := 0;
  v_last BIGINT;
BEGIN
  IF v_company IS NULL OR NOT public.jvm_can_write() OR NOT public.jvm_can_use_module('treinamentos') THEN
    RAISE EXCEPTION 'Sem permissão para reservar numeração.' USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('class', 'certificate') THEN
    RAISE EXCEPTION 'Tipo de numeração inválido: %', p_kind USING ERRCODE = '22023';
  END IF;
  IF p_period IS NULL OR p_period !~ '^\d{4}$' THEN
    RAISE EXCEPTION 'Período inválido: %', p_period USING ERRCODE = '22023';
  END IF;
  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 200 THEN
    RAISE EXCEPTION 'Quantidade inválida: %', p_quantity USING ERRCODE = '22023';
  END IF;

  v_kind := 'training_' || p_kind;
  IF p_kind = 'class' THEN
    SELECT COALESCE(max(public.jvm_number_sequence(class_number, p_period)), 0) INTO v_used
      FROM public.training_classes WHERE company_id = v_company;
  ELSE
    SELECT COALESCE(max(public.jvm_number_sequence(certificate_number, p_period)), 0) INTO v_used
      FROM public.training_certificates WHERE company_id = v_company;
  END IF;

  INSERT INTO public.number_sequences (company_id, kind, last_value)
  VALUES (v_company, v_kind, 0)
  ON CONFLICT (company_id, kind) DO NOTHING;

  SELECT last_value INTO v_last
    FROM public.number_sequences
   WHERE company_id = v_company AND kind = v_kind
   FOR UPDATE;

  v_last := GREATEST(v_last, v_used, COALESCE(p_local_max, 0));

  UPDATE public.number_sequences
     SET last_value = v_last + p_quantity, updated_at = NOW()
   WHERE company_id = v_company AND kind = v_kind;

  RETURN json_build_object('start', v_last + 1, 'end', v_last + p_quantity);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_training_reserve_numbers(TEXT, TEXT, INTEGER, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_training_reserve_numbers(TEXT, TEXT, INTEGER, BIGINT) TO authenticated;

-- -------------------------------------------------------------------------
-- VALIDAÇÃO PÚBLICA DO CERTIFICADO DE TREINAMENTO (QR Code, sem login)
-- Devolve só os dados impressos no certificado; o CPF sai mascarado (LGPD).
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jvm_validar_treinamento(p_code TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code TEXT := upper(trim(COALESCE(p_code, '')));
  t public.training_certificates%ROWTYPE;
  c public.companies%ROWTYPE;
  v_cpf TEXT;
  v_p JSONB;
BEGIN
  IF length(v_code) < 6 THEN
    RETURN NULL;
  END IF;
  SELECT * INTO t FROM public.training_certificates
   WHERE validation_code = v_code AND deleted_at IS NULL
   LIMIT 1;
  IF NOT FOUND THEN
    PERFORM pg_sleep(0.3);
    RETURN NULL;
  END IF;
  SELECT * INTO c FROM public.companies WHERE id = t.company_id;

  v_p := COALESCE(t.payload, '{}'::jsonb);
  v_cpf := regexp_replace(COALESCE(t.participant_cpf, ''), '\D', '', 'g');
  IF length(v_cpf) = 11 THEN
    v_cpf := '***.' || substr(v_cpf, 4, 3) || '.' || substr(v_cpf, 7, 3) || '-**';
  ELSE
    v_cpf := NULL;
  END IF;

  RETURN json_build_object(
    'certificate', jsonb_strip_nulls(jsonb_build_object(
      'certificateNumber', t.certificate_number,
      'validationCode', t.validation_code,
      'participantName', t.participant_name,
      'participantCpfMasked', v_cpf,
      'participantCompany', t.participant_company,
      'courseName', t.course_name,
      'normReference', v_p ->> 'normReference',
      'workloadHours', v_p -> 'workloadHours',
      'modality', v_p ->> 'modality',
      'startDate', v_p ->> 'startDate',
      'endDate', v_p ->> 'endDate',
      'issueDate', t.issue_date,
      'expiryDate', t.expiry_date,
      'status', t.status,
      'cancelReason', v_p ->> 'cancelReason',
      'instructorNames', v_p -> 'instructorNames',
      'technicalResponsibleName', v_p ->> 'technicalResponsibleName'
    )),
    'company', json_build_object('name', c.name, 'legal_name', c.legal_name, 'cnpj', c.cnpj)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_validar_treinamento(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.jvm_validar_treinamento(TEXT) TO anon, authenticated;

-- -------------------------------------------------------------------------
-- CERTIFICADO DIGITAL (A1 .pfx/.p12) DOS INSTRUTORES E DO RT
-- O arquivo e a senha ficam criptografados (pgcrypto) numa tabela que o app
-- NÃO lê diretamente; só as funções abaixo os entregam, conferindo empresa,
-- perfil e acesso ao módulo. Cada uso fica registrado (último uso e por quem).
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.jvm_private_secrets (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
ALTER TABLE public.jvm_private_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.jvm_private_secrets FROM PUBLIC, anon, authenticated;
INSERT INTO public.jvm_private_secrets (name, value)
VALUES ('training_signing_key', encode(extensions.gen_random_bytes(32), 'hex'))
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.training_signing_certs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('instructor', 'rt')),
  owner_id TEXT NOT NULL,
  holder_name TEXT,
  holder_doc TEXT,
  issuer TEXT,
  serial TEXT,
  valid_from TIMESTAMPTZ,
  valid_to TIMESTAMPTZ,
  pfx_enc BYTEA NOT NULL,
  password_enc BYTEA NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  updated_by UUID,
  last_used_at TIMESTAMPTZ,
  last_used_by UUID
);
-- Dados do certificado ligados à assinatura (titular, ND, emissor, cadeia, política, usos...)
ALTER TABLE public.training_signing_certs ADD COLUMN IF NOT EXISTS details JSONB;
-- Certificado em nuvem (PSC: BirdID, VIDaaS, SafeID...): sem arquivo nem senha;
-- guarda o certificado público, o apelido no PSC e o token da sessão de assinatura
ALTER TABLE public.training_signing_certs ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'a1';
ALTER TABLE public.training_signing_certs ADD COLUMN IF NOT EXISTS provider TEXT;
ALTER TABLE public.training_signing_certs ADD COLUMN IF NOT EXISTS cert_alias TEXT;
ALTER TABLE public.training_signing_certs ADD COLUMN IF NOT EXISTS cert_pem TEXT;
ALTER TABLE public.training_signing_certs ADD COLUMN IF NOT EXISTS token_enc BYTEA;
ALTER TABLE public.training_signing_certs ADD COLUMN IF NOT EXISTS token_expires_at TIMESTAMPTZ;
ALTER TABLE public.training_signing_certs ALTER COLUMN pfx_enc DROP NOT NULL;
ALTER TABLE public.training_signing_certs ALTER COLUMN password_enc DROP NOT NULL;
ALTER TABLE public.training_signing_certs DROP CONSTRAINT IF EXISTS training_signing_certs_kind_check;
ALTER TABLE public.training_signing_certs ADD CONSTRAINT training_signing_certs_kind_check CHECK (kind IN ('a1', 'cloud'));
ALTER TABLE public.training_signing_certs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.training_signing_certs FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.jvm_training_signing_key()
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT value FROM public.jvm_private_secrets WHERE name = 'training_signing_key'
$$;
REVOKE ALL ON FUNCTION public.jvm_training_signing_key() FROM PUBLIC, anon, authenticated;

-- Cadastrar/trocar: administrador ou Responsável Técnico da empresa
-- (versão anterior, sem os dados do certificado, é substituída)
DROP FUNCTION IF EXISTS public.jvm_training_save_signing_cert(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ);
CREATE OR REPLACE FUNCTION public.jvm_training_save_signing_cert(
  p_owner_type TEXT, p_owner_id TEXT, p_pfx_base64 TEXT, p_password TEXT,
  p_holder_name TEXT, p_holder_doc TEXT, p_issuer TEXT, p_serial TEXT,
  p_valid_from TIMESTAMPTZ, p_valid_to TIMESTAMPTZ, p_details JSONB DEFAULT NULL
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company TEXT := public.jvm_my_company();
  v_owner TEXT := CASE WHEN p_owner_type = 'rt' THEN 'rt' ELSE p_owner_id END;
  v_key TEXT := public.jvm_training_signing_key();
BEGIN
  IF v_company IS NULL OR NOT (public.jvm_is_admin() OR public.jvm_my_role() = 'responsavel_tecnico')
     OR NOT public.jvm_can_use_module('treinamentos') THEN
    RAISE EXCEPTION 'Somente o administrador ou o Responsável Técnico cadastra certificados digitais.' USING ERRCODE = '42501';
  END IF;
  IF p_owner_type NOT IN ('instructor', 'rt') THEN
    RAISE EXCEPTION 'Tipo inválido: %', p_owner_type USING ERRCODE = '22023';
  END IF;
  IF p_owner_type = 'instructor' AND NOT EXISTS (
       SELECT 1 FROM public.training_instructors WHERE id = p_owner_id AND company_id = v_company AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Instrutor não encontrado nesta empresa (sincronize e tente de novo).' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_pfx_base64, '') = '' OR length(p_pfx_base64) > 200000 THEN
    RAISE EXCEPTION 'Arquivo do certificado inválido.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_password, '') = '' THEN
    RAISE EXCEPTION 'Informe a senha do certificado.' USING ERRCODE = '22023';
  END IF;
  IF p_details IS NOT NULL AND (jsonb_typeof(p_details) <> 'object' OR length(p_details::text) > 20000) THEN
    RAISE EXCEPTION 'Dados do certificado inválidos.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.training_signing_certs AS t (id, company_id, owner_type, owner_id, holder_name, holder_doc, issuer, serial,
                                                   valid_from, valid_to, details, pfx_enc, password_enc, updated_at, updated_by)
  VALUES (v_company || ':' || p_owner_type || ':' || v_owner, v_company, p_owner_type, v_owner, p_holder_name, p_holder_doc, p_issuer,
          p_serial, p_valid_from, p_valid_to, p_details, extensions.pgp_sym_encrypt(p_pfx_base64, v_key),
          extensions.pgp_sym_encrypt(p_password, v_key), NOW(), auth.uid())
  ON CONFLICT (id) DO UPDATE SET
    holder_name = EXCLUDED.holder_name, holder_doc = EXCLUDED.holder_doc, issuer = EXCLUDED.issuer, serial = EXCLUDED.serial,
    valid_from = EXCLUDED.valid_from, valid_to = EXCLUDED.valid_to, details = EXCLUDED.details, pfx_enc = EXCLUDED.pfx_enc,
    password_enc = EXCLUDED.password_enc, updated_at = NOW(), updated_by = auth.uid(),
    kind = 'a1', provider = NULL, cert_alias = NULL, cert_pem = NULL, token_enc = NULL, token_expires_at = NULL;
  RETURN json_build_object('ok', true);
END;
$$;

-- Certificado em nuvem: grava o certificado público e o token da sessão de
-- assinatura autorizada pelo titular no PSC (renovar quando a sessão vencer)
CREATE OR REPLACE FUNCTION public.jvm_training_save_cloud_cert(
  p_owner_type TEXT, p_owner_id TEXT, p_provider TEXT, p_alias TEXT, p_cert_pem TEXT,
  p_token TEXT, p_token_expires_at TIMESTAMPTZ,
  p_holder_name TEXT, p_holder_doc TEXT, p_issuer TEXT, p_serial TEXT,
  p_valid_from TIMESTAMPTZ, p_valid_to TIMESTAMPTZ, p_details JSONB DEFAULT NULL
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company TEXT := public.jvm_my_company();
  v_owner TEXT := CASE WHEN p_owner_type = 'rt' THEN 'rt' ELSE p_owner_id END;
  v_key TEXT := public.jvm_training_signing_key();
BEGIN
  IF v_company IS NULL OR NOT (public.jvm_is_admin() OR public.jvm_my_role() = 'responsavel_tecnico')
     OR NOT public.jvm_can_use_module('treinamentos') THEN
    RAISE EXCEPTION 'Somente o administrador ou o Responsável Técnico cadastra certificados digitais.' USING ERRCODE = '42501';
  END IF;
  IF p_owner_type NOT IN ('instructor', 'rt') THEN
    RAISE EXCEPTION 'Tipo inválido: %', p_owner_type USING ERRCODE = '22023';
  END IF;
  IF p_owner_type = 'instructor' AND NOT EXISTS (
       SELECT 1 FROM public.training_instructors WHERE id = p_owner_id AND company_id = v_company AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Instrutor não encontrado nesta empresa (sincronize e tente de novo).' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_provider, '') !~ '^[a-z0-9_-]{2,30}$' OR COALESCE(p_alias, '') = '' OR length(p_alias) > 500 THEN
    RAISE EXCEPTION 'Provedor ou certificado em nuvem inválido.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_cert_pem, '') = '' OR length(p_cert_pem) > 20000 OR COALESCE(p_token, '') = '' OR length(p_token) > 8000 THEN
    RAISE EXCEPTION 'Autorização do certificado em nuvem inválida.' USING ERRCODE = '22023';
  END IF;
  IF p_details IS NOT NULL AND (jsonb_typeof(p_details) <> 'object' OR length(p_details::text) > 20000) THEN
    RAISE EXCEPTION 'Dados do certificado inválidos.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.training_signing_certs AS t (id, company_id, owner_type, owner_id, holder_name, holder_doc, issuer, serial,
                                                   valid_from, valid_to, details, kind, provider, cert_alias, cert_pem, token_enc,
                                                   token_expires_at, updated_at, updated_by)
  VALUES (v_company || ':' || p_owner_type || ':' || v_owner, v_company, p_owner_type, v_owner, p_holder_name, p_holder_doc, p_issuer,
          p_serial, p_valid_from, p_valid_to, p_details, 'cloud', p_provider, p_alias, p_cert_pem,
          extensions.pgp_sym_encrypt(p_token, v_key), p_token_expires_at, NOW(), auth.uid())
  ON CONFLICT (id) DO UPDATE SET
    holder_name = EXCLUDED.holder_name, holder_doc = EXCLUDED.holder_doc, issuer = EXCLUDED.issuer, serial = EXCLUDED.serial,
    valid_from = EXCLUDED.valid_from, valid_to = EXCLUDED.valid_to, details = EXCLUDED.details,
    kind = 'cloud', provider = EXCLUDED.provider, cert_alias = EXCLUDED.cert_alias, cert_pem = EXCLUDED.cert_pem,
    token_enc = EXCLUDED.token_enc, token_expires_at = EXCLUDED.token_expires_at,
    pfx_enc = NULL, password_enc = NULL, updated_at = NOW(), updated_by = auth.uid();
  RETURN json_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.jvm_training_delete_signing_cert(p_owner_type TEXT, p_owner_id TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company TEXT := public.jvm_my_company();
BEGIN
  IF v_company IS NULL OR NOT (public.jvm_is_admin() OR public.jvm_my_role() = 'responsavel_tecnico') THEN
    RAISE EXCEPTION 'Somente o administrador ou o Responsável Técnico remove certificados digitais.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.training_signing_certs
   WHERE company_id = v_company AND owner_type = p_owner_type
     AND owner_id = CASE WHEN p_owner_type = 'rt' THEN 'rt' ELSE p_owner_id END;
  RETURN json_build_object('ok', true);
END;
$$;

-- Lista (sem arquivo nem senha): quem tem certificado e a validade
CREATE OR REPLACE FUNCTION public.jvm_training_signing_certs()
RETURNS JSON
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company TEXT := public.jvm_my_company();
BEGIN
  IF v_company IS NULL OR NOT public.jvm_can_use_module('treinamentos') THEN
    RETURN '[]'::json;
  END IF;
  RETURN COALESCE((
    SELECT json_agg(json_build_object(
      'ownerType', owner_type, 'ownerId', owner_id, 'holderName', holder_name, 'holderDoc', holder_doc,
      'issuer', issuer, 'serial', serial, 'validFrom', valid_from, 'validTo', valid_to,
      'updatedAt', updated_at, 'lastUsedAt', last_used_at, 'details', details,
      'kind', kind, 'provider', provider, 'tokenExpiresAt', token_expires_at) ORDER BY owner_type, holder_name)
      FROM public.training_signing_certs WHERE company_id = v_company), '[]'::json);
END;
$$;

-- Arquivo + senha para assinar o PDF: quem emite certificados de treinamento
CREATE OR REPLACE FUNCTION public.jvm_training_signing_material(p_owner_type TEXT, p_owner_id TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company TEXT := public.jvm_my_company();
  v_key TEXT := public.jvm_training_signing_key();
  r public.training_signing_certs%ROWTYPE;
BEGIN
  IF v_company IS NULL OR NOT public.jvm_can_write() OR NOT public.jvm_can_use_module('treinamentos') THEN
    RAISE EXCEPTION 'Sem permissão para assinar certificados.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.training_signing_certs
   WHERE company_id = v_company AND owner_type = p_owner_type
     AND owner_id = CASE WHEN p_owner_type = 'rt' THEN 'rt' ELSE p_owner_id END;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  UPDATE public.training_signing_certs SET last_used_at = NOW(), last_used_by = auth.uid() WHERE id = r.id;
  IF r.kind = 'cloud' THEN
    RETURN json_build_object(
      'kind', 'cloud', 'provider', r.provider, 'alias', r.cert_alias, 'certPem', r.cert_pem,
      'token', extensions.pgp_sym_decrypt(r.token_enc, v_key), 'tokenExpiresAt', r.token_expires_at,
      'holderName', r.holder_name, 'validTo', r.valid_to);
  END IF;
  RETURN json_build_object(
    'kind', 'a1',
    'pfx', extensions.pgp_sym_decrypt(r.pfx_enc, v_key),
    'password', extensions.pgp_sym_decrypt(r.password_enc, v_key),
    'holderName', r.holder_name, 'validTo', r.valid_to);
END;
$$;

REVOKE ALL ON FUNCTION public.jvm_training_save_signing_cert(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_training_save_cloud_cert(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_training_save_cloud_cert(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, JSONB) TO authenticated;
REVOKE ALL ON FUNCTION public.jvm_training_delete_signing_cert(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_training_signing_certs() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jvm_training_signing_material(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jvm_training_save_signing_cert(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_training_delete_signing_cert(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_training_signing_certs() TO authenticated;
GRANT EXECUTE ON FUNCTION public.jvm_training_signing_material(TEXT, TEXT) TO authenticated;

-- =========================================================================
-- FIM DO MÓDULO TREINAMENTOS
-- =========================================================================

-- -------------------------------------------------------------------------
-- PARTE 3 - PRIMEIRO USUÁRIO
-- Troque nome, e-mail, usuário e senha, REMOVA os dois traços do início das
-- 3 linhas abaixo e execute somente elas (selecione e clique em Run).
-- No primeiro acesso ao app, esse usuário cadastra a empresa.
-- -------------------------------------------------------------------------
-- INSERT INTO public.users (id, name, email, username, role, is_master_admin, password_hash)
-- VALUES ('usr-admin', 'Seu Nome', 'voce@suaempresa.com.br', 'admin',
--         'admin', true, 'SuaSenhaForte');

-- Conferência: tabelas criadas
SELECT table_name AS tabela_criada
  FROM information_schema.tables
 WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
 ORDER BY table_name;
