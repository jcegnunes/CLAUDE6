/**
 * Regras do módulo Gestão (funções puras, cobertas por testes).
 */
import type {
  CostItem, DailyLog, EntryType, FinanceAccount, FinanceEntry, PaymentTerm, PricingParams, Quote, QuoteAndamento, QuoteLine, QuoteStatus, SaleStatus, ExpenseKind, PaymentMethod
} from './types';

// ------------------------------------------------------------------ utilidades

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export function money(n: number | undefined | null): string {
  return brl.format(Number.isFinite(n as number) ? (n as number) : 0);
}

export function pct(n: number): string {
  return `${(Number.isFinite(n) ? n : 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
}

export function dateBr(iso?: string): string {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
}

/** Soma dias a uma data ISO (yyyy-mm-dd), sem problema de fuso. */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Soma meses mantendo o dia (31/01 + 1 mês = 28 ou 29/02). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export function formatNumber(prefix: string, year: number, seq: number): string {
  return `${prefix}-${year}-${String(seq).padStart(4, '0')}`;
}

// ---------------------------------------------------------------- precificação

export const EXPENSE_KIND_LABEL: Record<ExpenseKind, string> = {
  mao_obra: 'Mão de obra',
  material: 'Material',
  equipamento: 'Equipamento',
  deslocamento: 'Deslocamento',
  terceiro: 'Terceirizado',
  outro: 'Outro'
};

export function costItemTotal(i: CostItem): number {
  return round2((Number(i.quantidade) || 0) * (Number(i.custoUnitario) || 0));
}

export function directCost(items: CostItem[]): number {
  return round2(items.reduce((s, i) => s + costItemTotal(i), 0));
}

export function costByKind(items: CostItem[]): Record<ExpenseKind, number> {
  const out = { mao_obra: 0, material: 0, equipamento: 0, deslocamento: 0, terceiro: 0, outro: 0 } as Record<ExpenseKind, number>;
  items.forEach(i => { out[i.kind] = round2(out[i.kind] + costItemTotal(i)); });
  return out;
}

export function totalPct(p: PricingParams): number {
  return (Number(p.impostosPct) || 0) + (Number(p.despesasIndiretasPct) || 0) + (Number(p.comissaoPct) || 0) + (Number(p.lucroPct) || 0);
}

/**
 * Preço de venda pelo markup divisor: o preço precisa cobrir o custo direto e
 * ainda sobrar os percentuais (impostos, indiretas, comissão e lucro) SOBRE O
 * PREÇO. Preço = custo / (1 − soma%). Ex.: custo 700, soma 30% → 1.000.
 */
export function suggestedPrice(cost: number, p: PricingParams): number {
  const sum = totalPct(p);
  if (sum >= 100) return NaN;
  return round2(cost / (1 - sum / 100));
}

export function markupFactor(p: PricingParams): number {
  const sum = totalPct(p);
  return sum >= 100 ? NaN : 1 / (1 - sum / 100);
}

export interface PriceBreakdown {
  preco: number;
  custoDireto: number;
  impostos: number;
  despesasIndiretas: number;
  comissao: number;
  lucro: number;
  lucroPctReal: number;
  margemContribuicao: number;
}

/** Decomposição de um preço praticado: quanto sobra de lucro de fato. */
export function breakdown(preco: number, cost: number, p: PricingParams): PriceBreakdown {
  const impostos = round2(preco * (Number(p.impostosPct) || 0) / 100);
  const despesasIndiretas = round2(preco * (Number(p.despesasIndiretasPct) || 0) / 100);
  const comissao = round2(preco * (Number(p.comissaoPct) || 0) / 100);
  const lucro = round2(preco - cost - impostos - despesasIndiretas - comissao);
  return {
    preco, custoDireto: cost, impostos, despesasIndiretas, comissao, lucro,
    lucroPctReal: preco > 0 ? round2((lucro / preco) * 100) : 0,
    margemContribuicao: round2(preco - cost - impostos - comissao)
  };
}

// -------------------------------------------------------------------- orçamento

export function lineTotal(l: QuoteLine): number {
  return round2((Number(l.quantidade) || 0) * (Number(l.precoUnitario) || 0));
}

export const lineKind = (l: Pick<QuoteLine, 'tipo'>): 'servico' | 'material' => (l.tipo === 'material' ? 'material' : 'servico');

export interface DocTotals { servicos: number; materiais: number; subtotal: number; desconto: number; total: number; custo: number; margem: number; margemPct: number }

export function docTotals(lines: QuoteLine[], descontoValor: number): DocTotals {
  const subtotal = round2(lines.reduce((s, l) => s + lineTotal(l), 0));
  const desconto = round2(Math.min(Math.max(Number(descontoValor) || 0, 0), subtotal));
  const total = round2(subtotal - desconto);
  const custo = round2(lines.reduce((s, l) => s + (Number(l.quantidade) || 0) * (Number(l.custoUnitario) || 0), 0));
  const margem = round2(total - custo);
  const servicos = round2(lines.filter(l => lineKind(l) === 'servico').reduce((s, l) => s + lineTotal(l), 0));
  const materiais = round2(subtotal - servicos);
  return { servicos, materiais, subtotal, desconto, total, custo, margem, margemPct: total > 0 ? round2((margem / total) * 100) : 0 };
}

export const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = {
  rascunho: 'Rascunho', enviado: 'Enviado', aprovado: 'Aprovado', recusado: 'Reprovado', cancelado: 'Cancelado'
};

export function quoteExpiry(q: Pick<Quote, 'dataEmissao' | 'validadeDias'>): string {
  return addDays(q.dataEmissao, Number(q.validadeDias) || 0);
}

/** Situação mostrada (enviado e fora da validade = vencido). */
export function quoteSituation(q: Pick<Quote, 'status' | 'dataEmissao' | 'validadeDias'>, today = todayIso()): QuoteStatus | 'vencido' {
  if ((q.status === 'enviado' || q.status === 'rascunho') && quoteExpiry(q) < today) return 'vencido';
  return q.status;
}

/** Categorias dos serviços do catálogo. */
export const SERVICE_CATEGORIES = [
  'Manutenção em Subestação', 'Análise de Qualidade de Energia', 'Termografia', 'SPDA e Aterramento', 'Instalações Elétricas',
  'Projetos Elétricos', 'Consultoria', 'Banco de Capacitores e PFC', 'Sistemas Fotovoltaicos e BESS', 'Carregadores Veiculares (SAVE)',
  'Estudos Elétricos e Proteção', 'Comissionamento & Retrofit', 'Eficiência Energética', 'Outra'
] as const;

/** Normas digitadas uma por linha (sem linhas vazias nem repetidas). */
export const normasDeTexto = (t: string): string[] => [...new Set(t.split('\n').map(s => s.trim()).filter(Boolean))];

/** Linhas de um texto (sem vazias; repetidas ficam, pois podem estar em grupos diferentes). */
export const linhasDeTexto = (t: string): string[] => t.split('\n').map(s => s.trimEnd()).filter(s => s.trim());

/** Descritivo em grupos: linha sem traço = grupo; "- item" (ou "• item") = etapa do grupo anterior. */
export function descritivoEmGrupos(linhas: string[]): Array<{ titulo: string; itens: string[] }> {
  const out: Array<{ titulo: string; itens: string[] }> = [];
  for (const raw of linhas) {
    const l = raw.trim();
    const m = /^[-•*–]\s*(.*)$/.exec(l);
    if (m) {
      if (!out.length) out.push({ titulo: '', itens: [] });
      if (m[1].trim()) out[out.length - 1].itens.push(m[1].trim());
    } else if (l) out.push({ titulo: l.replace(/:$/, ''), itens: [] });
  }
  return out;
}

/** Valor em reais por extenso (ex.: 16500 → "dezesseis mil e quinhentos reais"). */
export function valorPorExtenso(valor: number): string {
  const U = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
  const D = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  const C = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
  const ate999 = (n: number): string => {
    if (n === 100) return 'cem';
    const c = Math.floor(n / 100), r = n % 100;
    const dz = r < 20 ? U[r] : [D[Math.floor(r / 10)], U[r % 10]].filter(Boolean).join(' e ');
    return [C[c], dz].filter(Boolean).join(' e ');
  };
  const inteiro = (n: number): string => {
    if (n === 0) return 'zero';
    const grupos: number[] = [];
    while (n > 0) { grupos.push(n % 1000); n = Math.floor(n / 1000); }
    const nomes: Array<[string, string]> = [['', ''], ['mil', 'mil'], ['milhão', 'milhões'], ['bilhão', 'bilhões']];
    const partes: Array<{ txt: string; g: number }> = [];
    grupos.forEach((g, i) => {
      if (!g) return;
      const nome = i === 0 ? '' : g === 1 ? nomes[i][0] : nomes[i][1];
      const num = i === 1 && g === 1 ? '' : ate999(g);
      partes.unshift({ txt: [num, nome].filter(Boolean).join(' '), g: i === 0 ? g : 0 });
    });
    // "e" antes do último grupo quando ele é < 100 ou centena exata (ex.: mil e quinhentos, mil e vinte)
    return partes.map((p, i) => {
      if (i === 0) return p.txt;
      const last = i === partes.length - 1 && p.g > 0;
      return (last && (p.g < 100 || p.g % 100 === 0) ? ' e ' : last ? ' ' : ', ') + p.txt;
    }).join('').replace(/^, /, '');
  };
  const v = Math.round(Math.abs(valor) * 100);
  const reais = Math.floor(v / 100), cent = v % 100;
  const rs = reais ? `${inteiro(reais)}${reais >= 1e6 && reais % 1e6 === 0 ? ' de' : ''} ${reais === 1 ? 'real' : 'reais'}` : '';
  const cs = cent ? `${inteiro(cent)} ${cent === 1 ? 'centavo' : 'centavos'}` : '';
  return [rs, cs].filter(Boolean).join(' e ') || 'zero reais';
}

export const SALE_STATUS_LABEL: Record<SaleStatus, string> = {
  aberta: 'Aberta', em_execucao: 'Em execução', aguardando_pagamento: 'Aguardando pagamento', concluida: 'Concluída', cancelada: 'Cancelada'
};

export const QUOTE_ANDAMENTO_LABEL: Record<QuoteAndamento, string> = {
  aguardando_aprovacao: 'Aguardando aprovação', aprovado: 'Aprovado', em_andamento: 'Em andamento',
  aguardando_pagamento: 'Aguardando pagamento', concluido: 'Concluído', reprovado: 'Reprovado'
};
export const QUOTE_ANDAMENTO_COLOR: Record<QuoteAndamento, string> = {
  aguardando_aprovacao: 'amber', aprovado: 'blue', em_andamento: 'violet', aguardando_pagamento: 'orange', concluido: 'green', reprovado: 'red'
};
/** Status da obra correspondente a cada status do orçamento (a partir de "Aprovado"). */
export const ANDAMENTO_SALE: Record<Exclude<QuoteAndamento, 'aguardando_aprovacao' | 'reprovado'>, SaleStatus> = {
  aprovado: 'aberta', em_andamento: 'em_execucao', aguardando_pagamento: 'aguardando_pagamento', concluido: 'concluida'
};

/**
 * Status do orçamento: antes de aprovar, "Aguardando aprovação"; depois, o
 * andamento da obra; reprovado pelo cliente = "Reprovado". Cancelado (ou obra cancelada) fica fora (null).
 */
export function quoteAndamento(q: Pick<Quote, 'status'>, saleStatus?: SaleStatus): QuoteAndamento | null {
  if (q.status === 'recusado') return 'reprovado';
  if (q.status === 'cancelado') return null;
  if (q.status !== 'aprovado') return 'aguardando_aprovacao';
  switch (saleStatus) {
    case 'em_execucao': return 'em_andamento';
    case 'aguardando_pagamento': return 'aguardando_pagamento';
    case 'concluida': return 'concluido';
    case 'cancelada': return null;
    default: return 'aprovado';
  }
}

// ------------------------------------------------------------------- financeiro

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  pix: 'PIX', dinheiro: 'Dinheiro', boleto: 'Boleto', transferencia: 'Transferência', cartao: 'Cartão', cheque: 'Cheque', outro: 'Outro'
};

export type EntrySituation = 'aberto' | 'vencido' | 'vence_hoje' | 'pago' | 'cancelado';

export function entrySituation(e: Pick<FinanceEntry, 'pagoEm' | 'cancelado' | 'vencimento'>, today = todayIso()): EntrySituation {
  if (e.cancelado) return 'cancelado';
  if (e.pagoEm) return 'pago';
  if (e.vencimento < today) return 'vencido';
  if (e.vencimento === today) return 'vence_hoje';
  return 'aberto';
}

export const ENTRY_SITUATION_LABEL: Record<EntrySituation, string> = {
  aberto: 'Em aberto', vencido: 'Vencido', vence_hoje: 'Vence hoje', pago: 'Pago', cancelado: 'Cancelado'
};

/** Valor efetivamente movimentado na baixa. */
export function settledAmount(e: FinanceEntry): number {
  if (!e.pagoEm) return 0;
  if (typeof e.valorPago === 'number') return round2(e.valorPago);
  return round2(e.valor + (e.jurosMulta || 0) - (e.desconto || 0));
}

/**
 * Divide um valor em N parcelas. Os centavos que sobram da divisão vão na
 * primeira parcela, para a soma bater exatamente com o total.
 */
export function splitInstallments(total: number, n: number, firstDue: string, intervalDays: number | 'mensal' = 'mensal'): Array<{ valor: number; vencimento: string; parcela: string }> {
  const count = Math.max(1, Math.floor(n));
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / count);
  const rest = cents - base * count;
  return Array.from({ length: count }, (_, i) => ({
    valor: (base + (i === 0 ? rest : 0)) / 100,
    vencimento: intervalDays === 'mensal' ? addMonths(firstDue, i) : addDays(firstDue, i * intervalDays),
    parcela: count > 1 ? `${i + 1}/${count}` : ''
  }));
}

// ------------------------------------------------------- forma de pagamento

/** Prazos (em dias) de cada parcela: à vista = [0]; a prazo = [dias]; parcelado = 1ª + intervalo. */
export function paymentDays(t: PaymentTerm): number[] {
  if (t.tipo === 'prazo') return [Math.max(0, Math.floor(t.dias ?? 30))];
  if (t.tipo === 'parcelado') {
    const n = Math.max(1, Math.floor(t.parcelas || 2));
    const first = Math.max(0, Math.floor(t.primeiraDias ?? 30));
    const step = Math.max(1, Math.floor(t.intervaloDias || 30));
    return Array.from({ length: n }, (_, i) => first + i * step);
  }
  return [0];
}

const diasTxt = (d: number) => (d === 0 ? 'na aprovação' : `${d} dias`);
const listaTxt = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}` : xs[0] || '');

