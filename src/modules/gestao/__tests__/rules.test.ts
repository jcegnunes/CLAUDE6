import { describe, expect, it } from 'vitest';
import {
  addMonths, breakdown, cashFlowByMonth, dailyLogTotal, docTotals, entrySituation, financeSummary, parseMoney, payrollTotals,
  quoteSituation, splitInstallments, suggestedPrice
} from '../rules';
import type { DailyLog, FinanceEntry, QuoteLine } from '../types';

const P = { impostosPct: 6, despesasIndiretasPct: 10, comissaoPct: 0, lucroPct: 14 };

describe('precificação', () => {
  it('markup divisor: custo 700 com 30% sobre o preço = 1.000', () => {
    expect(suggestedPrice(700, P)).toBe(1000);
  });
  it('soma >= 100% é inválida', () => {
    expect(suggestedPrice(100, { ...P, lucroPct: 84 })).toBeNaN();
  });
  it('decompõe o preço praticado e mostra o lucro real', () => {
    const b = breakdown(1000, 700, P);
    expect(b.impostos).toBe(60);
    expect(b.despesasIndiretas).toBe(100);
    expect(b.lucro).toBe(140);
    expect(b.lucroPctReal).toBe(14);
    expect(breakdown(900, 700, P).lucro).toBe(56);
  });
});

describe('orçamento', () => {
  const lines: QuoteLine[] = [
    { id: 'a', descricao: 'x', unidade: 'un', quantidade: 2, precoUnitario: 500, custoUnitario: 300 },
    { id: 'b', descricao: 'y', unidade: 'un', quantidade: 1, precoUnitario: 199.99, custoUnitario: 50 }
  ];
  it('totais, desconto limitado e margem', () => {
    const t = docTotals(lines, 99.99);
    expect(t.subtotal).toBe(1199.99);
    expect(t.total).toBe(1100);
    expect(t.custo).toBe(650);
    expect(t.margem).toBe(450);
    expect(docTotals(lines, 99999).total).toBe(0);
  });
  it('enviado fora da validade aparece como vencido', () => {
    expect(quoteSituation({ status: 'enviado', dataEmissao: '2026-01-01', validadeDias: 10 }, '2026-01-12')).toBe('vencido');
    expect(quoteSituation({ status: 'enviado', dataEmissao: '2026-01-01', validadeDias: 10 }, '2026-01-11')).toBe('enviado');
    expect(quoteSituation({ status: 'aprovado', dataEmissao: '2026-01-01', validadeDias: 10 }, '2027-01-01')).toBe('aprovado');
  });
});

