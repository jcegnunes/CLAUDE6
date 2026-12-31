/**
 * Operações do módulo Gestão (regras de negócio que gravam dados).
 * As telas usam só este arquivo + rules.ts.
 */
import { host, importLocalClients } from './host.platform';
import { categoryNfse } from './serviceCategories';
import { active, batch, configureStore, getCollection, getSettings, importAll as importStore, removeRecord, saveSettings, upsertRecord } from './store';
import { ANDAMENTO_SALE, dailyLogTotal, directCost, docTotals, formatNumber, newId, payrollTotals, round2, splitInstallments, todayIso } from './rules';
import type {
  BaseRecord, CollectionName, Category,DailyLog, ExpenseKind, Opportunity, QuoteLine, FinanceAccount, FinanceEntry, GClient, PaymentMethod, Payroll, Quote, QuoteAndamento, QuoteStatus, Sale, SaleStatus, ServiceItem, ServiceNfseCodes, Supplier, Worker
} from './types';

configureStore({ companyId: () => host.companyId(), userName: () => host.currentUser()?.name || '', userId: () => host.currentUser()?.id || '' });

export { host };
export { active, getCollection, getSettings, saveSettings, removeRecord, upsertRecord, subscribe, exportAll, clearAll } from './store';

/**
 * Restaura um backup do módulo (inclusive o da fase local, app na porta 3030).
 * Os clientes do arquivo vão para o cadastro de clientes da plataforma (módulo
 * "gestao"); se o CNPJ já existir, os registros são religados ao cliente existente.
 */
export function importAll(payload: unknown): { clientes: number } {
  const p = payload as { modulo?: string; data?: Record<string, unknown[]> };
  if (!p || p.modulo !== 'gestao' || !p.data) throw new Error('Arquivo não é um backup do módulo Gestão.');
  const map = importLocalClients((p.data.clients || []) as GClient[]);
  const remap = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(remap);
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      Object.entries(v as Record<string, unknown>).forEach(([k, x]) => {
        out[k] = k === 'clientId' && typeof x === 'string' && map[x] ? map[x] : remap(x);
      });
      return out;
    }
    return v;
  };
  importStore({ ...p, data: { ...(remap(p.data) as Record<string, unknown[]>), clients: [] } });
  return { clientes: Object.keys(map).length };
}

// ------------------------------------------------------------- numeração
export type CounterKey = 'orcamento' | 'venda' | 'fechamento' | 'servico' | 'precificacao' | 'oportunidade' | 'compra' | 'contrato' | 'material' | 'comissao';
const PREFIX: Record<CounterKey, string> = {
  orcamento: 'ORC', venda: 'VND', fechamento: 'DIA', servico: 'SRV', precificacao: 'PRC', oportunidade: 'OPT',
  compra: 'CMP', contrato: 'CTR', material: 'MAT', comissao: 'COM'
};
/** Coleção e campo onde cada número fica (para conferir os números já usados). */
const NUMBERED: Record<CounterKey, { col: CollectionName; field: string }> = {
  orcamento: { col: 'quotes', field: 'numero' }, venda: { col: 'sales', field: 'numero' }, fechamento: { col: 'payrolls', field: 'numero' },
  servico: { col: 'services', field: 'codigo' }, precificacao: { col: 'pricingSheets', field: 'numero' }, oportunidade: { col: 'opportunities', field: 'numero' },
  compra: { col: 'purchases', field: 'numero' }, contrato: { col: 'contracts', field: 'numero' }, material: { col: 'products', field: 'codigo' },
  comissao: { col: 'commissionPayouts', field: 'numero' }
};
const YEARLESS = new Set<CounterKey>(['servico', 'material']);

const formatKey = (key: CounterKey, seq: number, year = new Date().getFullYear()) =>
  (YEARLESS.has(key) ? `${PREFIX[key]}-${String(seq).padStart(3, '0')}` : formatNumber(PREFIX[key], year, seq));

/** Maior sequência já usada (inclusive em registros vindos de outros aparelhos). */
export function maxUsedSeq(key: CounterKey, year = new Date().getFullYear()): number {
  const { col, field } = NUMBERED[key];
  const re = YEARLESS.has(key) ? new RegExp(`^${PREFIX[key]}-(\\d+)$`) : new RegExp(`^${PREFIX[key]}-${year}-(\\d+)$`);
  let max = 0;
  (getCollection(col) as unknown as Array<Record<string, unknown>>).forEach(r => {
    const m = re.exec(String(r[field] || ''));
    if (m) max = Math.max(max, Number(m[1]));
  });
  return max;
}

/**
 * Próximo número: o maior entre o contador e os números já existentes (a
 * sincronização traz os criados em outros aparelhos e o contador é mesclado pelo maior).
 */
export function nextNumber(key: CounterKey): string {
  const s = getSettings();
  const counters = s.counters as Record<string, number | undefined>;
  const seq = Math.max(counters[key] || 0, maxUsedSeq(key)) + 1;
  saveSettings({ counters: { ...s.counters, [key]: seq } });
  return formatKey(key, seq);
}

export interface DuplicateNumber { key: CounterKey; numero: string; ids: string[] }

/** Números repetidos (dois aparelhos sem conexão criaram o mesmo número). */
export function duplicateNumbers(): DuplicateNumber[] {
  const out: DuplicateNumber[] = [];
  (Object.keys(NUMBERED) as CounterKey[]).forEach(key => {
    const { col, field } = NUMBERED[key];
    const by = new Map<string, string[]>();
    (active(col) as unknown as Array<Record<string, unknown>>).forEach(r => {
      const n = String(r[field] || '');
      if (!n) return;
      by.set(n, [...(by.get(n) || []), String(r.id)]);
    });
    by.forEach((ids, numero) => { if (ids.length > 1) out.push({ key, numero, ids }); });
  });
  return out;
}

/**
 * Renumera os repetidos: fica o mais antigo; os outros ganham número novo, menos
 * orçamentos que já saíram para o cliente (enviado/aprovado), que só são avisados.
 */
export function fixDuplicateNumbers(): { renumerados: string[]; pendentes: DuplicateNumber[] } {
  const renumerados: string[] = [];
  const pendentes: DuplicateNumber[] = [];
  duplicateNumbers().forEach(d => {
    const { col, field } = NUMBERED[d.key];
    const recs = (active(col) as unknown as Array<Record<string, unknown> & BaseRecord>)
      .filter(r => d.ids.includes(r.id))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    let blocked = false;
    recs.slice(1).forEach(r => {
      if (d.key === 'orcamento' && r.status !== 'rascunho') { blocked = true; return; }
      const novo = nextNumber(d.key);
      upsertRecord(col, { ...r, [field]: novo } as never);
      renumerados.push(`${d.numero} → ${novo}`);
    });
    if (blocked) pendentes.push(d);
  });
  return { renumerados, pendentes };
}

