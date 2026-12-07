/**
 * Extrai o texto de um PDF em linhas (ordem de leitura), com as colunas
 * separadas por " | ". O pdf.js só é carregado quando o usuário importa notas.
 */
export async function pdfToLines(data: ArrayBuffer): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data), useSystemFonts: true, verbosity: 0 }).promise;
  const out: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const rows = new Map<number, Array<{ x: number; w: number; s: string }>>();
    for (const it of tc.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const y = Math.round(it.transform[5]);
      const k = [...rows.keys()].find(r => Math.abs(r - y) <= 2) ?? y;
      if (!rows.has(k)) rows.set(k, []);
      rows.get(k)!.push({ x: it.transform[4], w: it.width, s: it.str });
    }
    out.push(...[...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, its]) =>
      its.sort((a, b) => a.x - b.x).reduce((acc, i, n, arr) => acc + (n ? (i.x - (arr[n - 1].x + arr[n - 1].w) > 6 ? ' | ' : ' ') : '') + i.s, '')));
  }
  await doc.destroy();
  return out;
}
