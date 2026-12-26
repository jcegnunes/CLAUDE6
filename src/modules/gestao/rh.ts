/** Operações do RH: funcionários, folha mensal (com contas a pagar), férias e custo nas obras. */
import { active, categoryByName, getCollection, getSettings, removeRecord, upsertRecord } from './repository';
import { batch } from './store';
import { addMonths, dueDateIn, monthLabel, round2, todayIso } from './rules';
import { activeIn, calcPayslip, defaultLine, docSituation, rhSettings, vacationPeriods, type PayslipCalc } from './rhRules';
import type { Category, Employee, FinanceEntry, PayrollRun, PayslipLine, Vacation } from './types';

const ensureCat = (nome: string, grupoDre: Category['grupoDre']): Category =>
  categoryByName(nome) || upsertRecord('categories', { nome, tipo: 'despesa', grupoDre } as Partial<Category>);

export const employeeName = (id?: string) => getCollection('employees').find(e => e.id === id)?.nome || '—';
export const currentRh = () => rhSettings(getSettings().rh);

export function saveEmployee(e: Partial<Employee>): Employee {
  if (!e.nome?.trim()) throw new Error('Informe o nome.');
  if (!e.admissao) throw new Error('Informe a data de admissão.');
  if (e.demissao && e.demissao < e.admissao) throw new Error('A demissão não pode ser antes da admissão.');
  if (!(Number(e.salarioBase) >= 0)) throw new Error('Informe o salário.');
  return upsertRecord('employees', {
    vinculo: 'clt', periculosidade: false, dependentesIR: 0, documentos: [], cargo: '', cpf: '',
    ...e, nome: e.nome.trim(), ativo: e.demissao ? e.demissao >= todayIso() && e.ativo !== false : e.ativo !== false
  });
}

// ------------------------------------------------------------------ folha

export const runOf = (competencia: string): PayrollRun | undefined => active('payrollRuns').find(r => r.competencia === competencia);

/** Abre (ou completa) a folha do mês com os funcionários ativos na competência. */
export function openPayroll(competencia: string): PayrollRun {
  const prev = runOf(competencia);
  if (prev?.status === 'fechada') return prev;
  const emps = active('employees').filter(e => activeIn(e, competencia));
  const linhas = [...(prev?.linhas || [])].filter(l => emps.some(e => e.id === l.employeeId));
  emps.forEach(e => { if (!linhas.some(l => l.employeeId === e.id)) linhas.push(lastRateio(e, competencia, defaultLine(e, competencia))); });
  // id fixo por mês: dois aparelhos abrindo a mesma folha não duplicam
  return upsertRecord('payrollRuns', { ...(prev || {}), id: prev?.id || `folha-${competencia}`, competencia, status: 'aberta', linhas });
}

/** Repete o rateio por obra do mês anterior (o técnico costuma seguir na mesma obra). */
function lastRateio(e: Employee, competencia: string, l: PayslipLine): PayslipLine {
  const anterior = runOf(addMonths(`${competencia}-01`, -1).slice(0, 7));
  const r = anterior?.linhas.find(x => x.employeeId === e.id)?.rateio;
  return r?.length ? { ...l, rateio: r.map(x => ({ ...x })) } : l;
}

export function savePayrollLine(run: PayrollRun, line: PayslipLine): PayrollRun {
  if (run.status === 'fechada') throw new Error('Folha fechada: reabra para alterar.');
  const soma = (line.rateio || []).reduce((s, r) => s + (r.pct || 0), 0);
  if (soma > 100.0001) throw new Error('O rateio por obra passa de 100%.');
  return upsertRecord('payrollRuns', { ...run, linhas: run.linhas.map(l => (l.employeeId === line.employeeId ? line : l)) });
}

export interface PayrollRow { employee: Employee; line: PayslipLine; calc: PayslipCalc }

export function payrollRows(run: PayrollRun): PayrollRow[] {
  const cfg = getSettings().rh;
  const emps = getCollection('employees');
  return run.linhas
    .map(line => ({ line, employee: emps.find(e => e.id === line.employeeId)! }))
    .filter(x => !!x.employee)
    .map(x => ({ ...x, calc: calcPayslip(x.employee, x.line, cfg) }))
    .sort((a, b) => a.employee.nome.localeCompare(b.employee.nome));
}

export function payrollTotalsOf(rows: PayrollRow[]): PayslipCalc {
  const keys = Object.keys(rows[0]?.calc || {}) as Array<keyof PayslipCalc>;
  const out = {} as PayslipCalc;
  keys.forEach(k => { out[k] = round2(rows.reduce((s, r) => s + (r.calc[k] || 0), 0)); });
  return out;
}

/**
 * Fecha a folha: lança em Contas a pagar o líquido de cada funcionário (dia do
 * salário do mês seguinte), o FGTS (dia 20) e INSS + IRRF + patronal (DCTFWeb, dia 20).
 */