/** Texto da forma de pagamento para a proposta (com os valores, se houver total). */
export function paymentTermText(t: PaymentTerm | undefined, total = 0): string {
  if (!t) return '';
  if (t.tipo === 'avista') return total > 0 ? `À vista: ${money(total)}.` : 'À vista.';
  const days = paymentDays(t);
  if (t.tipo === 'prazo') return `A prazo: pagamento em ${days[0]} dias${total > 0 ? ` (${money(total)})` : ''}.`;
  const parts = total > 0 ? splitInstallments(total, days.length, '2000-01-01', 1) : [];
  const ultima = parts[parts.length - 1]?.valor;
  const valor = !parts.length ? '' : parts[0].valor === ultima ? ` de ${money(ultima)}` : ` (1ª de ${money(parts[0].valor)} e as demais de ${money(ultima)})`;
  return `Parcelado em ${days.length}x${valor}: ${listaTxt(days.map(diasTxt))}.`;
}

/** Linhas com os dados bancários de uma conta (vazio se não tiver nenhum). */
export function bankDetailsLines(a?: Pick<FinanceAccount, 'banco' | 'agencia' | 'conta' | 'pix' | 'favorecido'>): string[] {
  if (!a) return [];
  const bco = [a.banco && `Banco: ${a.banco}`, a.agencia && `Agência: ${a.agencia}`, a.conta && `Conta: ${a.conta}`].filter(Boolean).join('  ·  ');
  return [bco, a.pix && `PIX: ${a.pix}`, a.favorecido && `Favorecido: ${a.favorecido}`].filter(Boolean) as string[];
}