describe('parcelas', () => {
  it('soma exata e centavos na 1ª parcela', () => {
    const p = splitInstallments(100, 3, '2026-01-31');
    expect(p.map(x => x.valor)).toEqual([33.34, 33.33, 33.33]);
    expect(p.map(x => x.vencimento)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
    expect(p[1].parcela).toBe('2/3');
  });
  it('intervalo em dias', () => {
    expect(splitInstallments(50, 2, '2026-12-20', 15).map(x => x.vencimento)).toEqual(['2026-12-20', '2027-01-04']);
  });
  it('addMonths em ano bissexto', () => {
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
  });
});

describe('financeiro', () => {
  const base = { companyId: 'c', createdAt: '', updatedAt: '' };
  const entries: FinanceEntry[] = [
    { ...base, id: '1', tipo: 'receber', descricao: '', valor: 1000, vencimento: '2026-12-10' },
    { ...base, id: '2', tipo: 'receber', descricao: '', valor: 500, vencimento: '2026-11-20', pagoEm: '2026-12-02', valorPago: 510 },
    { ...base, id: '3', tipo: 'pagar', descricao: '', valor: 300, vencimento: '2026-11-25' },
    { ...base, id: '4', tipo: 'pagar', descricao: '', valor: 999, vencimento: '2026-11-25', cancelado: true }
  ];
  it('situação do lançamento', () => {
    expect(entrySituation(entries[2], '2026-12-01')).toBe('vencido');
    expect(entrySituation(entries[0], '2026-12-10')).toBe('vence_hoje');
    expect(entrySituation(entries[1], '2026-12-31')).toBe('pago');
    expect(entrySituation(entries[3], '2026-12-31')).toBe('cancelado');
  });
  it('resumo ignora cancelados e usa o valor baixado', () => {
    const s = financeSummary(entries, '2026-12-01', '2026-12-31', '2026-12-01');
    expect(s).toEqual({ receberAberto: 1000, receberVencido: 0, pagarAberto: 300, pagarVencido: 300, recebidoPeriodo: 510, pagoPeriodo: 0 });
  });
  it('fluxo de caixa: realizado pela baixa, previsto pelo vencimento', () => {
    const f = cashFlowByMonth(entries, ['2026-11', '2026-12']);
    expect(f[0]).toMatchObject({ saidasPrevistas: 300, entradasRealizadas: 0 });
    expect(f[1]).toMatchObject({ entradasRealizadas: 510, entradasPrevistas: 1000 });
  });
});

describe('diárias', () => {
  const mk = (q: number, v: number, a = 0, d = 0): DailyLog => ({ id: String(Math.random()), companyId: 'c', createdAt: '', updatedAt: '', workerId: 'w', data: '2026-12-01', quantidade: q, valorDiaria: v, adicionais: a, descontos: d, descricao: '' });
  it('total da diária e do fechamento', () => {
    expect(dailyLogTotal(mk(0.5, 250, 20))).toBe(145);
    const t = payrollTotals([mk(1, 250, 30), mk(1, 250, 30, 100), mk(0.5, 250)]);
    expect(t).toEqual({ dias: 2.5, totalDiarias: 625, totalTransporte: 0, totalRefeicao: 0, totalAdicionais: 60, totalDescontos: 100, total: 585 });
  });
  it('transporte e refeição em campos próprios', () => {
    const l = { ...mk(1, 250, 0, 50), transporte: 20, refeicao: 45 };
    expect(dailyLogTotal(l)).toBe(265); // 250 + 20 + 45 − 50
    const t = payrollTotals([l, { ...mk(0.5, 250), transporte: 20, refeicao: 45 }]);
    expect(t).toEqual({ dias: 1.5, totalDiarias: 375, totalTransporte: 40, totalRefeicao: 90, totalAdicionais: 0, totalDescontos: 50, total: 455 });
  });
});

it('parseMoney aceita formato brasileiro', () => {
  expect(parseMoney('R$ 1.234,56')).toBe(1234.56);
  expect(parseMoney('1234.5')).toBe(1234.5);
});

import { calcSheet, DEFAULT_SHEET_PCT, DEFAULT_SHEET_REF } from '../rules';

describe('ficha de precificação (planilha JVM V3.2)', () => {
  const base = { dias: 1, ajudantes: 0, engenheiros: 1, kmDia: 75, visitas: 0, materiais: 0, locacoes: 0, ref: DEFAULT_SHEET_REF, pct: DEFAULT_SHEET_PCT };
  it('reproduz os valores do exemplo da planilha', () => {
    const c = calcSheet(base);
    expect(c.moEngenharia).toBe(650);
    expect(c.refeicaoEngenharia).toBe(45);
    expect(c.combustivel).toBeCloseTo(50.25, 6);
    expect(c.manutencaoVeiculo).toBeCloseTo(37.5, 6);
    expect(c.totalMoEngenharia).toBe(695);
    expect(c.despesasOperacionais).toBeCloseTo(437.75, 6);
    expect(c.subtotal).toBeCloseTo(1132.75, 6);
    expect(c.margem).toBeCloseTo(339.825, 6);
    expect(c.imposto).toBeCloseTo(147.2575, 6);
    expect(c.totalNota).toBeCloseTo(1619.8325, 6);
    expect(c.desconto).toBeCloseTo(210.578225, 6);
    expect(c.valorProposta).toBeCloseTo(1830.410725, 6);
  });
  it('ajudantes, visitas e materiais', () => {
    const c = calcSheet({ ...base, dias: 2, ajudantes: 2, visitas: 1, materiais: 1000, locacoes: 200 });
    expect(c.moColaborador).toBe(1000); // 250 × 2 × 2
    expect(c.refeicaoColaborador).toBe(180);
    expect(c.passagemColaborador).toBe(80);
    expect(c.visitaTecnica).toBe(250);
    expect(c.combustivel).toBeCloseTo(7.5 * 6.7 * 3, 6); // 2 dias + 1 visita de deslocamento
    expect(c.totalMateriais).toBe(1420); // 1000 + 12% + 10% + 200
  });
});

describe('orçamento com serviços e materiais', () => {
  it('subtotais separados; itens antigos (sem tipo) contam como serviço', () => {
    const t = docTotals([
      { id: '1', descricao: 's', unidade: 'un', quantidade: 2, precoUnitario: 100, custoUnitario: 50 },
      { id: '2', tipo: 'servico', descricao: 's2', unidade: 'un', quantidade: 1, precoUnitario: 50, custoUnitario: 0 },
      { id: '3', tipo: 'material', descricao: 'm', unidade: 'm', quantidade: 10, precoUnitario: 12.5, custoUnitario: 8 }
    ], 25);
    expect(t.servicos).toBe(250);
    expect(t.materiais).toBe(125);
    expect(t.total).toBe(350);
  });
});

import { sheetProfit } from '../rules';

describe('lucro real da ficha', () => {
  it('imposto sobre o preço e lucro como % do preço (custo 1.000)', () => {
    const c = calcSheet({ dias: 0, ajudantes: 0, engenheiros: 0, kmDia: 0, visitas: 0, materiais: 0, locacoes: 0, ref: { ...DEFAULT_SHEET_REF, custosFixos: 1000 }, pct: DEFAULT_SHEET_PCT });
    expect(c.subtotal).toBe(1000);
    expect(c.valorProposta).toBeCloseTo(1615.9, 6);
    const r = sheetProfit(c, DEFAULT_SHEET_PCT);
    expect(r.semDesconto).toEqual({ preco: 1615.9, imposto: 161.59, lucro: 454.31, lucroPct: 28.11 });
    expect(r.comDesconto).toEqual({ preco: 1430, imposto: 143, lucro: 287, lucroPct: 20.07 });
    expect(r.impostoReservado).toBe(130);
    expect(r.precoEquilibrio).toBe(1111.11);
    expect(r.descontoEquilibrioPct).toBe(31.24);
    expect(r.precoMinimo).toBe(1333.33); // lucro mínimo 15%
    expect(r.descontoMaxPct).toBe(17.49);
  });
});

import { buildDre, dreGroupOf, dueDateIn, recurringMonths } from '../rules';
import type { Category } from '../types';

describe('contas recorrentes', () => {
  it('meses e vencimento (dia 31 em fevereiro)', () => {
    expect(recurringMonths({ inicio: '2026-11', frequencia: 'mensal' }, '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(recurringMonths({ inicio: '2026-11', fim: '2026-12', frequencia: 'mensal' }, '2027-02')).toEqual(['2026-11', '2026-12']);
    expect(recurringMonths({ inicio: '2026-01', frequencia: 'trimestral' }, '2026-12')).toEqual(['2026-01', '2026-04', '2026-07', '2026-10']);
    expect(dueDateIn('2027-02', 31)).toBe('2027-02-28');
  });
});

describe('DRE', () => {
  const base = { companyId: 'c', createdAt: '', updatedAt: '' };
  const cat = (id: string, nome: string, tipo: 'receita' | 'despesa', grupoDre?: Category['grupoDre']): Category => ({ ...base, id, nome, tipo, grupoDre });
  const cats = [cat('v', 'Venda de serviços', 'receita'), cat('r', 'Rendimentos financeiros', 'receita'), cat('i', 'Impostos e taxas', 'despesa'),
    cat('m', 'Mão de obra (diárias)', 'despesa'), cat('a', 'Despesas administrativas', 'despesa'), cat('t', 'Transferência entre contas', 'despesa', 'fora')];
  const e = (id: string, tipo: 'receber' | 'pagar', categoriaId: string | undefined, valor: number, vencimento: string, pagoEm?: string): FinanceEntry =>
    ({ ...base, id, tipo, descricao: id, categoriaId, valor, vencimento, pagoEm, valorPago: pagoEm ? valor : undefined });
  const entries = [
    e('1', 'receber', 'v', 10000, '2026-11-10', '2026-11-12'),
    e('2', 'receber', 'v', 5000, '2026-11-30'), // não recebido
    e('3', 'receber', 'r', 0.11, '2026-11-26', '2026-11-26'),
    e('4', 'pagar', 'i', 640, '2026-11-20', '2026-11-20'),
    e('5', 'pagar', 'm', 2000, '2026-11-25', '2026-11-25'),
    e('6', 'pagar', 'a', 1800, '2026-11-05', '2026-11-05'),
    e('7', 'pagar', 't', 9999, '2026-11-05', '2026-11-05'),
    e('8', 'pagar', undefined, 100, '2026-12-01', '2026-12-01')
  ];
  it('linhas automáticas pelo nome da categoria', () => {
    expect(dreGroupOf(cats[2], 'pagar')).toBe('imposto');
    expect(dreGroupOf(cats[3], 'pagar')).toBe('custo');
    expect(dreGroupOf(cat('x', 'Materiais', 'despesa'), 'pagar')).toBe('custo');
    expect(dreGroupOf(cat('y', 'Combustível e deslocamento', 'despesa'), 'pagar')).toBe('custo');
    expect(dreGroupOf(cat('z', 'Serviços de terceiros', 'despesa'), 'pagar')).toBe('custo');
    expect(dreGroupOf(cats[1], 'receber')).toBe('receita_financeira');
    expect(dreGroupOf(undefined, 'pagar')).toBe('despesa');
  });
  it('regime de caixa', () => {
    const d = buildDre(entries, cats, 2026, 'caixa');
    const nov = 10;
    expect(d.grupos.receita.meses[nov]).toBe(10000);
    expect(d.receitaLiquida.meses[nov]).toBe(9360);
    expect(d.lucroBruto.meses[nov]).toBe(7360);
    expect(d.resultadoOperacional.meses[nov]).toBe(5560);
    expect(d.resultado.meses[nov]).toBe(5560.11);
    expect(d.grupos.fora.total).toBe(9999); // fica fora do resultado
    expect(d.resultado.meses[11]).toBe(-100); // sem categoria → despesa
  });
  it('regime de competência inclui o que não foi recebido', () => {
    const d = buildDre(entries, cats, 2026, 'competencia');
    expect(d.grupos.receita.meses[10]).toBe(15000);
  });
});
