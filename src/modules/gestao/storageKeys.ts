/**
 * Chaves de armazenamento do módulo Gestão (IndexedDB da plataforma, lidas na
 * abertura do app via src/modules/storageKeys.ts).
 */
export const GESTAO_KEYS = {
  DATA: 'jvm_gestao_data',
  SETTINGS: 'jvm_gestao_settings',
  /** fila de envio ao Supabase (tabela gestao_records) */
  QUEUE: 'jvm_gestao_queue',
  // pequena: fica no localStorage
  CURSORS: 'jvm_gestao_cursors'
};

export const GESTAO_MANAGED_KEYS = [GESTAO_KEYS.DATA, GESTAO_KEYS.SETTINGS, GESTAO_KEYS.QUEUE];
