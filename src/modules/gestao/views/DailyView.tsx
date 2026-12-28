/** Diárias de mão de obra: lançamento (individual ou equipe), fechamento e recibo. */
import React, { useMemo, useState } from 'react';
import { CalendarDays, FileDown, HandCoins, HardHat, Pencil, Plus, Trash2, Undo2, Users } from 'lucide-react';
import { WorkersPanel } from './RegistersView';
import {
  active, closePayroll, getCollection, openLogs, removeRecord, saleLabel, saveDailyLog, saveDailyLogsForTeam, undoPayroll, workerName
} from '../repository';
import { addDays, dailyLogTotal, dateBr, money, PAYMENT_LABEL, payrollTotals, todayIso } from '../rules';
import { openPdf, payrollPdf } from '../pdf';
import type { DailyLog, PaymentMethod } from '../types';
import { AccountSelect, SaleSelect, WorkerSelect } from './pickers';
import {
  Badge, btnIcon, btnPrimary, btnSecondary, btnSuccess, cardCls, confirmAsk, EmptyState, Field, inputCls, Modal, MoneyInput, notify,
  notifyError, PageHeader, Table, tdCls, thCls, useGestaoData
} from './ui';

function weekStart(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = domingo
  return addDays(iso, -((dow + 6) % 7)); // segunda-feira
}

