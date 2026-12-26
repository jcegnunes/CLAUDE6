/**
 * Mesclagem de edições simultâneas (dois aparelhos alterando o mesmo registro).
 *
 * base   = o registro como estava neste aparelho antes da edição local
 * local  = a versão editada aqui
 * remote = a versão que outro aparelho gravou no servidor nesse meio tempo
 *
 * Campo por campo: o que só um lado mudou fica com a mudança; o que os dois
 * mudaram fica com a versão local (e entra na lista de conflitos). Objetos
 * simples (não listas) são mesclados campo a campo também.
 */

type Obj = Record<string, unknown>;

const isPlain = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a === null || b === null) return (a ?? null) === (b ?? null);
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
}

/** Campos que a mesclagem ignora (o carimbo da gravação é refeito no envio). */
const IGNORED = new Set(['updatedAt']);

export interface MergeResult<T> { merged: T; conflicts: string[] }

export function merge3<T extends Obj>(base: Obj, local: T, remote: Obj, path = ''): MergeResult<T> {
  const out: Obj = {};
  const conflicts: string[] = [];
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
  keys.forEach(k => {
    const b = base[k], l = (local as Obj)[k], r = remote[k];
    const name = path ? `${path}.${k}` : k;
    if (IGNORED.has(k)) { out[k] = l; return; }
    const localChanged = !sameValue(b, l);
    const remoteChanged = !sameValue(b, r);
    if (!remoteChanged) { out[k] = l; return; }
    if (!localChanged) { out[k] = r; return; }
    if (sameValue(l, r)) { out[k] = l; return; }
    if (isPlain(b) && isPlain(l) && isPlain(r)) {
      const sub = merge3(b, l, r, name);
      out[k] = sub.merged;
      conflicts.push(...sub.conflicts);
      return;
    }
    out[k] = l;
    conflicts.push(name);
  });
  Object.keys(out).forEach(k => { if (out[k] === undefined) delete out[k]; });
  return { merged: out as T, conflicts };
}

/** Contadores de numeração: vale o maior dos dois lados (nunca volta a um número já usado). */
export function mergeCounters(a: Record<string, number | undefined> = {}, b: Record<string, number | undefined> = {}): Record<string, number> {
  const out: Record<string, number> = {};
  new Set([...Object.keys(a), ...Object.keys(b)]).forEach(k => { out[k] = Math.max(a[k] || 0, b[k] || 0); });
  return out;
}
