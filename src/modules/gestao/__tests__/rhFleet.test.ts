import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem: Record<string, string> = {};
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (k in mem ? mem[k] : null),
  setItem: (k: string, v: string) => { mem[k] = String(v); },
  removeItem: (k: string) => { delete mem[k]; },
  clear: () => { Object.keys(mem).forEach(k => delete mem[k]); },
  key: (i: number) => Object.keys(mem)[i] ?? null,
  get length() { return Object.keys(mem).length; }
} as Storage);

import { __resetCache, configureStore } from '../store';
import { __resetLocalStoreForTests } from '../../../services/localStore';
import { active, upsertRecord } from '../repository';
import { calcPayslip, defaultLine, DEFAULT_RH, inssEmpregado, irrfMensal, rhSettings, vacationPeriods } from '../rhRules';
import { avgConsumption, currentKm, kmCost, vehicleAlerts } from '../fleetRules';
import { closePayroll, openPayroll, payrollRows, reopenPayroll, salePayrollCost, savePayrollLine, saveEmployee, saveVacation } from '../rh';
import { saleFleetCost, saveFuel, saveTrip, saveVehicle, saveVehicleExpense } from '../fleet';
import { obraResult } from '../erp';
import type { Employee, FuelLog, Sale, Vacation, Vehicle } from '../types';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
});

const emp = (o: Partial<Employee> = {}): Employee => ({
  id: 'e1', companyId: 'emp', createdAt: '', updatedAt: '', nome: 'Carlos', cpf: '', cargo: 'Eletricista', admissao: '2025-03-10', vinculo: 'clt',
  salarioBase: 3000, periculosidade: true, dependentesIR: 0, documentos: [], ativo: true, ...o
});

describe('INSS e IRRF', () => {
  it('INSS progressivo e teto', () => {
    expect(inssEmpregado(1518, DEFAULT_RH.inss)).toBe(113.85);
    expect(inssEmpregado(3000, DEFAULT_RH.inss)).toBe(253.41); // 113,85 + 114,83 + 24,73
    expect(inssEmpregado(20000, DEFAULT_RH.inss)).toBe(inssEmpregado(8157.41, DEFAULT_RH.inss));
  });
  it('IR zerado até R$ 5.000 com a Lei 15.270', () => {
    const cfg = rhSettings();
    expect(irrfMensal(5000, inssEmpregado(5000, cfg.inss), 0, cfg)).toBe(0);
    expect(irrfMensal(5000, inssEmpregado(5000, cfg.inss), 0, { ...cfg, redutorLei15270: false })).toBeGreaterThan(300);
  });
  it('IR com redução parcial entre 5 mil e 7.350', () => {
    const cfg = rhSettings();
    const sem = irrfMensal(6000, inssEmpregado(6000, cfg.inss), 0, { ...cfg, redutorLei15270: false });
    const com = irrfMensal(6000, inssEmpregado(6000, cfg.inss), 0, cfg);
    expect(round(sem - com)).toBe(round(978.62 - 0.133145 * 6000));
  });
  it('última faixa do IR sobrevive ao JSON (Infinity → null)', () => {
    const cfg = rhSettings(JSON.parse(JSON.stringify(DEFAULT_RH)));
    expect(cfg.irrf[cfg.irrf.length - 1][0]).toBe(Infinity);
  });
});
const round = (n: number) => Math.round(n * 100) / 100;

describe('recibo do mês', () => {
  it('periculosidade, horas extras, VT e custo da empresa', () => {
    const e = emp({ valeTransporteDia: 10, diasVT: 22 });
    const c = calcPayslip(e, { ...defaultLine(e, '2026-11'), he50: 10 });
    expect(c.periculosidade).toBe(900);
    expect(c.horasExtras).toBe(round((3900 / 220) * 1.5 * 10));
    expect(c.bruto).toBe(round(3000 + 900 + c.horasExtras));
    expect(c.vt).toBe(180); // 6% de 3000 < 220 de custo
    expect(c.fgts).toBe(round(c.bruto * 0.08));
    expect(c.beneficios).toBe(40); // VT 220 − 180 descontado
    expect(c.custoTotal).toBeGreaterThan(c.bruto * 1.25); // Simples: sem patronal
    expect(c.liquido).toBe(round(c.bruto - c.inss - c.irrf - c.vt));
  });
  it('admissão no meio do mês é proporcional', () => {
    expect(defaultLine(emp({ admissao: '2026-11-16' }), '2026-11').dias).toBe(15);
  });
  it('PJ não tem encargos', () => {
    const c = calcPayslip(emp({ vinculo: 'pj' }), defaultLine(emp(), '2026-11'));
    expect(c.inss + c.fgts + c.provFerias).toBe(0);
    expect(c.custoTotal).toBe(3000);
  });
  it('valores da contabilidade substituem o cálculo', () => {
    const c = calcPayslip(emp(), { ...defaultLine(emp(), '2026-11'), inssManual: 400, irrfManual: 50 });
    expect([c.inss, c.irrf]).toEqual([400, 50]);
  });
});

describe('férias', () => {
  const v = (inicio: string, dias: number): Vacation => ({ id: inicio, companyId: 'emp', createdAt: '', updatedAt: '', employeeId: 'e1', inicio, dias });
  it('períodos, abatimento do mais antigo e vencimento', () => {
    const p = vacationPeriods(emp({ admissao: '2024-01-10' }), [v('2025-06-01', 20)], '2026-12-23');
    expect(p.map(x => [x.saldo, x.situacao])).toEqual([[10, 'vencido'], [30, 'vencendo'], [30, 'aquisitivo']]);
    const p2 = vacationPeriods(emp({ admissao: '2024-01-10' }), [], '2027-02-01');
    expect(p2[0].situacao).toBe('vencido');
  });
});

