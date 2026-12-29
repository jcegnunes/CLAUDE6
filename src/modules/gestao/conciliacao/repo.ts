/**
 * Operações da conciliação: notas fiscais → contas a receber dos orçamentos;
 * extrato bancário → baixa das contas (recebimentos e pagamentos).
 */
import {
  active, categoryByName, getCollection, host, orderRefs, removeRecord, reopenEntry, saleLabel, saveClient, settleEntry, upsertRecord
} from '../repository';
import { batch } from '../store';
import { docTotals, round2, todayIso } from '../rules';
import type { BankTx, FinanceEntry, GClient, Invoice, Sale } from '../types';
import type { NfseData } from './nfse';
import type { StatementLine } from './extrato';
import { autoPick, clientHint, findClientForInvoice, findGroupPayment, isAccountYield, paymentMethodFrom, suggestEntries, type Suggestion } from './match';
import type { FinanceAccount } from '../types';

const digits = (s: string) => (s || '').replace(/\D/g, '');

// ------------------------------------------------------------------ notas
export const invoiceLabel = (i: Pick<Invoice, 'numero' | 'numeroDps'>) => `NF ${i.numero || '?'}${i.numeroDps && i.numeroDps !== i.numero ? ` (DPS ${i.numeroDps})` : ''}`;

export function findDuplicateInvoice(d: Pick<NfseData, 'numero' | 'tomadorDoc' | 'dataEmissao'>): Invoice | undefined {
  if (!d.numero) return undefined;
  return active('invoices').find(i => i.numero === d.numero && digits(i.tomadorDoc) === digits(d.tomadorDoc) && i.dataEmissao.slice(0, 4) === d.dataEmissao.slice(0, 4));
}

export function clientForInvoice(d: Pick<Invoice, 'tomadorDoc' | 'tomadorNome'>): GClient | undefined {
  return findClientForInvoice(d, host.clients());
}

/** Obras (orçamentos aprovados) do cliente, com quanto ainda falta faturar/receber. */
export function salesForClient(clientId?: string): Array<{ sale: Sale; total: number; faturado: number; recebido: number }> {
  if (!clientId) return [];
  return active('sales').filter(s => s.clientId === clientId && s.status !== 'cancelada').map(sale => {
    const total = docTotals(sale.lines, sale.descontoValor).total;
    const faturado = round2(active('invoices').filter(i => i.saleId === sale.id && !i.cancelada).reduce((a, i) => a + i.valorServico, 0));
    const recebido = round2(active('entries').filter(e => e.saleId === sale.id && e.tipo === 'receber' && e.pagoEm).reduce((a, e) => a + e.valor, 0));
    return { sale, total, faturado, recebido };
  }).sort((a, b) => (b.total - b.faturado) - (a.total - a.faturado));
}

/** Melhor obra para a nota: a do cliente com parcela aberta do mesmo valor, ou com saldo a faturar suficiente. */
/** Obra cujo pedido de compra (nº do PC, REQ, OS...) aparece no texto (descrição da nota). */
export function saleByOrderRef(text: string, clientId?: string): string | undefined {
  const words = new Set((text || '').toUpperCase().split(/[^0-9A-Z-]+/).filter(Boolean));
  const digitsOnly = new Set([...words].map(w => w.replace(/\D/g, '')).filter(w => w.length >= 3));
  const hits = active('quotes').filter(q => q.saleId && (!clientId || q.clientId === clientId) && orderRefs(q).some(r => {
    const d = r.replace(/\D/g, '');
    return words.has(r.toUpperCase()) || (d.length >= 4 && digitsOnly.has(d));
  }));
  return hits.length === 1 ? hits[0].saleId : undefined;
}

export function suggestSaleForInvoice(d: Pick<Invoice, 'valorServico' | 'valorLiquido'> & { descricao?: string }, clientId?: string): string | undefined {
  const byOrder = saleByOrderRef(d.descricao || '', clientId);
  if (byOrder) return byOrder;
  if (!clientId) return undefined;
  const open = active('entries').filter(e => e.tipo === 'receber' && !e.pagoEm && !e.cancelado && e.saleId);
  const byValue = open.find(e => [d.valorServico, d.valorLiquido].some(v => Math.abs(e.valor - v) <= 0.01) && active('sales').some(s => s.id === e.saleId && s.clientId === clientId));
  if (byValue) return byValue.saleId;
  const withRoom = salesForClient(clientId).filter(x => x.total - x.faturado >= d.valorServico - 0.01);
  return withRoom.length === 1 ? withRoom[0].sale.id : undefined;
}

