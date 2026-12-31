/**
 * Sincronização do módulo Gestão com o Supabase (tabela gestao_records: um
 * registro por linha, com a coleção e o registro completo em payload).
 *
 * - Envio: fila local (cada gravação do store.ts entra na fila, com a versão-base,
 *   isto é, como o registro estava antes da edição). Se outro aparelho mudou o
 *   registro no servidor depois dessa base, as duas edições são mescladas campo a
 *   campo (merge.ts); campo mudado dos dois lados fica com a edição deste aparelho
 *   e o conflito vai para o histórico de alterações.
 * - Recebimento: incremental pelo updated_at do servidor; não sobrescreve
 *   registros com edição pendente neste aparelho.
 * - Primeira vez neste aparelho/empresa: envia tudo o que já existe aqui
 *   (ex.: backup da fase local restaurado antes da tabela existir).
 * Anexos (pedido de compra) continuam só neste navegador (IndexedDB).
 */
import { SupabaseService } from '../../services/supabaseService';
import { getDeviceId } from '../../services/syncEngine';
import { isManaged, storeGet, storeSet } from '../../services/localStore';
import { GESTAO_KEYS } from './storageKeys';
import { allRefsOfCompany, applyRemote, auditConflict, currentCompany, getRecord, replaceLocal, setLocalChangeHandler, type ChangeRef, type RemoteRow } from './store';
import { merge3, mergeCounters } from './merge';
import type { CollectionName } from './types';

const TABLE = 'gestao_records';
const PAGE = 500;
const CHUNK = 200;

/** base: registro antes da 1ª edição pendente (null = novo; ausente = desconhecida, vale o último a gravar) */
interface QueueItem { collection: string; id: string; companyId: string; queuedAt: string; attempts: number; lastError?: string; base?: Record<string, unknown> | null }

export interface GestaoSyncStatus { running: boolean; pending: number; lastSyncAt?: string; lastError?: string }

// --------------------------------------------------------------- fila local
function readQueue(): QueueItem[] {
  if (isManaged(GESTAO_KEYS.QUEUE)) return storeGet<QueueItem[]>(GESTAO_KEYS.QUEUE) || [];
  try { return JSON.parse(localStorage.getItem(GESTAO_KEYS.QUEUE) || '[]'); } catch { return []; }
}
function writeQueue(q: QueueItem[]): void {
  if (isManaged(GESTAO_KEYS.QUEUE)) { storeSet(GESTAO_KEYS.QUEUE, q); return; }
  try { localStorage.setItem(GESTAO_KEYS.QUEUE, JSON.stringify(q)); } catch { /* fila só nesta sessão */ }
}
const keyOf = (collection: string, id: string) => `${collection}:${id}`;

export function enqueue(refs: ChangeRef[]): void {
  if (!refs.length) return;
  const now = new Date().toISOString();
  const byKey = new Map(readQueue().map(i => [keyOf(i.collection, i.id), i]));
  refs.forEach(r => {
    const k = keyOf(r.collection, r.id);
    const prev = byKey.get(k);
    // a base é a do começo das edições pendentes (a 1ª), não a da última gravação
    const base = prev ? prev.base : r.base;
    byKey.set(k, { collection: r.collection, id: r.id, companyId: r.companyId, queuedAt: now, attempts: 0, ...(base !== undefined ? { base } : {}) });
  });
  writeQueue([...byKey.values()]);
  setStatus({ pending: pendingCount() });
}

function pendingCount(): number {
  const company = currentCompany();
  return readQueue().filter(i => i.companyId === company).length;
}

// ------------------------------------------------------------- cursores
interface Cursors { [company: string]: { at: string; seeded?: boolean } }
function cursors(): Cursors { try { return JSON.parse(localStorage.getItem(GESTAO_KEYS.CURSORS) || '{}'); } catch { return {}; } }
function setCursor(company: string, patch: Partial<Cursors[string]>): void {
  const all = cursors();
  all[company] = { at: '1970-01-01T00:00:00Z', ...all[company], ...patch };
  try { localStorage.setItem(GESTAO_KEYS.CURSORS, JSON.stringify(all)); } catch { /* ignora */ }
}