// -------------------------------------------------------- dados iniciais
const DEFAULT_CATEGORIES: Array<[string, 'receita' | 'despesa']> = [
  ['Venda de serviços', 'receita'],
  ['Outras receitas', 'receita'],
  ['Rendimentos financeiros', 'receita'],
  ['Mão de obra (diárias)', 'despesa'],
  ['Materiais', 'despesa'],
  ['Combustível e deslocamento', 'despesa'],
  ['Aluguel de equipamentos', 'despesa'],
  ['Impostos e taxas', 'despesa'],
  ['Despesas administrativas', 'despesa'],
  ['Serviços de terceiros', 'despesa']
];

/** Cria categorias e a conta "Caixa" na primeira abertura da empresa. */
export function ensureDefaults(): void {
  if (getCollection('categories').length === 0) {
    batch(() => DEFAULT_CATEGORIES.forEach(([nome, tipo]) => upsertRecord('categories', { nome, tipo } as Partial<Category>)));
  }
  if (getCollection('accounts').length === 0) {
    upsertRecord('accounts', { nome: 'Caixa', tipo: 'caixa', saldoInicial: 0, ativo: true } as Partial<FinanceAccount>);
  }
}

export function categoryByName(nome: string): Category | undefined {
  return active('categories').find(c => c.nome === nome);
}

// --------------------------------------------------------------- consultas
export const clientName = (id?: string): string => {
  if (!id) return '—';
  const c = host.findClient(id);
  return c ? (c.nomeFantasia || c.razaoSocial) : '(cliente removido)';
};
export const workerName = (id?: string) => active('workers').find(w => w.id === id)?.nome || getCollection('workers').find(w => w.id === id)?.nome || '—';
export const supplierName = (id?: string) => getCollection('suppliers').find(s => s.id === id)?.nome || '—';
export const categoryName = (id?: string) => getCollection('categories').find(c => c.id === id)?.nome || '—';
export const accountName = (id?: string) => getCollection('accounts').find(c => c.id === id)?.nome || '—';
/** Obra = orçamento aprovado (mostra o número do orçamento). */
export const saleLabel = (id?: string) => {
  const s = getCollection('sales').find(x => x.id === id);
  if (!s) return '—';
  const q = s.quoteId ? getCollection('quotes').find(x => x.id === s.quoteId) : undefined;
  return `${q?.numero || s.numero}${q?.pedido?.numero ? ` · PC ${q.pedido.numero}` : ''} — ${s.titulo}`;
};

/** Números que identificam o pedido do cliente (nº do PC e referências como REQ/OS/contrato). */
export function orderRefs(q: Pick<Quote, 'pedido'>): string[] {
  const p = q.pedido;
  if (!p) return [];
  const partes = (s: string) => (s || '').split(/[^0-9A-Za-z-]+/);
  const all = [p.numero, ...partes(p.numero), ...partes(p.referencias || '')].map(s => (s || '').trim()).filter(s => /\d{3,}/.test(s));
  return [...new Set(all)];
}

export function quoteSale(q: Pick<Quote, 'saleId'>): Sale | undefined {
  return q.saleId ? getCollection('sales').find(s => s.id === q.saleId && !s.deletedAt) : undefined;
}

// -------------------------------------------------------------- cadastros
export const saveClient = (c: Partial<GClient>) => host.saveClient(c as GClient);
export const saveSupplier = (s: Partial<Supplier>) => upsertRecord('suppliers', s);
export const saveWorker = (w: Partial<Worker>) => upsertRecord('workers', w);
/** Salva a conta; só uma pode ser a padrão das propostas. */
export function saveAccount(a: Partial<FinanceAccount>): FinanceAccount {
  let saved!: FinanceAccount;
  batch(() => {
    saved = upsertRecord('accounts', a);
    if (saved.padraoProposta) active('accounts').filter(x => x.id !== saved.id && x.padraoProposta).forEach(x => upsertRecord('accounts', { ...x, padraoProposta: false }));
  });
  return saved;
}

/** Conta cujos dados bancários vão por padrão nas propostas. */
export const defaultProposalAccount = () => active('accounts').find(a => a.padraoProposta && a.ativo !== false);

/** contas com dados para o cliente pagar (banco/agência/conta ou PIX) */
export const accountsWithBankData = () => active('accounts').filter(a => a.ativo !== false && !!(a.pix || a.conta || a.banco));

/**
 * Conta cujos dados bancários vão na proposta: a escolhida no orçamento; senão a
 * marcada como padrão; senão a primeira com dados. Nenhuma se o orçamento oculta.
 */
export function quoteBankAccount(q: Pick<Quote, 'contaBancariaId' | 'ocultarDadosBancarios'>): FinanceAccount | undefined {
  if (q.ocultarDadosBancarios) return undefined;
  const escolhida = q.contaBancariaId ? active('accounts').find(a => a.id === q.contaBancariaId) : undefined;
  return escolhida || defaultProposalAccount() || accountsWithBankData()[0];
}
export const saveCategory = (c: Partial<Category>) => upsertRecord('categories', c);

/**
 * Serviço do catálogo a partir de um orçamento (para conferir e salvar):
 * nome = título, preço = total, custos = itens (serviços do catálogo entram
 * com a composição deles), códigos da NFS-e do serviço de maior valor.
 */
