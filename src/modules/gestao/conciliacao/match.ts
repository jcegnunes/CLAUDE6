/**
 * Regras da conciliação (funções puras): sugere qual conta a receber/pagar
 * corresponde a cada lançamento do extrato e qual cliente corresponde a uma nota.
 */
import type { FinanceEntry, GClient, Invoice, PaymentMethod } from '../types';

export const normText = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const onlyDigits = (s: string) => (s || '').replace(/\D/g, '');

/** Palavras que não identificam ninguém (aparecem em quase toda razão social). */
const STOP = new Set(['LTDA', 'EIRELI', 'EPP', 'ME', 'SA', 'S/A', 'CIA', 'DE', 'DA', 'DO', 'DOS', 'DAS', 'E', 'COMERCIO', 'SERVICOS', 'SERVICO',
  'INDUSTRIA', 'DISTRIBUIDORA', 'EMPRESA', 'GRUPO', 'BRASIL', 'COMERCIAL', 'ENGENHARIA', 'MANUTENCAO', 'EQUIPAMENTOS', 'PIX', 'TED', 'DOC',
  'TRANSFERENCIA', 'RECEBIDO', 'RECEBIDA', 'PAGAMENTO', 'CREDITO', 'ENVIADO', 'ENVIADA', 'CONTA', 'BANCO', 'ALIMENTOS', 'CONDOMINIO']);

export function nameTokens(name: string): string[] {
  return normText(name).split(/[^A-Z0-9]+/).filter(t => t.length >= 3 && !STOP.has(t) && !/^\d+$/.test(t));
}

/**
 * Quanto a descrição do extrato "aponta" para o cliente:
 * 3 = CNPJ/CPF na descrição; 2 = raiz do CNPJ (8 dígitos) ou 2+ palavras do nome;
 * 1 = uma palavra do nome; 0 = nada.
 */
export function clientHint(descricao: string, client: Pick<GClient, 'documento' | 'razaoSocial' | 'nomeFantasia'> | undefined): number {
  if (!client) return 0;
  const d = onlyDigits(descricao);
  const doc = onlyDigits(client.documento);
  if (doc.length >= 11 && d.includes(doc)) return 3;
  if (doc.length === 14 && d.includes(doc.slice(0, 8))) return 2;
  const words = new Set(normText(descricao).split(/[^A-Z0-9]+/));
  const toks = [...new Set([...nameTokens(client.razaoSocial), ...nameTokens(client.nomeFantasia)])];
  const hits = toks.filter(t => words.has(t)).length;
  if (hits >= 2) return 2;
  // pagador escrito depois do " - " (PagBank: "Pix recebido - Bunge Alimentos S/a"):
  // se todas as palavras que identificam o pagador estão no nome do cliente, é ele
  const payer = payerName(descricao);
  const pt = payer ? nameTokens(payer) : [];
  if (pt.length && pt.every(t => toks.includes(t))) return 2;
  return hits === 1 ? 1 : 0;
}

/** Nome do pagador/favorecido no extrato: o trecho depois do último " - " (PagBank, Inter, Nubank...). */
export function payerName(descricao: string): string {
  const parts = (descricao || '').split(/\s+[-–—]\s+/);
  return parts.length > 1 ? parts[parts.length - 1].trim() : '';
}

/** Rendimento automático da conta (não é cliente nem fornecedor). */
export function isAccountYield(descricao: string): boolean {
  return /\bRENDIMENTO(S)?\b/.test(normText(descricao));
}

export interface TxLike { data: string; valor: number; descricao: string }

export interface Suggestion { entry: FinanceEntry; score: number; motivos: string[]; clientKey?: string; hint: number }

const daysBetween = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);

/**
 * Candidatos para um lançamento do extrato: contas em aberto do mesmo sentido
 * (crédito → receber, débito → pagar), ordenadas pela pontuação.
 */
