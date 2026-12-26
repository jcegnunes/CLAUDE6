/** Lê o arquivo da nota (XML, PDF ou foto) e devolve a nota para conferência. */
import { SupabaseService } from '../../services/supabaseService';
import { pdfToLines } from './conciliacao/pdfText';
import { normalizeNota, parseDanfeLines, parseNfeXml, type NotaLida } from './nfeImport';

export const NOTA_FUNCTION = 'ler-nota-fiscal';
export const NOTA_ACCEPT = '.xml,.pdf,image/*';

const isXml = (f: File) => /\.xml$/i.test(f.name) || /xml/.test(f.type);
const isPdf = (f: File) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';

/** Foto reduzida para até 2000 px (JPEG): legível para a IA e leve para enviar. */
async function photoToJpeg(file: File, max = 2000): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('Não consegui abrir a imagem.')); i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  } finally { URL.revokeObjectURL(url); }
}

const toBase64 = async (buf: ArrayBuffer) => {
  let s = ''; const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Leitura por IA (função do servidor). Erro com code 'indisponivel' quando a função não existe/está sem chave. */
export async function readNotaWithAI(data: string, mediaType: string, fileName: string): Promise<NotaLida> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw Object.assign(new Error('A leitura por IA precisa de internet.'), { code: 'indisponivel' });
  if (!SupabaseService.getConfig().enabled) throw Object.assign(new Error('Servidor não configurado.'), { code: 'indisponivel' });
  const { data: res, error } = await SupabaseService.getClient().functions.invoke(NOTA_FUNCTION, { body: { data, mediaType, fileName } });
  if (error) {
    const msg = String((error as { message?: string }).message || error);
    if (/not found|404|Failed to send|FunctionsFetchError|FunctionsRelayError/i.test(msg)) throw Object.assign(new Error(`O servidor ainda não tem a função "${NOTA_FUNCTION}".`), { code: 'indisponivel' });
    throw new Error(msg);
  }
  const d = (typeof res === 'string' ? JSON.parse(res) : res) as { nota?: unknown; error?: string };
  if (d?.error) throw Object.assign(new Error(d.error), { code: /ANTHROPIC_API_KEY/.test(d.error) ? 'indisponivel' : undefined });
  return normalizeNota(d?.nota);
}

/** OCR no aparelho (sem IA): pega cabeçalho e totais; itens de foto costumam sair incompletos. */
async function ocrPhoto(file: File): Promise<NotaLida> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('por');
  try {
    const { data } = await worker.recognize(file);
    const nota = parseDanfeLines(data.text.split(/\r?\n/).map(l => l.replace(/\s{3,}/g, ' | ').trim()).filter(Boolean), 'ocr');
    nota.avisos.unshift('Lido por OCR no aparelho (sem IA): confira todos os campos e itens.');
    return nota;
  } finally { await worker.terminate(); }
}

export interface ReadOptions { onStatus?: (s: string) => void }

export async function readNotaFile(file: File, o: ReadOptions = {}): Promise<NotaLida> {
  const st = o.onStatus || (() => {});
  if (isXml(file)) { st('Lendo o XML...'); return parseNfeXml(await file.text()); }
  if (isPdf(file)) {
    st('Lendo o PDF...');
    const buf = await file.arrayBuffer();
    const lines = await pdfToLines(buf.slice(0));
    const local = lines.join(' ').length > 200 ? parseDanfeLines(lines) : undefined;
    // a compra é lançada pelo valor total: basta o PDF ter o total da nota
    if (local && local.valorTotal > 0) return local;
    st('PDF sem texto legível: lendo com IA...');
    try { return await readNotaWithAI(await toBase64(buf), 'application/pdf', file.name); } catch (e) {
      if (local) { local.avisos.unshift(`Leitura por IA indisponível (${(e as Error).message}): informe o valor total.`); return local; }
      throw e;
    }
  }
  if (/^image\//.test(file.type) || /\.(jpe?g|png|webp|heic)$/i.test(file.name)) {
    st('Lendo a foto com IA...');
    try { return await readNotaWithAI(await photoToJpeg(file), 'image/jpeg', file.name); } catch (e) {
      if ((e as { code?: string }).code !== 'indisponivel') throw e;
      st('IA indisponível: lendo a foto no aparelho (OCR)...');
      const n = await ocrPhoto(file);
      n.avisos.unshift((e as Error).message);
      return n;
    }
  }
  throw new Error('Envie o XML, o PDF ou uma foto da nota.');
}