export function serviceFromQuote(q: Pick<Quote, 'titulo' | 'lines' | 'descontoValor' | 'nfse'>): Partial<ServiceItem> {
  const lines = q.lines.filter(l => (l.descricao || '').trim() || Number(l.precoUnitario) > 0);
  const services = active('services');
  const svOf = (id?: string) => (id ? services.find(s => s.id === id) : undefined);
  const costItems = lines.flatMap(l => {
    const sv = svOf(l.serviceId);
    const qtd = Number(l.quantidade) || 0;
    // serviço do catálogo com composição: copia os custos (multiplicados pela quantidade)
    if (sv?.costItems.length && Number(l.custoUnitario) === directCost(sv.costItems)) {
      return sv.costItems.map(c => ({ ...c, id: newId(), quantidade: round2((Number(c.quantidade) || 0) * qtd) }));
    }
    if (!(Number(l.custoUnitario) > 0)) return [];
    return [{ id: newId(), kind: (l.tipo === 'material' ? 'material' : 'outro') as ExpenseKind, descricao: firstLine(l.descricao), unidade: l.unidade || 'un', quantidade: qtd, custoUnitario: round2(Number(l.custoUnitario) || 0) }];
  });
  const codes = quoteNfseCodes({ ...q, lines });
  // categoria, normas e instrumentos: os do serviço do catálogo de maior valor no orçamento
  const base = lines.map(l => ({ v: (Number(l.quantidade) || 0) * (Number(l.precoUnitario) || 0), sv: svOf(l.serviceId) }))
    .filter(x => x.sv).sort((a, b) => b.v - a.v)[0]?.sv;
  return {
    categoria: base?.categoria,
    capa: base?.capa,
    escopo: base?.escopo,
    inspecoes: base?.inspecoes ? [...base.inspecoes] : undefined,
    normas: base?.normas ? [...base.normas] : undefined,
    instrumentos: base?.instrumentos?.map(i => ({ ...i, id: newId() })),
    nome: (q.titulo || '').trim() || firstLine(lines[0]?.descricao || ''),
    descricao: lines.map(l => firstLine(l.descricao)).filter(Boolean).join('; '),
    unidade: 'serviço', costItems, params: { ...getSettings().defaultParams },
    precoVenda: docTotals(q.lines, q.descontoValor).total, ativo: true,
    nfse: codes ? { ...codes } : undefined
  };
}

/** Serviços do catálogo usados no orçamento (sem repetir, na ordem dos itens). */
export function quoteCatalogServices(q: Pick<Quote, 'lines'>): ServiceItem[] {
  const all = active('services');
  const out: ServiceItem[] = [];
  for (const l of q.lines) {
    const sv = l.serviceId ? all.find(s => s.id === l.serviceId) : undefined;
    if (sv && !out.includes(sv)) out.push(sv);
  }
  return out;
}

/** Objetivo sugerido: o objetivo/escopo dos serviços do catálogo usados no orçamento. */
export const quoteObjetivoSugerido = (q: Pick<Quote, 'lines'>): string =>
  quoteCatalogServices(q).map(s => (s.escopo || '').trim()).filter(Boolean).join('\n\n');

/** Normas de todos os serviços do orçamento, sem repetir. */
export const quoteNormas = (q: Pick<Quote, 'lines'>): string[] => [...new Set(quoteCatalogServices(q).flatMap(s => s.normas || []))];

/** Códigos da NFS-e do orçamento: os informados nele; senão os do serviço do catálogo de maior valor. */
/** Códigos da NFS-e do orçamento: os do próprio orçamento; senão os da categoria; senão os do serviço do catálogo de maior valor. */
export function quoteNfseCodes(q: Pick<Quote, 'lines' | 'nfse'> & { categoria?: string }): ServiceNfseCodes | undefined {
  if (q.nfse?.cTribNac) return q.nfse;
  const cat = categoryNfse(q.categoria);
  if (cat) return cat;
  const services = active('services');
  return q.lines.map(l => ({ v: (Number(l.quantidade) || 0) * (Number(l.precoUnitario) || 0), sv: l.serviceId ? services.find(s => s.id === l.serviceId) : undefined }))
    .filter(x => x.sv?.nfse?.cTribNac).sort((a, b) => b.v - a.v)[0]?.sv?.nfse;
}

const firstLine = (t = '') => t.split('\n').map(s => s.trim()).find(Boolean) || '';

export function saveService(s: Partial<ServiceItem>): ServiceItem {
  if (!s.id && !s.codigo) s = { ...s, codigo: nextNumber('servico') };
  return upsertRecord('services', s);
}

// -------------------------------------------------------------- orçamentos
export function newQuoteDraft(): Partial<Quote> {
  const st = getSettings();
  return {
    numero: '', clientId: '', titulo: '', dataEmissao: todayIso(), validadeDias: st.quoteValidadeDias,
    lines: [], descontoValor: 0, condicoesPagamento: st.quoteCondicoes, prazoExecucao: '',
    observacoes: st.quoteObservacoes, status: 'rascunho', statusHistory: [],
    contaBancariaId: defaultProposalAccount()?.id
  };
}

export function saveQuote(q: Partial<Quote>): Quote {
  const data = { ...q };
  // a tela pode ter a versão de antes do vínculo com a oportunidade: mantém o vínculo gravado
  if (!data.opportunityId && data.id) data.opportunityId = getCollection('quotes').find(x => x.id === data.id)?.opportunityId;
  // resposta do cliente pelo link chegou com o orçamento aberto na tela: a versão da tela não apaga a resposta
  const gravado = data.id ? getCollection('quotes').find(x => x.id === data.id) : undefined;
  if (gravado?.aprovacaoCliente && gravado.aprovacaoCliente.token !== data.aprovacaoCliente?.token) {
    data.aprovacaoCliente = gravado.aprovacaoCliente;
    data.linkAprovacao = gravado.linkAprovacao;
    if (gravado.status === 'aprovado' || gravado.status === 'recusado') {
      Object.assign(data, { status: gravado.status, saleId: gravado.saleId, statusHistory: gravado.statusHistory, motivoPerda: gravado.motivoPerda, motivoPerdaObs: gravado.motivoPerdaObs });
    }
  }
  if (!data.numero) data.numero = nextNumber('orcamento');
  if (!data.statusHistory?.length) data.statusHistory = [{ status: data.status || 'rascunho', at: new Date().toISOString(), by: host.currentUser()?.name }];
  const saved = upsertRecord('quotes', data);
  // orçamento aprovado: a obra acompanha cliente, título e itens
  const sale = quoteSale(saved);
  if (sale) upsertRecord('sales', { ...sale, clientId: saved.clientId, titulo: saved.titulo, categoria: saved.categoria, lines: saved.lines.map(l => ({ ...l })), descontoValor: saved.descontoValor });
  return syncOpportunity(saved);
}

export function setQuoteStatus(q: Quote, status: QuoteStatus): Quote {
  return syncOpportunity(upsertRecord('quotes', { ...q, status, statusHistory: [...(q.statusHistory || []), { status, at: new Date().toISOString(), by: host.currentUser()?.name }] }));
}

