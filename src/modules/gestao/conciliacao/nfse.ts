/**
 * Leitura de NFS-e em PDF. Recebe o texto em linhas, com as colunas separadas
 * por " | " (ver pdfText.ts). Modelos testados com as notas da JVM:
 *  - DANFSe v2.0 do Emissor Nacional (modelo atual): rótulos em uma linha e
 *    valores na linha de baixo, na mesma coluna;
 *  - ISS.NET/DF padrão nacional ("IDENTIFICAÇÃO DO TOMADOR", com IBS/CBS);
 *  - ISS.NET/DF antigo ("Dados do Tomador de Serviços").
 * O que não for encontrado volta em `avisos` para o usuário completar na tela.
 */

export interface NfseData {
  numero: string; // número da NFS-e
  numeroDps: string; // número da DPS (DANFSe), quando houver
  dataEmissao: string; // yyyy-mm-dd
  prestadorDoc: string;
  tomadorDoc: string; // só dígitos
  tomadorNome: string;
  descricao: string;
  valorServico: number;
  valorLiquido: number;
  retencoes: number;
  cancelada: boolean;
  avisos: string[];
}

const DOC_RE = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
const MONEY_RE = /R\$\s*(-?[\d.]+,\d{2})/g;

export const digits = (s: string) => (s || '').replace(/\D/g, '');
export const brMoney = (s: string) => Number(s.replace(/\./g, '').replace(',', '.')) || 0;
const isoFromBr = (d: string) => { const [dd, mm, yy] = d.split('/'); return `${yy}-${mm}-${dd}`; };
const amounts = (s: string) => [...s.matchAll(MONEY_RE)].map(m => brMoney(m[1]));
const firstDate = (s: string) => s.match(/\b(\d{2}\/\d{2}\/\d{4})\b/)?.[1];
const r2 = (n: number) => Math.round(n * 100) / 100;
const cellsOf = (line: string) => line.split(' | ').map(c => c.trim());

