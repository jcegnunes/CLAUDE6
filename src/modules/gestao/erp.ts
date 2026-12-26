/**
 * Operações (que gravam) das partes de ERP: materiais e estoque, compras,
 * custo da obra por natureza (previsto x realizado), contratos de manutenção,
 * comissões e Simples Nacional. Regras puras em erpRules.ts.
 */
import {
  active, categoryByName, getCollection, getSettings, nextNumber, removeRecord, saveRecurring, saveSettings, upsertRecord
} from './repository';
import { batch } from './store';
import { salePayrollCost } from './rh';
import { saleFleetCost } from './fleet';
import { addDays, costByKind, dailyLogTotal, directCost, docTotals, round2, splitInstallments, todayIso } from './rules';
import {
  commissionPct, commissionValue, COST_KINDS, emptyKinds, kindFromCategory, landedUnitCost, nextAnniversary, purchaseTotals, readjusted,
  simplesEstimate, stockPosition, visitDates, type KindTotals, type SimplesEstimate, type StockPosition
} from './erpRules';
import type {
  Category, CommissionPayout, Contract, ContractReadjust, CrmTask, FinanceEntry, Product, Purchase, Quote, RecurringRule, Sale, StockMove
} from './types';

// ------------------------------------------------------------------ categorias

/** Categoria pelo nome; cria se ainda não existir (ex.: "Comissões"). */
export function ensureCategory(nome: string, tipo: 'receita' | 'despesa', grupoDre?: Category['grupoDre']): Category {
  return categoryByName(nome) || upsertRecord('categories', { nome, tipo, ...(grupoDre ? { grupoDre } : {}) } as Partial<Category>);
}

// ------------------------------------------------------------------ materiais

export function saveProduct(p: Partial<Product>): Product {
  if (!p.nome?.trim()) throw new Error('Informe o nome do material.');
  const codigo = p.codigo?.trim() || (p.id ? '' : nextNumber('material'));
  return upsertRecord('products', {
    unidade: 'un', estoqueMinimo: 0, custoReferencia: 0, ativo: true, ...p, nome: p.nome.trim(), ...(codigo ? { codigo } : {})
  });
}

export const productMoves = (productId: string): StockMove[] => active('stockMoves').filter(m => m.productId === productId);

export function productPosition(p: Pick<Product, 'id' | 'custoReferencia'>, ate?: string): StockPosition {
  return stockPosition(productMoves(p.id), p.custoReferencia || 0, ate);
}

export const productName = (id?: string) => getCollection('products').find(p => p.id === id)?.nome || '—';

/** Lança um movimento. Saída grava o custo médio do momento (vira custo da obra). */
export function saveStockMove(m: Partial<StockMove>): StockMove {
  if (!m.productId) throw new Error('Escolha o material.');
  const q = Number(m.quantidade) || 0;
  if (!q) throw new Error('Informe a quantidade.');
  if (m.tipo !== 'ajuste' && q < 0) throw new Error('A quantidade deve ser positiva.');
  const product = active('products').find(p => p.id === m.productId);
  if (!product) throw new Error('Material não encontrado.');
  const data = m.data || todayIso();
  let custo = Number(m.custoUnitario) || 0;
  if (m.tipo === 'saida' || (m.tipo === 'ajuste' && q < 0)) {
    const pos = productPosition(product, data);
    if (m.tipo === 'saida' && q > pos.saldo + 1e-9) throw new Error(`Saldo insuficiente: há ${pos.saldo} ${product.unidade} de ${product.nome}.`);
    custo = pos.custoMedio;
  } else if (m.tipo === 'ajuste' && !custo) {
    custo = productPosition(product, data).custoMedio;
  }
  return upsertRecord('stockMoves', { ...m, data, quantidade: q, custoUnitario: custo });
}

export function lowStock(): Array<{ product: Product; pos: StockPosition }> {
  return active('products')
    .filter(p => p.ativo && p.estoqueMinimo > 0)
    .map(product => ({ product, pos: productPosition(product) }))
    .filter(x => x.pos.saldo < x.product.estoqueMinimo);
}

export function stockValue(): number {
  return round2(active('products').reduce((s, p) => s + productPosition(p).valor, 0));
}

// ------------------------------------------------------------------ compras

export function newPurchaseDraft(): Partial<Purchase> {
  return { numero: '', data: todayIso(), status: 'rascunho', itens: [], frete: 0, desconto: 0, parcelas: 1, intervaloDias: 30 };
}