/**
 * O funil comercial acompanha o orçamento:
 * - orçamento novo (rascunho/enviado) sem oportunidade: cria uma na etapa Proposta;
 * - algum orçamento da oportunidade aprovado: Ganho (valor = soma dos aprovados);
 * - todos reprovados/cancelados (ao menos um reprovado): Perdido, com o motivo do orçamento;
 * - senão: vai para Proposta (se estava antes dela ou fechada) e o valor acompanha o orçamento.
 */
export function syncOpportunity(q: Quote): Quote {
  const total = (x: Quote) => docTotals(x.lines || [], x.descontoValor || 0).total;
  const opp = q.opportunityId ? active('opportunities').find(o => o.id === q.opportunityId) : undefined;
  if (!opp) {
    if (q.opportunityId || (q.status !== 'rascunho' && q.status !== 'enviado')) return q;
    const novo = upsertRecord('opportunities', {
      numero: nextNumber('oportunidade'), titulo: q.titulo || `Orçamento ${q.numero}`, clientId: q.clientId || undefined, categoria: q.categoria,
      etapa: 'proposta', valorPrevisto: total(q), responsavel: host.currentUser()?.name || undefined
    } as Partial<Opportunity>);
    return upsertRecord('quotes', { ...q, opportunityId: novo.id });
  }
  const quotes = active('quotes').filter(x => x.opportunityId === opp.id);
  const hoje = todayIso();
  let patch: Partial<Opportunity> = {};
  const aprovados = quotes.filter(x => x.status === 'aprovado');
  const reprovados = quotes.filter(x => x.status === 'recusado');
  if (aprovados.length) {
    patch = { etapa: 'ganho', valorPrevisto: round2(aprovados.reduce((a, x) => a + total(x), 0)), fechadaEm: opp.etapa === 'ganho' ? opp.fechadaEm : hoje, motivoPerda: undefined, motivoPerdaObs: undefined };
  } else if (reprovados.length && quotes.every(x => x.status === 'recusado' || x.status === 'cancelado')) {
    const ult = [...reprovados].sort((a, b) => (a.updatedAt || '').localeCompare(b.updatedAt || '')).pop()!;
    patch = { etapa: 'perdido', fechadaEm: opp.etapa === 'perdido' ? opp.fechadaEm : hoje, motivoPerda: ult.motivoPerda || opp.motivoPerda, motivoPerdaObs: ult.motivoPerdaObs || opp.motivoPerdaObs };
  } else if (q.status === 'rascunho' || q.status === 'enviado') {
    const voltar = opp.etapa === 'ganho' || opp.etapa === 'perdido' || opp.etapa === 'contato' || opp.etapa === 'visita';
    patch = { valorPrevisto: total(q), ...(voltar ? { etapa: 'proposta' as const, fechadaEm: undefined } : {}) };
    if (!opp.clientId && q.clientId) patch.clientId = q.clientId;
  }
  if (!opp.categoria && q.categoria) patch.categoria = q.categoria;
  const muda = (Object.keys(patch) as Array<keyof Opportunity>).some(k => patch[k] !== opp[k]);
  if (muda) upsertRecord('opportunities', { ...opp, ...patch });
  return q;
}

/** Cópia do orçamento (ex.: revisão): continua na mesma oportunidade. */
export function duplicateQuote(q: Quote): Quote {
  const draft = newQuoteDraft();
  return saveQuote({
    ...draft, opportunityId: q.opportunityId, clientId: q.clientId, titulo: q.titulo + ' (cópia)', lines: q.lines.map(l => ({ ...l, id: newId() })),
    descontoValor: q.descontoValor, condicoesPagamento: q.condicoesPagamento, prazoExecucao: q.prazoExecucao, observacoes: q.observacoes
  });
}

/** Aprova o orçamento e cria a obra (execução, parcelas e custos reais) uma única vez. */
export function approveQuote(q: Quote): { quote: Quote; sale: Sale } {
  if (q.saleId) {
    const existing = getCollection('sales').find(s => s.id === q.saleId && !s.deletedAt);
    if (existing) return { quote: q, sale: existing };
  }
  let sale!: Sale;
  let quote!: Quote;
  batch(() => {
    sale = upsertRecord('sales', {
      numero: nextNumber('venda'), clientId: q.clientId, quoteId: q.id, titulo: q.titulo, categoria: q.categoria, dataVenda: todayIso(),
      lines: q.lines.map(l => ({ ...l })), descontoValor: q.descontoValor, status: 'aberta',
      observacoes: [q.condicoesPagamento && `Condições: ${q.condicoesPagamento}`, q.prazoExecucao && `Prazo: ${q.prazoExecucao}`].filter(Boolean).join('\n')
    } as Partial<Sale>);
    quote = upsertRecord('quotes', {
      ...q, status: 'aprovado', saleId: sale.id,
      statusHistory: [...(q.statusHistory || []), { status: 'aprovado', at: new Date().toISOString(), by: host.currentUser()?.name }]
    });
    // diárias lançadas pela agenda antes da aprovação passam a contar na obra
    active('dailyLogs').filter(l => l.quoteId === q.id && !l.saleId).forEach(l => upsertRecord('dailyLogs', { ...l, saleId: sale.id }));
  });
  syncOpportunity(quote);
  return { quote, sale };
}

// ------------------------------------------------------------------ vendas
export function newSaleDraft(): Partial<Sale> {
  return { numero: '', clientId: '', titulo: '', dataVenda: todayIso(), lines: [], descontoValor: 0, status: 'aberta', observacoes: '' };
}

/** Mudança de status da obra com as datas: início ao entrar em execução, conclusão ao terminar o serviço. */
/**
 * Cancela a obra (orçamento aprovado): as parcelas a receber dela que ainda
 * não foram pagas são canceladas; as já recebidas ficam como estão.
 */
export function cancelSale(sale: Sale): { parcelasCanceladas: number } {
  let parcelasCanceladas = 0;
  batch(() => {
    for (const e of active('entries').filter(x => x.saleId === sale.id && x.tipo === 'receber' && !x.pagoEm && !x.cancelado)) {
      upsertRecord('entries', { ...e, cancelado: true }); parcelasCanceladas++;
    }
    upsertRecord('sales', { ...sale, status: 'cancelada' });
  });
  return { parcelasCanceladas };
}

export function saleStatusPatch(sale: Pick<Sale, 'dataInicio' | 'dataConclusao'>, st: SaleStatus): Partial<Sale> {
  const hoje = todayIso();
  const terminou = st === 'aguardando_pagamento' || st === 'concluida';
  return {
    status: st,
    ...((st === 'em_execucao' || terminou) && !sale.dataInicio ? { dataInicio: hoje } : {}),
    ...(terminou && !sale.dataConclusao ? { dataConclusao: hoje } : {})
  };
}