export function suggestEntries(tx: TxLike, open: FinanceEntry[], clientOf: (e: FinanceEntry) => GClient | undefined, invoiceOf?: (e: FinanceEntry) => Invoice | undefined): Suggestion[] {
  const tipo = tx.valor >= 0 ? 'receber' : 'pagar';
  const v = Math.abs(tx.valor);
  const desc = normText(tx.descricao);
  const out: Suggestion[] = [];
  for (const e of open) {
    if (e.tipo !== tipo || e.pagoEm || e.cancelado || e.deletedAt) continue;
    let score = 0; const motivos: string[] = [];
    const diff = Math.abs(e.valor - v);
    if (diff <= 0.01) { score += 60; motivos.push('mesmo valor'); }
    else if (diff <= Math.max(1, e.valor * 0.005)) { score += 40; motivos.push('valor quase igual'); }
    else if (v < e.valor) { score += 5; motivos.push('valor menor (parcial?)'); }
    const ch = clientHint(tx.descricao, clientOf(e));
    if (ch === 3) { score += 35; motivos.push('CNPJ/CPF no extrato'); }
    else if (ch === 2) { score += 25; motivos.push('nome do cliente'); }
    else if (ch === 1) { score += 12; motivos.push('parte do nome'); }
    const inv = invoiceOf?.(e);
    const nfNums = [inv?.numero, inv?.numeroDps, onlyDigits(e.documento || '')].filter(Boolean) as string[];
    if (nfNums.some(n => new RegExp(`\\b(NF|NFS-?E|NOTA|DPS)\\D{0,3}${n}\\b`).test(desc))) { score += 15; motivos.push('nº da nota no extrato'); }
    const dd = daysBetween(tx.data, e.vencimento);
    if (dd >= -45 && dd <= 90) score += dd >= -10 && dd <= 30 ? 8 : 4;
    else score -= 10;
    if (score >= 20) out.push({ entry: e, score, motivos, clientKey: clientOf(e)?.id, hint: ch });
  }
  // empate: a parcela mais antiga primeiro
  return out.sort((a, b) => b.score - a.score || a.entry.vencimento.localeCompare(b.entry.vencimento));
}

/**
 * Escolha automática só quando não há dúvida: valor igual e cliente identificado
 * (ou um único candidato com o valor exato), com folga para o segundo colocado.
 */
export function autoPick(s: Suggestion[]): Suggestion | undefined {
  const top = s[0];
  if (!top || !top.motivos.includes('mesmo valor')) return undefined;
  const exact = s.filter(x => x.motivos.includes('mesmo valor'));
  const identified = top.score >= 85;
  // concorrentes próximos: se todos são do MESMO cliente identificado (ex.: várias notas
  // de R$ 285 da mesma empresa), tanto faz qual: fica a mais antiga (a lista já vem assim)
  const close = s.filter(x => x.score > top.score - 15);
  if (identified && close.every(x => x.clientKey && x.clientKey === top.clientKey)) {
    return close.filter(x => x.motivos.includes('mesmo valor')).sort((a, b) => a.entry.vencimento.localeCompare(b.entry.vencimento))[0] || top;
  }
  if (exact.length === 1 && top.score >= 68) return top;
  return undefined;
}

/**
 * Um pagamento que quita várias parcelas do mesmo cliente (ex.: TED de R$ 2.850 para
 * dez notas de R$ 285). Só procura entre clientes identificados no extrato (nome ou
 * CNPJ) e prefere as parcelas mais antigas. Devolve as parcelas ou undefined.
 */
export function findGroupPayment(tx: TxLike, open: FinanceEntry[], clientOf: (e: FinanceEntry) => GClient | undefined, maxItems = 30): FinanceEntry[] | undefined {
  const tipo = tx.valor >= 0 ? 'receber' : 'pagar';
  const target = Math.round(Math.abs(tx.valor) * 100);
  const byClient = new Map<string, FinanceEntry[]>();
  for (const e of open) {
    if (e.tipo !== tipo || e.pagoEm || e.cancelado || e.deletedAt) continue;
    const c = clientOf(e);
    if (!c || clientHint(tx.descricao, c) < 2) continue;
    byClient.set(c.id, [...(byClient.get(c.id) || []), e]);
  }
  for (const list of byClient.values()) {
    const items = list.sort((a, b) => a.vencimento.localeCompare(b.vencimento)).slice(0, maxItems);
    const cents = items.map(e => Math.round(e.valor * 100));
    const suffix = cents.map((_, i) => cents.slice(i).reduce((a, b) => a + b, 0));
    let steps = 0; let found: number[] | undefined;
    const pick: number[] = [];
    const dfs = (i: number, sum: number): boolean => {
      if (++steps > 200000) return true; // desiste: muitas combinações
      if (Math.abs(sum - target) <= 1) { if (pick.length >= 2) { found = [...pick]; return true; } return false; }
      if (i >= cents.length || sum > target + 1 || sum + suffix[i] < target - 1) return false;
      pick.push(i);
      if (dfs(i + 1, sum + cents[i])) return true; // tenta incluir primeiro (mais antigas)
      pick.pop();
      return dfs(i + 1, sum);
    };
    dfs(0, 0);
    if (found) return found.map(i => items[i]);
  }
  return undefined;
}