export interface InvoiceInput extends NfseData { arquivo?: string; clientId?: string; saleId?: string; criarCliente?: boolean }

/**
 * Grava a nota e liga a uma parcela a receber:
 * - parcela em aberto da obra/cliente com o valor da nota (bruto ou líquido) → passa a ter o nº da NF e o valor líquido;
 * - senão cria a parcela a receber da nota (valor líquido, vencimento na emissão).
 */
export function saveInvoice(input: InvoiceInput): Invoice {
  let inv!: Invoice;
  batch(() => {
    let clientId = input.clientId;
    if (!clientId && input.criarCliente && (input.tomadorNome || input.tomadorDoc)) {
      const c = saveClient({ tipo: digits(input.tomadorDoc).length === 11 ? 'PF' : 'PJ', razaoSocial: input.tomadorNome, nomeFantasia: '', documento: input.tomadorDoc, endereco: '', cidade: '', estado: '', telefone: '', email: '', responsavel: '' });
      clientId = c.id;
    }
    inv = upsertRecord('invoices', {
      numero: input.numero, numeroDps: input.numeroDps || undefined, dataEmissao: input.dataEmissao || todayIso(), tomadorDoc: digits(input.tomadorDoc),
      tomadorNome: input.tomadorNome, descricao: input.descricao, valorServico: input.valorServico, valorLiquido: input.valorLiquido || input.valorServico,
      retencoes: round2((input.valorServico || 0) - (input.valorLiquido || input.valorServico || 0)), cancelada: input.cancelada, arquivo: input.arquivo,
      clientId, saleId: input.saleId || undefined
    } as Partial<Invoice>);
    if (!inv.cancelada) inv = linkInvoiceEntry(inv);
  });
  return inv;
}

function linkInvoiceEntry(inv: Invoice): Invoice {
  const nf = invoiceLabel(inv);
  const open = active('entries').filter(e => e.tipo === 'receber' && !e.pagoEm && !e.cancelado && !active('invoices').some(i => i.entryId === e.id && i.id !== inv.id)
    && (inv.saleId ? e.saleId === inv.saleId : inv.clientId ? e.clientId === inv.clientId : false));
  const match = open.find(e => Math.abs(e.valor - inv.valorLiquido) <= 0.01) || open.find(e => Math.abs(e.valor - inv.valorServico) <= 0.01);
  const obs = inv.retencoes > 0 ? `Retenções na nota (ISS/federais): ${inv.retencoes.toFixed(2).replace('.', ',')}` : '';
  let entry: FinanceEntry;
  if (match) {
    entry = upsertRecord('entries', { ...match, documento: nf, valor: inv.valorLiquido, observacoes: [match.observacoes, obs].filter(Boolean).join('\n') || undefined });
  } else {
    entry = upsertRecord('entries', {
      tipo: 'receber', descricao: inv.saleId ? `${nf} — ${saleLabel(inv.saleId)}` : `${nf} — ${inv.tomadorNome}`, clientId: inv.clientId, saleId: inv.saleId,
      categoriaId: categoryByName('Venda de serviços')?.id, documento: nf, valor: inv.valorLiquido, vencimento: inv.dataEmissao, observacoes: obs || undefined
    } as Partial<FinanceEntry>);
  }
  return upsertRecord('invoices', { ...inv, entryId: entry.id });
}

/** Troca a obra/cliente da nota (desfaz a ligação anterior se a parcela foi criada pela nota e não foi paga). */
export function relinkInvoice(inv: Invoice, saleId?: string, clientId?: string): Invoice {
  let out!: Invoice;
  batch(() => {
    const old = inv.entryId ? getCollection('entries').find(e => e.id === inv.entryId) : undefined;
    if (old && !old.pagoEm && old.documento === invoiceLabel(inv)) removeRecord('entries', old.id);
    out = linkInvoiceEntry(upsertRecord('invoices', { ...inv, saleId, clientId: clientId || inv.clientId, entryId: undefined }));
  });
  return out;
}