/**
 * Muda o status do orçamento. A partir de "Aprovado" o orçamento é aprovado
 * (cria a obra, uma vez) e o status vai para a obra. Não volta para
 * "Aguardando aprovação" depois de aprovado.
 */
export function setQuoteAndamento(q: Quote, a: QuoteAndamento): { quote: Quote; sale?: Sale } {
  const jaAprovado = 'Este orçamento já foi aprovado e tem obra. Para desfazer, cancele a obra.';
  if (a === 'reprovado') {
    if (q.status === 'aprovado') throw new Error(jaAprovado);
    return { quote: q.status === 'recusado' ? q : setQuoteStatus(q, 'recusado') };
  }
  if (a === 'aguardando_aprovacao') {
    if (q.status === 'aprovado') throw new Error(jaAprovado);
    if (q.status !== 'recusado') return { quote: q };
    // reprovado → volta ao estado anterior (enviado, se já tinha sido enviado; senão rascunho)
    const antes = (q.statusHistory || []).some(h => h.status === 'enviado') ? 'enviado' : 'rascunho';
    return { quote: setQuoteStatus(q, antes) };
  }
  let out!: { quote: Quote; sale: Sale };
  batch(() => {
    const r = q.status === 'aprovado' && quoteSale(q) ? { quote: q, sale: quoteSale(q)! } : approveQuote(q);
    const sale = upsertRecord('sales', { ...r.sale, ...saleStatusPatch(r.sale, ANDAMENTO_SALE[a]) });
    out = { quote: r.quote, sale };
  });
  return out;
}

export function saveSale(s: Partial<Sale>): Sale {
  return upsertRecord('sales', { ...s, numero: s.numero || nextNumber('venda') });
}

export function saleEntries(saleId: string): FinanceEntry[] {
  return active('entries').filter(e => e.saleId === saleId);
}

/** Custos reais lançados na venda: contas a pagar vinculadas + diárias trabalhadas nela. */
export function saleRealCost(saleId: string): { pagar: number; diarias: number; estoque: number; total: number } {
  const pagar = active('entries').filter(e => e.saleId === saleId && e.tipo === 'pagar' && !e.cancelado && !e.payrollId).reduce((s, e) => s + e.valor, 0);
  const diarias = active('dailyLogs').filter(l => l.saleId === saleId).reduce((s, l) => s + dailyLogTotal(l), 0);
  // materiais tirados do estoque para esta obra (pelo custo médio da saída)
  const estoque = active('stockMoves').filter(m => m.saleId === saleId && m.tipo === 'saida').reduce((s, m) => s + m.quantidade * m.custoUnitario, 0);
  const r = (n: number) => Math.round(n * 100) / 100;
  return { pagar: r(pagar), diarias: r(diarias), estoque: r(estoque), total: r(pagar + diarias + estoque) };
}

/** Gera as parcelas a receber da venda. */
export function generateReceivables(sale: Sale, opts: { parcelas: number; primeiroVencimento: string; intervalo: number | 'mensal'; contaId?: string; valor?: number }): FinanceEntry[] {
  const total = opts.valor ?? docTotals(sale.lines, sale.descontoValor).total;
  const cat = categoryByName('Venda de serviços');
  const parts = splitInstallments(total, opts.parcelas, opts.primeiroVencimento, opts.intervalo);
  const out: FinanceEntry[] = [];
  batch(() => {
    parts.forEach(p => out.push(upsertRecord('entries', {
      tipo: 'receber', descricao: saleLabel(sale.id), clientId: sale.clientId, saleId: sale.id,
      categoriaId: cat?.id, valor: p.valor, vencimento: p.vencimento, parcela: p.parcela, contaId: opts.contaId
    } as Partial<FinanceEntry>)));
  });
  return out;
}

// -------------------------------------------------------------- financeiro
export function saveEntries(base: Partial<FinanceEntry>, opts?: { parcelas: number; intervalo: number | 'mensal' }): FinanceEntry[] {
  if (!opts || opts.parcelas <= 1 || base.id) return [upsertRecord('entries', base)];
  const parts = splitInstallments(base.valor || 0, opts.parcelas, base.vencimento || todayIso(), opts.intervalo);
  const out: FinanceEntry[] = [];
  batch(() => parts.forEach(p => out.push(upsertRecord('entries', { ...base, id: undefined, valor: p.valor, vencimento: p.vencimento, parcela: p.parcela }))));
  return out;
}

export function settleEntry(e: FinanceEntry, b: { pagoEm: string; valorPago: number; jurosMulta: number; desconto: number; formaPagamento: PaymentMethod; contaId?: string }): FinanceEntry {
  const saved = upsertRecord('entries', { ...e, ...b });
  if (e.payrollId) {
    const p = getCollection('payrolls').find(x => x.id === e.payrollId);
    if (p) upsertRecord('payrolls', { ...p, pagoEm: b.pagoEm, formaPagamento: b.formaPagamento });
  }
  return saved;
}

/**
 * Baixa de várias contas de uma vez: cada uma pelo seu valor, na mesma data e forma.
 * contaId vazio = mantém a conta de cada lançamento. Já pagas ou canceladas ficam de fora.
 */
export function settleEntries(list: FinanceEntry[], b: { pagoEm: string; formaPagamento: PaymentMethod; contaId?: string }): FinanceEntry[] {
  const out: FinanceEntry[] = [];
  batch(() => {
    for (const e of list) {
      const atual = getCollection('entries').find(x => x.id === e.id) || e;
      if (atual.pagoEm || atual.cancelado) continue;
      out.push(settleEntry(atual, { pagoEm: b.pagoEm, valorPago: atual.valor, jurosMulta: 0, desconto: 0, formaPagamento: b.formaPagamento, contaId: b.contaId || atual.contaId }));
    }
  });
  return out;
}

export function reopenEntry(e: FinanceEntry): FinanceEntry {
  const saved = upsertRecord('entries', { ...e, pagoEm: undefined, valorPago: undefined, jurosMulta: undefined, desconto: undefined, formaPagamento: undefined });
  if (e.payrollId) {
    const p = getCollection('payrolls').find(x => x.id === e.payrollId);
    if (p) upsertRecord('payrolls', { ...p, pagoEm: undefined, formaPagamento: undefined });
  }
  return saved;
}