describe('folha mensal e obra', () => {
  it('abre com os ativos, rateia na obra, fecha em contas a pagar e reabre', () => {
    const e = saveEmployee({ nome: 'Carlos', admissao: '2025-01-01', salarioBase: 3000, periculosidade: true });
    saveEmployee({ nome: 'Saiu', admissao: '2024-01-01', demissao: '2026-10-31', salarioBase: 2000 });
    const sale = upsertRecord('sales', { numero: 'V1', clientId: 'c', titulo: 'Obra', dataVenda: '2026-11-01', lines: [], descontoValor: 0, status: 'em_execucao', observacoes: '' } as Partial<Sale>) as Sale;
    let run = openPayroll('2026-11');
    expect(run.linhas.map(l => l.employeeId)).toEqual([e.id]);
    run = savePayrollLine(run, { ...run.linhas[0], rateio: [{ saleId: sale.id, pct: 50 }] });
    const custo = payrollRows(run)[0].calc.custoTotal;
    expect(salePayrollCost(sale.id)).toBe(round(custo / 2));
    expect(obraResult(active('sales')[0]).real.mao_obra).toBe(round(custo / 2));
    expect(() => savePayrollLine(run, { ...run.linhas[0], rateio: [{ saleId: sale.id, pct: 120 }] })).toThrow(/100%/);

    run = closePayroll(run);
    const ents = active('entries').filter(x => x.payrollRunId === run.id);
    expect(ents.map(x => x.descricao.split(' ')[0]).sort()).toEqual(['FGTS', 'INSS', 'Salário']);
    expect(ents.find(x => x.employeeId === e.id)!.vencimento).toBe('2026-12-05');
    expect(openPayroll('2026-11').status).toBe('fechada');
    reopenPayroll(active('payrollRuns')[0]);
    expect(active('entries').filter(x => x.payrollRunId === run.id)).toHaveLength(0);
  });
  it('férias: valida os dias', () => {
    expect(() => saveVacation({ employeeId: 'e1', inicio: '2026-12-01', dias: 3 })).toThrow();
  });
});

describe('frota', () => {
  const fl = (km: number, litros: number, valor: number, data = '2026-06-01'): FuelLog => ({ id: String(km), companyId: 'emp', createdAt: '', updatedAt: '', vehicleId: 'v', data, km, litros, valor });
  const veh = { kmInicial: 1000 } as Vehicle;
  it('consumo, hodômetro e custo por km', () => {
    const fuel = [fl(1000, 40, 240), fl(1500, 50, 300), fl(2000, 50, 300)];
    expect(avgConsumption(fuel)).toBe(10);
    expect(currentKm(veh, { fuel, expenses: [], trips: [] })).toBe(2000);
    const c = kmCost(veh, { fuel, expenses: [{ id: 'x', companyId: '', createdAt: '', updatedAt: '', vehicleId: 'v', data: '2026-07-01', tipo: 'preventiva', descricao: '', valor: 160, km: 1800 }], trips: [] }, '2026-12-23');
    expect(c.custoKm).toBe(1); // (840 + 160) / 1000 km
  });
  it('sem histórico usa a referência', () => {
    expect(kmCost(veh, { fuel: [], expenses: [], trips: [] }, '2026-12-23', 0.85).custoKm).toBe(0.85);
  });
  it('alertas de vencimento e revisão', () => {
    const a = vehicleAlerts({ licenciamento: '2026-12-01', seguroValidade: '2027-01-10', revisaoKm: 2500, kmInicial: 0 } as Vehicle, 2000, '2026-12-23');
    expect(a.map(x => x.nivel)).toEqual(['vencido', 'vencendo', 'vencendo']);
  });
  it('abastecimento gera conta a pagar; diário de bordo vai para a obra', () => {
    const v = saveVehicle({ placa: 'abc-1d23', modelo: 'Strada', kmInicial: 10000 });
    expect(v.placa).toBe('ABC1D23');
    expect(() => saveVehicle({ placa: 'ABC1D23', modelo: 'Outro' })).toThrow(/placa/);
    saveFuel({ vehicleId: v.id, data: '2026-12-01', km: 10000, litros: 40, valor: 240 }, { lancar: true, pago: true });
    expect(() => saveFuel({ vehicleId: v.id, data: '2026-12-02', km: 9000, litros: 10, valor: 60 }, { lancar: false, pago: false })).toThrow(/hodômetro/);
    saveVehicleExpense({ vehicleId: v.id, data: '2026-12-05', tipo: 'preventiva', valor: 300, km: 10500, descricao: 'óleo' }, { lancar: true, pago: false });
    const pagar = active('entries').filter(e => e.vehicleId === v.id);
    expect(pagar.map(e => [e.valor, !!e.pagoEm])).toEqual([[240, true], [300, false]]);
    const sale = upsertRecord('sales', { numero: 'V1', clientId: 'c', titulo: 'Obra', dataVenda: '2026-12-01', lines: [], descontoValor: 0, status: 'em_execucao', observacoes: '' } as Partial<Sale>) as Sale;
    const t = saveTrip({ vehicleId: v.id, data: '2026-12-10', kmInicial: 10500, kmFinal: 10620, saleId: sale.id, custoKm: 1.2 });
    expect(t.custoKm).toBe(1.2);
    expect(saleFleetCost(sale.id)).toBe(144);
    expect(obraResult(active('sales')[0]).real.deslocamento).toBe(144);
  });
});