export interface FinanceSummary {
  receberAberto: number;
  receberVencido: number;
  pagarAberto: number;
  pagarVencido: number;
  recebidoPeriodo: number;
  pagoPeriodo: number;
}

/** Resumo do financeiro; "período" = baixas entre start e end (inclusive). */
export function financeSummary(entries: FinanceEntry[], start: string, end: string, today = todayIso()): FinanceSummary {
  const s: FinanceSummary = { receberAberto: 0, receberVencido: 0, pagarAberto: 0, pagarVencido: 0, recebidoPeriodo: 0, pagoPeriodo: 0 };
  for (const e of entries) {
    if (e.deletedAt || e.cancelado) continue;
    const sit = entrySituation(e, today);
    const rec = e.tipo === 'receber';
    if (sit !== 'pago') {
      if (rec) s.receberAberto += e.valor; else s.pagarAberto += e.valor;
      if (sit === 'vencido') { if (rec) s.receberVencido += e.valor; else s.pagarVencido += e.valor; }
    } else if (e.pagoEm! >= start && e.pagoEm! <= end) {
      if (rec) s.recebidoPeriodo += settledAmount(e); else s.pagoPeriodo += settledAmount(e);
    }
  }
  (Object.keys(s) as Array<keyof FinanceSummary>).forEach(k => { s[k] = round2(s[k]); });
  return s;
}