export function accountBalance(accountId: string): number {
  const acc = getCollection('accounts').find(a => a.id === accountId);
  const moves = active('entries').filter(e => e.contaId === accountId && e.pagoEm && !e.cancelado)
    .reduce((s, e) => s + (e.tipo === 'receber' ? 1 : -1) * (typeof e.valorPago === 'number' ? e.valorPago : e.valor), 0);
  return Math.round(((acc?.saldoInicial || 0) + moves) * 100) / 100;
}

// ----------------------------------------------------------------- diárias
export const saveDailyLog = (l: Partial<DailyLog>) => upsertRecord('dailyLogs', l);

/** Lança a mesma diária para vários profissionais (equipe do dia). */
export function saveDailyLogsForTeam(workerIds: string[], base: Omit<Partial<DailyLog>, 'workerId' | 'valorDiaria'>): DailyLog[] {
  const out: DailyLog[] = [];
  batch(() => workerIds.forEach(wid => {
    const w = active('workers').find(x => x.id === wid);
    out.push(upsertRecord('dailyLogs', {
      ...base, workerId: wid, valorDiaria: w?.valorDiaria || 0,
      // sem valor informado: usa o transporte/refeição padrão do cadastro de cada profissional
      transporte: base.transporte ?? round2(w?.valorTransporte || 0),
      refeicao: base.refeicao ?? round2(w?.valorRefeicao || 0)
    } as Partial<DailyLog>));
  }));
  return out;
}

export function openLogs(workerId: string, start: string, end: string): DailyLog[] {
  return active('dailyLogs').filter(l => l.workerId === workerId && !l.payrollId && l.data >= start && l.data <= end).sort((a, b) => a.data.localeCompare(b.data));
}

/**
 * Fechamento das diárias de um profissional no período: marca as diárias,
 * cria o recibo e o lançamento em contas a pagar (já pago, se informado).
 */
export function closePayroll(workerId: string, start: string, end: string, opts: { vencimento: string; pagarAgora?: { pagoEm: string; formaPagamento: PaymentMethod; contaId?: string } }): Payroll {
  const logs = openLogs(workerId, start, end);
  if (logs.length === 0) throw new Error('Nenhuma diária em aberto para este profissional no período.');
  const t = payrollTotals(logs);
  const worker = active('workers').find(w => w.id === workerId);
  const cat = categoryByName('Mão de obra (diárias)');
  let payroll!: Payroll;
  batch(() => {
    const id = newId();
    const numero = nextNumber('fechamento');
    const entry = upsertRecord('entries', {
      tipo: 'pagar', descricao: `Diárias ${numero} — ${worker?.nome || ''}`, workerId, payrollId: id, categoriaId: cat?.id,
      valor: t.total, vencimento: opts.vencimento,
      ...(opts.pagarAgora ? { pagoEm: opts.pagarAgora.pagoEm, valorPago: t.total, formaPagamento: opts.pagarAgora.formaPagamento, contaId: opts.pagarAgora.contaId } : {})
    } as Partial<FinanceEntry>);
    payroll = upsertRecord('payrolls', {
      id, numero, workerId, periodoInicio: start, periodoFim: end, logIds: logs.map(l => l.id),
      totalDiarias: t.totalDiarias, totalTransporte: t.totalTransporte, totalRefeicao: t.totalRefeicao, totalAdicionais: t.totalAdicionais, totalDescontos: t.totalDescontos, total: t.total,
      entryId: entry.id, pagoEm: opts.pagarAgora?.pagoEm, formaPagamento: opts.pagarAgora?.formaPagamento
    } as Partial<Payroll>);
    logs.forEach(l => upsertRecord('dailyLogs', { ...l, payrollId: id }));
  });
  return payroll;
}

/** Desfaz o fechamento: libera as diárias e exclui o lançamento. */
export function undoPayroll(p: Payroll): void {
  batch(() => {
    active('dailyLogs').filter(l => l.payrollId === p.id).forEach(l => upsertRecord('dailyLogs', { ...l, payrollId: undefined }));
    if (p.entryId) removeRecord('entries', p.entryId);
    removeRecord('payrolls', p.id);
  });
}

// ------------------------------------------- fichas de precificação (planilha)
import { calcSheet, dailyLogTotal as logTotal, lineKind } from './rules';
import type { PricingSheet, SheetRealized } from './types';

export function newSheetDraft(): Partial<PricingSheet> {
  const st = getSettings();
  return {
    numero: '', data: todayIso(), status: 'em_elaboracao', clientId: '', condPagamento: st.quoteCondicoes, responsavel: '', email: '', descricao: '',
    dias: 1, ajudantes: 0, engenheiros: 1, kmDia: 0, visitas: 0,
    ref: { ...st.sheetRef }, materiais: 0, locacoes: 0, pct: { ...st.sheetPct }, observacao: '',
    realizado: { materiais: 0, maoObraTerceira: 0, maoObraEngenharia: 0, despesasOperacionais: 0 }
  };
}

export function saveSheet(s: Partial<PricingSheet>): PricingSheet {
  return upsertRecord('pricingSheets', { ...s, numero: s.numero || nextNumber('precificacao') });
}

export function duplicateSheet(s: PricingSheet): PricingSheet {
  const { id: _id, numero: _n, quoteId: _q, saleId: _s, createdAt: _c, updatedAt: _u, ...rest } = s;
  return saveSheet({ ...rest, data: todayIso(), status: 'em_elaboracao', descricao: s.descricao + ' (cópia)', realizado: { materiais: 0, maoObraTerceira: 0, maoObraEngenharia: 0, despesasOperacionais: 0 } });
}

/** Linha de materiais criada pela ficha (versões antigas lançavam "Materiais" em verba): é refeita, não mantida. */
export const isSheetMaterialLine = (l: QuoteLine) => !!l.fromSheet || (l.unidade === 'vb' && /^Materiais( e locações)?$/.test(l.descricao.trim()));

/** Ficha de precificação que gerou o orçamento (se houver). */
export function sheetForQuote(quoteId?: string): PricingSheet | undefined {
  return quoteId ? active('pricingSheets').find(s => s.quoteId === quoteId) : undefined;
}

