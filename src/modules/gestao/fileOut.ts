/**
 * Entrega de arquivos (PDF, XML, CSV, backup, anexos).
 * No navegador: abre numa aba (PDF/imagem) ou baixa pelo link.
 * No APP (Android, WebView): links blob: e window.open não funcionam; o arquivo vai pela
 * ponte nativa (AndroidBridge.saveBase64File), que grava em Download e abre no leitor do celular.
 */

type Bridge = { saveBase64File?: (base64: string, mime: string, fileName: string, open: boolean) => boolean };
const bridge = (): Bridge | undefined =>
  typeof window === 'undefined' ? undefined : (window as unknown as { AndroidBridge?: Bridge }).AndroidBridge;

/** Está dentro do APP com a ponte de arquivos. */
export const hasNativeFiles = () => typeof bridge()?.saveBase64File === 'function';

const toBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(r.error || new Error('Não foi possível ler o arquivo.'));
  r.readAsDataURL(blob);
});

/** APP: grava o arquivo no celular (e abre). Devolve false fora do APP. */
async function saveNative(blob: Blob, fileName: string): Promise<boolean> {
  const b = bridge();
  if (!b?.saveBase64File) return false;
  const ok = b.saveBase64File(await toBase64(blob), blob.type || 'application/octet-stream', fileName, true);
  if (!ok) throw new Error('Não foi possível salvar o arquivo no celular.');
  return true;
}

/** Baixa o arquivo (no APP, salva em Download e abre). */
export async function downloadBlob(blob: Blob, fileName: string): Promise<void> {
  if (await saveNative(blob, fileName)) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Abre PDF/imagem numa aba nova; outros tipos (ou aba bloqueada) baixam. No APP, salva e abre. */
export async function openBlob(blob: Blob, fileName: string): Promise<void> {
  if (await saveNative(blob, fileName)) return;
  const url = URL.createObjectURL(blob);
  const win = /^(application\/pdf|image\/)/.test(blob.type) ? window.open(url, '_blank') : null;
  if (!win) {
    const a = document.createElement('a');
    a.href = url; a.download = fileName; a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