export function savePurchase(p: Partial<Purchase>): Purchase {
  if (!p.itens?.length) throw new Error('Inclua pelo menos um item.');
  if (p.itens.some(i => !i.descricao?.trim() || !(i.quantidade > 0))) throw new Error('Cada item precisa de descrição e quantidade.');
  return upsertRecord('purchases', { ...p, numero: p.numero || nextNumber('compra') });
}

export const purchaseEntries = (purchaseId: string): FinanceEntry[] => active('entries').filter(e => e.purchaseId === purchaseId);

/**
 * Recebe a compra: itens com material e sem obra entram no estoque (custo com
 * frete rateado); compra para uma obra vai direto para o custo da obra (pela
 * conta a pagar vinculada). Gera as parcelas a pagar.
 */
export function receivePurchase(p: Purchase, recebidoEm = todayIso()): Purchase {
  if (p.status === 'recebido') throw new Error('Esta compra já foi recebida.');
  if (p.status === 'cancelado') throw new Error('Compra cancelada.');
  const { total } = purchaseTotals(p);
  const cat = ensureCategory('Materiais', 'despesa');
  let saved = p;
  batch(() => {
    if (!p.saleId) {
      p.itens.filter(i => i.productId).forEach(i => upsertRecord('stockMoves', {
        productId: i.productId, data: recebidoEm, tipo: 'entrada', quantidade: i.quantidade,
        custoUnitario: landedUnitCost(p, i), purchaseId: p.id, observacao: `Compra ${p.numero}`
      } as Partial<StockMove>));
    }
    const first = p.primeiroVencimento || addDays(recebidoEm, p.intervaloDias || 30);
    splitInstallments(total, Math.max(1, p.parcelas || 1), first, p.intervaloDias || 30).forEach(part => upsertRecord('entries', {
      tipo: 'pagar', descricao: `Compra ${p.numero}`, supplierId: p.supplierId, saleId: p.saleId, purchaseId: p.id,
      categoriaId: cat.id, valor: part.valor, vencimento: part.vencimento, parcela: part.parcela, contaId: p.contaId
    } as Partial<FinanceEntry>));
    saved = upsertRecord('purchases', { ...p, status: 'recebido', recebidoEm });
  });
  return saved;
}

/** Desfaz o recebimento: só se nenhuma parcela foi paga. */
export function undoReceivePurchase(p: Purchase): Purchase {
  const ents = purchaseEntries(p.id);
  if (ents.some(e => e.pagoEm)) throw new Error('Há parcela paga desta compra: estorne o pagamento antes.');
  let saved = p;
  batch(() => {
    ents.forEach(e => removeRecord('entries', e.id));
    active('stockMoves').filter(m => m.purchaseId === p.id).forEach(m => removeRecord('stockMoves', m.id));
    saved = upsertRecord('purchases', { ...p, status: 'enviado', recebidoEm: undefined });
  });
  return saved;
}

// ------------------------------------------------- obra: previsto x realizado

/** Custo orçado da obra por natureza (composição dos serviços do catálogo e linhas de material). */
export function saleBudgetByKind(sale: Pick<Sale, 'lines'>): KindTotals {
  const out = emptyKinds();
  const services = active('services');
  sale.lines.forEach(l => {
    const qtd = Number(l.quantidade) || 0;
    const custo = (Number(l.custoUnitario) || 0) * qtd;
    if (!custo) return;
    if (l.tipo === 'material') { out.material += custo; return; }
    const svc = l.serviceId ? services.find(s => s.id === l.serviceId) : undefined;
    const base = svc ? directCost(svc.costItems) : 0;
    if (!svc || !base) { out.outro += custo; return; }
    const byKind = costByKind(svc.costItems);
    COST_KINDS.forEach(k => { out[k] += (byKind[k] / base) * custo; });
  });
  COST_KINDS.forEach(k => { out[k] = round2(out[k]); });
  return out;
}

