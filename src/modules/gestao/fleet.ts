/** Operações da frota: veículos, abastecimentos, despesas, diário de bordo e custo nas obras. */
import { active, categoryByName, getCollection, getSettings, removeRecord, upsertRecord } from './repository';
import { batch } from './store';
import { round2, todayIso } from './rules';
import { currentKm, EXPENSE_LABEL, kmCost, tripCost, vehicleAlerts, type FleetAlert, type FleetData, type KmCost } from './fleetRules';
import type { Category, FinanceEntry, FuelLog, Trip, Vehicle, VehicleExpense } from './types';

const ensureCat = (nome: string): Category =>
  categoryByName(nome) || upsertRecord('categories', { nome, tipo: 'despesa' } as Partial<Category>);

export const vehicleLabel = (id?: string) => {
  const v = getCollection('vehicles').find(x => x.id === id);
  return v ? `${v.placa} — ${v.modelo}` : '—';
};

export function fleetData(vehicleId: string): FleetData {
  return {
    fuel: active('fuelLogs').filter(f => f.vehicleId === vehicleId),
    expenses: active('vehicleExpenses').filter(e => e.vehicleId === vehicleId),
    trips: active('trips').filter(t => t.vehicleId === vehicleId)
  };
}

/** Custo de referência por km (sem histórico): da ficha de precificação (combustível ÷ km/l + manutenção por km). */
export function referenceKmCost(): number {
  const r = getSettings().sheetRef;
  return round2((r.kmPorLitro ? r.gasolina / r.kmPorLitro : 0) + (r.manutencaoKm || 0));
}

export const vehicleKm = (v: Vehicle) => currentKm(v, fleetData(v.id));
export const vehicleKmCost = (v: Vehicle, today = todayIso()): KmCost => kmCost(v, fleetData(v.id), today, referenceKmCost());
export const vehicleAlertsOf = (v: Vehicle, today = todayIso()): FleetAlert[] => vehicleAlerts(v, vehicleKm(v), today, fleetData(v.id).expenses);

export function saveVehicle(v: Partial<Vehicle>): Vehicle {
  const placa = (v.placa || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (placa.length < 7) throw new Error('Informe a placa.');
  if (!v.modelo?.trim()) throw new Error('Informe o modelo.');
  const dup = active('vehicles').find(x => x.id !== v.id && x.placa === placa);
  if (dup) throw new Error('Já existe um veículo com esta placa.');
  return upsertRecord('vehicles', { tipo: 'carro', combustivel: 'flex', kmInicial: 0, ativo: true, ...v, placa, modelo: v.modelo.trim() });
}

/** Conta a pagar do abastecimento/despesa (já paga, se informado). */
function payable(id: string, base: Partial<FinanceEntry>, pago: boolean): string {
  upsertRecord('entries', {
    id, tipo: 'pagar', ...base, deletedAt: undefined,
    ...(pago ? { pagoEm: base.vencimento, valorPago: base.valor, jurosMulta: 0, desconto: 0, formaPagamento: 'cartao' } : {})
  } as Partial<FinanceEntry>);
  return id;
}

export function saveFuel(f: Partial<FuelLog>, opts: { lancar: boolean; pago: boolean }): FuelLog {
  if (!f.vehicleId) throw new Error('Escolha o veículo.');
  if (!(Number(f.litros) > 0) || !(Number(f.valor) > 0)) throw new Error('Informe litros e valor.');
  const v = active('vehicles').find(x => x.id === f.vehicleId);
  if (v && f.km && !f.id) {
    const atual = vehicleKm(v);
    if (f.km < atual) throw new Error(`O hodômetro (${f.km} km) é menor que o último registrado (${atual} km).`);
  }
  let saved!: FuelLog;
  batch(() => {
    saved = upsertRecord('fuelLogs', { data: todayIso(), ...f });
    if (opts.lancar) {
      const entryId = payable(saved.entryId || `${saved.id}-pg`, {
        descricao: `Abastecimento ${vehicleLabel(saved.vehicleId)}${saved.posto ? ` — ${saved.posto}` : ''}`, vehicleId: saved.vehicleId,
        categoriaId: ensureCat('Combustível e deslocamento').id, valor: saved.valor, vencimento: saved.data
      }, opts.pago);
      if (saved.entryId !== entryId) saved = upsertRecord('fuelLogs', { ...saved, entryId });
    }
  });
  return saved;
}

export function saveVehicleExpense(e: Partial<VehicleExpense>, opts: { lancar: boolean; pago: boolean }): VehicleExpense {
  if (!e.vehicleId) throw new Error('Escolha o veículo.');
  if (!(Number(e.valor) > 0)) throw new Error('Informe o valor.');
  let saved!: VehicleExpense;
  batch(() => {
    saved = upsertRecord('vehicleExpenses', { data: todayIso(), tipo: 'preventiva', descricao: '', ...e });
    if (opts.lancar) {
      const cat = ['ipva', 'licenciamento', 'multa'].includes(saved.tipo) ? 'Impostos e taxas' : 'Manutenção de veículos';
      const entryId = payable(saved.entryId || `${saved.id}-pg`, {
        descricao: `${EXPENSE_LABEL[saved.tipo]} ${vehicleLabel(saved.vehicleId)}${saved.descricao ? ` — ${saved.descricao}` : ''}`,
        vehicleId: saved.vehicleId, supplierId: saved.supplierId, categoriaId: ensureCat(cat).id, valor: saved.valor, vencimento: saved.data
      }, opts.pago);
      if (saved.entryId !== entryId) saved = upsertRecord('vehicleExpenses', { ...saved, entryId });
    }
  });
  return saved;
}

/** Exclui abastecimento/despesa e a conta a pagar dele (se ainda não paga). */
export function deleteFleetItem(col: 'fuelLogs' | 'vehicleExpenses', item: FuelLog | VehicleExpense): void {
  const ent = item.entryId ? active('entries').find(e => e.id === item.entryId) : undefined;
  const conciliado = ent && active('bankTxs').some(b => b.status === 'conciliado' && (b.entryId === ent.id || b.entryIds?.includes(ent.id)));
  if (conciliado) throw new Error('A conta a pagar deste lançamento já foi conciliada com o extrato: desfaça a conciliação antes.');
  batch(() => {
    if (ent) removeRecord('entries', ent.id);
    removeRecord(col, item.id);
  });
}

/** Diário de bordo: grava o custo por km do veículo na data (entra no custo da obra). */
export function saveTrip(t: Partial<Trip>): Trip {
  if (!t.vehicleId) throw new Error('Escolha o veículo.');
  if (!(Number(t.kmFinal) > Number(t.kmInicial))) throw new Error('O km final deve ser maior que o inicial.');
  const v = active('vehicles').find(x => x.id === t.vehicleId);
  const custoKm = t.custoKm || (v ? vehicleKmCost(v, t.data || todayIso()).custoKm : referenceKmCost());
  return upsertRecord('trips', { data: todayIso(), ...t, custoKm });
}

/** Custo de deslocamento da obra pelo diário de bordo. */
export function saleFleetCost(saleId: string): number {
  return round2(active('trips').filter(t => t.saleId === saleId).reduce((s, t) => s + tripCost(t), 0));
}

export function fleetAlerts(today = todayIso()): Array<{ vehicle: Vehicle } & FleetAlert> {
  return active('vehicles').filter(v => v.ativo).flatMap(v => vehicleAlertsOf(v, today).map(a => ({ vehicle: v, ...a })));
}
