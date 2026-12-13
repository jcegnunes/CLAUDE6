/**
 * Armazenamento do módulo Gestão: localStore (IndexedDB) da plataforma; sem
 * IndexedDB, localStorage. Cada gravação avisa a sincronização (sync.ts), que
 * envia o registro ao Supabase (tabela gestao_records).
 */
import { isManaged, storeGet, storeSet } from '../../services/localStore';
import type { BaseRecord, CollectionName, GestaoData, GestaoSettings } from './types';
import { GESTAO_KEYS } from './storageKeys';
import { newId, DEFAULT_SHEET_PCT, DEFAULT_SHEET_REF } from './rules';

const EMPTY: GestaoData = {
  clients: [], suppliers: [], workers: [], services: [], accounts: [], categories: [],
  quotes: [], sales: [], entries: [], dailyLogs: [], payrolls: [], pricingSheets: [], invoices: [], bankTxs: [], recurring: [], nfse: [], proposalAssets: [], opportunities: [], contacts: [], interactions: [], tasks: [], onCall: []
};
export const COLLECTIONS = Object.keys(EMPTY) as CollectionName[];

function readKey<T>(key: string, fallback: T): T {
  if (isManaged(key)) {
    const v = storeGet<T>(key);
    return v === undefined || v === null ? fallback : v;
  }
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeKey<T>(key: string, value: T): void {
  if (isManaged(key)) { storeSet(key, value); return; }
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    throw new Error('Sem espaço no armazenamento do navegador. Exporte um backup e limpe registros antigos.');
  }
}

// ------------------------------------------------- aviso à sincronização
/** Registro alterado neste aparelho (a sincronização põe na fila de envio). */
export type ChangeRef = { collection: CollectionName | 'settings'; id: string; companyId: string };
let onLocalChange: ((refs: ChangeRef[]) => void) | null = null;
let pendingRefs: ChangeRef[] = [];
export function setLocalChangeHandler(h: ((refs: ChangeRef[]) => void) | null): void { onLocalChange = h; }
function changed(collection: ChangeRef['collection'], id: string, companyId: string): void { pendingRefs.push({ collection, id, companyId }); }
function flushChanges(): void {
  const refs = pendingRefs;
  pendingRefs = [];
  if (refs.length && onLocalChange) { try { onLocalChange(refs); } catch { /* sem sincronização */ } }
}

let cache: GestaoData | null = null;
let persistEnabled = true;
let ctx = { companyId: () => 'local', userName: () => '' };

export function configureStore(c: { companyId: () => string; userName: () => string }): void {
  ctx = c;
}

export function currentCompany(): string { return ctx.companyId(); }

function load(): GestaoData {
  if (cache) return cache;
  const parsed = readKey<Partial<GestaoData>>(GESTAO_KEYS.DATA, {});
  // listas novas (nunca as de EMPTY, que são compartilhadas)
  cache = { ...parsed } as GestaoData;
  COLLECTIONS.forEach(k => { if (!Array.isArray(cache![k])) (cache as unknown as Record<string, unknown[]>)[k] = []; });
  return cache;
}

function persist(): void {
  if (!persistEnabled) return;
  writeKey(GESTAO_KEYS.DATA, cache);
  flushChanges();
}

// ------------------------------------------------------------------ eventos
const listeners = new Set<() => void>();
export function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
function notify(): void {
  version++;
  setTimeout(() => listeners.forEach(l => { try { l(); } catch { /* tela fechada */ } }), 0);
}
let version = 0;
export function dataVersion(): number { return version; }
/** Avisa as telas (ex.: depois de receber dados do servidor). */
export function notifyChanged(): void { notify(); }

// --------------------------------------------------------------- coleções
export function getCollection<K extends CollectionName>(name: K): GestaoData[K] {
  const company = ctx.companyId();
  return (load()[name] as BaseRecord[]).filter(r => !r.companyId || r.companyId === company) as GestaoData[K];
}

/** Registros ativos (sem exclusão lógica). */
export function active<K extends CollectionName>(name: K): GestaoData[K] {
  return (getCollection(name) as BaseRecord[]).filter(r => !r.deletedAt) as GestaoData[K];
}

type Item<K extends CollectionName> = GestaoData[K][number];