export function deleteInvoice(inv: Invoice): void {
  batch(() => {
    const e = inv.entryId ? getCollection('entries').find(x => x.id === inv.entryId) : undefined;
    if (e && !e.pagoEm && e.documento === invoiceLabel(inv)) {
      // parcela criada pela nota: some junto; parcela já existente: só perde o nº da NF
      if (e.descricao.startsWith(invoiceLabel(inv))) removeRecord('entries', e.id);
      else upsertRecord('entries', { ...e, documento: undefined });
    }
    removeRecord('invoices', inv.id);
  });
}

export function invoiceOfEntry(e: FinanceEntry): Invoice | undefined {
  return active('invoices').find(i => i.entryId === e.id);
}

// ----------------------------------------------------------------- extrato
export function importStatement(contaId: string, linhas: StatementLine[], arquivo: string): { novos: number; repetidos: number } {
  const existing = new Set(active('bankTxs').filter(t => t.contaId === contaId).map(t => t.fitid));
  let novos = 0; let repetidos = 0;
  batch(() => {
    for (const l of linhas) {
      if (existing.has(l.fitid)) { repetidos++; continue; }
      existing.add(l.fitid);
      upsertRecord('bankTxs', { contaId, data: l.data, valor: l.valor, descricao: l.descricao, fitid: l.fitid, status: 'pendente', arquivo } as Partial<BankTx>);
      novos++;
    }
  });
  return { novos, repetidos };
}

const clientOfEntry = (e: FinanceEntry) => {
  const id = e.clientId || active('sales').find(s => s.id === e.saleId)?.clientId;
  return id ? host.findClient(id) : undefined;
};

export function suggestionsFor(tx: BankTx): Suggestion[] {
  return suggestEntries(tx, active('entries'), clientOfEntry, invoiceOfEntry);
}

/** Cliente apontado pela descrição do extrato (para receitas avulsas). */
export function clientFromTx(tx: BankTx): GClient | undefined {
  let best: GClient | undefined; let score = 0;
  for (const c of host.clients()) { const h = clientHint(tx.descricao, c); if (h > score) { best = c; score = h; } }
  return score >= 2 ? best : undefined;
}

/**
 * Concilia o lançamento do extrato com a conta: dá baixa na data do extrato.
 * Se o valor recebido for menor, a conta é dividida (baixa parcial + saldo em aberto).
 */
export function reconcile(tx: BankTx, entry: FinanceEntry): void {
  const v = round2(Math.abs(tx.valor));
  batch(() => {
    let target = entry;
    if (v < entry.valor - 0.01) {
      const resto = round2(entry.valor - v);
      upsertRecord('entries', { ...entry, id: undefined, valor: resto, parcela: entry.parcela ? `${entry.parcela} (saldo)` : 'saldo', pagoEm: undefined, valorPago: undefined, observacoes: `Saldo após recebimento parcial de ${v.toFixed(2).replace('.', ',')}` } as Partial<FinanceEntry>);
      target = upsertRecord('entries', { ...entry, valor: v });
    }
    const diff = round2(v - target.valor);
    settleEntry(target, { pagoEm: tx.data, valorPago: v, jurosMulta: diff > 0 ? diff : 0, desconto: diff < 0 ? -diff : 0, formaPagamento: paymentMethodFrom(tx.descricao), contaId: tx.contaId });
    upsertRecord('bankTxs', { ...tx, status: 'conciliado', entryId: target.id, entryCriado: false });
  });
}

