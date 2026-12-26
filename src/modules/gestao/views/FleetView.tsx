/** Frota: veículos, abastecimentos, manutenções e despesas, diário de bordo (km por obra) e vencimentos. */
import React, { useState } from 'react';
import { Car, Fuel, Plus, Route, Trash2, Wrench } from 'lucide-react';
import { active, removeRecord, saleLabel } from '../repository';
import {
  deleteFleetItem, fleetAlerts, fleetData, saveFuel, saveTrip, saveVehicle, saveVehicleExpense, vehicleKm, vehicleKmCost, vehicleLabel
} from '../fleet';
import { avgConsumption, EXPENSE_LABEL, FUEL_LABEL, tripCost, tripKm, VEHICLE_KIND_LABEL } from '../fleetRules';
import { dateBr, money, round2, todayIso } from '../rules';
import type { FuelLog, FuelType, Trip, Vehicle, VehicleExpense, VehicleExpenseKind, VehicleKind } from '../types';
import { SaleSelect, SupplierSelect } from './pickers';
import {
  Badge, btnIcon, btnPrimary, btnSecondary, confirmAsk, EmptyState, Field, inputCls, Modal, MoneyInput, notify, notifyError, NumberInput,
  PageHeader, StatCard, Table, tdCls, thCls, useGestaoData
} from './ui';

type Tab = 'veiculos' | 'abastecimentos' | 'despesas' | 'diario';
const km = (n?: number) => (n || n === 0 ? `${n.toLocaleString('pt-BR')} km` : '—');