/** Cria ou atualiza o orçamento com o valor da proposta da ficha (aprovado: a obra acompanha). */
export function quoteFromSheet(s: PricingSheet): Quote {
  const c = calcSheet(s);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const existing = s.quoteId ? getCollection('quotes').find(q => q.id === s.quoteId && !q.deletedAt) : undefined;
  // o valor da proposta (materiais da ficha inclusos) vai todo como prestação de serviço; o custo
  // continua com os materiais, para a margem. Material só aparece se for incluído no próprio orçamento.
  const lines: QuoteLine[] = [
    { id: newId(), tipo: 'servico', descricao: s.descricao || 'Serviço', unidade: 'serviço', quantidade: 1, precoUnitario: r2(c.valorProposta), custoUnitario: r2(c.subtotal), fromSheet: true },
    ...(existing?.lines || []).filter(l => lineKind(l) === 'material' && !isSheetMaterialLine(l))
  ];
  const quote = existing
    ? saveQuote({ ...existing, clientId: s.clientId, titulo: s.descricao, categoria: s.categoria || existing.categoria, lines, condicoesPagamento: s.condPagamento })
    : saveQuote({ ...newQuoteDraft(), clientId: s.clientId, titulo: s.descricao, categoria: s.categoria, dataEmissao: s.data, lines, condicoesPagamento: s.condPagamento, observacoes: s.observacao || getSettings().quoteObservacoes,
      // forma de pagamento padrão do cliente (o texto já veio na ficha)
      ...(host.findClient(s.clientId)?.pagamento ? { pagamento: { ...host.findClient(s.clientId)!.pagamento! } } : {}) });
  upsertRecord('pricingSheets', { ...s, quoteId: quote.id });
  return quote;
}

/**
 * Despesas realizadas a partir da venda vinculada: diárias trabalhadas → mão de obra
 * terceira; contas a pagar da categoria Materiais → materiais; demais → operacionais.
 * Mão de obra de engenharia fica como está (lançamento manual).
 */
export function realizedFromSale(saleId: string, current: SheetRealized, quoteId?: string): SheetRealized {
  const matCat = categoryByName('Materiais')?.id;
  const pagar = active('entries').filter(e => e.saleId === saleId && e.tipo === 'pagar' && !e.cancelado && !e.payrollId);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    materiais: r2(pagar.filter(e => e.categoriaId === matCat).reduce((a, e) => a + e.valor, 0)),
    maoObraTerceira: r2(active('dailyLogs').filter(l => l.saleId === saleId || (quoteId && l.quoteId === quoteId)).reduce((a, l) => a + logTotal(l), 0)),
    maoObraEngenharia: current.maoObraEngenharia,
    despesasOperacionais: r2(pagar.filter(e => e.categoriaId !== matCat).reduce((a, e) => a + e.valor, 0))
  };
}

// ------------------------------------------------------------ recorrentes
import { dueDateIn, monthLabel, recurringMonths } from './rules';
import type { RecurringRule } from './types';

/** Até que mês os lançamentos recorrentes ficam gerados (mês atual + 2: entra na previsão do caixa). */
export function recurringHorizon(today = todayIso()): string {
  return addMonthsYm(today.slice(0, 7), 2);
}
const addMonthsYm = (ym: string, n: number) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };

/**
 * Deixa os lançamentos da conta recorrente em dia: cria os meses que faltam até o
 * horizonte, atualiza os que ainda não foram pagos (do mês atual em diante) e
 * remove os futuros em aberto se a conta foi pausada/encerrada. Pagos nunca mudam.
 */
/** atualizarAbertos: só quando a própria conta recorrente foi editada (correções feitas à mão num mês são mantidas). */
export function syncRecurring(rule: RecurringRule, today = todayIso(), atualizarAbertos = false): void {
  const mesAtual = today.slice(0, 7);
  const meses = rule.ativo && !rule.deletedAt ? recurringMonths(rule, recurringHorizon(today)) : [];
  const existentes = active('entries').filter(e => e.recurringId === rule.id);
  const porMes = new Map(existentes.map(e => [e.competencia || e.vencimento.slice(0, 7), e]));
  const dados = (ym: string): Partial<FinanceEntry> => ({
    tipo: rule.tipo, descricao: `${rule.descricao} — ${monthLabel(ym)}`, categoriaId: rule.categoriaId, supplierId: rule.supplierId, clientId: rule.clientId,
    contaId: rule.contaId, valor: rule.valor, vencimento: dueDateIn(ym, rule.diaVencimento), recurringId: rule.id, competencia: ym,
    observacoes: rule.valorVariavel ? 'Valor estimado (conta recorrente de valor variável): confira antes de pagar.' : rule.observacoes || undefined
  });
  batch(() => {
    for (const ym of meses) {
      const e = porMes.get(ym);
      // id fixo por conta + mês: dois aparelhos gerando o mesmo mês não duplicam o lançamento
      if (!e) upsertRecord('entries', { ...dados(ym), id: `${rule.id}-${ym}`, deletedAt: undefined });
      else if (atualizarAbertos && !e.pagoEm && !e.cancelado && ym >= mesAtual) upsertRecord('entries', { ...e, ...dados(ym), id: e.id });
    }
    for (const e of existentes) {
      const ym = e.competencia || e.vencimento.slice(0, 7);
      if (!meses.includes(ym) && !e.pagoEm && ym >= mesAtual) removeRecord('entries', e.id);
    }
  });
}

export function saveRecurring(r: Partial<RecurringRule>): RecurringRule {
  const saved = upsertRecord('recurring', r);
  syncRecurring(saved, todayIso(), true);
  return saved;
}

/** Exclui a conta recorrente: some com os lançamentos futuros em aberto; os pagos ficam. */
export function deleteRecurring(r: RecurringRule): void {
  batch(() => { removeRecord('recurring', r.id); syncRecurring({ ...r, ativo: false }); });
}

/** Na abertura do sistema: gera os meses novos de todas as recorrentes. */
export function runRecurring(): void {
  active('recurring').forEach(r => syncRecurring(r));
}

// ------------------------------------------- mão de obra das atividades (agenda)
import type { CrmTask } from './types';
import { addDays } from './rules';

const taskLogDescription = (t: Pick<CrmTask, 'titulo'>, quote?: Pick<Quote, 'numero'>) => (quote ? `${t.titulo} — ${quote.numero}` : t.titulo);