/** Recebimento/pagamento que não tinha conta lançada: cria a conta já baixada. */
export function reconcileAsNew(tx: BankTx, opts: { descricao: string; categoriaId?: string; clientId?: string; saleId?: string }): void {
  batch(() => {
    const rec = tx.valor >= 0;
    const e = upsertRecord('entries', {
      tipo: rec ? 'receber' : 'pagar', descricao: opts.descricao, categoriaId: opts.categoriaId, clientId: opts.clientId, saleId: opts.saleId,
      valor: round2(Math.abs(tx.valor)), vencimento: tx.data, pagoEm: tx.data, valorPago: round2(Math.abs(tx.valor)),
      formaPagamento: paymentMethodFrom(tx.descricao), contaId: tx.contaId, observacoes: `Extrato: ${tx.descricao}`
    } as Partial<FinanceEntry>);
    upsertRecord('bankTxs', { ...tx, status: 'conciliado', entryId: e.id, entryCriado: true });
  });
}

export function ignoreTx(tx: BankTx, ignore = true): void {
  upsertRecord('bankTxs', { ...tx, status: ignore ? 'ignorado' : 'pendente' });
}

/** Desfaz a conciliação: estorna a baixa (ou apaga a conta criada pela conciliação). */
export function undoReconcile(tx: BankTx): void {
  batch(() => {
    const ids = tx.entryIds?.length ? tx.entryIds : tx.entryId ? [tx.entryId] : [];
    for (const id of ids) {
      const e = getCollection('entries').find(x => x.id === id);
      if (e) { if (tx.entryCriado) removeRecord('entries', e.id); else reopenEntry(e); }
    }
    upsertRecord('bankTxs', { ...tx, status: 'pendente', entryId: undefined, entryIds: undefined, entryCriado: undefined });
  });
}

/** Campos do lançamento do extrato que o usuário pode corrigir. */
export type BankTxPatch = Partial<Pick<BankTx, 'data' | 'valor' | 'descricao' | 'contaId'>>;

/** Mudar data, valor ou conta invalida a conciliação feita (a baixa é estornada). */
export const patchUndoesReconcile = (tx: BankTx, p: BankTxPatch) =>
  tx.status === 'conciliado' && ((p.data !== undefined && p.data !== tx.data) || (p.valor !== undefined && round2(p.valor) !== round2(tx.valor)) || (p.contaId !== undefined && p.contaId !== tx.contaId));

/**
 * Edita um ou vários lançamentos do extrato. Se um conciliado mudar de data,
 * valor ou conta, a conciliação é desfeita e ele volta para "a conciliar".
 * Devolve quantos tiveram a conciliação desfeita.
 */
export function updateBankTxs(list: BankTx[], patch: BankTxPatch | ((tx: BankTx) => BankTxPatch)): number {
  let desfeitas = 0;
  batch(() => {
    for (const t of list) {
      const atual = getCollection('bankTxs').find(x => x.id === t.id) || t;
      const p = typeof patch === 'function' ? patch(atual) : patch;
      const limpo = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) as BankTxPatch;
      let base = atual;
      if (patchUndoesReconcile(atual, limpo)) { undoReconcile(atual); desfeitas++; base = getCollection('bankTxs').find(x => x.id === atual.id) || atual; }
      upsertRecord('bankTxs', { ...base, ...limpo, valor: limpo.valor !== undefined ? round2(limpo.valor) : base.valor });
    }
  });
  return desfeitas;
}

/**
 * Exclui lançamentos do extrato. Os conciliados têm a conciliação desfeita antes
 * (a baixa é estornada). Importar o extrato de novo traz o lançamento de volta.
 */
export function deleteBankTxs(list: BankTx[]): { excluidos: number; desfeitas: number } {
  let excluidos = 0, desfeitas = 0;
  batch(() => {
    for (const t of list) {
      const atual = getCollection('bankTxs').find(x => x.id === t.id);
      if (!atual || atual.deletedAt) continue;
      if (atual.status === 'conciliado') { undoReconcile(atual); desfeitas++; }
      removeRecord('bankTxs', atual.id);
      excluidos++;
    }
  });
  return { excluidos, desfeitas };
}

/** Parcelas quitadas por um único pagamento do extrato. */
export function groupFor(tx: BankTx, exclude: Set<string> = new Set()): FinanceEntry[] | undefined {
  return findGroupPayment(tx, active('entries').filter(e => !exclude.has(e.id)), clientOfEntry);
}

