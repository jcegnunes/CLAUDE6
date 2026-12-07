/**
 * Arquivos anexados (pedido de compra do cliente etc.). Ficam no IndexedDB do
 * navegador, fora do localStorage (que tem só ~5 MB). O registro (orçamento)
 * guarda só os dados do arquivo (nome, tipo, tamanho, id).
 * Na integração com a plataforma, vão para o Supabase Storage.
 */
import type { Attachment } from './types';
import { newId } from './rules';

const DB = 'jvm_gestao_files';
const STORE = 'files';
export const MAX_ATTACHMENT_MB = 15;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('Este navegador não permite guardar arquivos.')); return; }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Não foi possível abrir o armazenamento de arquivos.'));
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { resolve(req.result); db.close(); };
    t.onerror = () => { reject(t.error || new Error('Falha ao gravar o arquivo.')); db.close(); };
    t.onabort = () => { reject(t.error || new Error('Sem espaço para guardar o arquivo.')); db.close(); };
  });
}

/** Guarda o arquivo e devolve os dados para pôr no registro. */
export async function saveAttachment(file: File): Promise<Attachment> {
  if (file.size > MAX_ATTACHMENT_MB * 1024 * 1024) throw new Error(`O arquivo tem ${(file.size / 1048576).toFixed(1)} MB; o limite é ${MAX_ATTACHMENT_MB} MB.`);
  const id = newId();
  await tx('readwrite', s => s.put(file, id));
  return { id, nome: file.name, tipo: file.type || 'application/octet-stream', tamanho: file.size, enviadoEm: new Date().toISOString() };
}

export async function getAttachment(id: string): Promise<Blob | undefined> {
  return tx<Blob | undefined>('readonly', s => s.get(id) as IDBRequest<Blob | undefined>);
}

export async function deleteAttachment(id: string): Promise<void> {
  await tx('readwrite', s => s.delete(id));
}

/** Abre o anexo numa aba nova (PDF/imagem) ou baixa (outros tipos). */
export async function openAttachment(a: Attachment): Promise<void> {
  const blob = await getAttachment(a.id);
  if (!blob) throw new Error('Arquivo não encontrado neste navegador (foi anexado em outro computador ou os dados do site foram limpos).');
  const url = URL.createObjectURL(new Blob([blob], { type: a.tipo }));
  const viewable = /^(application\/pdf|image\/)/.test(a.tipo);
  const win = viewable ? window.open(url, '_blank') : null;
  if (!win) {
    const link = document.createElement('a');
    link.href = url; link.download = a.nome; link.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export const sizeLabel = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// ------------------------------------------------------- backup (base64)
const toBase64 = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(b); });

export async function exportAttachments(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const id of ids) { const b = await getAttachment(id); if (b) out[id] = await toBase64(b); }
  return out;
}

export async function importAttachments(files: Record<string, string>, tipos: Record<string, string>): Promise<number> {
  let n = 0;
  for (const [id, b64] of Object.entries(files)) {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await tx('readwrite', s => s.put(new Blob([bytes], { type: tipos[id] || 'application/octet-stream' }), id));
    n++;
  }
  return n;
}