// --------------------------------------------------------------- estado
let status: GestaoSyncStatus = { running: false, pending: 0 };
const statusListeners = new Set<(s: GestaoSyncStatus) => void>();
export function getGestaoSyncStatus(): GestaoSyncStatus { return { ...status, pending: pendingCount() }; }
export function subscribeGestaoSync(l: (s: GestaoSyncStatus) => void): () => void {
  statusListeners.add(l);
  return () => { statusListeners.delete(l); };
}
function setStatus(patch: Partial<GestaoSyncStatus>): void {
  status = { ...status, ...patch };
  statusListeners.forEach(l => { try { l(getGestaoSyncStatus()); } catch { /* tela fechada */ } });
}

const missingTable = (msg?: string) => /gestao_records|does not exist|schema cache|relation/i.test(msg || '');
const friendly = (msg?: string) => (missingTable(msg) ? 'O banco ainda não tem o módulo Gestão: execute supabase/modules/gestao.sql no Supabase.' : msg);

async function canSync(): Promise<boolean> {
  if (!SupabaseService.getConfig().enabled) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (!currentCompany()) return false;
  return !!(await SupabaseService.getSession());
}

function toRow(item: QueueItem): Record<string, unknown> | null {
  const rec = getRecord(item.collection as never, item.id) as unknown as (Record<string, unknown> & { deletedAt?: string }) | undefined;
  if (!rec) return null;
  return {
    id: item.id,
    company_id: item.companyId,
    collection: item.collection,
    payload: rec,
    device_id: getDeviceId(),
    deleted_at: rec.deletedAt || null
  };
}

/**
 * Edições simultâneas: para os itens com base conhecida, confere a versão do
 * servidor; se outro aparelho gravou depois da base, mescla e grava aqui antes de enviar.
 * Devolve quantos registros foram mesclados.
 */
async function resolveConflicts(chunk: QueueItem[]): Promise<number> {
  const withBase = chunk.filter(c => c.base && typeof c.base === 'object');
  if (!withBase.length) return 0;
  const { data, error } = await SupabaseService.getClient().from(TABLE)
    .select('id, collection, payload')
    .in('id', withBase.map(c => c.id));
  if (error) throw new Error(error.message);
  const remote = new Map(((data || []) as Array<{ id: string; collection: string; payload: Record<string, unknown> | null }>)
    .map(r => [keyOf(r.collection, r.id), r.payload || {}]));
  let merged = 0;
  for (const item of withBase) {
    const server = remote.get(keyOf(item.collection, item.id));
    const base = item.base as Record<string, unknown>;
    if (!server || !server.updatedAt || server.updatedAt === base.updatedAt) continue;
    const local = getRecord(item.collection as CollectionName | 'settings', item.id) as unknown as Record<string, unknown> | undefined;
    if (!local) continue;
    const res = merge3(base, local, server);
    const out: Record<string, unknown> = { ...res.merged, updatedAt: new Date().toISOString() };
    let conflicts = res.conflicts;
    if (item.collection === 'settings') {
      // numeração: nunca volta para um número que o outro aparelho já usou
      out.counters = mergeCounters(server.counters as Record<string, number>, local.counters as Record<string, number>);
      conflicts = conflicts.filter(c => !c.startsWith('counters'));
    }
    replaceLocal(item.collection as CollectionName | 'settings', out);
    if (conflicts.length && item.collection !== 'settings') auditConflict(item.collection, out, conflicts);
    merged++;
  }
  return merged;
}

async function push(): Promise<string | undefined> {
  const client = SupabaseService.getClient();
  const company = currentCompany();
  const items = readQueue().filter(i => i.companyId === company);
  let lastError: string | undefined;
  for (let i = 0; i < items.length; i += CHUNK) {
    const chunk = items.slice(i, i + CHUNK);
    try { await resolveConflicts(chunk); } catch (e) {
      // sem conferir o servidor não envia (evita apagar a edição de outro aparelho)
      lastError = String((e as Error)?.message || e);
      if (missingTable(lastError)) throw new Error(lastError);
      continue;
    }
    const rows = chunk.map(toRow).filter((r): r is Record<string, unknown> => !!r);
    if (rows.length) {
      const { error } = await client.from(TABLE).upsert(rows, { onConflict: 'id' });
      if (error) {
        if (missingTable(error.message)) throw new Error(error.message);
        lastError = error.message;
        const failed = new Set(chunk.map(c => keyOf(c.collection, c.id)));
        writeQueue(readQueue().map(q => (failed.has(keyOf(q.collection, q.id)) ? { ...q, attempts: q.attempts + 1, lastError: error.message } : q)));
        continue;
      }
    }
    // só tira da fila o que não foi editado de novo durante o envio
    const sent = new Map(chunk.map(c => [keyOf(c.collection, c.id), c.queuedAt]));
    const sentPayload = new Map(rows.map(r => [keyOf(String(r.collection), String(r.id)), r.payload as Record<string, unknown>]));
    writeQueue(readQueue()
      .filter(q => sent.get(keyOf(q.collection, q.id)) !== q.queuedAt)
      // editado de novo durante o envio: a nova base é o que acabou de ir para o servidor
      .map(q => { const p = sentPayload.get(keyOf(q.collection, q.id)); return p ? { ...q, base: JSON.parse(JSON.stringify(p)) } : q; }));
  }
  return lastError;
}