/**
 * Um pagamento do extrato quita várias parcelas: cada uma recebe a baixa com o
 * próprio valor na data do extrato. Se a soma for maior que o pago, a última
 * parcela fica com baixa parcial (o saldo continua em aberto).
 */
export function reconcileGroup(tx: BankTx, entries: FinanceEntry[]): void {
  if (entries.length === 1) { reconcile(tx, entries[0]); return; }
  batch(() => {
    let restante = round2(Math.abs(tx.valor));
    const ids: string[] = [];
    const forma = paymentMethodFrom(tx.descricao);
    const ordered = [...entries].sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    for (const e of ordered) {
      if (restante <= 0.009) break;
      let target = e;
      if (restante < e.valor - 0.01) {
        // última parcela: baixa parcial, o saldo vira nova parcela em aberto
        upsertRecord('entries', { ...e, id: undefined, valor: round2(e.valor - restante), parcela: e.parcela ? `${e.parcela} (saldo)` : 'saldo', observacoes: `Saldo após recebimento parcial de ${restante.toFixed(2).replace('.', ',')}` } as Partial<FinanceEntry>);
        target = upsertRecord('entries', { ...e, valor: restante });
      }
      settleEntry(target, { pagoEm: tx.data, valorPago: target.valor, jurosMulta: 0, desconto: 0, formaPagamento: forma, contaId: tx.contaId });
      ids.push(target.id);
      restante = round2(restante - target.valor);
    }
    upsertRecord('bankTxs', { ...tx, status: 'conciliado', entryId: ids[0], entryIds: ids, entryCriado: false });
  });
}

/** Nome curto do banco a partir do OFX (ORG ou código). */
export function bankShortName(banco: string): string {
  if (/pagseguro|pagbank/i.test(banco) || banco === '290') return 'PagBank';
  if (/\binter\b/i.test(banco) || banco === '077' || banco === '77') return 'Banco Inter';
  if (/nubank|nu pagamentos/i.test(banco) || banco === '260') return 'Nubank';
  if (/ita[uú]/i.test(banco) || banco === '341') return 'Itaú';
  if (/bradesco/i.test(banco) || banco === '237') return 'Bradesco';
  if (/santander/i.test(banco) || banco === '033') return 'Santander';
  if (/caixa econ/i.test(banco) || banco === '104') return 'Caixa Econômica';
  if (/banco do brasil/i.test(banco) || banco === '001') return 'Banco do Brasil';
  return banco || 'Banco';
}

/** Conta cadastrada com o número da conta do extrato no nome. */
export function accountForStatement(conta: string): FinanceAccount | undefined {
  const d = digits(conta);
  if (d.length < 4) return undefined;
  return active('accounts').find(a => digits(a.nome).includes(d));
}

/** Rendimento automático da conta vira receita "Rendimentos financeiros" já conciliada. */
function reconcileYield(tx: BankTx): void {
  let cat = categoryByName('Rendimentos financeiros');
  if (!cat) cat = upsertRecord('categories', { nome: 'Rendimentos financeiros', tipo: 'receita' });
  reconcileAsNew(tx, { descricao: 'Rendimento da conta', categoriaId: cat.id });
}

/** Concilia de uma vez tudo o que tem uma única correspondência segura (e os rendimentos da conta). */
export function autoReconcileAll(): number {
  let n = 0;
  const used = new Set<string>();
  for (const tx of active('bankTxs').filter(t => t.status === 'pendente').sort((a, b) => a.data.localeCompare(b.data))) {
    if (tx.valor > 0 && isAccountYield(tx.descricao)) { reconcileYield(tx); n++; continue; }
    const s = suggestionsFor(tx).filter(x => !used.has(x.entry.id));
    const pick = autoPick(s);
    if (pick) { reconcile(tx, pick.entry); used.add(pick.entry.id); n++; continue; }
    // nenhuma parcela única: várias parcelas do cliente identificado que somam o valor
    if (!s.some(x => x.motivos.includes('mesmo valor'))) {
      const g = groupFor(tx, used);
      if (g) { reconcileGroup(tx, g); g.forEach(e => used.add(e.id)); n++; }
    }
  }
  return n;
}
