/** Regras puras da frota: hodômetro, consumo, custo por km e vencimentos. */
import { addDays, round2 } from './rules';
import type { FuelLog, FuelType, Trip, Vehicle, VehicleExpense, VehicleExpenseKind, VehicleKind } from './types';

export const VEHICLE_KIND_LABEL: Record<VehicleKind, string> = { carro: 'Carro', utilitario: 'Utilitário', caminhonete: 'Caminhonete', caminhao: 'Caminhão', moto: 'Moto', outro: 'Outro' };
export const FUEL_LABEL: Record<FuelType, string> = { gasolina: 'Gasolina', etanol: 'Etanol', flex: 'Flex', diesel: 'Diesel', gnv: 'GNV', eletrico: 'Elétrico' };
export const EXPENSE_LABEL: Record<VehicleExpenseKind, string> = {
  preventiva: 'Manutenção preventiva', corretiva: 'Manutenção corretiva', pneus: 'Pneus', ipva: 'IPVA', seguro: 'Seguro',
  licenciamento: 'Licenciamento', multa: 'Multa', lavagem: 'Lavagem', pedagio: 'Pedágio / estacionamento', outro: 'Outro'
};

export interface FleetData { fuel: FuelLog[]; expenses: VehicleExpense[]; trips: Trip[] }

const live = <T extends { deletedAt?: string }>(l: T[]) => l.filter(x => !x.deletedAt);

/** Hodômetro atual: o maior km registrado (abastecimento, despesa, diário de bordo). */
export function currentKm(v: Pick<Vehicle, 'kmInicial'>, d: FleetData): number {
  return Math.max(
    v.kmInicial || 0,
    ...live(d.fuel).map(f => f.km || 0),
    ...live(d.expenses).map(e => e.km || 0),
    ...live(d.trips).map(t => t.kmFinal || 0)
  );
}

/** Consumo médio (km/l) entre o primeiro e o último abastecimento (o 1º litro não conta). */
export function avgConsumption(fuel: FuelLog[]): number | undefined {
  const l = live(fuel).filter(f => f.km > 0).sort((a, b) => a.km - b.km);
  if (l.length < 2) return undefined;
  const km = l[l.length - 1].km - l[0].km;
  const litros = l.slice(1).reduce((s, f) => s + f.litros, 0);
  return km > 0 && litros > 0 ? round2(km / litros) : undefined;
}

/** Tipos que não entram no custo por km (multa é responsabilidade de quem dirigiu). */
const NOT_KM_COST = new Set<VehicleExpenseKind>(['multa']);

export interface KmCost { km: number; combustivel: number; despesas: number; custoKm: number }

/**
 * Custo por km nos últimos 12 meses: (combustível + manutenção, seguro, IPVA...) ÷
 * km rodados no período. Sem histórico suficiente, usa o custo de referência.
 */
export function kmCost(v: Pick<Vehicle, 'kmInicial'>, d: FleetData, today: string, referencia = 0): KmCost {
  const desde = addDays(today, -365);
  const fuel = live(d.fuel).filter(f => f.data >= desde && f.data <= today);
  const exp = live(d.expenses).filter(e => e.data >= desde && e.data <= today && !NOT_KM_COST.has(e.tipo));
  const pontos = [
    ...fuel.map(f => f.km), ...exp.map(e => e.km || 0),
    ...live(d.trips).filter(t => t.data >= desde && t.data <= today).flatMap(t => [t.kmInicial, t.kmFinal])
  ].filter(k => k > 0);
  const km = pontos.length >= 2 ? Math.max(...pontos) - Math.min(...pontos) : 0;
  const combustivel = round2(fuel.reduce((s, f) => s + f.valor, 0));
  const despesas = round2(exp.reduce((s, e) => s + e.valor, 0));
  const custoKm = km >= 100 ? round2((combustivel + despesas) / km) : referencia;
  return { km, combustivel, despesas, custoKm };
}

export const tripKm = (t: Pick<Trip, 'kmInicial' | 'kmFinal'>): number => Math.max(0, (t.kmFinal || 0) - (t.kmInicial || 0));
export const tripCost = (t: Pick<Trip, 'kmInicial' | 'kmFinal' | 'custoKm'>): number => round2(tripKm(t) * (t.custoKm || 0));

export interface FleetAlert { texto: string; nivel: 'vencido' | 'vencendo' }

/** Vencimentos do veículo (documentos e revisão) nos próximos 30 dias ou 1.000 km. */
export function vehicleAlerts(v: Vehicle, km: number, today: string, lastExpenses: VehicleExpense[] = []): FleetAlert[] {
  const out: FleetAlert[] = [];
  const lim = addDays(today, 30);
  const check = (data: string | undefined, nome: string) => {
    if (!data) return;
    if (data < today) out.push({ texto: `${nome} vencido em ${data.split('-').reverse().join('/')}`, nivel: 'vencido' });
    else if (data <= lim) out.push({ texto: `${nome} vence em ${data.split('-').reverse().join('/')}`, nivel: 'vencendo' });
  };
  check(v.licenciamento, 'Licenciamento');
  check(v.seguroValidade, 'Seguro');
  check(v.ipvaVencimento, 'IPVA');
  // revisão: a do cadastro ou a próxima indicada na última manutenção
  const last = live(lastExpenses).filter(e => e.proximaKm || e.proximaData).sort((a, b) => b.data.localeCompare(a.data))[0];
  const revKm = last?.proximaKm || v.revisaoKm;
  const revData = last?.proximaData || v.revisaoData;
  check(revData, 'Revisão');
  if (revKm) {
    if (km >= revKm) out.push({ texto: `Revisão dos ${revKm.toLocaleString('pt-BR')} km atrasada (hodômetro ${km.toLocaleString('pt-BR')} km)`, nivel: 'vencido' });
    else if (revKm - km <= 1000) out.push({ texto: `Revisão em ${(revKm - km).toLocaleString('pt-BR')} km`, nivel: 'vencendo' });
  }
  return out;
}
