/**
 * Leitura de extratos bancários: OFX (padrão dos bancos) e CSV (Inter, PagBank e
 * genérico: detecta as colunas de data, descrição e valor/crédito/débito).
 */
export interface StatementLine {
  data: string; // yyyy-mm-dd
  valor: number; // + crédito, − débito
  descricao: string;
  fitid: string; // identificador do banco (ou gerado)
}

export interface ParsedStatement { banco: string; conta: string; linhas: StatementLine[]; avisos: string[] }

const r2 = (n: number) => Math.round(n * 100) / 100;

/** "1.234,56", "-1234.56", "R$ 1.234,56 C", "(123,00)" → número */
export function parseAmount(raw: string): number {
  let s = String(raw ?? '').trim();
  if (!s) return NaN;
  let neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /\bD$/i.test(s) || /-\s*$/.test(s);
  s = s.replace(/[()R$\s]/g, '').replace(/[CD]$/i, '').replace(/-/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  if (!Number.isFinite(n)) return NaN;
  return r2(neg ? -n : n);
}

/** dd/mm/aaaa, dd/mm/aa, aaaa-mm-dd ou aaaammdd → aaaa-mm-dd */
export function parseDate(raw: string): string {
  const s = String(raw ?? '').trim();
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{2,4})/);
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return '';
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

export function parseOfx(text: string): ParsedStatement {
  const tag = (block: string, name: string) => block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i'))?.[1]?.trim() || '';
  const banco = tag(text, 'ORG') || tag(text, 'BANKID');
  const conta = tag(text, 'ACCTID');
  const linhas: StatementLine[] = [];
  for (const m of text.matchAll(/<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi)) {
    const b = m[1];
    const data = parseDate(tag(b, 'DTPOSTED'));
    const valor = parseAmount(tag(b, 'TRNAMT').replace(',', '.'));
    if (!data || !Number.isFinite(valor)) continue;
    const descricao = [tag(b, 'NAME'), tag(b, 'MEMO')].filter(Boolean).join(' — ');
    linhas.push({ data, valor, descricao, fitid: tag(b, 'FITID') || hash(`${data}|${valor}|${descricao}`) });
  }
  return { banco, conta, linhas, avisos: linhas.length ? [] : ['Nenhum lançamento encontrado no OFX.'] };
}

function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === sep && !q) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map(s => s.trim());
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function parseCsv(text: string): ParsedStatement {
  const rows = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  const sep = (rows.slice(0, 15).join('\n').match(/;/g)?.length || 0) >= (rows.slice(0, 15).join('\n').match(/,/g)?.length || 0) / 2 ? ';' : ',';
  // linha de cabeçalho: tem "data" e "valor"/"credito"/"entrada"
  const hIdx = rows.findIndex(r => { const n = norm(r); return /\bdata\b/.test(n) && /(valor|credito|entrada|debito|saida)/.test(n); });
  if (hIdx < 0) return { banco: '', conta: '', linhas: [], avisos: ['Não encontrei o cabeçalho do CSV (colunas Data e Valor).'] };
  const head = splitCsvLine(rows[hIdx], sep).map(norm);
  const col = (...re: RegExp[]) => head.findIndex(h => re.some(r => r.test(h)));
  const cData = col(/^data( (lancamento|movimento|transacao))?$/, /data/);
  const cValor = col(/^valor( \(r\$\))?$/, /^valor/, /^quantia/);
  const cCred = col(/credito|entrada/);
  const cDeb = col(/debito|saida/);
  const cTipo = col(/^(tipo|natureza|d\/c|c\/d)$/);
  const cDesc = head.map((h, i) => (/(historico|descricao|lancamento$|detalhe|nome|favorecido|pagador|identificacao|memo)/.test(h) && i !== cData && i !== cValor ? i : -1)).filter(i => i >= 0);
  const conta = rows.slice(0, hIdx).map(r => r.match(/conta\s*[;:,]?\s*([\d.\-/]+)/i)?.[1]).find(Boolean) || '';
  const linhas: StatementLine[] = [];
  const seen = new Map<string, number>();
  for (const r of rows.slice(hIdx + 1)) {
    const c = splitCsvLine(r, sep);
    const data = parseDate(c[cData] || '');
    if (!data) continue;
    let valor = cValor >= 0 ? parseAmount(c[cValor]) : NaN;
    if (!Number.isFinite(valor)) {
      const cr = cCred >= 0 ? parseAmount(c[cCred]) : NaN; const db = cDeb >= 0 ? parseAmount(c[cDeb]) : NaN;
      valor = Number.isFinite(cr) && cr !== 0 ? Math.abs(cr) : Number.isFinite(db) ? -Math.abs(db) : NaN;
    }
    if (!Number.isFinite(valor) || valor === 0) continue;
    if (cTipo >= 0 && /^(d|debito|saida)/i.test(norm(c[cTipo] || '')) && valor > 0) valor = -valor;
    const descricao = cDesc.map(i => c[i]).filter(Boolean).join(' — ');
    // mesmo dia, valor e descrição repetidos no extrato: numera para não juntar
    const base = `${data}|${valor}|${descricao}`; const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    linhas.push({ data, valor, descricao, fitid: 'csv-' + hash(base + '#' + n) });
  }
  return { banco: '', conta, linhas, avisos: linhas.length ? [] : ['Nenhum lançamento reconhecido no CSV.'] };
}

/** Decide pelo conteúdo: OFX ou CSV. */
export function parseStatement(text: string, fileName = ''): ParsedStatement {
  if (/<OFX>|OFXHEADER|<STMTTRN>/i.test(text) || /\.ofx$/i.test(fileName)) return parseOfx(text);
  return parseCsv(text);
}

/** Lê o arquivo como UTF-8; se vierem caracteres inválidos, tenta Windows-1252 (CSV de banco). */
export async function readTextFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const utf = new TextDecoder('utf-8').decode(buf);
  return utf.includes('�') ? new TextDecoder('windows-1252').decode(buf) : utf;
}