export const FleetView: React.FC = () => {
  useGestaoData();
  const [tab, setTab] = useState<Tab>('veiculos');
  const [vehicle, setVehicle] = useState<Partial<Vehicle> | null>(null);
  const [fuel, setFuel] = useState<Partial<FuelLog> | null>(null);
  const [exp, setExp] = useState<Partial<VehicleExpense> | null>(null);
  const [trip, setTrip] = useState<Partial<Trip> | null>(null);
  const [filtro, setFiltro] = useState('');
  const vehicles = active('vehicles').sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.placa.localeCompare(b.placa));
  const alerts = fleetAlerts();
  const today = todayIso();
  const mes = today.slice(0, 7);
  const gastoMes = round2(
    active('fuelLogs').filter(f => f.data.slice(0, 7) === mes).reduce((s, f) => s + f.valor, 0)
    + active('vehicleExpenses').filter(e => e.data.slice(0, 7) === mes).reduce((s, e) => s + e.valor, 0)
  );
  const first = vehicles.find(v => v.ativo)?.id;
  const byVehicle = <T extends { vehicleId: string }>(l: T[]) => l.filter(x => !filtro || x.vehicleId === filtro);

  const del = async (col: 'fuelLogs' | 'vehicleExpenses' | 'trips', item: FuelLog | VehicleExpense | Trip) => {
    if (!(await confirmAsk('Excluir este lançamento?', { detail: col !== 'trips' ? 'A conta a pagar gerada por ele também sai.' : undefined, danger: true, okLabel: 'Excluir' }))) return;
    try { if (col === 'trips') removeRecord('trips', item.id); else deleteFleetItem(col, item as FuelLog | VehicleExpense); } catch (e) { notifyError(e); }
  };

  return (
    <div>
      <PageHeader title="Frota" subtitle="Abastecimentos e despesas entram em Contas a pagar. O diário de bordo leva os km rodados para o custo das obras (km × custo por km do veículo)."
        actions={<>
          <button type="button" className={btnSecondary} disabled={!first} onClick={() => setFuel({ vehicleId: filtro || first, data: today, tanqueCheio: true })}><Fuel className="w-4 h-4" /> Abastecimento</button>
          <button type="button" className={btnSecondary} disabled={!first} onClick={() => setExp({ vehicleId: filtro || first, data: today, tipo: 'preventiva' })}><Wrench className="w-4 h-4" /> Despesa</button>
          <button type="button" className={btnSecondary} disabled={!first} onClick={() => { const v = vehicles.find(x => x.id === (filtro || first)); setTrip({ vehicleId: v?.id, data: today, kmInicial: v ? vehicleKm(v) : 0 }); }}><Route className="w-4 h-4" /> Diário de bordo</button>
          <button type="button" className={btnPrimary} onClick={() => setVehicle({ tipo: 'carro', combustivel: 'flex', kmInicial: 0, ativo: true })}><Plus className="w-4 h-4" /> Veículo</button>
        </>} />
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
        <StatCard label="Veículos ativos" value={String(vehicles.filter(v => v.ativo).length)} icon={Car} />
        <StatCard label="Gasto no mês" value={money(gastoMes)} hint="combustível + despesas" />
        <StatCard label="Vencimentos" value={String(alerts.length)} tone={alerts.some(a => a.nivel === 'vencido') ? 'red' : alerts.length ? 'amber' : 'slate'} hint="documentos e revisões" />
      </div>
      {alerts.length > 0 && (
        <div className="mb-4 p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs space-y-1">
          {alerts.map((a, i) => <div key={i} className={a.nivel === 'vencido' ? 'text-red-700' : 'text-amber-800'}><b>{a.vehicle.placa}</b>: {a.texto}</div>)}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="inline-flex rounded-xl border border-slate-300 bg-white overflow-hidden text-xs">
          {([['veiculos', 'Veículos'], ['abastecimentos', 'Abastecimentos'], ['despesas', 'Manutenção e despesas'], ['diario', 'Diário de bordo']] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={`px-3 py-2 font-semibold ${tab === k ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{l}</button>
          ))}
        </div>
        {tab !== 'veiculos' && (
          <select className={`${inputCls} max-w-[220px]`} value={filtro} onChange={e => setFiltro(e.target.value)}>
            <option value="">Todos os veículos</option>
            {vehicles.map(v => <option key={v.id} value={v.id}>{v.placa} — {v.modelo}</option>)}
          </select>
        )}
      </div>

      {tab === 'veiculos' && (vehicles.length === 0 ? <EmptyState icon={Car} title="Nenhum veículo" text="Cadastre os veículos da empresa para controlar combustível, manutenção e vencimentos." /> : (
        <Table head={<><th className={thCls}>Veículo</th><th className={`${thCls} text-right`}>Hodômetro</th><th className={`${thCls} text-right`}>Consumo</th><th className={`${thCls} text-right`}>Custo por km</th><th className={thCls}>Vencimentos</th></>}>
          {vehicles.map(v => {
            const d = fleetData(v.id);
            const cons = avgConsumption(d.fuel);
            const ck = vehicleKmCost(v);
            const al = alerts.filter(a => a.vehicle.id === v.id);
            return (
              <tr key={v.id} className={`cursor-pointer hover:bg-slate-50 ${v.ativo ? '' : 'opacity-50'}`} onClick={() => setVehicle(v)}>
                <td className={tdCls}><b>{v.placa}</b> — {v.modelo}<br /><span className="text-slate-400">{VEHICLE_KIND_LABEL[v.tipo]} · {FUEL_LABEL[v.combustivel]}{v.ano ? ` · ${v.ano}` : ''}{v.responsavel ? ` · ${v.responsavel}` : ''}</span></td>
                <td className={`${tdCls} text-right`}>{km(vehicleKm(v))}</td>
                <td className={`${tdCls} text-right`}>{cons ? `${cons.toLocaleString('pt-BR')} km/l` : '—'}</td>
                <td className={`${tdCls} text-right`}>{money(ck.custoKm)}<span className="block text-[10px] text-slate-400">{ck.km >= 100 ? `${ck.km.toLocaleString('pt-BR')} km em 12 meses` : 'referência (sem histórico)'}</span></td>
                <td className={tdCls}>{al.length ? al.map((a, i) => <Badge key={i} color={a.nivel === 'vencido' ? 'red' : 'amber'}>{a.texto.split(' ')[0]}</Badge>) : <Badge color="green">em dia</Badge>}</td>
              </tr>
            );
          })}
        </Table>
      ))}

      {tab === 'abastecimentos' && (() => {
        const list = byVehicle(active('fuelLogs')).sort((a, b) => b.data.localeCompare(a.data) || b.km - a.km);
        return list.length === 0 ? <EmptyState icon={Fuel} title="Nenhum abastecimento" /> : (
          <Table head={<><th className={thCls}>Data</th><th className={thCls}>Veículo</th><th className={`${thCls} text-right`}>Hodômetro</th><th className={`${thCls} text-right`}>Litros</th><th className={`${thCls} text-right`}>R$/litro</th><th className={`${thCls} text-right`}>Valor</th><th className={thCls}></th></>}>
            {list.map(f => (
              <tr key={f.id}>
                <td className={tdCls}>{dateBr(f.data)}</td><td className={tdCls}>{vehicleLabel(f.vehicleId)}{f.posto ? <span className="block text-slate-400">{f.posto}</span> : null}</td>
                <td className={`${tdCls} text-right`}>{km(f.km)}</td><td className={`${tdCls} text-right`}>{f.litros.toLocaleString('pt-BR')}</td>
                <td className={`${tdCls} text-right`}>{money(f.litros ? f.valor / f.litros : 0)}</td><td className={`${tdCls} text-right font-semibold`}>{money(f.valor)}</td>
                <td className={tdCls}><button type="button" className={btnIcon} onClick={() => del('fuelLogs', f)}><Trash2 className="w-4 h-4" /></button></td>
              </tr>
            ))}
          </Table>
        );
      })()}

      {tab === 'despesas' && (() => {
        const list = byVehicle(active('vehicleExpenses')).sort((a, b) => b.data.localeCompare(a.data));
        return list.length === 0 ? <EmptyState icon={Wrench} title="Nenhuma despesa" /> : (
          <Table head={<><th className={thCls}>Data</th><th className={thCls}>Veículo</th><th className={thCls}>Tipo</th><th className={`${thCls} text-right`}>Hodômetro</th><th className={thCls}>Próxima</th><th className={`${thCls} text-right`}>Valor</th><th className={thCls}></th></>}>
            {list.map(e => (
              <tr key={e.id}>
                <td className={tdCls}>{dateBr(e.data)}</td><td className={tdCls}>{vehicleLabel(e.vehicleId)}</td>
                <td className={tdCls}>{EXPENSE_LABEL[e.tipo]}{e.descricao && <span className="block text-slate-400">{e.descricao}</span>}</td>
                <td className={`${tdCls} text-right`}>{km(e.km)}</td>
                <td className={tdCls}>{[e.proximaKm ? km(e.proximaKm) : '', e.proximaData ? dateBr(e.proximaData) : ''].filter(Boolean).join(' ou ') || '—'}</td>
                <td className={`${tdCls} text-right font-semibold`}>{money(e.valor)}</td>
                <td className={tdCls}><button type="button" className={btnIcon} onClick={() => del('vehicleExpenses', e)}><Trash2 className="w-4 h-4" /></button></td>
              </tr>
            ))}
          </Table>
        );
      })()}

      {tab === 'diario' && (() => {
        const list = byVehicle(active('trips')).sort((a, b) => b.data.localeCompare(a.data) || b.kmFinal - a.kmFinal);
        return list.length === 0 ? <EmptyState icon={Route} title="Nenhuma viagem" text="Registre o km de saída e de chegada de cada ida a obra: o custo vai para a obra." /> : (
          <Table head={<><th className={thCls}>Data</th><th className={thCls}>Veículo</th><th className={thCls}>Obra / destino</th><th className={`${thCls} text-right`}>Km</th><th className={`${thCls} text-right`}>Custo/km</th><th className={`${thCls} text-right`}>Custo</th><th className={thCls}></th></>}>
            {list.map(t => (
              <tr key={t.id}>
                <td className={tdCls}>{dateBr(t.data)}</td><td className={tdCls}>{vehicleLabel(t.vehicleId)}{t.motorista ? <span className="block text-slate-400">{t.motorista}</span> : null}</td>
                <td className={tdCls}>{t.saleId ? saleLabel(t.saleId) : <span className="text-slate-400">sem obra</span>}{t.destino ? <span className="block text-slate-400">{t.destino}</span> : null}</td>
                <td className={`${tdCls} text-right`}>{tripKm(t).toLocaleString('pt-BR')}</td><td className={`${tdCls} text-right`}>{money(t.custoKm)}</td>
                <td className={`${tdCls} text-right font-semibold`}>{money(tripCost(t))}</td>
                <td className={tdCls}><button type="button" className={btnIcon} onClick={() => del('trips', t)}><Trash2 className="w-4 h-4" /></button></td>
              </tr>
            ))}
          </Table>
        );
      })()}

      {vehicle && <VehicleForm initial={vehicle} onClose={() => setVehicle(null)} />}
      {fuel && <FuelForm initial={fuel} onClose={() => setFuel(null)} />}
      {exp && <ExpenseForm initial={exp} onClose={() => setExp(null)} />}
      {trip && <TripForm initial={trip} onClose={() => setTrip(null)} />}
    </div>
  );
};

const VehicleSelect: React.FC<{ value?: string; onChange: (id: string) => void }> = ({ value, onChange }) => (
  <select className={inputCls} value={value || ''} onChange={e => onChange(e.target.value)}>
    {active('vehicles').filter(v => v.ativo || v.id === value).map(v => <option key={v.id} value={v.id}>{v.placa} — {v.modelo}</option>)}
  </select>
);

const PayOpts: React.FC<{ lancar: boolean; pago: boolean; set: (p: { lancar?: boolean; pago?: boolean }) => void }> = ({ lancar, pago, set }) => (
  <div className="col-span-2 flex flex-wrap gap-4 text-xs mt-1">
    <label className="flex items-center gap-1.5"><input type="checkbox" checked={lancar} onChange={e => set({ lancar: e.target.checked })} /> Lançar em Contas a pagar</label>
    {lancar && <label className="flex items-center gap-1.5"><input type="checkbox" checked={pago} onChange={e => set({ pago: e.target.checked })} /> Já pago (cartão/dinheiro)</label>}
  </div>
);

const VehicleForm: React.FC<{ initial: Partial<Vehicle>; onClose: () => void }> = ({ initial, onClose }) => {
  const [v, setV] = useState<Partial<Vehicle>>(initial);
  const set = (x: Partial<Vehicle>) => setV(p => ({ ...p, ...x }));
  const save = () => { try { saveVehicle(v); notify('Veículo salvo.'); onClose(); } catch (e) { notifyError(e); } };
  const del = async () => {
    if (!v.id) return;
    const d = fleetData(v.id);
    if (d.fuel.length || d.expenses.length || d.trips.length) { notify('Veículo com lançamentos: desative em vez de excluir.', 'error'); return; }
    if (await confirmAsk('Excluir este veículo?', { danger: true, okLabel: 'Excluir' })) { removeRecord('vehicles', v.id); onClose(); }
  };
  return (
    <Modal size="lg" title={v.id ? `${v.placa} — ${v.modelo}` : 'Novo veículo'} onClose={onClose}
      footer={<>{v.id && <button type="button" className={`${btnSecondary} mr-auto text-red-700`} onClick={del}><Trash2 className="w-4 h-4" /> Excluir</button>}<button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Salvar</button></>}>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Field label="Placa"><input autoFocus className={inputCls} value={v.placa || ''} onChange={e => set({ placa: e.target.value.toUpperCase() })} placeholder="ABC1D23" /></Field>
        <Field label="Modelo" className="col-span-2"><input className={inputCls} value={v.modelo || ''} onChange={e => set({ modelo: e.target.value })} placeholder="Ex.: Strada Freedom 1.3" /></Field>
        <Field label="Marca"><input className={inputCls} value={v.marca || ''} onChange={e => set({ marca: e.target.value || undefined })} /></Field>
        <Field label="Ano"><NumberInput value={v.ano || 0} onChange={n => set({ ano: n || undefined })} /></Field>
        <Field label="Tipo">
          <select className={inputCls} value={v.tipo} onChange={e => set({ tipo: e.target.value as VehicleKind })}>{(Object.keys(VEHICLE_KIND_LABEL) as VehicleKind[]).map(k => <option key={k} value={k}>{VEHICLE_KIND_LABEL[k]}</option>)}</select>
        </Field>
        <Field label="Combustível">
          <select className={inputCls} value={v.combustivel} onChange={e => set({ combustivel: e.target.value as FuelType })}>{(Object.keys(FUEL_LABEL) as FuelType[]).map(k => <option key={k} value={k}>{FUEL_LABEL[k]}</option>)}</select>
        </Field>
        <Field label="Hodômetro inicial"><NumberInput value={v.kmInicial || 0} min={0} onChange={n => set({ kmInicial: n })} /></Field>
        <Field label="Renavam"><input className={inputCls} value={v.renavam || ''} onChange={e => set({ renavam: e.target.value || undefined })} /></Field>
        <Field label="Responsável"><input className={inputCls} value={v.responsavel || ''} onChange={e => set({ responsavel: e.target.value || undefined })} /></Field>
        <Field label="Licenciamento vence"><input type="date" className={inputCls} value={v.licenciamento || ''} onChange={e => set({ licenciamento: e.target.value || undefined })} /></Field>
        <Field label="Seguro vence"><input type="date" className={inputCls} value={v.seguroValidade || ''} onChange={e => set({ seguroValidade: e.target.value || undefined })} /></Field>
        <Field label="IPVA vence"><input type="date" className={inputCls} value={v.ipvaVencimento || ''} onChange={e => set({ ipvaVencimento: e.target.value || undefined })} /></Field>
        <Field label="Próxima revisão (km)"><NumberInput value={v.revisaoKm || 0} min={0} onChange={n => set({ revisaoKm: n || undefined })} /></Field>
        <Field label="Próxima revisão (data)"><input type="date" className={inputCls} value={v.revisaoData || ''} onChange={e => set({ revisaoData: e.target.value || undefined })} /></Field>
        <label className="flex items-center gap-2 text-xs self-end pb-2"><input type="checkbox" checked={v.ativo !== false} onChange={e => set({ ativo: e.target.checked })} /> Ativo</label>
        <Field label="Observações" className="col-span-2 sm:col-span-4"><textarea rows={2} className={inputCls} value={v.observacoes || ''} onChange={e => set({ observacoes: e.target.value || undefined })} /></Field>
      </div>
    </Modal>
  );
};

const FuelForm: React.FC<{ initial: Partial<FuelLog>; onClose: () => void }> = ({ initial, onClose }) => {
  const [f, setF] = useState<Partial<FuelLog>>(initial);
  const [o, setO] = useState({ lancar: true, pago: true });
  const set = (x: Partial<FuelLog>) => setF(p => ({ ...p, ...x }));
  const save = () => { try { saveFuel(f, o); notify('Abastecimento lançado.'); onClose(); } catch (e) { notifyError(e); } };
  const v = active('vehicles').find(x => x.id === f.vehicleId);
  return (
    <Modal title="Abastecimento" onClose={onClose} footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Lançar</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Veículo" className="col-span-2"><VehicleSelect value={f.vehicleId} onChange={id => set({ vehicleId: id })} /></Field>
        <Field label="Data"><input type="date" className={inputCls} value={f.data || ''} onChange={e => set({ data: e.target.value })} /></Field>
        <Field label="Hodômetro" hint={v ? `Último: ${km(vehicleKm(v))}` : undefined}><NumberInput value={f.km || 0} min={0} onChange={n => set({ km: n })} /></Field>
        <Field label="Litros"><NumberInput value={f.litros || 0} min={0} step={0.01} onChange={n => set({ litros: n })} /></Field>
        <Field label="Valor total"><MoneyInput value={f.valor || 0} onChange={n => set({ valor: n })} /></Field>
        <Field label="Posto"><input className={inputCls} value={f.posto || ''} onChange={e => set({ posto: e.target.value || undefined })} /></Field>
        <Field label="Motorista"><input className={inputCls} value={f.motorista || ''} onChange={e => set({ motorista: e.target.value || undefined })} /></Field>
        <PayOpts lancar={o.lancar} pago={o.pago} set={p => setO(x => ({ ...x, ...p }))} />
      </div>
    </Modal>
  );
};

const ExpenseForm: React.FC<{ initial: Partial<VehicleExpense>; onClose: () => void }> = ({ initial, onClose }) => {
  const [e, setE] = useState<Partial<VehicleExpense>>(initial);
  const [o, setO] = useState({ lancar: true, pago: false });
  const set = (x: Partial<VehicleExpense>) => setE(p => ({ ...p, ...x }));
  const save = () => { try { saveVehicleExpense(e, o); notify('Despesa lançada.'); onClose(); } catch (err) { notifyError(err); } };
  const manut = e.tipo === 'preventiva' || e.tipo === 'corretiva' || e.tipo === 'pneus';
  return (
    <Modal title="Manutenção ou despesa do veículo" onClose={onClose} footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Lançar</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Veículo" className="col-span-2"><VehicleSelect value={e.vehicleId} onChange={id => set({ vehicleId: id })} /></Field>
        <Field label="Tipo">
          <select className={inputCls} value={e.tipo} onChange={x => set({ tipo: x.target.value as VehicleExpenseKind })}>{(Object.keys(EXPENSE_LABEL) as VehicleExpenseKind[]).map(k => <option key={k} value={k}>{EXPENSE_LABEL[k]}</option>)}</select>
        </Field>
        <Field label="Data"><input type="date" className={inputCls} value={e.data || ''} onChange={x => set({ data: x.target.value })} /></Field>
        <Field label="Descrição" className="col-span-2"><input className={inputCls} value={e.descricao || ''} onChange={x => set({ descricao: x.target.value })} placeholder="Ex.: troca de óleo e filtros" /></Field>
        <Field label="Valor"><MoneyInput value={e.valor || 0} onChange={n => set({ valor: n })} /></Field>
        <Field label="Hodômetro"><NumberInput value={e.km || 0} min={0} onChange={n => set({ km: n || undefined })} /></Field>
        <Field label="Fornecedor / oficina" className="col-span-2"><SupplierSelect value={e.supplierId} onChange={id => set({ supplierId: id || undefined })} /></Field>
        {manut && <>
          <Field label="Próxima (km)"><NumberInput value={e.proximaKm || 0} min={0} onChange={n => set({ proximaKm: n || undefined })} /></Field>
          <Field label="Próxima (data)"><input type="date" className={inputCls} value={e.proximaData || ''} onChange={x => set({ proximaData: x.target.value || undefined })} /></Field>
        </>}
        <PayOpts lancar={o.lancar} pago={o.pago} set={p => setO(x => ({ ...x, ...p }))} />
      </div>
    </Modal>
  );
};

const TripForm: React.FC<{ initial: Partial<Trip>; onClose: () => void }> = ({ initial, onClose }) => {
  const [t, setT] = useState<Partial<Trip>>(initial);
  const set = (x: Partial<Trip>) => setT(p => ({ ...p, ...x }));
  const v = active('vehicles').find(x => x.id === t.vehicleId);
  const ck = v ? vehicleKmCost(v, t.data || todayIso()).custoKm : 0;
  const save = () => { try { saveTrip(t); notify('Viagem registrada.'); onClose(); } catch (e) { notifyError(e); } };
  return (
    <Modal title="Diário de bordo" onClose={onClose} footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Registrar</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Veículo" className="col-span-2"><VehicleSelect value={t.vehicleId} onChange={id => { const nv = active('vehicles').find(x => x.id === id); set({ vehicleId: id, kmInicial: nv ? vehicleKm(nv) : 0 }); }} /></Field>
        <Field label="Data"><input type="date" className={inputCls} value={t.data || ''} onChange={e => set({ data: e.target.value })} /></Field>
        <Field label="Motorista"><input className={inputCls} value={t.motorista || ''} onChange={e => set({ motorista: e.target.value || undefined })} /></Field>
        <Field label="Km saída"><NumberInput value={t.kmInicial || 0} min={0} onChange={n => set({ kmInicial: n })} /></Field>
        <Field label="Km chegada"><NumberInput value={t.kmFinal || 0} min={0} onChange={n => set({ kmFinal: n })} /></Field>
        <Field label="Obra" className="col-span-2"><SaleSelect value={t.saleId} onChange={id => set({ saleId: id || undefined })} /></Field>
        <Field label="Destino" className="col-span-2"><input className={inputCls} value={t.destino || ''} onChange={e => set({ destino: e.target.value || undefined })} /></Field>
      </div>
      <p className="text-xs text-slate-500 mt-3">{tripKm({ kmInicial: t.kmInicial || 0, kmFinal: t.kmFinal || 0 })} km × {money(ck)}/km = <b>{money(round2(tripKm({ kmInicial: t.kmInicial || 0, kmFinal: t.kmFinal || 0 }) * ck))}</b>{t.saleId ? ' no custo da obra' : ''}.</p>
    </Modal>
  );
};
