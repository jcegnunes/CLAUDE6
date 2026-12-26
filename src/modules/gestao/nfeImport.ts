/**
 * Importação da nota fiscal de compra (NF-e) para uma Compra.
 * - XML da NF-e: leitura exata, no aparelho.
 * - PDF do DANFE com texto: leitura no aparelho (pdf.js) pelo layout padrão do DANFE.
 * - Foto ou PDF digitalizado: leitura por IA (função "ler-nota-fiscal"); sem ela, OCR no aparelho (parcial).
 * O resultado SEMPRE passa pela tela de conferência antes de virar compra.
 */
import { active, getCollection } from './repository';
import { round2 } from './rules';
import type { FinanceEntry, Product, Purchase, PurchaseItem, Supplier } from './types';

export interface NotaItem {
  codigo?: string;
  descricao: string;
  ncm?: string;
  unidade: string;
  quantidade: number;
  valorUnitario: number;
  valorTotal: number;
  desconto?: number;
}

export interface NotaLida {
  origem: 'xml' | 'pdf' | 'ia' | 'ocr';
  fornecedor: { nome: string; cnpj?: string };
  numero?: string;
  serie?: string;
  chave?: string;
  dataEmissao?: string;
  itens: NotaItem[];
  /** soma dos produtos */
  valorProdutos: number;
  frete: number;
  /** IPI, ICMS-ST, seguro e outras despesas: somados ao frete da compra (rateados no custo) */
  outrasDespesas: number;
  desconto: number;
  valorTotal: number;
  vencimentos: Array<{ data: string; valor: number }>;
  avisos: string[];
}

const digits = (s?: string) => (s || '').replace(/\D/g, '');
/** "1.234,5678" → 1234.5678 (também aceita "1234.56") */
export function brNumber(s: string | undefined | null): number {
  if (!s) return 0;
  const t = String(s).replace(/[^\d,.-]/g, '');
  if (!t) return 0;
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return Number.isFinite(n) ? n : 0;
}
const isoFromBr = (s: string) => { const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : undefined; };

/** Dados embutidos na chave de acesso (44 dígitos). */
export function parseChave(chave: string): { cnpj: string; serie: string; numero: string; modelo: string } | undefined {
  const c = digits(chave);
  if (c.length !== 44) return undefined;
  return { cnpj: c.slice(6, 20), modelo: c.slice(20, 22), serie: String(Number(c.slice(22, 25))), numero: String(Number(c.slice(25, 34))) };
}

/** Confere o dígito verificador (módulo 11) da chave de acesso. */
export function chaveValida(chave: string): boolean {
  const c = digits(chave);
  if (c.length !== 44) return false;
  let soma = 0, peso = 2;
  for (let i = 42; i >= 0; i--) { soma += Number(c[i]) * peso; peso = peso === 9 ? 2 : peso + 1; }
  const dv = soma % 11 < 2 ? 0 : 11 - (soma % 11);
  return dv === Number(c[43]);
}

function finish(n: NotaLida): NotaLida {
  n.valorProdutos = round2(n.valorProdutos || n.itens.reduce((s, i) => s + i.valorTotal, 0));
  if (!n.valorTotal) n.valorTotal = round2(n.valorProdutos + n.frete + n.outrasDespesas - n.desconto);
  const somaItens = round2(n.itens.reduce((s, i) => s + i.valorTotal, 0));
  if (!n.itens.length) n.avisos.push('Nenhum item foi lido: inclua os itens na compra.');
  else if (Math.abs(somaItens - n.valorProdutos) > 0.05) n.avisos.push(`A soma dos itens lidos (${somaItens.toFixed(2).replace('.', ',')}) não bate com o total dos produtos da nota (${n.valorProdutos.toFixed(2).replace('.', ',')}): confira se faltou item.`);
  const calc = round2(n.valorProdutos + n.frete + n.outrasDespesas - n.desconto);
  if (n.valorTotal && Math.abs(calc - n.valorTotal) > 0.05) n.avisos.push(`Total da nota ${n.valorTotal.toFixed(2).replace('.', ',')} difere de produtos + frete + despesas − desconto (${calc.toFixed(2).replace('.', ',')}).`);
  if (n.chave && !chaveValida(n.chave)) n.avisos.push('A chave de acesso lida tem dígito verificador inválido: confira.');
  return n;
}