export interface CashFlowRow { mes: string; entradasRealizadas: number; saidasRealizadas: number; entradasPrevistas: number; saidasPrevistas: number }

/** Fluxo de caixa mensal: realizado (baixas) + previsto (em aberto, pelo vencimento). */
export function cashFlowByMonth(entries: FinanceEntry[], months: string[]): CashFlowRow[] {
  const rows = new Map(months.map(m => [m, { mes: m, entradasRealizadas: 0, saidasRealizadas: 0, entradasPrevistas: 0, saidasPrevistas: 0 }]));
  for (const e of entries) {
    if (e.deletedAt || e.cancelado) continue;
    const isIn = e.tipo === 'receber';
    if (e.pagoEm) {
      const r = rows.get(e.pagoEm.slice(0, 7));
      if (r) { if (isIn) r.entradasRealizadas += settledAmount(e); else r.saidasRealizadas += settledAmount(e); }
    } else {
      const r = rows.get(e.vencimento.slice(0, 7));
      if (r) { if (isIn) r.entradasPrevistas += e.valor; else r.saidasPrevistas += e.valor; }
    }
  }
  return [...rows.values()].map(r => ({
    mes: r.mes,
    entradasRealizadas: round2(r.entradasRealizadas), saidasRealizadas: round2(r.saidasRealizadas),
    entradasPrevistas: round2(r.entradasPrevistas), saidasPrevistas: round2(r.saidasPrevistas)
  }));
}