export function closePayroll(run: PayrollRun): PayrollRun {
  if (run.status === 'fechada') throw new Error('Esta folha já está fechada.');
  const rows = payrollRows(run);
  if (!rows.length) throw new Error('Folha sem funcionários.');
  const cfg = currentRh();
  const prox = addMonths(`${run.competencia}-01`, 1).slice(0, 7);
  const venc = run.vencimentoSalarios || dueDateIn(prox, cfg.diaSalario);
  const catSal = ensureCat('Salários e encargos', 'despesa');
  const tot = payrollTotalsOf(rows);
  const mes = monthLabel(run.competencia);
  let saved = run;
  batch(() => {
    rows.filter(r => r.calc.liquido > 0).forEach(r => upsertRecord('entries', {
      id: `${run.id}-sal-${r.employee.id}`, tipo: 'pagar', descricao: `Salário ${mes} — ${r.employee.nome}`, employeeId: r.employee.id,
      payrollRunId: run.id, categoriaId: catSal.id, valor: r.calc.liquido, vencimento: venc, competencia: run.competencia, deletedAt: undefined
    } as Partial<FinanceEntry>));
    if (tot.fgts + tot.fgtsProvisoes > 0 && tot.fgts > 0) upsertRecord('entries', {
      id: `${run.id}-fgts`, tipo: 'pagar', descricao: `FGTS ${mes}`, payrollRunId: run.id, categoriaId: catSal.id,
      valor: tot.fgts, vencimento: dueDateIn(prox, 20), competencia: run.competencia, deletedAt: undefined
    } as Partial<FinanceEntry>);
    const guia = round2(tot.inss + tot.irrf + tot.patronal);
    if (guia > 0) upsertRecord('entries', {
      id: `${run.id}-inss`, tipo: 'pagar', descricao: `INSS e IRRF da folha ${mes} (DCTFWeb)`, payrollRunId: run.id, categoriaId: catSal.id,
      valor: guia, vencimento: dueDateIn(prox, 20), competencia: run.competencia, deletedAt: undefined,
      observacoes: `INSS ${tot.inss.toFixed(2)} + IRRF ${tot.irrf.toFixed(2)} + patronal ${tot.patronal.toFixed(2)}. Confira com a guia da contabilidade.`
    } as Partial<FinanceEntry>);
    saved = upsertRecord('payrollRuns', { ...run, status: 'fechada', fechadaEm: todayIso(), vencimentoSalarios: venc });
  });
  return saved;
}

/** Reabre: remove os lançamentos ainda não pagos da folha. */
export function reopenPayroll(run: PayrollRun): PayrollRun {
  const ents = active('entries').filter(e => e.payrollRunId === run.id);
  if (ents.some(e => e.pagoEm)) throw new Error('Há pagamento da folha já baixado: estorne antes de reabrir.');
  let saved = run;
  batch(() => {
    ents.forEach(e => removeRecord('entries', e.id));
    saved = upsertRecord('payrollRuns', { ...run, status: 'aberta', fechadaEm: undefined });
  });
  return saved;
}

/** Custo da folha apropriado à obra (rateio %), nas folhas fechadas ou abertas. */
export function salePayrollCost(saleId: string): number {
  let total = 0;
  active('payrollRuns').forEach(run => {
    if (!run.linhas.some(l => l.rateio?.some(r => r.saleId === saleId))) return;
    payrollRows(run).forEach(r => {
      const pct = (r.line.rateio || []).filter(x => x.saleId === saleId).reduce((s, x) => s + x.pct, 0);
      if (pct) total += (r.calc.custoTotal * pct) / 100;
    });
  });
  return round2(total);
}

// ------------------------------------------------------------------ férias

export function saveVacation(v: Partial<Vacation>): Vacation {
  if (!v.employeeId) throw new Error('Escolha o funcionário.');
  if (!v.inicio) throw new Error('Informe o início.');
  const dias = Number(v.dias) || 0;
  if (dias < 5 || dias > 30) throw new Error('Cada período de férias tem de 5 a 30 dias.');
  return upsertRecord('vacations', { ...v, dias });
}

export const employeeVacations = (id: string) => active('vacations').filter(v => v.employeeId === id).sort((a, b) => a.inicio.localeCompare(b.inicio));

// ------------------------------------------------------------------ alertas

export interface RhAlert { employee: Employee; texto: string; nivel: 'vencido' | 'vencendo' }

export function rhAlerts(today = todayIso()): RhAlert[] {
  const out: RhAlert[] = [];
  active('employees').filter(e => e.ativo).forEach(e => {
    (e.documentos || []).forEach(d => {
      const s = docSituation(d, today);
      if (s === 'vencido') out.push({ employee: e, texto: `${d.tipo} vencido em ${d.validade!.split('-').reverse().join('/')}`, nivel: 'vencido' });
      if (s === 'vencendo') out.push({ employee: e, texto: `${d.tipo} vence em ${d.validade!.split('-').reverse().join('/')}`, nivel: 'vencendo' });
    });
    vacationPeriods(e, employeeVacations(e.id), today).forEach(p => {
      if (p.situacao === 'vencido') out.push({ employee: e, texto: `Férias do período ${p.inicio.slice(0, 4)}/${p.fim.slice(0, 4)} vencidas (${p.saldo} dias)`, nivel: 'vencido' });
      if (p.situacao === 'vencendo') out.push({ employee: e, texto: `Férias: ${p.saldo} dias a tirar até ${p.limite.split('-').reverse().join('/')}`, nivel: 'vencendo' });
    });
  });
  return out;
}