/** Dias que a atividade ocupa (do primeiro ao último dia). */
export function taskDays(t: Pick<CrmTask, 'vencimento' | 'ate'>): string[] {
  const fim = t.ate && t.ate > t.vencimento ? t.ate : t.vencimento;
  const out: string[] = [];
  for (let d = t.vencimento; d <= fim && out.length < 366; d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * Atividade com colaboradores (com ou sem orçamento): lança uma diária por colaborador e dia
 * em Diárias de mão de obra (valores do cadastro). Diárias já lançadas são mantidas como
 * estão (podem ter sido ajustadas); as que deixaram de valer são excluídas, exceto as já pagas.
 * Depois atualiza a mão de obra realizada na planilha de precificação do orçamento.
 */
export function syncTaskLabor(t: CrmTask): DailyLog[] {
  const quote = t.quoteId ? active('quotes').find(q => q.id === t.quoteId) : undefined;
  const quero = !t.deletedAt ? (t.colaboradores || []).flatMap(workerId => taskDays(t).map(data => ({ workerId, data }))) : [];
  const atuais = active('dailyLogs').filter(l => l.taskId === t.id);
  const chave = (x: { workerId: string; data: string }) => `${x.workerId}|${x.data}`;
  const querSet = new Set(quero.map(chave));
  const quotesAfetados = new Set([t.quoteId, ...atuais.map(l => l.quoteId)].filter(Boolean) as string[]);
  const out: DailyLog[] = [];
  batch(() => {
    for (const l of atuais) {
      if (!querSet.has(chave(l)) || l.quoteId !== quote?.id) { if (!l.payrollId) removeRecord('dailyLogs', l.id); }
      else {
        const descricao = taskLogDescription(t, quote);
        // diária ainda não paga acompanha a obra e o título da atividade
        out.push(l.payrollId || (l.saleId === quote?.saleId && l.descricao === descricao) ? l : upsertRecord('dailyLogs', { ...l, saleId: quote?.saleId, descricao }));
      }
    }
    const ja = new Set(out.map(chave));
    for (const x of quero) {
      if (ja.has(chave(x))) continue;
      const w = active('workers').find(k => k.id === x.workerId);
      out.push(upsertRecord('dailyLogs', {
        workerId: x.workerId, data: x.data, quantidade: 1, valorDiaria: w?.valorDiaria || 0,
        transporte: round2(w?.valorTransporte || 0), refeicao: round2(w?.valorRefeicao || 0), adicionais: 0, descontos: 0,
        saleId: quote?.saleId, quoteId: quote?.id, taskId: t.id,
        descricao: taskLogDescription(t, quote)
      } as Partial<DailyLog>));
    }
    quotesAfetados.forEach(qid => syncSheetLabor(qid));
  });
  return out;
}

/** Mão de obra das diárias do orçamento (lançadas pela agenda ou na obra dele). */
export function quoteLaborTotal(quoteId: string): number {
  const saleId = active('quotes').find(q => q.id === quoteId)?.saleId;
  return round2(active('dailyLogs').filter(l => l.quoteId === quoteId || (saleId && l.saleId === saleId)).reduce((a, l) => a + logTotal(l), 0));
}

/** Atualiza "Mão de obra terceira" realizada na planilha de precificação do orçamento. */
export function syncSheetLabor(quoteId: string): void {
  const s = sheetForQuote(quoteId);
  if (!s) return;
  const total = quoteLaborTotal(quoteId);
  if (round2(s.realizado?.maoObraTerceira || 0) !== total) upsertRecord('pricingSheets', { ...s, realizado: { ...s.realizado, maoObraTerceira: total } });
}

// ------------------------------------------- NFS-e emitida a partir do orçamento
import { paymentDays, quoteAndamento } from './rules';
import type { NfseNote } from './types';

/**
 * NFS-e autorizada de um orçamento:
 * - o orçamento vai para "Aguardando pagamento" (aprovando antes, se preciso; Concluído fica);
 * - as contas a receber passam a ser as da nota: o valor líquido da nota dividido pela forma
 *   de pagamento do orçamento, com os prazos contados da data de emissão. Parcelas em aberto
 *   da obra que ainda não eram de nenhuma nota (o plano antes do faturamento) saem; pagas ficam.
 * Roda uma vez por nota.
 */
export function applyQuoteNfse(note: NfseNote): FinanceEntry[] {
  const quote = note.quoteId ? active('quotes').find(q => q.id === note.quoteId) : undefined;
  if (!quote || note.status !== 'autorizada') return [];
  if (active('entries').some(e => e.nfseId === note.id)) return [];
  const out: FinanceEntry[] = [];
  batch(() => {
    const atual = quoteAndamento(quote, quoteSale(quote)?.status);
    const r = atual === 'aguardando_pagamento' || atual === 'concluido' ? { quote, sale: quoteSale(quote) } : setQuoteAndamento(quote, 'aguardando_pagamento');
    const sale = r.sale;
    const emissao = (note.dataEmissao || todayIso()).slice(0, 10);
    const nf = note.numero ? `NFS-e ${note.numero}` : `DPS ${note.nDPS}`;
    const notaDaFatura = (e: FinanceEntry) => active('invoices').some(i => i.entryId === e.id && i.nfseId !== note.id);
    for (const e of active('entries')) {
      const daObra = sale ? e.saleId === sale.id : e.clientId === quote.clientId && e.documento === nf;
      if (e.tipo === 'receber' && daObra && !e.pagoEm && !e.cancelado && !e.nfseId && !notaDaFatura(e)) removeRecord('entries', e.id);
    }
    const dias = paymentDays(quote.pagamento || { tipo: 'avista' });
    const partes = splitInstallments(round2(note.valorLiquido || note.valorServico), dias.length, emissao, 1);
    const obs = [note.ambiente === 2 ? 'NFS-e de homologação (teste, sem valor fiscal).' : '', quote.pagamento ? `Prazo do orçamento ${quote.numero}, contado da emissão da nota (${emissao.split('-').reverse().join('/')}).` : ''].filter(Boolean).join(' ');
    partes.forEach((p, i) => out.push(upsertRecord('entries', {
      tipo: 'receber', descricao: `${nf} — ${sale ? saleLabel(sale.id) : quote.numero}`, clientId: quote.clientId, saleId: sale?.id,
      categoriaId: categoryByName('Venda de serviços')?.id, documento: nf, valor: p.valor, vencimento: addDays(emissao, dias[i]), parcela: p.parcela,
      contaId: quote.contaBancariaId, nfseId: note.id, observacoes: obs || undefined
    } as Partial<FinanceEntry>)));
    const inv = note.invoiceId ? active('invoices').find(i => i.id === note.invoiceId) : undefined;
    if (inv && out[0]) upsertRecord('invoices', { ...inv, entryId: out[0].id });
    if (out[0]) upsertRecord('nfse', { ...note, entryId: out[0].id });
  });
  return out;
}