/** Custo realizado da obra por natureza: diárias, folha rateada, contas a pagar vinculadas, saídas de estoque e frota. */
export function saleRealByKind(saleId: string): KindTotals {
  const out = emptyKinds();
  const cats = getCollection('categories');
  active('dailyLogs').filter(l => l.saleId === saleId).forEach(l => { out.mao_obra += dailyLogTotal(l); });
  active('entries').filter(e => e.saleId === saleId && e.tipo === 'pagar' && !e.cancelado && !e.payrollId).forEach(e => {
    const cat = cats.find(c => c.id === e.categoriaId);
    out[e.purchaseId ? 'material' : kindFromCategory(cat?.nome)] += e.valor;
  });
  active('stockMoves').filter(m => m.saleId === saleId && m.tipo === 'saida').forEach(m => { out.material += m.quantidade * m.custoUnitario; });
  // funcionários da folha rateados para a obra e km rodados no diário de bordo
  out.mao_obra += salePayrollCost(saleId);
  out.deslocamento += saleFleetCost(saleId);
  COST_KINDS.forEach(k => { out[k] = round2(out[k]); });
  return out;
}

export interface ObraResult {
  sale: Sale;
  quote?: Quote;
  valor: number;
  orcado: KindTotals;
  real: KindTotals;
  custoOrcado: number;
  custoReal: number;
  margemReal: number;
  margemPct: number;
  recebido: number;
  aReceber: number;
}

export function obraResult(sale: Sale): ObraResult {
  const t = docTotals(sale.lines, sale.descontoValor);
  const orcado = saleBudgetByKind(sale);
  const real = saleRealByKind(sale.id);
  const sum = (k: KindTotals) => round2(COST_KINDS.reduce((s, x) => s + k[x], 0));
  const custoReal = sum(real);
  const ents = active('entries').filter(e => e.saleId === sale.id && e.tipo === 'receber' && !e.cancelado);
  const recebido = round2(ents.filter(e => e.pagoEm).reduce((s, e) => s + e.valor, 0));
  return {
    sale, quote: sale.quoteId ? getCollection('quotes').find(q => q.id === sale.quoteId) : undefined,
    valor: t.total, orcado, real, custoOrcado: sum(orcado), custoReal,
    margemReal: round2(t.total - custoReal), margemPct: t.total ? round2(((t.total - custoReal) / t.total) * 100) : 0,
    recebido, aReceber: round2(Math.max(0, t.total - recebido))
  };
}

// ------------------------------------------------------------------ contratos

export function newContractDraft(): Partial<Contract> {
  return {
    numero: '', clientId: '', titulo: '', inicio: todayIso(), valorMensal: 0, diaVencimento: 10, frequencia: 'mensal',
    indice: 'IPCA', reajustes: [], visitas: 'mensal', status: 'ativo'
  };
}

const FREQ_MONTHS: Record<RecurringRule['frequencia'], number> = { mensal: 1, trimestral: 3, anual: 12 };

/** Conta recorrente (a receber) que fatura o contrato. */
function syncContractBilling(c: Contract): Contract {
  const cat = c.categoriaId ? undefined : ensureCategory('Contratos de manutenção', 'receita', 'receita');
  const prev = c.recurringId ? getCollection('recurring').find(r => r.id === c.recurringId) : undefined;
  const fim = c.status === 'encerrado' ? (c.fim || todayIso()) : c.fim;
  const rule = saveRecurring({
    ...(prev || {}),
    id: prev?.id,
    tipo: 'receber',
    descricao: `Contrato ${c.numero} — ${c.titulo}`,
    valor: round2(c.valorMensal * FREQ_MONTHS[c.frequencia]),
    valorVariavel: false,
    categoriaId: c.categoriaId || cat?.id,
    clientId: c.clientId,
    contaId: c.contaId,
    diaVencimento: c.diaVencimento,
    frequencia: c.frequencia,
    inicio: c.inicio.slice(0, 7),
    fim: fim ? fim.slice(0, 7) : undefined,
    ativo: c.status === 'ativo',
    deletedAt: undefined,
    observacoes: `Gerado pelo contrato ${c.numero}.`
  });
  return c.recurringId === rule.id ? c : upsertRecord('contracts', { ...c, recurringId: rule.id });
}

/** Horizonte das visitas criadas na agenda. */
const visitHorizon = (today = todayIso()) => addDays(today, 95);

/** Visitas preventivas na agenda (id fixo por contrato e data: não duplica entre aparelhos). */
export function syncContractVisits(c: Contract, today = todayIso()): void {
  const dates = c.status === 'ativo' && !c.deletedAt ? visitDates(c, visitHorizon(today)).filter(d => d >= today) : [];
  const existing = active('tasks').filter(t => t.contractId === c.id);
  batch(() => {
    dates.forEach(d => {
      const id = `${c.id}-v-${d}`;
      if (existing.some(t => t.id === id)) return;
      if (getCollection('tasks').some(t => t.id === id)) return; // excluída à mão: não volta
      upsertRecord('tasks', {
        id, titulo: `Visita preventiva — ${c.titulo} (${c.numero})`, vencimento: d, clientId: c.clientId,
        contractId: c.id, responsavel: c.responsavel || undefined, cor: 'verde'
      } as Partial<CrmTask>);
    });
    existing.filter(t => !t.concluidaEm && t.vencimento >= today && !dates.includes(t.vencimento)).forEach(t => removeRecord('tasks', t.id));
  });
}

