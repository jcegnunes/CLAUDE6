/**
 * Regras puras do RH: cálculo gerencial da folha (proventos, INSS, IRRF,
 * encargos e custo da empresa), períodos de férias e documentos a vencer.
 *
 * É uma folha de GESTÃO (custo e caixa): o recibo oficial, o eSocial e as guias
 * continuam com a contabilidade. As tabelas são editáveis em Parâmetros e os
 * valores de INSS/IRRF podem ser substituídos pelos da contabilidade em cada mês.
 */
import { addDays, addMonths, round2 } from './rules';
import type { Employee, EmployeeDoc, EmploymentType, PayslipLine, RhSettings, Vacation } from './types';

export const EMPLOYMENT_LABEL: Record<EmploymentType, string> = { clt: 'CLT', pro_labore: 'Pró-labore (sócio)', estagio: 'Estágio', pj: 'PJ / autônomo' };

/**
 * Tabelas padrão: INSS 2025 (Portaria Interministerial MPS/MF 6/2025) e IRRF a
 * partir de maio/2025, com a redução da Lei 15.270/2025. Atualize em Parâmetros
 * quando sair a tabela nova (o INSS muda todo ano com o salário mínimo).
 */
export const DEFAULT_RH: RhSettings = {
  inss: [[1518, 7.5], [2793.88, 9], [4190.83, 12], [8157.41, 14]],
  irrf: [[2428.8, 0, 0], [2826.65, 7.5, 182.16], [3751.05, 15, 394.16], [4664.68, 22.5, 675.49], [Infinity, 27.5, 908.73]],
  irrfDependente: 189.59,
  irrfSimplificado: 607.2,
  redutorLei15270: true,
  fgtsPct: 8,
  patronalPct: 0,
  diaSalario: 5,
  periculosidadePct: 30
};

export function rhSettings(s?: Partial<RhSettings>): RhSettings {
  const out = { ...DEFAULT_RH, ...(s || {}) };
  // a última faixa do IR é "sem limite": Infinity vira null ao gravar em JSON
  out.irrf = out.irrf.map((f, i, a) => (i === a.length - 1 || f[0] === null ? [Infinity, f[1], f[2]] : f)) as RhSettings['irrf'];
  return out;
}

/** INSS do empregado, progressivo por faixa, limitado ao teto. */
export function inssEmpregado(base: number, tabela: RhSettings['inss']): number {
  let total = 0;
  let prev = 0;
  for (const [lim, aliq] of tabela) {
    if (base <= prev) break;
    total += (Math.min(base, lim) - prev) * (aliq / 100);
    prev = lim;
  }
  return round2(total);
}

/**
 * IRRF mensal: base = bruto − INSS − dependentes (ou o desconto simplificado,
 * se for maior). Com a Lei 15.270/2025: até R$ 5.000 de rendimento a redução
 * zera o imposto (até R$ 312,89); de R$ 5.000,01 a R$ 7.350, redução de
 * R$ 978,62 − 0,133145 × rendimento.
 */
export function irrfMensal(bruto: number, inss: number, dependentes: number, cfg: RhSettings): number {
  const deducoes = Math.max(inss + dependentes * cfg.irrfDependente, cfg.irrfSimplificado);
  const base = Math.max(0, bruto - deducoes);
  const faixa = cfg.irrf.find(([lim]) => base <= lim) || cfg.irrf[cfg.irrf.length - 1];
  let ir = Math.max(0, base * (faixa[1] / 100) - faixa[2]);
  if (cfg.redutorLei15270) {
    const red = bruto <= 5000 ? 312.89 : bruto <= 7350 ? Math.max(0, 978.62 - 0.133145 * bruto) : 0;
    ir = Math.max(0, ir - red);
  }
  return round2(ir);
}

export interface PayslipCalc {
  salario: number;
  periculosidade: number;
  horasExtras: number;
  outrosProventos: number;
  faltas: number;
  bruto: number;
  inss: number;
  irrf: number;
  vt: number;
  outrosDescontos: number;
  adiantamento: number;
  liquido: number;
  // custo da empresa
  fgts: number;
  patronal: number;
  provFerias: number;
  prov13: number;
  fgtsProvisoes: number;
  beneficios: number;
  custoTotal: number;
}