export function monthRange(startMonth: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addMonths(startMonth + '-01', i).slice(0, 7));
}

export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const names = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return `${names[m - 1]}/${String(y).slice(2)}`;
}

export function entrySign(tipo: EntryType): 1 | -1 {
  return tipo === 'receber' ? 1 : -1;
}

// ---------------------------------------------------------------------- diárias

export function dailyLogTotal(l: Pick<DailyLog, 'quantidade' | 'valorDiaria' | 'adicionais' | 'descontos' | 'transporte' | 'refeicao'>): number {
  return round2((Number(l.quantidade) || 0) * (Number(l.valorDiaria) || 0) + (Number(l.transporte) || 0) + (Number(l.refeicao) || 0) + (Number(l.adicionais) || 0) - (Number(l.descontos) || 0));
}

export interface PayrollTotals { dias: number; totalDiarias: number; totalTransporte: number; totalRefeicao: number; totalAdicionais: number; totalDescontos: number; total: number }

export function payrollTotals(logs: DailyLog[]): PayrollTotals {
  const t = logs.reduce((acc, l) => {
    acc.dias += Number(l.quantidade) || 0;
    acc.totalDiarias += (Number(l.quantidade) || 0) * (Number(l.valorDiaria) || 0);
    acc.totalTransporte += Number(l.transporte) || 0;
    acc.totalRefeicao += Number(l.refeicao) || 0;
    acc.totalAdicionais += Number(l.adicionais) || 0;
    acc.totalDescontos += Number(l.descontos) || 0;
    return acc;
  }, { dias: 0, totalDiarias: 0, totalTransporte: 0, totalRefeicao: 0, totalAdicionais: 0, totalDescontos: 0, total: 0 });
  t.totalDiarias = round2(t.totalDiarias);
  t.totalTransporte = round2(t.totalTransporte);
  t.totalRefeicao = round2(t.totalRefeicao);
  t.totalAdicionais = round2(t.totalAdicionais);
  t.totalDescontos = round2(t.totalDescontos);
  t.total = round2(t.totalDiarias + t.totalTransporte + t.totalRefeicao + t.totalAdicionais - t.totalDescontos);
  return t;
}

// ------------------------------------------------------------------- documentos

export function onlyDigits(s: string): string {
  return (s || '').replace(/\D/g, '');
}

export function formatDoc(s: string): string {
  const d = onlyDigits(s);
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return s;
}

/** Converte "1.234,56" ou "1234.56" em número. */
export function parseMoney(s: string): number {
  const t = String(s ?? '').trim().replace(/[R$\s]/g, '');
  if (!t) return 0;
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return Number.isFinite(n) ? n : 0;
}

// ------------------------------------- ficha de precificação (planilha JVM V3.2)
import type { PricingSheet, SheetPercents, SheetRealized, SheetRefValues, PricingSheetStatus } from './types';