export function parseNfse(lines: string[], fileName = ''): NfseData {
  const text = lines.join('\n');
  const avisos: string[] = [];
  if (!text.trim()) avisos.push('PDF sem texto (imagem digitalizada): preencha os dados à mão');

  /** Valor da coluna abaixo do rótulo (tabela de rótulos/valores do DANFSe). */
  const below = (re: RegExp, from = 0): string | undefined => {
    for (let i = from; i < lines.length - 1; i++) {
      const idx = cellsOf(lines[i]).findIndex(c => re.test(c));
      if (idx >= 0) return cellsOf(lines[i + 1])[idx];
    }
    return undefined;
  };
  const lineIdx = (re: RegExp, from = 0) => { for (let i = from; i < lines.length; i++) if (re.test(lines[i])) return i; return -1; };

  // ------------------------------------------------------------- número
  let numero = below(/^N[ÚU]MERO DA NFS-?E$/i)?.match(/^\d{1,12}$/)?.[0] || '';
  const numeroDps = below(/^N[ÚU]MERO DA DPS$/i)?.match(/^\d{1,15}$/)?.[0] || '';
  if (!numero) {
    const i = lineIdx(/N[úu]mero da Nota Fiscal/i);
    if (i >= 0) {
      const same = lines[i].match(/N[úu]mero da Nota Fiscal\s*:?\s*\|?\s*(\d{1,9})\b/i);
      numero = same?.[1] || lines.slice(i + 1, i + 4).map(l => l.trim()).find(l => /^\d{1,9}$/.test(l)) || '';
    }
  }
  // último recurso: número no nome do arquivo ("NFSE_355_OS...pdf", "NF 418-SAO PAULO.pdf")
  if (!numero) numero = fileName.match(/\bNFS?-?E?[\s_-]*(\d{2,9})/i)?.[1] || '';
  if (!numero) avisos.push('número');

  // --------------------------------------------------------------- data
  let dataEmissao = '';
  const dCell = below(/DATA E HORA DA EMISS[ÃA]O DA NFS/i);
  if (dCell && firstDate(dCell)) dataEmissao = isoFromBr(firstDate(dCell)!);
  if (!dataEmissao) {
    const i = lineIdx(/Data (de )?(Gera[çc][ãa]o|Emiss[ãa]o)/i);
    const d = i >= 0 ? firstDate(lines.slice(i, i + 3).join(' ')) : undefined;
    if (d) dataEmissao = isoFromBr(d);
  }
  if (!dataEmissao) { const d = firstDate(text); if (d) dataEmissao = isoFromBr(d); else avisos.push('data'); }

  // ----------------------------------------------------- prestador/tomador
  const docs = [...text.matchAll(DOC_RE)].map(m => digits(m[0]));
  const prestadorDoc = docs[0] || '';
  const iTom = lineIdx(/TOMADOR/i, 0) >= 0 ? lines.findIndex(l => /TOMADOR/i.test(l) && !/Respons[áa]vel/i.test(l)) : -1;
  const tomText = iTom >= 0 ? lines.slice(iTom).join('\n') : text;
  const tomadorDoc = [...tomText.matchAll(DOC_RE)].map(m => digits(m[0])).find(d => d !== prestadorDoc) || docs.find(d => d !== prestadorDoc) || '';
  if (!tomadorDoc) avisos.push('CNPJ/CPF do tomador');

  let tomadorNome = (iTom >= 0 ? below(/^Nome \/ Nome Empresarial$/i, iTom) : undefined) || '';
  if (!tomadorNome) {
    const from = iTom >= 0 ? lines.slice(iTom) : lines;
    const rs = from.map(l => l.match(/Raz[ãa]o Social\s*:?\s*\|?\s*(.+)$/i)?.[1]).find(v => v && v.replace(/[|\s]/g, ''));
    tomadorNome = (rs || '').split(' | ')[0].trim();
  }
  tomadorNome = tomadorNome.replace(/^[:|\s]+/, '').trim();
  if (!/[A-Za-zÀ-ú]{2}/.test(tomadorNome) || /^(Endere|-$)/i.test(tomadorNome)) { tomadorNome = ''; avisos.push('nome do tomador'); }

  // ---------------------------------------------------------- descrição
  let descricao = '';
  const iDesc = lineIdx(/Descri[çc][ãa]o (do|dos) Servi[çc]os?/i);
  if (iDesc >= 0) {
    const inline = lines[iDesc].replace(/^.*Descri[çc][ãa]o (do|dos) Servi[çc]os?\s*:?\s*\|?\s*/i, '').trim();
    descricao = inline || (lines[iDesc + 1] || '').split(' | ')[0].trim();
    if (/^(TRIBUTA|Detalhamento)/i.test(descricao)) descricao = '';
  }

  // ------------------------------------------------------------- valores
  let valorServico = amounts(below(/^VALOR TOTAL DA NFS-?E$/i) || '')[0] || 0;
  if (!valorServico) {
    const c = below(/^Vl\.? Total dos Servi[çc]os$/i);
    valorServico = amounts(c || '')[0] || 0;
  }
  if (!valorServico) {
    const i = lineIdx(/(Vl\.?|Valor)\s*(do|Total dos|dos)\s*Servi[çc]os?/i);
    if (i >= 0) {
      const after = lines[i].replace(/^.*?(Vl\.?|Valor)\s*(do|Total dos|dos)\s*Servi[çc]os?/i, '');
      valorServico = amounts(after)[0] ?? amounts(lines[i + 1] || '')[0] ?? 0;
    }
  }

  let valorLiquido = amounts(below(/^VALOR L[ÍI]QUIDO DA NFS-?E$/i) || '')[0]
    || amounts(below(/^Valor Total L[íi]quido$/i) || '')[0]
    || amounts(below(/^Vl\.? L[íi]quido da Nota Fiscal$/i) || '')[0] || 0;
  if (!valorLiquido) {
    const i = lineIdx(/L[íi]quido/i);
    if (i >= 0) {
      const row = amounts(lines[i + 1] || '');
      const ok = row.filter(v => v > 0 && (!valorServico || v <= valorServico + 0.005));
      if (ok.length) valorLiquido = Math.max(...ok);
    }
  }
  if (!valorServico && valorLiquido) valorServico = valorLiquido;
  if (!valorLiquido) valorLiquido = valorServico;
  if (!valorServico) avisos.push('valor');

  const situacao = below(/^SITUA[ÇC][ÃA]O DA NFS-?E$/i) || '';
  const cancelada = /cancelad/i.test(situacao) || /\bNFS-?e CANCELADA\b/i.test(text) || /cancelad/i.test(fileName);

  return { numero, numeroDps, dataEmissao, prestadorDoc, tomadorDoc, tomadorNome, descricao, valorServico, valorLiquido, retencoes: r2(valorServico - valorLiquido), cancelada, avisos };
}