/** Calcula o mês de um funcionário. Pró-labore: só INSS 11% e IRRF; PJ/estágio: sem encargos. */
export function calcPayslip(e: Employee, l: PayslipLine, cfgIn?: Partial<RhSettings>): PayslipCalc {
  const cfg = rhSettings(cfgIn);
  const dias = Math.min(30, Math.max(0, Number(l.dias) || 0));
  const salario = round2((e.salarioBase * dias) / 30);
  const clt = e.vinculo === 'clt';
  const periculosidade = clt && e.periculosidade ? round2((salario * cfg.periculosidadePct) / 100) : 0;
  const hora = (e.salarioBase + (clt && e.periculosidade ? (e.salarioBase * cfg.periculosidadePct) / 100 : 0)) / 220;
  const horasExtras = clt ? round2(hora * 1.5 * (l.he50 || 0) + hora * 2 * (l.he100 || 0)) : 0;
  const faltas = round2((e.salarioBase / 30) * (l.faltas || 0));
  const bruto = round2(Math.max(0, salario + periculosidade + horasExtras + (l.outrosProventos || 0) - faltas));

  let inss = 0;
  if (clt || e.vinculo === 'pro_labore') {
    inss = l.inssManual ?? (e.vinculo === 'pro_labore'
      ? round2(Math.min(bruto, cfg.inss[cfg.inss.length - 1][0]) * 0.11)
      : inssEmpregado(bruto, cfg.inss));
  }
  const irrf = e.vinculo === 'estagio' || e.vinculo === 'pj'
    ? (l.irrfManual ?? 0)
    : l.irrfManual ?? irrfMensal(bruto, inss, e.dependentesIR || 0, cfg);
  const vtCusto = clt ? round2((e.valeTransporteDia || 0) * (e.diasVT ?? 22) * (dias / 30)) : 0;
  const vt = clt && e.descontaVT !== false ? round2(Math.min(vtCusto, salario * 0.06)) : 0;
  const liquido = round2(bruto - inss - irrf - vt - (l.outrosDescontos || 0) - (l.adiantamento || 0));

  const fgts = clt ? round2((bruto * cfg.fgtsPct) / 100) : 0;
  const patronal = clt || e.vinculo === 'pro_labore' ? round2((bruto * cfg.patronalPct) / 100) : 0;
  const provFerias = clt ? round2((bruto / 12) * (4 / 3)) : 0;
  const prov13 = clt ? round2(bruto / 12) : 0;
  const fgtsProvisoes = clt ? round2(((provFerias + prov13) * cfg.fgtsPct) / 100) : 0;
  const beneficios = round2(Math.max(0, vtCusto - vt) + (e.valeRefeicaoMes || 0) * (dias / 30) + (e.planoSaudeMes || 0) + (e.outrosBeneficiosMes || 0));
  const custoTotal = round2(bruto + fgts + patronal + provFerias + prov13 + fgtsProvisoes + beneficios);

  return {
    salario, periculosidade, horasExtras, outrosProventos: l.outrosProventos || 0, faltas, bruto, inss, irrf, vt,
    outrosDescontos: l.outrosDescontos || 0, adiantamento: l.adiantamento || 0, liquido,
    fgts, patronal, provFerias, prov13, fgtsProvisoes, beneficios, custoTotal
  };
}

/** Linha padrão do mês (dias proporcionais à admissão/demissão dentro da competência). */
export function defaultLine(e: Employee, competencia: string): PayslipLine {
  const ini = `${competencia}-01`;
  const fimMes = addDays(addMonths(ini, 1), -1);
  let dias = 30;
  if (e.admissao > ini && e.admissao <= fimMes) dias = Math.min(30, 30 - Number(e.admissao.slice(8, 10)) + 1);
  if (e.demissao && e.demissao >= ini && e.demissao < fimMes) dias = Math.min(dias, Number(e.demissao.slice(8, 10)));
  return { employeeId: e.id, dias, he50: 0, he100: 0, faltas: 0, outrosProventos: 0, outrosDescontos: 0, adiantamento: 0, rateio: [] };
}

/** Funcionário trabalha na competência? */
export function activeIn(e: Employee, competencia: string): boolean {
  const ini = `${competencia}-01`;
  const fim = addDays(addMonths(ini, 1), -1);
  return e.admissao <= fim && (!e.demissao || e.demissao >= ini);
}

// ------------------------------------------------------------------ férias

export interface VacationPeriod {
  /** período aquisitivo */
  inicio: string;
  fim: string;
  /** prazo para tirar (fim do período concessivo) */
  limite: string;
  direito: number;
  gozados: number;
  saldo: number;
  situacao: 'aquisitivo' | 'a_vencer' | 'vencendo' | 'vencido' | 'quitado';
}

/**
 * Períodos de férias desde a admissão: cada 12 meses dão 30 dias, a tirar nos
 * 12 meses seguintes. As férias lançadas abatem os períodos mais antigos primeiro.
 */
export function vacationPeriods(e: Pick<Employee, 'admissao' | 'demissao' | 'vinculo'>, vacs: Vacation[], today: string): VacationPeriod[] {
  if (e.vinculo !== 'clt' || !e.admissao) return [];
  let saldoGozo = vacs.filter(v => !v.deletedAt).reduce((s, v) => s + (v.dias || 0) + (v.abonoDias || 0), 0);
  const out: VacationPeriod[] = [];
  const ate = e.demissao && e.demissao < today ? e.demissao : today;
  for (let i = 0; i < 60; i++) {
    const inicio = addMonths(e.admissao, 12 * i);
    if (inicio > ate) break;
    const fim = addDays(addMonths(e.admissao, 12 * (i + 1)), -1);
    const limite = addDays(addMonths(e.admissao, 12 * (i + 2)), -1);
    const gozados = Math.min(30, saldoGozo);
    saldoGozo -= gozados;
    const saldo = 30 - gozados;
    const situacao: VacationPeriod['situacao'] = saldo === 0 ? 'quitado'
      : fim >= today ? 'aquisitivo'
        : limite < today ? 'vencido'
          : limite <= addDays(today, 60) ? 'vencendo' : 'a_vencer';
    out.push({ inicio, fim, limite, direito: 30, gozados, saldo, situacao });
  }
  return out;
}

export const VACATION_LABEL: Record<VacationPeriod['situacao'], string> = {
  aquisitivo: 'Em aquisição', a_vencer: 'A tirar', vencendo: 'Vence em até 60 dias', vencido: 'Vencido (pagar em dobro)', quitado: 'Quitado'
};

// ------------------------------------------------------------------ documentos

export function docSituation(d: Pick<EmployeeDoc, 'validade'>, today: string): 'ok' | 'vencendo' | 'vencido' | 'sem_validade' {
  if (!d.validade) return 'sem_validade';
  if (d.validade < today) return 'vencido';
  if (d.validade <= addDays(today, 30)) return 'vencendo';
  return 'ok';
}

export const DOC_TYPES = ['ASO', 'CNH', 'Contrato de experiência', 'Ficha de EPI', 'Exame periódico', 'Outro'];