export const DEFAULT_SHEET_REF: SheetRefValues = {
  diariaAjudante: 250, diariaEngenharia: 650, refeicao: 45, passagem: 20, gasolina: 6.7,
  visita: 250, custosFixos: 350, manutencaoKm: 0.5, kmPorLitro: 10
};

export const DEFAULT_SHEET_PCT: SheetPercents = { outrasDespesas: 10, impostoMateriais: 12, impostoNota: 10, margem: 30, desconto: 13, lucroMinimo: 15 };

export const SHEET_STATUS_LABEL: Record<PricingSheetStatus, string> = {
  em_elaboracao: 'Em elaboração', enviado: 'Enviado', aprovado: 'Aprovado', recusado: 'Recusado', cancelado: 'Cancelado'
};

export interface SheetCalc {
  // Custos por despesas
  moColaborador: number;
  moEngenharia: number;
  refeicaoEngenharia: number;
  refeicaoColaborador: number;
  passagemColaborador: number;
  combustivel: number;
  visitaTecnica: number;
  manutencaoVeiculo: number;
  // Custo dos materiais
  impostoMateriais: number;
  outrasDespesas: number;
  // Previsão de despesas
  totalMateriais: number;
  totalMoColaborador: number;
  totalMoEngenharia: number;
  despesasOperacionais: number;
  subtotal: number;
  imposto: number;
  margem: number;
  totalNota: number;
  desconto: number;
  valorProposta: number;
}

const n = (v: unknown) => Number(v) || 0;

/**
 * Mesmas fórmulas da planilha "Precificação Serviços JVM 2026 V3.2"
 * (célula da planilha indicada em cada linha).
 */
export function calcSheet(s: Pick<PricingSheet, 'dias' | 'ajudantes' | 'engenheiros' | 'kmDia' | 'visitas' | 'ref' | 'materiais' | 'locacoes' | 'pct'>): SheetCalc {
  const dias = n(s.dias), ajud = n(s.ajudantes), eng = n(s.engenheiros), km = n(s.kmDia), vis = n(s.visitas);
  const r = s.ref, p = s.pct;
  const kmL = n(r.kmPorLitro) || 10;
  const moColaborador = n(r.diariaAjudante) * ajud * dias; // J27
  const moEngenharia = dias * eng * n(r.diariaEngenharia); // J28
  const refeicaoEngenharia = dias * n(r.refeicao) * eng; // J29
  const refeicaoColaborador = ajud * dias * n(r.refeicao); // J30
  const passagemColaborador = dias * ajud * n(r.passagem); // J31
  // J32 corrigida: na planilha as visitas eram somadas ao preço da gasolina; aqui cada visita
  // conta como mais um dia de deslocamento (mesma distância por dia)
  const combustivel = (km / kmL) * n(r.gasolina) * (dias + vis);
  const visitaTecnica = vis * n(r.visita); // J33
  const manutencaoVeiculo = n(r.manutencaoKm) * km * dias; // J34
  const impostoMateriais = n(s.materiais) * n(p.impostoMateriais) / 100; // E38
  const outrasDespesas = n(s.materiais) * n(p.outrasDespesas) / 100; // J37
  const totalMateriais = n(s.materiais) + impostoMateriais + outrasDespesas + n(s.locacoes); // B44
  const totalMoColaborador = moColaborador + refeicaoColaborador + passagemColaborador; // F44
  const totalMoEngenharia = moEngenharia + refeicaoEngenharia + visitaTecnica; // H44
  const despesasOperacionais = combustivel + manutencaoVeiculo + n(r.custosFixos); // J44
  const subtotal = totalMateriais + totalMoColaborador + totalMoEngenharia + despesasOperacionais; // B46
  const margem = subtotal * n(p.margem) / 100; // H46
  const imposto = (subtotal + margem) * n(p.impostoNota) / 100; // F46
  const totalNota = subtotal + imposto + margem; // J46
  const desconto = totalNota * n(p.desconto) / 100; // H47
  const valorProposta = totalNota + desconto; // J47
  return {
    moColaborador, moEngenharia, refeicaoEngenharia, refeicaoColaborador, passagemColaborador, combustivel, visitaTecnica, manutencaoVeiculo,
    impostoMateriais, outrasDespesas, totalMateriais, totalMoColaborador, totalMoEngenharia, despesasOperacionais,
    subtotal, imposto, margem, totalNota, desconto, valorProposta
  };
}