export function upsertRecord<K extends CollectionName>(name: K, recIn: Partial<Item<K>>): Item<K> {
  const rec = recIn as Partial<Item<K>> & Record<string, unknown>;
  const data = load();
  const list = data[name] as BaseRecord[];
  const now = new Date().toISOString();
  const id = (rec.id as string) || newId();
  const idx = list.findIndex(r => r.id === id);
  const prev = idx >= 0 ? list[idx] : undefined;
  const saved = {
    ...prev,
    ...rec,
    id,
    companyId: prev?.companyId || (rec.companyId as string) || ctx.companyId(),
    createdAt: prev?.createdAt || now,
    createdBy: prev?.createdBy || ctx.userName() || undefined,
    updatedAt: now
  } as BaseRecord;
  if (idx >= 0) list[idx] = saved; else list.push(saved);
  changed(name, id, saved.companyId);
  persist();
  notify();
  return saved as Item<K>;
}

/** Grava várias alterações de uma vez (uma única gravação no armazenamento). */
export function batch(fn: () => void): void {
  const prevPersist = persistEnabled;
  persistEnabled = false;
  try { fn(); } finally { persistEnabled = prevPersist; }
  persist();
  notify();
}

export function removeRecord(name: CollectionName, id: string): void {
  const list = load()[name] as BaseRecord[];
  const r = list.find(x => x.id === id);
  if (!r) return;
  const now = new Date().toISOString();
  r.deletedAt = now;
  r.updatedAt = now;
  changed(name, id, r.companyId);
  persist();
  notify();
}

// ------------------------------------------------- uso da sincronização
/** Registro como está neste aparelho (para enviar). */
export function getRecord(name: CollectionName | 'settings', id: string): BaseRecord | GestaoSettings | undefined {
  if (name === 'settings') return readKey<Record<string, GestaoSettings>>(GESTAO_KEYS.SETTINGS, {})[id];
  return (load()[name] as BaseRecord[]).find(r => r.id === id);
}

export interface RemoteRow { id: string; collection: string; company_id: string | null; payload: unknown; deleted_at: string | null; updated_at: string }

/**
 * Aplica registros vindos do servidor. `skip` = registros com edição pendente
 * neste aparelho (não são sobrescritos; a versão local é enviada depois).
 */
export function applyRemote(rows: RemoteRow[], skip: (collection: string, id: string) => boolean): number {
  const data = load();
  let n = 0;
  let settingsAll: Record<string, GestaoSettings> | null = null;
  for (const row of rows) {
    if (skip(row.collection, row.id)) continue;
    const payload = (row.payload && typeof row.payload === 'object' ? row.payload : {}) as Record<string, unknown>;
    if (row.collection === 'settings') {
      if (row.deleted_at) continue;
      settingsAll = settingsAll || { ...readKey<Record<string, GestaoSettings>>(GESTAO_KEYS.SETTINGS, {}) };
      settingsAll[row.id] = payload as unknown as GestaoSettings;
      n++;
      continue;
    }
    if (!COLLECTIONS.includes(row.collection as CollectionName)) continue;
    const list = data[row.collection as CollectionName] as BaseRecord[];
    const rec = { ...payload, id: row.id, companyId: (payload.companyId as string) || row.company_id || '' } as BaseRecord;
    if (row.deleted_at && !rec.deletedAt) rec.deletedAt = row.deleted_at;
    const idx = list.findIndex(r => r.id === row.id);
    if (idx >= 0) list[idx] = rec; else list.push(rec);
    n++;
  }
  if (settingsAll) writeKey(GESTAO_KEYS.SETTINGS, settingsAll);
  if (n) {
    writeKey(GESTAO_KEYS.DATA, data);
    notify();
  }
  return n;
}

/** Todos os registros da empresa atual (para o primeiro envio deste aparelho). */
export function allRefsOfCompany(): ChangeRef[] {
  const company = ctx.companyId();
  const data = load();
  const refs: ChangeRef[] = [];
  COLLECTIONS.forEach(c => (data[c] as BaseRecord[]).forEach(r => {
    if ((r.companyId || company) === company) refs.push({ collection: c, id: r.id, companyId: company });
  }));
  if (readKey<Record<string, GestaoSettings>>(GESTAO_KEYS.SETTINGS, {})[company]) refs.push({ collection: 'settings', id: company, companyId: company });
  return refs;
}