// ------------------------------------------------------------------ XML

/** Lê o XML da NF-e (nfeProc ou NFe). */
const unescapeXml = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).replace(/&amp;/g, '&');
/** blocos <tag ...>...</tag> (aceita prefixo de namespace, ex.: nfe:det) */
const xmlBlocks = (src: string | undefined, tag: string): string[] =>
  src ? [...src.matchAll(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'g'))].map(m => m[1]) : [];
const first = (src: string | undefined, tag: string) => unescapeXml(xmlBlocks(src, tag)[0] || '').trim();

export function parseNfeXml(xml: string): NotaLida {
  const inf = xmlBlocks(xml, 'infNFe')[0];
  if (!inf) throw new Error('Este XML não é de uma NF-e (não tem infNFe).');
  const emit = xmlBlocks(inf, 'emit')[0];
  const ide = xmlBlocks(inf, 'ide')[0];
  const tot = xmlBlocks(inf, 'ICMSTot')[0];
  const num = (tag: string) => Number(first(tot, tag)) || 0;
  const itens: NotaItem[] = xmlBlocks(inf, 'det').map(det => {
    const p = xmlBlocks(det, 'prod')[0];
    return {
      codigo: first(p, 'cProd') || undefined, descricao: first(p, 'xProd'), ncm: first(p, 'NCM') || undefined,
      unidade: (first(p, 'uCom') || 'un').toLowerCase(), quantidade: Number(first(p, 'qCom')) || 0,
      valorUnitario: Number(first(p, 'vUnCom')) || 0, valorTotal: Number(first(p, 'vProd')) || 0, desconto: Number(first(p, 'vDesc')) || undefined
    };
  });
  const chave = digits(xml.match(/<(?:\w+:)?infNFe[^>]*\sId="([^"]+)"/)?.[1]) || digits(first(xml, 'chNFe'));
  const vencimentos = xmlBlocks(inf, 'dup').map(d => ({ data: first(d, 'dVenc'), valor: Number(first(d, 'vDup')) || 0 })).filter(d => d.data);
  return finish({
    origem: 'xml',
    fornecedor: { nome: first(emit, 'xNome') || first(emit, 'xFant'), cnpj: first(emit, 'CNPJ') || first(emit, 'CPF') || undefined },
    numero: first(ide, 'nNF') || undefined, serie: first(ide, 'serie') || undefined, chave: chave || undefined,
    dataEmissao: (first(ide, 'dhEmi') || first(ide, 'dEmi')).slice(0, 10) || undefined,
    itens, valorProdutos: num('vProd'), frete: num('vFrete'),
    outrasDespesas: round2(num('vIPI') + num('vST') + num('vSeg') + num('vOutro')), desconto: num('vDesc'), valorTotal: num('vNF'),
    vencimentos, avisos: []
  });
}

// ------------------------------------------------------------------ DANFE (texto)

const MONEY = /\d{1,3}(?:\.\d{3})*,\d{2,4}|\d+,\d{2,4}/;
const ITEM_RE = new RegExp(
  // ... NCM | CST/CSOSN | CFOP | UN | QTD | V.UNIT | V.TOTAL
  String.raw`^(.*?)\s*\|?\s*(\d{8})\s*\|?\s*(\d{3,4})\s*\|?\s*([1-7]\d{3})\s*\|?\s*([A-Za-zÇç]{1,6}\.?)\s*\|?\s*(\d[\d.]*,\d{1,4})\s*\|?\s*(\d[\d.]*,\d{2,10})\s*\|?\s*(\d[\d.]*,\d{2})`
);