export function saveContract(c: Partial<Contract>): Contract {
  if (!c.clientId) throw new Error('Escolha o cliente.');
  if (!c.titulo?.trim()) throw new Error('Informe o objeto do contrato.');
  if (!c.inicio) throw new Error('Informe o início.');
  if (c.fim && c.fim < c.inicio) throw new Error('O fim não pode ser antes do início.');
  if (!(Number(c.valorMensal) > 0)) throw new Error('Informe o valor mensal.');
  let saved = upsertRecord('contracts', { reajustes: [], ...c, titulo: c.titulo.trim(), numero: c.numero || nextNumber('contrato') });
  saved = syncContractBilling(saved);
  syncContractVisits(saved);
  return saved;
}

/** Aplica o reajuste: novo valor nas parcelas em aberto do mês atual em diante. */
export function readjustContract(c: Contract, pct: number, data = todayIso(), obs?: string): Contract {
  if (!Number.isFinite(pct) || pct === 0) throw new Error('Informe o percentual do reajuste.');
  const novo = readjusted(c.valorMensal, pct);
  const r: ContractReadjust = { data, pct, valorAnterior: c.valorMensal, valorNovo: novo, indice: c.indice, ...(obs ? { obs } : {}) };
  return saveContract({ ...c, valorMensal: novo, reajustes: [...(c.reajustes || []), r] });
}

export function deleteContract(c: Contract): void {
  batch(() => {
    const rule = c.recurringId ? active('recurring').find(r => r.id === c.recurringId) : undefined;
    if (rule) saveRecurring({ ...rule, ativo: false });
    syncContractVisits({ ...c, status: 'encerrado' });
    removeRecord('contracts', c.id);
  });
}

/** Contratos com algo a fazer: vencendo em 60 dias ou com reajuste no mês. */
export function contractAlerts(today = todayIso()): Array<{ contract: Contract; texto: string }> {
  const out: Array<{ contract: Contract; texto: string }> = [];
  const lim = addDays(today, 60);
  active('contracts').filter(c => c.status === 'ativo').forEach(c => {
    if (c.fim && c.fim >= today && c.fim <= lim) out.push({ contract: c, texto: `vence em ${c.fim.split('-').reverse().join('/')}` });
    if (c.indice !== 'nenhum') {
      const ani = nextAnniversary(c.inicio, today);
      const last = (c.reajustes || []).map(r => r.data).sort().pop() || '';
      if (ani && ani <= addDays(today, 30) && last < addDays(ani, -60)) out.push({ contract: c, texto: `reajuste (${c.indice}) em ${ani.split('-').reverse().join('/')}` });
    }
  });
  return out;
}

/** Na abertura: mantém as visitas dos contratos ativos em dia. */
export function runContracts(): void {
  active('contracts').filter(c => c.status === 'ativo').forEach(c => syncContractVisits(c));
}

/** Contrato que gerou a parcela (pela conta recorrente). */
export function contractOfEntry(e: Pick<FinanceEntry, 'recurringId' | 'contractId'>): Contract | undefined {
  return active('contracts').find(c => (e.contractId && c.id === e.contractId) || (e.recurringId && c.recurringId === e.recurringId));
}

// ------------------------------------------------------------------ comissões

export interface CommissionLine { entry: FinanceEntry; quote: Quote; vendedor: string; pct: number; valor: number }

/** Comissões sobre parcelas recebidas de obras com vendedor. pendentes = ainda não fechadas. */
export function commissionLines(opts: { pendentes?: boolean } = {}): CommissionLine[] {
  const cfg = getSettings().comissao;
  const sales = getCollection('sales');
  const quotes = getCollection('quotes');
  const out: CommissionLine[] = [];
  active('entries').filter(e => e.tipo === 'receber' && e.pagoEm && !e.cancelado && e.saleId).forEach(e => {
    if (opts.pendentes && e.commissionPayoutId) return;
    const sale = sales.find(s => s.id === e.saleId);
    const quote = sale?.quoteId ? quotes.find(q => q.id === sale.quoteId) : undefined;
    if (!quote?.vendedor) return;
    const pct = commissionPct(quote, cfg);
    if (!pct) return;
    const base = e.valorPago ?? e.valor;
    out.push({ entry: e, quote, vendedor: quote.vendedor, pct, valor: commissionValue(base, pct) });
  });
  return out;
}