export const DailyView: React.FC = () => {
  useGestaoData();
  const [tab, setTab] = useState<'lancamentos' | 'fechamento'>('lancamentos');
  const [start, setStart] = useState(weekStart(todayIso()));
  const [end, setEnd] = useState(addDays(weekStart(todayIso()), 6));
  const [workerF, setWorkerF] = useState('');
  const [editing, setEditing] = useState<Partial<DailyLog> | null>(null);
  const [team, setTeam] = useState(false);
  const [closing, setClosing] = useState<string | null>(null);
  const [cadastro, setCadastro] = useState(false);
  const workers = active('workers');

  const logs = active('dailyLogs').filter(l => l.data >= start && l.data <= end && (!workerF || l.workerId === workerF)).sort((a, b) => b.data.localeCompare(a.data) || workerName(a.workerId).localeCompare(workerName(b.workerId)));
  const tot = payrollTotals(logs);
  // diárias lançadas pela agenda que ficaram fora do período mostrado
  const agendaFora = active('dailyLogs').filter(l => l.taskId && !l.payrollId && (l.data < start || l.data > end) && (!workerF || l.workerId === workerF)).sort((a, b) => a.data.localeCompare(b.data));
  const quoteNo = (id?: string) => (id ? active('quotes').find(q => q.id === id)?.numero : undefined);

  /** Diárias em aberto (não fechadas) por profissional, de qualquer data até o fim do período. */
  const openByWorker = useMemo(() => workers.map(w => {
    const l = openLogs(w.id, '0000-01-01', end);
    return { worker: w, logs: l, totals: payrollTotals(l) };
  }).filter(x => x.logs.length > 0), [workers, end, logs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const payrolls = active('payrolls').slice().sort((a, b) => b.numero.localeCompare(a.numero));

  return (
    <div>
      <PageHeader title="Diárias de mão de obra" subtitle="Lance os dias trabalhados por profissional e obra; feche o período, gere o recibo e o pagamento."
        actions={<>
          <button type="button" className={btnSecondary} onClick={() => setCadastro(true)} title="Cadastrar e editar os profissionais pagos por diária"><HardHat className="w-4 h-4" /> Profissionais diaristas ({workers.filter(w => w.ativo !== false).length})</button>
          <button type="button" className={btnSecondary} onClick={() => setTeam(true)} disabled={!workers.length}><Users className="w-4 h-4" /> Lançar equipe</button>
          <button type="button" className={btnPrimary} onClick={() => setEditing({ data: todayIso(), quantidade: 1, transporte: 0, refeicao: 0, adicionais: 0, descontos: 0, descricao: '', workerId: '' })} disabled={!workers.length}><Plus className="w-4 h-4" /> Lançar diária</button>
        </>} />

      {workers.length === 0 && <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">Cadastre os profissionais no botão <button type="button" className="font-bold underline" onClick={() => setCadastro(true)}>Profissionais diaristas</button> (com o valor da diária) para lançar as diárias.</div>}
      {cadastro && <Modal size="xl" title="Profissionais diaristas" onClose={() => setCadastro(false)} footer={<button type="button" className={btnSecondary} onClick={() => setCadastro(false)}>Fechar</button>}><WorkersPanel /></Modal>}

      <div className="inline-flex rounded-xl border border-slate-300 bg-white overflow-hidden text-xs mb-4">
        <button type="button" onClick={() => setTab('lancamentos')} className={`px-4 py-2 font-semibold ${tab === 'lancamentos' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}>Lançamentos</button>
        <button type="button" onClick={() => setTab('fechamento')} className={`px-4 py-2 font-semibold ${tab === 'fechamento' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}>Fechamento e pagamento</button>
      </div>

      {tab === 'lancamentos' && <>
        <div className="flex flex-wrap items-end gap-2 mb-3">
          <Field label="De"><input type="date" className={inputCls} value={start} onChange={e => setStart(e.target.value)} /></Field>
          <Field label="Até"><input type="date" className={inputCls} value={end} onChange={e => setEnd(e.target.value)} /></Field>
          <button type="button" className={btnSecondary} onClick={() => { const s = weekStart(addDays(start, -7)); setStart(s); setEnd(addDays(s, 6)); }}>‹ Semana</button>
          <button type="button" className={btnSecondary} onClick={() => { const s = weekStart(addDays(start, 7)); setStart(s); setEnd(addDays(s, 6)); }}>Semana ›</button>
          <Field label="Profissional" className="w-64"><WorkerSelect value={workerF} onChange={setWorkerF} includeInactive /></Field>
        </div>
        {agendaFora.length > 0 && (
          <div className="mb-3 p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex flex-wrap items-center gap-2">
            <span className="flex-1 min-w-[220px]"><b>{agendaFora.length} diária(s) lançada(s) pela agenda</b> fora deste período ({[...new Set(agendaFora.map(l => dateBr(l.data)))].slice(0, 4).join(', ')}{agendaFora.length > 4 ? '…' : ''}).</span>
            <button type="button" className={btnSecondary} onClick={() => { const ds = [start, end, ...agendaFora.map(l => l.data)].sort(); setStart(ds[0]); setEnd(ds[ds.length - 1]); }}>Mostrar no período</button>
          </div>
        )}
        {logs.length === 0 ? <EmptyState icon={CalendarDays} title="Nenhuma diária no período" /> : (
          <Table head={<>
            <th className={thCls}>Data</th><th className={thCls}>Profissional</th><th className={thCls}>Obra (orçamento)</th><th className={`${thCls} text-right`}>Qtd.</th>
            <th className={`${thCls} text-right`}>Diária</th><th className={`${thCls} text-right`}>Transporte</th><th className={`${thCls} text-right`}>Refeição</th><th className={`${thCls} text-right`}>Outros / desc.</th><th className={`${thCls} text-right`}>Total</th><th className={thCls}>Situação</th><th className={`${thCls} text-right`}>Ações</th>
          </>} foot={<tr className="bg-slate-50 font-bold text-xs">
            <td className={tdCls} colSpan={3}>Total do período</td><td className={`${tdCls} text-right`}>{tot.dias.toLocaleString('pt-BR')}</td>
            <td className={`${tdCls} text-right`}>{money(tot.totalDiarias)}</td><td className={`${tdCls} text-right`}>{money(tot.totalTransporte)}</td><td className={`${tdCls} text-right`}>{money(tot.totalRefeicao)}</td><td className={`${tdCls} text-right`}>{money(tot.totalAdicionais - tot.totalDescontos)}</td>
            <td className={`${tdCls} text-right`}>{money(tot.total)}</td><td className={tdCls} colSpan={2} />
          </tr>}>
            {logs.map(l => (
              <tr key={l.id} className="hover:bg-slate-50">
                <td className={tdCls}>{dateBr(l.data)}</td>
                <td className={`${tdCls} font-semibold`}>{workerName(l.workerId)}{l.descricao && <div className="text-[10px] text-slate-500 font-normal">{l.descricao}</div>}</td>
                <td className={tdCls}>{l.saleId ? saleLabel(l.saleId) : l.quoteId ? <>{quoteNo(l.quoteId) || 'Orçamento excluído'} <span className="text-[10px] text-slate-500">(não aprovado)</span></> : '—'}
                  {l.taskId && <span className="ml-1 px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 text-[10px] font-semibold">Agenda</span>}</td>
                <td className={`${tdCls} text-right`}>{l.quantidade.toLocaleString('pt-BR')}</td>
                <td className={`${tdCls} text-right`}>{money(l.valorDiaria)}</td>
                <td className={`${tdCls} text-right`}>{l.transporte ? money(l.transporte) : '—'}</td>
                <td className={`${tdCls} text-right`}>{l.refeicao ? money(l.refeicao) : '—'}</td>
                <td className={`${tdCls} text-right`}>{l.adicionais ? `+${money(l.adicionais)}` : ''} {l.descontos ? `−${money(l.descontos)}` : ''}{!l.adicionais && !l.descontos ? '—' : ''}</td>
                <td className={`${tdCls} text-right font-bold`}>{money(dailyLogTotal(l))}</td>
                <td className={tdCls}>{l.payrollId ? <Badge color="green">Fechada</Badge> : <Badge color="amber">A pagar</Badge>}</td>
                <td className={`${tdCls} text-right whitespace-nowrap`}>
                  {!l.payrollId && <>
                    <button type="button" className={btnIcon} title="Editar" onClick={() => setEditing(l)}><Pencil className="w-4 h-4" /></button>
                    <button type="button" className={btnIcon} title="Excluir" onClick={async () => { if (await confirmAsk('Excluir esta diária?', { danger: true, okLabel: 'Excluir' })) removeRecord('dailyLogs', l.id); }}><Trash2 className="w-4 h-4" /></button>
                  </>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </>}

      {tab === 'fechamento' && <>
        <h3 className="font-bold text-xs text-slate-700 mb-2">Diárias em aberto até {dateBr(end)}</h3>
        {openByWorker.length === 0 ? <p className="text-xs text-slate-500 mb-6">Nenhuma diária em aberto.</p> : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 mb-6">
            {openByWorker.map(x => (
              <div key={x.worker.id} className={`${cardCls} p-3`}>
                <div className="flex justify-between items-start">
                  <div><div className="font-bold text-sm text-slate-900">{x.worker.nome}</div><div className="text-[11px] text-slate-500">{x.worker.funcao}{x.worker.pix ? ` · PIX ${x.worker.pix}` : ''}</div></div>
                  <div className="text-right"><div className="text-lg font-extrabold text-blue-700">{money(x.totals.total)}</div><div className="text-[10px] text-slate-500">{x.totals.dias.toLocaleString('pt-BR')} diária(s)</div></div>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">De {dateBr(x.logs[0].data)} a {dateBr(x.logs[x.logs.length - 1].data)}</div>
                <button type="button" className={`${btnSuccess} mt-3 w-full`} onClick={() => setClosing(x.worker.id)}><HandCoins className="w-4 h-4" /> Fechar e pagar</button>
              </div>
            ))}
          </div>
        )}
        <h3 className="font-bold text-xs text-slate-700 mb-2">Fechamentos</h3>
        {payrolls.length === 0 ? <p className="text-xs text-slate-500">Nenhum fechamento ainda.</p> : (
          <Table head={<>
            <th className={thCls}>Número</th><th className={thCls}>Profissional</th><th className={thCls}>Período</th><th className={`${thCls} text-right`}>Total</th><th className={thCls}>Pagamento</th><th className={`${thCls} text-right`}>Ações</th>
          </>}>
            {payrolls.map(p => (
              <tr key={p.id} className="hover:bg-slate-50">
                <td className={`${tdCls} font-bold`}>{p.numero}</td>
                <td className={tdCls}>{workerName(p.workerId)}</td>
                <td className={tdCls}>{dateBr(p.periodoInicio)} a {dateBr(p.periodoFim)}</td>
                <td className={`${tdCls} text-right font-bold`}>{money(p.total)}</td>
                <td className={tdCls}>{p.pagoEm ? <Badge color="green">Pago {dateBr(p.pagoEm)}{p.formaPagamento ? ` · ${PAYMENT_LABEL[p.formaPagamento]}` : ''}</Badge> : <Badge color="amber">Em contas a pagar</Badge>}</td>
                <td className={`${tdCls} text-right whitespace-nowrap`}>
                  <button type="button" className={btnIcon} title="Recibo (PDF)" onClick={() => openPdf(payrollPdf(p, getCollection('workers').find(w => w.id === p.workerId)), `${p.numero}.pdf`)}><FileDown className="w-4 h-4" /></button>
                  {!p.pagoEm && <button type="button" className={btnIcon} title="Desfazer fechamento" onClick={async () => {
                    if (await confirmAsk(`Desfazer o fechamento ${p.numero}?`, { detail: 'As diárias voltam a ficar em aberto e o lançamento em contas a pagar é excluído.', okLabel: 'Desfazer' })) { undoPayroll(p); notify('Fechamento desfeito.'); }
                  }}><Undo2 className="w-4 h-4" /></button>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </>}

      {editing && <DailyLogEditor initial={editing} onClose={() => setEditing(null)} />}
      {team && <TeamDialog onClose={() => setTeam(false)} />}
      {closing && <CloseDialog workerId={closing} end={end} onClose={() => setClosing(null)} />}
    </div>
  );
};

const DailyLogEditor: React.FC<{ initial: Partial<DailyLog>; onClose: () => void }> = ({ initial, onClose }) => {
  const [l, setL] = useState<Partial<DailyLog>>(initial);
  const set = (p: Partial<DailyLog>) => setL(prev => ({ ...prev, ...p }));
  const save = (again: boolean) => {
    if (!l.workerId) { notify('Selecione o profissional.', 'error'); return; }
    saveDailyLog(l);
    notify('Diária lançada.');
    if (again) setL({ ...l, id: undefined, data: addDays(l.data || todayIso(), 1) }); else onClose();
  };
  return (
    <Modal title={l.id ? 'Editar diária' : 'Lançar diária'} onClose={onClose}
      footer={<>
        <button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button>
        {!l.id && <button type="button" className={btnSecondary} onClick={() => save(true)}>Salvar e lançar dia seguinte</button>}
        <button type="button" className={btnPrimary} onClick={() => save(false)}>Salvar</button>
      </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Profissional" className="col-span-2"><WorkerSelect value={l.workerId || ''} onChange={id => {
          const w = active('workers').find(x => x.id === id);
          set(l.id ? { workerId: id } : { workerId: id, valorDiaria: w?.valorDiaria || 0, transporte: w?.valorTransporte || 0, refeicao: w?.valorRefeicao || 0 });
        }} /></Field>
        <Field label="Data"><input type="date" className={inputCls} value={l.data} onChange={e => set({ data: e.target.value })} /></Field>
        <Field label="Quantidade">
          <select className={inputCls} value={String(l.quantidade)} onChange={e => set({ quantidade: Number(e.target.value) })}>
            <option value="1">1 diária</option><option value="0.5">Meia diária</option><option value="1.5">1,5 diária</option><option value="2">2 diárias</option>
          </select>
        </Field>
        <Field label="Valor da diária"><MoneyInput value={l.valorDiaria || 0} onChange={n => set({ valorDiaria: n })} /></Field>
        <Field label="Total do dia"><div className="p-2 text-sm font-extrabold text-blue-700">{money(dailyLogTotal({ quantidade: l.quantidade || 0, valorDiaria: l.valorDiaria || 0, transporte: l.transporte || 0, refeicao: l.refeicao || 0, adicionais: l.adicionais || 0, descontos: l.descontos || 0 }))}</div></Field>
        <Field label="Transporte" hint="Passagem ida e volta / combustível"><MoneyInput value={l.transporte || 0} onChange={n => set({ transporte: n })} /></Field>
        <Field label="Refeição" hint="Almoço / alimentação do dia"><MoneyInput value={l.refeicao || 0} onChange={n => set({ refeicao: n })} /></Field>
        <Field label="Outros adicionais" hint="Hora extra, bônus"><MoneyInput value={l.adicionais || 0} onChange={n => set({ adicionais: n })} /></Field>
        <Field label="Descontos" hint="Adiantamentos, vales"><MoneyInput value={l.descontos || 0} onChange={n => set({ descontos: n })} /></Field>
        <Field label="Obra (orçamento aprovado)" className="col-span-2"><SaleSelect value={l.saleId} onChange={id => set({ saleId: id || undefined })} /></Field>
        <Field label="Atividade / observação" className="col-span-2"><input className={inputCls} value={l.descricao} onChange={e => set({ descricao: e.target.value })} /></Field>
      </div>
    </Modal>
  );
};

const TeamDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const workers = active('workers').filter(w => w.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome));
  const [sel, setSel] = useState<string[]>([]);
  const [data, setData] = useState(todayIso());
  const [quantidade, setQuantidade] = useState(1);
  const [adicionais, setAdicionais] = useState(0);
  const [padrao, setPadrao] = useState(true);
  const [transporte, setTransporte] = useState(0);
  const [refeicao, setRefeicao] = useState(0);
  const [saleId, setSaleId] = useState('');
  const [descricao, setDescricao] = useState('');
  const save = () => {
    if (!sel.length) { notify('Marque os profissionais da equipe.', 'error'); return; }
    saveDailyLogsForTeam(sel, { data, quantidade, adicionais, descontos: 0, saleId: saleId || undefined, descricao, ...(padrao ? {} : { transporte, refeicao }) });
    notify(`${sel.length} diária(s) lançada(s).`);
    onClose();
  };
  const extras = (w?: typeof workers[number]) => padrao ? (w?.valorTransporte || 0) + (w?.valorRefeicao || 0) : transporte + refeicao;
  const total = sel.reduce((s, id) => { const w = workers.find(x => x.id === id); return s + (w?.valorDiaria || 0) * quantidade + extras(w) + adicionais; }, 0);
  return (
    <Modal title="Lançar diárias da equipe" onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Lançar {sel.length} diária(s) — {money(total)}</button></>}>
      <div className="grid grid-cols-2 gap-3 mb-3">
        <Field label="Data"><input type="date" className={inputCls} value={data} onChange={e => setData(e.target.value)} /></Field>
        <Field label="Quantidade">
          <select className={inputCls} value={String(quantidade)} onChange={e => setQuantidade(Number(e.target.value))}><option value="1">1 diária</option><option value="0.5">Meia diária</option></select>
        </Field>
        <label className="col-span-2 flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={padrao} onChange={e => setPadrao(e.target.checked)} /> Transporte e refeição do cadastro de cada profissional</label>
        {!padrao && <>
          <Field label="Transporte por pessoa"><MoneyInput value={transporte} onChange={setTransporte} /></Field>
          <Field label="Refeição por pessoa"><MoneyInput value={refeicao} onChange={setRefeicao} /></Field>
        </>}
        <Field label="Outros adicionais por pessoa" hint="Hora extra, bônus"><MoneyInput value={adicionais} onChange={setAdicionais} /></Field>
        <Field label="Obra (orçamento aprovado)"><SaleSelect value={saleId} onChange={setSaleId} /></Field>
        <Field label="Atividade" className="col-span-2"><input className={inputCls} value={descricao} onChange={e => setDescricao(e.target.value)} /></Field>
      </div>
      <div className="flex justify-between items-center mb-1">
        <span className="text-xs font-bold text-slate-700">Equipe</span>
        <button type="button" className="text-xs text-blue-600 font-semibold" onClick={() => setSel(sel.length === workers.length ? [] : workers.map(w => w.id))}>{sel.length === workers.length ? 'Desmarcar todos' : 'Marcar todos'}</button>
      </div>
      <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-64 overflow-y-auto">
        {workers.map(w => (
          <label key={w.id} className="flex items-center gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-slate-50">
            <input type="checkbox" checked={sel.includes(w.id)} onChange={e => setSel(e.target.checked ? [...sel, w.id] : sel.filter(x => x !== w.id))} />
            <span className="flex-1 font-semibold">{w.nome} <span className="font-normal text-slate-500">— {w.funcao}</span></span>
            <span className="text-right">{money(w.valorDiaria)}{padrao && (w.valorTransporte || w.valorRefeicao) ? <span className="block text-[10px] text-slate-500">+ transp. {money(w.valorTransporte || 0)} · ref. {money(w.valorRefeicao || 0)}</span> : null}</span>
          </label>
        ))}
      </div>
    </Modal>
  );
};

const CloseDialog: React.FC<{ workerId: string; end: string; onClose: () => void }> = ({ workerId, end: initialEnd, onClose }) => {
  const all = openLogs(workerId, '0000-01-01', initialEnd);
  const [start, setStart] = useState(all[0]?.data || todayIso());
  const [end, setEnd] = useState(initialEnd);
  const [pagarAgora, setPagarAgora] = useState(true);
  const [pagoEm, setPagoEm] = useState(todayIso());
  const [forma, setForma] = useState<PaymentMethod>('pix');
  const [conta, setConta] = useState(active('accounts')[0]?.id || '');
  const logs = openLogs(workerId, start, end);
  const t = payrollTotals(logs);
  const go = () => {
    try {
      const p = closePayroll(workerId, start, end, { vencimento: pagoEm, pagarAgora: pagarAgora ? { pagoEm, formaPagamento: forma, contaId: conta || undefined } : undefined });
      notify(`Fechamento ${p.numero} criado${pagarAgora ? ' e pago' : ' (em contas a pagar)'}.`);
      openPdf(payrollPdf(p, getCollection('workers').find(w => w.id === workerId)), `${p.numero}.pdf`);
      onClose();
    } catch (e) { notifyError(e); }
  };
  return (
    <Modal title={`Fechar diárias — ${workerName(workerId)}`} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnSuccess} disabled={!logs.length} onClick={go}><HandCoins className="w-4 h-4" /> Fechar {money(t.total)} e gerar recibo</button></>}>
      <div className="grid grid-cols-2 gap-3 mb-3">
        <Field label="De"><input type="date" className={inputCls} value={start} onChange={e => setStart(e.target.value)} /></Field>
        <Field label="Até"><input type="date" className={inputCls} value={end} onChange={e => setEnd(e.target.value)} /></Field>
      </div>
      <div className="text-xs bg-slate-50 rounded-xl p-3 space-y-0.5 mb-3">
        <div className="flex justify-between"><span>{t.dias.toLocaleString('pt-BR')} diária(s)</span><span>{money(t.totalDiarias)}</span></div>
        <div className="flex justify-between"><span>Transporte</span><span>+ {money(t.totalTransporte)}</span></div>
        <div className="flex justify-between"><span>Refeição</span><span>+ {money(t.totalRefeicao)}</span></div>
        {t.totalAdicionais > 0 && <div className="flex justify-between"><span>Outros adicionais</span><span>+ {money(t.totalAdicionais)}</span></div>}
        <div className="flex justify-between"><span>Descontos</span><span>− {money(t.totalDescontos)}</span></div>
        <div className="flex justify-between font-bold text-sm border-t border-slate-200 pt-1"><span>Total a pagar</span><span>{money(t.total)}</span></div>
      </div>
      <label className="flex items-center gap-2 text-xs font-semibold mb-2"><input type="checkbox" checked={pagarAgora} onChange={e => setPagarAgora(e.target.checked)} /> Já pago agora (senão fica em Contas a pagar)</label>
      <div className="grid grid-cols-3 gap-3">
        <Field label={pagarAgora ? 'Data do pagamento' : 'Vencimento'}><input type="date" className={inputCls} value={pagoEm} onChange={e => setPagoEm(e.target.value)} /></Field>
        {pagarAgora && <>
          <Field label="Forma"><select className={inputCls} value={forma} onChange={e => setForma(e.target.value as PaymentMethod)}>{(Object.keys(PAYMENT_LABEL) as PaymentMethod[]).map(k => <option key={k} value={k}>{PAYMENT_LABEL[k]}</option>)}</select></Field>
          <Field label="Conta"><AccountSelect value={conta} onChange={setConta} /></Field>
        </>}
      </div>
    </Modal>
  );
};