/** Valor de um campo do quadro do DANFE: rótulo numa linha, valor na mesma coluna da linha de baixo. */
function boxValue(lines: string[], label: RegExp): number | undefined {
  for (let i = 0; i < lines.length; i++) {
    const cells = lines[i].split(' | ');
    const idx = cells.findIndex(c => label.test(c.toUpperCase()));
    if (idx < 0) continue;
    // valor na própria célula ("VALOR TOTAL DA NOTA 1.234,56")
    const own = cells[idx].match(new RegExp(`(${MONEY.source})\\s*$`));
    if (own) return brNumber(own[1]);
    for (let j = i + 1; j <= Math.min(i + 2, lines.length - 1); j++) {
      const vals = lines[j].split(' | ').filter(c => MONEY.test(c));
      if (!vals.length) continue;
      const labelsWithValue = cells.length;
      const pick = vals.length === labelsWithValue ? vals[idx] : vals.length > idx ? vals[Math.min(idx, vals.length - 1)] : vals[vals.length - 1];
      return brNumber(pick.match(MONEY)?.[0]);
    }
  }
  return undefined;
}

/** Lê o texto do DANFE (linhas com colunas separadas por " | ", como pdfToLines devolve). */
export function parseDanfeLines(lines: string[], origem: 'pdf' | 'ocr' = 'pdf'): NotaLida {
  const all = lines.join('\n');
  const avisos: string[] = [];
  const chaveM = all.replace(/[ .]/g, '').match(/(?<!\d)\d{44}(?!\d)/) || all.match(/(?:\d{4}\s){10}\d{4}/);
  const chave = chaveM ? digits(chaveM[0]) : undefined;
  const ch = chave ? parseChave(chave) : undefined;
  let nome = '';
  const receb = all.match(/RECEBEMOS DE\s+(.+?)\s+OS PRODUTOS/i);
  if (receb) nome = receb[1].replace(/\s*\|\s*/g, ' ').trim();
  if (!nome) {
    const i = lines.findIndex(l => /IDENTIFICA[ÇC][ÃA]O DO EMITENTE/i.test(l));
    if (i >= 0) nome = (lines[i].split(/IDENTIFICA[ÇC][ÃA]O DO EMITENTE/i)[1] || lines[i + 1] || '').split(' | ')[0].trim();
  }
  const cnpjs = [...all.matchAll(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/g)].map(m => digits(m[0]));
  const nfM = all.match(/N[º°o.]?\s*:?\s*(\d{1,3}(?:\.\d{3})+|\d{3,9})\s*\|?\s*S[ÉE]RIE\s*:?\s*(\d{1,3})/i);
  const emiIdx = lines.findIndex(l => /DATA D[AE] EMISS[ÃA]O/i.test(l));
  const dataEmissao = emiIdx >= 0 ? isoFromBr(lines.slice(emiIdx, emiIdx + 3).join(' ')) : isoFromBr(all);

  const itens: NotaItem[] = [];
  const start = lines.findIndex(l => /DADOS DO[S]? PRODUTO/i.test(l));
  const end = lines.findIndex((l, i) => i > start && /DADOS ADICIONAIS|C[ÁA]LCULO DO ISSQN/i.test(l));
  const body = lines.slice(start >= 0 ? start : 0, end > start ? end : lines.length);
  for (const l of body) {
    const m = l.match(ITEM_RE);
    if (m) {
      const head = m[1].split(' | ').map(s => s.trim()).filter(Boolean);
      const codigo = head.length > 1 ? head[0] : head[0]?.match(/^(\S+)\s/)?.[1];
      const descricao = head.length > 1 ? head.slice(1).join(' ') : (codigo ? head[0].slice(codigo.length).trim() : head[0] || '');
      itens.push({ codigo, descricao, ncm: m[2], unidade: m[5].toLowerCase().replace('.', ''), quantidade: brNumber(m[6]), valorUnitario: brNumber(m[7]), valorTotal: brNumber(m[8]) });
    } else if (itens.length && /^[A-Za-zÀ-ú0-9]/.test(l) && !MONEY.test(l) && l.length < 90 && !l.includes(' | ')) {
      itens[itens.length - 1].descricao += ` ${l.trim()}`; // descrição que quebrou de linha
    }
  }

  const vencimentos: NotaLida['vencimentos'] = [];
  const fi = lines.findIndex(l => /FATURA|DUPLICATA/i.test(l));
  if (fi >= 0) {
    const sec = lines.slice(fi, fi + 8).join(' | ');
    for (const m of sec.matchAll(/(\d{2}\/\d{2}\/\d{4})\s*\|?\s*(?:R\$\s*)?(\d[\d.]*,\d{2})/g)) vencimentos.push({ data: isoFromBr(m[1])!, valor: brNumber(m[2]) });
  }

  const v = (re: RegExp) => boxValue(lines, re) || 0;
  if (!chave) avisos.push('Chave de acesso não encontrada.');
  return finish({
    origem,
    fornecedor: { nome, cnpj: ch?.cnpj || cnpjs[0] },
    numero: ch?.numero || (nfM ? String(Number(nfM[1].replace(/\./g, ''))) : undefined),
    serie: ch?.serie || nfM?.[2], chave, dataEmissao,
    itens,
    valorProdutos: v(/VALOR TOTAL DOS PRODUTOS|V\. ?TOTAL PRODUTOS/),
    frete: v(/VALOR DO FRETE|V\. ?FRETE/),
    outrasDespesas: round2(v(/VALOR (TOTAL )?DO IPI|V\. ?IPI/) + v(/VALOR DO ICMS (DE )?SUBST|V\. ?ICMS ST|V\. ?SUBST/) + v(/VALOR DO SEGURO|V\. ?SEGURO/) + v(/OUTRAS DESPESAS/)),
    desconto: v(/^DESCONTO|VALOR DO DESCONTO|V\. ?DESC/),
    valorTotal: v(/VALOR TOTAL DA NOTA|V\. ?TOTAL (DA )?NOTA/),
    vencimentos, avisos
  });
}