export function sellers(): string[] {
  const names = new Set<string>();
  active('quotes').forEach(q => { if (q.vendedor) names.add(q.vendedor); });
  active('opportunities').forEach(o => { if (o.responsavel) names.add(o.responsavel); });
  Object.keys(getSettings().comissao?.porVendedor || {}).forEach(n => names.add(n));
  return [...names].sort((a, b) => a.localeCompare(b));
}

/** Fecha as comissões pendentes do vendedor: gera a conta a pagar e marca as parcelas. */
export function closeCommissions(vendedor: string, vencimento = addDays(todayIso(), 5)): CommissionPayout {
  const lines = commissionLines({ pendentes: true }).filter(l => l.vendedor === vendedor);
  if (!lines.length) throw new Error('Nenhuma comissão pendente para este vendedor.');
  const total = round2(lines.reduce((s, l) => s + l.valor, 0));
  const base = round2(lines.reduce((s, l) => s + (l.entry.valorPago ?? l.entry.valor), 0));
  const cat = ensureCategory('Comissões', 'despesa', 'despesa');
  let payout!: CommissionPayout;
  batch(() => {
    payout = upsertRecord('commissionPayouts', {
      numero: nextNumber('comissao'), vendedor, entryIds: lines.map(l => l.entry.id), base, total, data: todayIso()
    } as Partial<CommissionPayout>);
    const entry = upsertRecord('entries', {
      tipo: 'pagar', descricao: `Comissão ${payout.numero} — ${vendedor}`, categoriaId: cat.id, valor: total, vencimento,
      observacoes: `${lines.length} parcela(s) recebida(s), base ${base.toFixed(2)}`
    } as Partial<FinanceEntry>);
    payout = upsertRecord('commissionPayouts', { ...payout, entryId: entry.id });
    lines.forEach(l => upsertRecord('entries', { ...l.entry, commissionPayoutId: payout.id }));
  });
  return payout;
}

export function undoCommissionPayout(p: CommissionPayout): void {
  const pay = p.entryId ? active('entries').find(e => e.id === p.entryId) : undefined;
  if (pay?.pagoEm) throw new Error('A comissão já foi paga: estorne o pagamento antes.');
  batch(() => {
    if (pay) removeRecord('entries', pay.id);
    active('entries').filter(e => e.commissionPayoutId === p.id).forEach(e => upsertRecord('entries', { ...e, commissionPayoutId: undefined }));
    removeRecord('commissionPayouts', p.id);
  });
}

// ------------------------------------------------------------- Simples Nacional

/** Receita recebida nos 12 meses anteriores ao mês (regime de caixa), para a faixa do Simples. */
export function rbt12(ym = todayIso().slice(0, 7)): number {
  const [y, m] = ym.split('-').map(Number);
  const ini = new Date(Date.UTC(y, m - 13, 1)).toISOString().slice(0, 10);
  const fim = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
  const cats = getCollection('categories');
  return round2(active('entries').filter(e => {
    if (e.tipo !== 'receber' || !e.pagoEm || e.cancelado) return false;
    if (e.pagoEm < ini || e.pagoEm > fim) return false;
    const c = cats.find(x => x.id === e.categoriaId);
    return !c || !/rendiment|transfer|aporte|emprest/i.test(c.nome);
  }).reduce((s, e) => s + (e.valorPago ?? e.valor), 0));
}

export function currentSimples(): SimplesEstimate & { rbt12: number } {
  const s = getSettings().simples || { anexo: 'III' as const };
  const r = rbt12();
  return { ...simplesEstimate(r, s.anexo, s.folha12m), rbt12: r };
}

/** Usa a alíquota efetiva estimada na NFS-e (tributos aproximados) e na precificação. */
export function applySimplesRate(efetiva: number): void {
  const st = getSettings();
  saveSettings({
    defaultParams: { ...st.defaultParams, impostosPct: efetiva },
    ...(st.nfse ? { nfse: { ...st.nfse, pTotTribSN: efetiva } } : {})
  });
}