export function paymentMethodFrom(descricao: string): PaymentMethod {
  const d = normText(descricao);
  if (/\bPIX\b/.test(d)) return 'pix';
  if (/\bBOLETO\b|\bCOBRANCA\b/.test(d)) return 'boleto';
  if (/\bTED\b|\bDOC\b|TRANSF/.test(d)) return 'transferencia';
  if (/\bCARTAO\b|\bCREDITO EM CONTA CARTAO\b/.test(d)) return 'cartao';
  if (/\bDEPOSITO\b|\bDINHEIRO\b/.test(d)) return 'dinheiro';
  return 'outro';
}

/** Cliente da nota: pelo CNPJ/CPF; se não houver, pelo nome. */
export function findClientForInvoice(inv: Pick<Invoice, 'tomadorDoc' | 'tomadorNome'>, clients: GClient[]): GClient | undefined {
  const doc = onlyDigits(inv.tomadorDoc);
  if (doc) {
    const exact = clients.find(c => onlyDigits(c.documento) === doc);
    if (exact) return exact;
  }
  const toks = nameTokens(inv.tomadorNome);
  if (!toks.length) return undefined;
  let best: GClient | undefined; let bestHits = 0;
  for (const c of clients) {
    const ct = new Set([...nameTokens(c.razaoSocial), ...nameTokens(c.nomeFantasia)]);
    const hits = toks.filter(t => ct.has(t)).length;
    if (hits > bestHits) { best = c; bestHits = hits; }
  }
  return bestHits >= Math.min(2, toks.length) ? best : undefined;
}

export type PaymentStatus = 'quitado' | 'parcial' | 'vencido' | 'em_aberto' | 'sem_cobranca';

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  quitado: 'Quitado', parcial: 'Pago em parte', vencido: 'Em atraso', em_aberto: 'A receber', sem_cobranca: 'Sem cobrança lançada'
};

/** Situação de pagamento de um orçamento/obra a partir das parcelas a receber. */
export function paymentStatus(total: number, entries: FinanceEntry[], today: string, retencoes = 0): { status: PaymentStatus; recebido: number; aberto: number; vencido: number; semCobranca: number; ultimoPagamento?: string } {
  const valid = entries.filter(e => e.tipo === 'receber' && !e.cancelado && !e.deletedAt);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const recebido = r2(valid.filter(e => e.pagoEm).reduce((s, e) => s + (typeof e.valorPago === 'number' ? e.valorPago : e.valor), 0));
  const abertas = valid.filter(e => !e.pagoEm);
  const aberto = r2(abertas.reduce((s, e) => s + e.valor, 0));
  const vencido = r2(abertas.filter(e => e.vencimento < today).reduce((s, e) => s + e.valor, 0));
  const lancado = r2(valid.reduce((s, e) => s + e.valor, 0));
  // retenções das notas (ISS etc.) não entram no banco: não contam como "falta cobrar"
  const semCobranca = r2(Math.max(0, total - lancado - retencoes));
  const ultimoPagamento = valid.map(e => e.pagoEm).filter(Boolean).sort().pop();
  let status: PaymentStatus;
  if (!valid.length) status = 'sem_cobranca';
  else if (aberto <= 0.009 && semCobranca <= 0.009) status = 'quitado';
  else if (vencido > 0) status = 'vencido';
  else if (recebido > 0) status = 'parcial';
  else status = 'em_aberto';
  return { status, recebido, aberto, vencido, semCobranca, ultimoPagamento };
}