// ------------------------------------------------------------ configurações
export function defaultSettings(companyId: string): GestaoSettings {
  return {
    companyId,
    empresa: { nome: '', razaoSocial: '', documento: '', endereco: '', cidade: '', telefone: '', email: '' },
    defaultParams: { impostosPct: 6, despesasIndiretasPct: 10, comissaoPct: 0, lucroPct: 20 },
    quoteValidadeDias: 15,
    quoteCondicoes: '50% na aprovação e 50% na conclusão do serviço.',
    quoteObservacoes: 'Valores válidos para execução em horário comercial. Materiais não listados serão orçados à parte.',
    counters: { orcamento: 0, venda: 0, fechamento: 0, servico: 0, precificacao: 0, oportunidade: 0 },
    sheetRef: { ...DEFAULT_SHEET_REF },
    sheetPct: { ...DEFAULT_SHEET_PCT },
    updatedAt: new Date().toISOString()
  };
}

export function getSettings(): GestaoSettings {
  const company = ctx.companyId();
  try {
    const all = readKey<Record<string, GestaoSettings>>(GESTAO_KEYS.SETTINGS, {});
    const def = defaultSettings(company);
    const s = all[company];
    return s ? { ...def, ...s, empresa: { ...def.empresa, ...s.empresa }, defaultParams: { ...def.defaultParams, ...s.defaultParams }, counters: { ...def.counters, ...s.counters }, sheetRef: { ...def.sheetRef, ...s.sheetRef }, sheetPct: { ...def.sheetPct, ...s.sheetPct } } : def;
  } catch {
    return defaultSettings(company);
  }
}

export function saveSettings(patch: Partial<GestaoSettings>): GestaoSettings {
  const company = ctx.companyId();
  const all = { ...readKey<Record<string, GestaoSettings>>(GESTAO_KEYS.SETTINGS, {}) };
  const next = { ...getSettings(), ...patch, companyId: company, updatedAt: new Date().toISOString() };
  all[company] = next;
  writeKey(GESTAO_KEYS.SETTINGS, all);
  changed('settings', company, company);
  if (persistEnabled) flushChanges();
  notify();
  return next;
}

// ------------------------------------------------------------------ backup
/** Backup só da empresa atual. */
export function exportAll(): { modulo: 'gestao'; versao: number; exportadoEm: string; data: GestaoData; settings: GestaoSettings } {
  const data = {} as GestaoData;
  COLLECTIONS.forEach(c => { (data as unknown as Record<string, unknown>)[c] = getCollection(c); });
  return { modulo: 'gestao', versao: 1, exportadoEm: new Date().toISOString(), data, settings: getSettings() };
}

/**
 * Restaura um backup na empresa atual: os registros do arquivo substituem os de
 * mesmo id (e vão para o servidor). Os clientes do arquivo não entram aqui: o
 * repositório os grava no cadastro de clientes da plataforma.
 */
export function importAll(payload: unknown): void {
  const p = payload as { modulo?: string; data?: Partial<GestaoData>; settings?: GestaoSettings };
  if (!p || p.modulo !== 'gestao' || !p.data) throw new Error('Arquivo não é um backup do módulo Gestão.');
  const company = ctx.companyId();
  const data = load();
  persistEnabled = false;
  try {
    COLLECTIONS.filter(c => c !== 'clients').forEach(c => {
      const incoming = (p.data![c] || []) as BaseRecord[];
      const list = data[c] as BaseRecord[];
      incoming.forEach(r => {
        const rec = { ...r, companyId: company };
        const idx = list.findIndex(x => x.id === r.id);
        if (idx >= 0) list[idx] = rec; else list.push(rec);
        changed(c, r.id, company);
      });
    });
    if (p.settings) saveSettings({ ...p.settings, companyId: company });
  } finally {
    persistEnabled = true;
  }
  persist();
  notify();
}

/** Apaga (exclusão lógica, propagada aos outros aparelhos) todos os dados da empresa atual. */
export function clearAll(): void {
  const company = ctx.companyId();
  const data = load();
  const now = new Date().toISOString();
  COLLECTIONS.forEach(c => (data[c] as BaseRecord[]).forEach(r => {
    if ((r.companyId || company) === company && !r.deletedAt) {
      r.deletedAt = now;
      r.updatedAt = now;
      changed(c, r.id, company);
    }
  }));
  persist();
  saveSettings(defaultSettings(company));
}

/** Usado nos testes. */
export function __resetCache(): void { cache = null; }