/** Normaliza o retorno da IA (campos ausentes, números como texto). */
export function normalizeNota(raw: unknown): NotaLida {
  const r = (raw || {}) as Record<string, any>;
  const n = (x: unknown) => (typeof x === 'number' ? x : brNumber(String(x ?? '')));
  return finish({
    origem: 'ia',
    fornecedor: { nome: String(r.fornecedor?.nome || ''), cnpj: digits(r.fornecedor?.cnpj) || undefined },
    numero: r.numero ? String(r.numero) : undefined, serie: r.serie ? String(r.serie) : undefined,
    chave: digits(r.chave) || undefined, dataEmissao: r.dataEmissao || undefined,
    itens: (Array.isArray(r.itens) ? r.itens : []).map((i: any) => ({
      codigo: i.codigo || undefined, descricao: String(i.descricao || ''), ncm: i.ncm || undefined, unidade: String(i.unidade || 'un').toLowerCase(),
      quantidade: n(i.quantidade), valorUnitario: n(i.valorUnitario), valorTotal: n(i.valorTotal) || round2(n(i.quantidade) * n(i.valorUnitario))
    })).filter((i: NotaItem) => i.descricao),
    valorProdutos: n(r.valorProdutos), frete: n(r.frete), outrasDespesas: n(r.outrasDespesas), desconto: n(r.desconto), valorTotal: n(r.valorTotal),
    vencimentos: (Array.isArray(r.vencimentos) ? r.vencimentos : []).filter((d: any) => d?.data).map((d: any) => ({ data: String(d.data), valor: n(d.valor) })),
    avisos: (Array.isArray(r.avisos) ? r.avisos : []).map(String)
  });
}

// ------------------------------------------------------------------ nota → compra

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function findSupplier(f: NotaLida['fornecedor'], suppliers: Supplier[] = active('suppliers')): Supplier | undefined {
  const cnpj = digits(f.cnpj);
  return (cnpj && suppliers.find(s => digits(s.documento) === cnpj)) || (f.nome ? suppliers.find(s => norm(s.nome) === norm(f.nome)) : undefined);
}