export function realizedTotal(r: SheetRealized): number {
  return round2(n(r.materiais) + n(r.maoObraTerceira) + n(r.maoObraEngenharia) + n(r.despesasOperacionais));
}

// ------------------------------------------ lucro real da ficha (sobre o preço)

export interface SheetProfitScenario { preco: number; imposto: number; lucro: number; lucroPct: number }

export interface SheetProfit {
  semDesconto: SheetProfitScenario; // vendendo pelo valor da proposta
  comDesconto: SheetProfitScenario; // dando todo o percentual de desconto (= total da nota)
  /** imposto que a planilha reservou × imposto real sobre o valor da proposta */
  impostoReservado: number;
  /** maior desconto (% sobre a proposta) que ainda deixa o lucro mínimo */
  descontoMaxPct: number;
  precoMinimo: number;
  /** maior desconto sem prejuízo (lucro zero) */
  descontoEquilibrioPct: number;
  precoEquilibrio: number;
  lucroMinimoPct: number;
}

/**
 * A planilha calcula a margem sobre o CUSTO e o imposto sobre (custo + margem),
 * antes do desconto. Aqui o imposto incide sobre o valor que vai na nota, e o
 * lucro é mostrado como % do PREÇO, com e sem o desconto.
 */
export function sheetProfit(c: SheetCalc, p: SheetPercents): SheetProfit {
  const tax = (Number(p.impostoNota) || 0) / 100;
  const min = Number(p.lucroMinimo ?? 15) || 0;
  const scen = (preco: number): SheetProfitScenario => {
    const imposto = preco * tax;
    const lucro = preco - c.subtotal - imposto;
    return { preco: round2(preco), imposto: round2(imposto), lucro: round2(lucro), lucroPct: preco > 0 ? round2((lucro / preco) * 100) : 0 };
  };
  const precoMinimo = 1 - tax - min / 100 > 0 ? c.subtotal / (1 - tax - min / 100) : Infinity;
  const precoEquilibrio = 1 - tax > 0 ? c.subtotal / (1 - tax) : Infinity;
  const pctOff = (preco: number) => (c.valorProposta > 0 && Number.isFinite(preco) ? round2((1 - preco / c.valorProposta) * 100) : 0);
  return {
    semDesconto: scen(c.valorProposta),
    comDesconto: scen(c.totalNota),
    impostoReservado: round2(c.imposto),
    descontoMaxPct: pctOff(precoMinimo),
    precoMinimo: round2(precoMinimo),
    descontoEquilibrioPct: pctOff(precoEquilibrio),
    precoEquilibrio: round2(precoEquilibrio),
    lucroMinimoPct: min
  };
}

// ------------------------------------------------------------- recorrentes
import type { Category, DreGroup, RecurringRule } from './types';

const ymAdd = (ym: string, n: number) => addMonths(ym + '-01', n).slice(0, 7);
const FREQ_STEP: Record<RecurringRule['frequencia'], number> = { mensal: 1, trimestral: 3, anual: 12 };
export const FREQ_LABEL: Record<RecurringRule['frequencia'], string> = { mensal: 'Mensal', trimestral: 'Trimestral', anual: 'Anual' };