async function pull(): Promise<void> {
  const client = SupabaseService.getClient();
  const company = currentCompany();
  let cursor = cursors()[company]?.at || '1970-01-01T00:00:00Z';
  for (;;) {
    const { data, error } = await client.from(TABLE)
      .select('id, collection, company_id, payload, deleted_at, updated_at')
      .eq('company_id', company)
      .gt('updated_at', cursor)
      .order('updated_at', { ascending: true })
      .limit(PAGE);
    if (error) throw new Error(error.message);
    const rows = (data || []) as RemoteRow[];
    const pending = new Set(readQueue().map(q => keyOf(q.collection, q.id)));
    applyRemote(rows, (collection, id) => pending.has(keyOf(collection, id)));
    if (rows.length) {
      cursor = rows[rows.length - 1].updated_at;
      setCursor(company, { at: cursor });
    }
    if (rows.length < PAGE) break;
  }
}

/** Aviso na tela quando chega a resposta de um cliente pelo link de aprovação. */
const notifyLinkResponse = (q: { numero: string }, r: { status: string; nome: string }) => {
  void import('./views/ui').then(u => u.notify(`${q.numero}: ${r.status === 'aprovado' ? 'aprovado e assinado' : 'recusado'} pelo cliente (${r.nome}) no link de aprovação.`));
};

let running: Promise<void> | null = null;

/** Envia o que está pendente e baixa as novidades. */
export function syncGestao(): Promise<void> {
  if (running) return running;
  running = (async () => {
    if (!(await canSync())) { setStatus({ pending: pendingCount() }); return; }
    const company = currentCompany();
    setStatus({ running: true });
    try {
      // primeira sincronização desta empresa neste aparelho: baixa antes e depois envia o que só existe aqui
      const first = !cursors()[company]?.seeded;
      await pull();
      if (first) {
        enqueue(allRefsOfCompany());
        setCursor(company, { seeded: true });
      }
      const pushError = await push();
      await pull();
      // respostas dos clientes nos links de aprovação (aprovado/recusado): aplica nos orçamentos
      await import('./quoteLink').then(m => m.applyLinkResponses(notifyLinkResponse)).catch(() => undefined);
      setStatus({ lastSyncAt: new Date().toISOString(), lastError: friendly(pushError) });
    } catch (err: unknown) {
      setStatus({ lastError: friendly(String((err as Error)?.message || err)) });
    } finally {
      setStatus({ running: false, pending: pendingCount() });
    }
  })().finally(() => { running = null; });
  return running;
}

let sendTimer: ReturnType<typeof setTimeout> | null = null;
let intervalTimer: ReturnType<typeof setInterval> | null = null;
let users = 0;
const onOnline = () => { void syncGestao(); };

// toda gravação entra na fila, mesmo com a tela fechada (ex.: recorrentes gerados ao abrir)
setLocalChangeHandler(refs => {
  enqueue(refs);
  if (users > 0) {
    if (sendTimer) clearTimeout(sendTimer);
    sendTimer = setTimeout(() => { void syncGestao(); }, 2000);
  }
});

/** Liga a sincronização automática enquanto uma tela do módulo está aberta. */
export function startGestaoSync(): () => void {
  users++;
  if (users === 1) {
    intervalTimer = setInterval(() => { void syncGestao(); }, 90_000);
    window.addEventListener('online', onOnline);
  }
  void syncGestao();
  return () => {
    users = Math.max(0, users - 1);
    if (users === 0) {
      if (intervalTimer) clearInterval(intervalTimer);
      window.removeEventListener('online', onOnline);
    }
  };
}