/** Material já cadastrado para o item: código do fornecedor anotado no material, código igual ou mesmo nome. */
export function findProduct(i: NotaItem, products: Product[] = active('products')): Product | undefined {
  const d = norm(i.descricao);
  return (i.codigo && products.find(p => (p.codigosFornecedor || []).includes(i.codigo!))) || (i.codigo && products.find(p => p.codigo === i.codigo))
    || products.find(p => norm(p.nome) === d);
}

/** Compra já importada com a mesma chave (ou mesmo número e fornecedor). */
export function duplicateOf(n: NotaLida, supplierId?: string): Purchase | undefined {
  return getCollection('purchases').find(p => !p.deletedAt && ((n.chave && p.notaChave === n.chave) || (!!n.numero && !!supplierId && p.supplierId === supplierId && p.notaNumero === n.numero)));
}

/** Parcelas da compra a partir das duplicatas da nota. */
export function installmentsOf(n: NotaLida): Pick<Purchase, 'parcelas' | 'primeiroVencimento' | 'intervaloDias'> {
  const v = [...n.vencimentos].sort((a, b) => a.data.localeCompare(b.data));
  if (!v.length) return { parcelas: 1, intervaloDias: 30 };
  const gap = v.length > 1 ? Math.round((Date.parse(v[1].data) - Date.parse(v[0].data)) / 86400000) : 30;
  return { parcelas: v.length, primeiroVencimento: v[0].data, intervaloDias: Math.max(1, gap || 30) };
}

/** Custo unitário do item já com o desconto do próprio item. */
export const itemUnitCost = (i: NotaItem) => (i.quantidade > 0 ? round2((i.valorTotal - (i.desconto || 0)) / i.quantidade * 10000) / 10000 : i.valorUnitario);

export const toPurchaseItem = (i: NotaItem, id: string, productId?: string): PurchaseItem => ({
  id, productId, descricao: i.descricao, unidade: i.unidade || 'un', quantidade: i.quantidade, custoUnitario: itemUnitCost(i)
});

// ------------------------------------------------------------------ nota → contas a pagar

/** "NF 4567-1" (número e série), usado no campo Documento. */
export const notaDocumento = (n: Pick<NotaLida, 'numero' | 'serie'>) => (n.numero ? `NF ${n.numero}${n.serie ? `-${n.serie}` : ''}` : '');

/** Conta a pagar já lançada para esta nota (mesma chave nas observações, ou mesmo fornecedor e documento). */
export function duplicateEntry(n: NotaLida, supplierId?: string): FinanceEntry | undefined {
  const doc = notaDocumento(n);
  return getCollection('entries').find(e => !e.deletedAt && e.tipo === 'pagar' && (
    (!!n.chave && (e.observacoes || '').includes(n.chave)) || (!!doc && !!supplierId && e.supplierId === supplierId && e.documento === doc)));
}

/**
 * Lançamentos de contas a pagar da nota: um por duplicata (datas e valores da nota) quando as
 * duplicatas fecham o total; senão um só, pelo valor total, no vencimento informado.
 */
export function notaToEntries(n: NotaLida, o: { supplierId?: string; categoriaId?: string; contaId?: string; saleId?: string; descricao: string; vencimento: string }): Partial<FinanceEntry>[] {
  const doc = notaDocumento(n) || undefined;
  const base: Partial<FinanceEntry> = {
    tipo: 'pagar', descricao: o.descricao, supplierId: o.supplierId, categoriaId: o.categoriaId, contaId: o.contaId, saleId: o.saleId,
    documento: doc, observacoes: n.chave ? `Chave da NF-e: ${n.chave}` : undefined
  };
  const v = [...n.vencimentos].sort((a, b) => a.data.localeCompare(b.data));
  const soma = round2(v.reduce((s, x) => s + x.valor, 0));
  if (v.length && Math.abs(soma - n.valorTotal) <= 0.05) {
    return v.map((x, i) => ({ ...base, valor: round2(x.valor), vencimento: x.data, parcela: v.length > 1 ? `${i + 1}/${v.length}` : undefined }));
  }
  return [{ ...base, valor: round2(n.valorTotal), vencimento: o.vencimento }];
}