/** Vencimento no mês (dia 31 em fevereiro vira o último dia). */
export function dueDateIn(ym: string, dia: number): string {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(Math.min(Math.max(1, Math.floor(dia) || 1), last)).padStart(2, '0')}`;
}

/** Meses (aaaa-mm) em que a conta recorrente vence, do início até `ate` (inclusive). */
export function recurringMonths(rule: Pick<RecurringRule, 'inicio' | 'fim' | 'frequencia'>, ate: string): string[] {
  const out: string[] = [];
  const last = rule.fim && rule.fim < ate ? rule.fim : ate;
  for (let ym = rule.inicio, i = 0; ym <= last && i < 600; ym = ymAdd(ym, FREQ_STEP[rule.frequencia] || 1), i++) out.push(ym);
  return out;
}

// --------------------------------------------------------------------- DRE
export const DRE_GROUP_LABEL: Record<DreGroup, string> = {
  receita: 'Receita de serviços e vendas', receita_financeira: 'Receitas financeiras', imposto: 'Impostos sobre a receita',
  custo: 'Custos diretos (obra/serviço)', despesa: 'Despesas operacionais', fora: 'Fora do resultado (transferências, aportes...)'
};

/** Linha do DRE da categoria: a escolhida no cadastro ou deduzida pelo nome. */
export function dreGroupOf(cat: Pick<Category, 'nome' | 'tipo' | 'grupoDre'> | undefined, tipoLanc: 'receber' | 'pagar'): DreGroup {
  if (cat?.grupoDre) return cat.grupoDre;
  const n = (cat?.nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const receita = cat ? cat.tipo === 'receita' : tipoLanc === 'receber';
  if (receita) return /rendimento|juros recebid|aplicac/.test(n) ? 'receita_financeira' : 'receita';
  if (/imposto|tribut|\bdas\b|\biss\b|simples|taxa/.test(n)) return 'imposto';
  if (/mao de obra|diaria|materia(l|is)|insumo|combust|desloc|equipamento|terceir|subcontrat|frete|locac/.test(n)) return 'custo';
  return 'despesa';
}

export interface DreRow { key: string; label: string; meses: number[]; total: number }
export interface DreGroupRow extends DreRow { grupo: DreGroup; categorias: DreRow[] }
export interface DreResult {
  meses: string[];
  grupos: Record<DreGroup, DreGroupRow>;
  receitaLiquida: DreRow;
  lucroBruto: DreRow;
  resultadoOperacional: DreRow;
  resultado: DreRow;
}

/**
 * DRE do ano, mês a mês.
 * - caixa: o que entrou/saiu de fato (data e valor da baixa);
 * - competência: tudo o que foi lançado para o mês (pago ou não), pelo mês de referência/vencimento.
 */
export function buildDre(entries: FinanceEntry[], categories: Category[], ano: number, regime: 'caixa' | 'competencia'): DreResult {
  const meses = Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, '0')}`);
  const groups = Object.fromEntries((Object.keys(DRE_GROUP_LABEL) as DreGroup[]).map(g => [g, { key: g, grupo: g, label: DRE_GROUP_LABEL[g], meses: Array(12).fill(0), total: 0, categorias: [] as DreRow[] }])) as unknown as Record<DreGroup, DreGroupRow>;
  const catRows = new Map<string, DreRow>();
  const catById = new Map(categories.map(c => [c.id, c]));
  for (const e of entries) {
    if (e.deletedAt || e.cancelado) continue;
    let ym: string; let v: number;
    if (regime === 'caixa') { if (!e.pagoEm) continue; ym = e.pagoEm.slice(0, 7); v = settledAmount(e); }
    else { ym = (e.competencia || e.vencimento).slice(0, 7); v = e.valor; }
    const mi = meses.indexOf(ym);
    if (mi < 0) continue;
    const cat = e.categoriaId ? catById.get(e.categoriaId) : undefined;
    const g = dreGroupOf(cat, e.tipo);
    // lançamento do "lado errado" (ex.: estorno a receber numa categoria de despesa) reduz a linha
    const sinal = (e.tipo === 'receber') === (g === 'receita' || g === 'receita_financeira') ? 1 : -1;
    const key = `${g}|${cat?.id || 'sem-' + e.tipo}`;
    if (!catRows.has(key)) { const r = { key, label: cat?.nome || 'Sem categoria', meses: Array(12).fill(0), total: 0 }; catRows.set(key, r); groups[g].categorias.push(r); }
    const row = catRows.get(key)!;
    row.meses[mi] += sinal * v; groups[g].meses[mi] += sinal * v;
  }
  const fin = (r: DreRow) => { r.meses = r.meses.map(round2); r.total = round2(r.meses.reduce((a, b) => a + b, 0)); return r; };
  Object.values(groups).forEach(g => { fin(g); g.categorias.forEach(fin); g.categorias.sort((a, b) => Math.abs(b.total) - Math.abs(a.total)); });
  const comb = (key: string, label: string, f: (i: number) => number): DreRow => fin({ key, label, meses: meses.map((_, i) => f(i)), total: 0 });
  const G = groups;
  const receitaLiquida = comb('receita_liquida', 'Receita líquida', i => G.receita.meses[i] - G.imposto.meses[i]);
  const lucroBruto = comb('lucro_bruto', 'Lucro bruto', i => receitaLiquida.meses[i] - G.custo.meses[i]);
  const resultadoOperacional = comb('resultado_operacional', 'Resultado operacional', i => lucroBruto.meses[i] - G.despesa.meses[i]);
  const resultado = comb('resultado', 'Resultado do período', i => resultadoOperacional.meses[i] + G.receita_financeira.meses[i]);
  return { meses, grupos: groups, receitaLiquida, lucroBruto, resultadoOperacional, resultado };
}
