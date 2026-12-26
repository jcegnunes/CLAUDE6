/** Contratos de manutenção: faturamento recorrente, reajuste anual e visitas programadas na agenda. */
import React, { useState } from 'react';
import { CalendarClock, FileSignature, Plus, Percent, Trash2 } from 'lucide-react';
import { active, clientName } from '../repository';
import { contractAlerts, deleteContract, newContractDraft, readjustContract, saveContract } from '../erp';
import { CONTRACT_STATUS_COLOR, CONTRACT_STATUS_LABEL, INDEX_LABEL, nextAnniversary, readjusted, VISIT_LABEL } from '../erpRules';
import { dateBr, FREQ_LABEL, money, todayIso } from '../rules';
import type { Contract, ContractStatus, ReadjustIndex, RecurringFrequency, VisitFrequency } from '../types';
import { AccountSelect, ClientSelect } from './pickers';
import {
  Badge, btnPrimary, btnSecondary, confirmAsk, EmptyState, Field, inputCls, matches, Modal, MoneyInput, notify, notifyError, NumberInput,
  PageHeader, SearchBox, StatCard, Table, tdCls, thCls, useGestaoData
} from './ui';

export const ContractsView: React.FC = () => {
  useGestaoData();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'' | ContractStatus>('ativo');
  const [edit, setEdit] = useState<Partial<Contract> | null>(null);
  const all = active('contracts');
  const rows = all.filter(c => (!status || c.status === status) && matches(q, c.numero, c.titulo, clientName(c.clientId)))
    .sort((a, b) => a.numero.localeCompare(b.numero));
  const ativos = all.filter(c => c.status === 'ativo');
  const mrr = ativos.reduce((s, c) => s + c.valorMensal, 0);
  const alerts = contractAlerts();
  const today = todayIso();
  const visitasMes = active('tasks').filter(t => t.contractId && !t.concluidaEm && t.vencimento.slice(0, 7) === today.slice(0, 7)).length;

  return (
    <div>
      <PageHeader title="Contratos de manutenção" subtitle="O contrato gera as parcelas a receber todo mês (conta recorrente) e as visitas preventivas na agenda de Tarefas."
        actions={<button type="button" className={btnPrimary} onClick={() => setEdit(newContractDraft())}><Plus className="w-4 h-4" /> Novo contrato</button>} />
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
        <StatCard label="Receita mensal recorrente" value={money(mrr)} hint={`${ativos.length} contrato(s) ativo(s)`} tone="green" />
        <StatCard label="Visitas abertas no mês" value={String(visitasMes)} icon={CalendarClock} />
        <StatCard label="Atenção" value={String(alerts.length)} tone={alerts.length ? 'amber' : 'slate'} hint="vencendo ou com reajuste" />
      </div>
      {alerts.length > 0 && (
        <div className="mb-4 p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-800 space-y-1">
          {alerts.map((a, i) => <div key={i}><button type="button" className="font-bold hover:underline" onClick={() => setEdit(a.contract)}>{a.contract.numero} — {a.contract.titulo}</button>: {a.texto}</div>)}
        </div>
      )}
      <div className="flex flex-wrap gap-2 mb-3">
        <SearchBox value={q} onChange={setQ} placeholder="Buscar contrato ou cliente..." />
        <select className={`${inputCls} max-w-[160px]`} value={status} onChange={e => setStatus(e.target.value as typeof status)}>
          <option value="">Todos</option>
          {(Object.keys(CONTRACT_STATUS_LABEL) as ContractStatus[]).map(s => <option key={s} value={s}>{CONTRACT_STATUS_LABEL[s]}</option>)}
        </select>
      </div>
      {rows.length === 0 ? <EmptyState icon={FileSignature} title="Nenhum contrato" text="Cadastre contratos de manutenção preventiva (SPDA, subestação, ensaios periódicos...)." /> : (
        <Table head={<><th className={thCls}>Contrato</th><th className={thCls}>Cliente</th><th className={thCls}>Vigência</th><th className={thCls}>Visitas</th><th className={thCls}>Situação</th><th className={`${thCls} text-right`}>Valor mensal</th></>}>
          {rows.map(c => (
            <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setEdit(c)}>
              <td className={tdCls}><b>{c.numero}</b><br />{c.titulo}</td>
              <td className={tdCls}>{clientName(c.clientId)}</td>
              <td className={tdCls}>{dateBr(c.inicio)} a {c.fim ? dateBr(c.fim) : 'indeterminado'}</td>
              <td className={tdCls}>{VISIT_LABEL[c.visitas]}</td>
              <td className={tdCls}><Badge color={CONTRACT_STATUS_COLOR[c.status]}>{CONTRACT_STATUS_LABEL[c.status]}</Badge></td>
              <td className={`${tdCls} text-right font-semibold`}>{money(c.valorMensal)}</td>
            </tr>
          ))}
        </Table>
      )}
      {edit && <ContractForm initial={edit} onClose={() => setEdit(null)} />}
    </div>
  );
};

const ContractForm: React.FC<{ initial: Partial<Contract>; onClose: () => void }> = ({ initial, onClose }) => {
  useGestaoData();
  const [c, setC] = useState<Partial<Contract>>(initial);
  const [reaj, setReaj] = useState<number>(initial.indice === 'fixo' ? initial.pctFixo || 0 : 0);
  const live = c.id ? active('contracts').find(x => x.id === c.id) : undefined;
  const set = (x: Partial<Contract>) => setC(prev => ({ ...prev, ...x }));
  const save = () => { try { saveContract(c); notify('Contrato salvo: parcelas e visitas atualizadas.'); onClose(); } catch (e) { notifyError(e); } };
  const del = async () => {
    if (!live) return;
    if (!(await confirmAsk('Excluir este contrato?', { detail: 'As parcelas futuras em aberto e as visitas futuras não concluídas são removidas. As já pagas ficam.', danger: true, okLabel: 'Excluir' }))) return;
    deleteContract(live); onClose();
  };
  const applyReaj = async () => {
    if (!live || !reaj) return;
    try {
      const novo = readjusted(live.valorMensal, reaj);
      if (!(await confirmAsk(`Reajustar ${reaj}%?`, { detail: `${money(live.valorMensal)} → ${money(novo)} por mês, nas parcelas em aberto a partir deste mês.`, okLabel: 'Aplicar' }))) return;
      const saved = readjustContract(live, reaj);
      setC(saved); setReaj(0);
      notify('Reajuste aplicado.');
    } catch (e) { notifyError(e); }
  };
  const ani = live ? nextAnniversary(live.inicio, todayIso()) : '';
  const visitas = live ? active('tasks').filter(t => t.contractId === live.id).sort((a, b) => a.vencimento.localeCompare(b.vencimento)) : [];

  return (
    <Modal size="lg" title={c.numero ? `Contrato ${c.numero}` : 'Novo contrato'} onClose={onClose}
      footer={<>{live && <button type="button" className={`${btnSecondary} mr-auto text-red-700`} onClick={del}><Trash2 className="w-4 h-4" /> Excluir</button>}<button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Salvar</button></>}>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Field label="Cliente" className="col-span-2"><ClientSelect value={c.clientId || ''} onChange={v => set({ clientId: v })} /></Field>
        <Field label="Situação">
          <select className={inputCls} value={c.status} onChange={e => set({ status: e.target.value as ContractStatus })}>
            {(Object.keys(CONTRACT_STATUS_LABEL) as ContractStatus[]).map(s => <option key={s} value={s}>{CONTRACT_STATUS_LABEL[s]}</option>)}
          </select>
        </Field>
        <Field label="Responsável técnico"><input className={inputCls} value={c.responsavel || ''} onChange={e => set({ responsavel: e.target.value || undefined })} /></Field>
        <Field label="Objeto" className="col-span-2 sm:col-span-4"><input className={inputCls} value={c.titulo || ''} onChange={e => set({ titulo: e.target.value })} placeholder="Ex.: Manutenção preventiva do SPDA e aterramento" /></Field>
        <Field label="Escopo" className="col-span-2 sm:col-span-4"><textarea rows={3} className={inputCls} value={c.escopo || ''} onChange={e => set({ escopo: e.target.value })} /></Field>
        <Field label="Início"><input type="date" className={inputCls} value={c.inicio || ''} onChange={e => set({ inicio: e.target.value })} /></Field>
        <Field label="Fim" hint="Vazio: indeterminado"><input type="date" className={inputCls} value={c.fim || ''} onChange={e => set({ fim: e.target.value || undefined })} /></Field>
        <Field label="Valor mensal"><MoneyInput value={c.valorMensal || 0} onChange={n => set({ valorMensal: n })} /></Field>
        <Field label="Faturamento">
          <select className={inputCls} value={c.frequencia} onChange={e => set({ frequencia: e.target.value as RecurringFrequency })}>
            {(Object.keys(FREQ_LABEL) as RecurringFrequency[]).map(f => <option key={f} value={f}>{FREQ_LABEL[f]}</option>)}
          </select>
        </Field>
        <Field label="Dia do vencimento"><NumberInput value={c.diaVencimento || 10} min={1} onChange={n => set({ diaVencimento: Math.min(31, Math.max(1, Math.floor(n))) })} /></Field>
        <Field label="Conta de recebimento"><AccountSelect value={c.contaId} onChange={v => set({ contaId: v || undefined })} /></Field>
        <Field label="Índice de reajuste">
          <select className={inputCls} value={c.indice} onChange={e => set({ indice: e.target.value as ReadjustIndex })}>
            {(Object.keys(INDEX_LABEL) as ReadjustIndex[]).map(i => <option key={i} value={i}>{INDEX_LABEL[i]}</option>)}
          </select>
        </Field>
        {c.indice === 'fixo' && <Field label="% fixo ao ano"><NumberInput step={0.1} value={c.pctFixo || 0} onChange={n => set({ pctFixo: n })} /></Field>}
        <Field label="Visitas preventivas">
          <select className={inputCls} value={c.visitas} onChange={e => set({ visitas: e.target.value as VisitFrequency })}>
            {(Object.keys(VISIT_LABEL) as VisitFrequency[]).map(v => <option key={v} value={v}>{VISIT_LABEL[v]}</option>)}
          </select>
        </Field>
        {c.visitas !== 'nenhuma' && <Field label="Dia da visita"><NumberInput value={c.diaVisita || Number((c.inicio || '').slice(8, 10)) || 1} min={1} onChange={n => set({ diaVisita: Math.min(28, Math.max(1, Math.floor(n))) })} /></Field>}
        <Field label="Atendimento (SLA, horas)"><NumberInput value={c.slaHoras || 0} min={0} onChange={n => set({ slaHoras: n || undefined })} /></Field>
        <Field label="Observações" className="col-span-2 sm:col-span-4"><textarea rows={2} className={inputCls} value={c.observacoes || ''} onChange={e => set({ observacoes: e.target.value })} /></Field>
      </div>

      {live && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-5">
          <div className="border border-slate-200 rounded-2xl p-3 text-xs">
            <h4 className="font-bold mb-2 flex items-center gap-1"><Percent className="w-4 h-4" /> Reajuste</h4>
            {live.indice === 'nenhum' ? <p className="text-slate-400">Contrato sem reajuste.</p> : <p className="text-slate-500 mb-2">Próximo aniversário: <b>{dateBr(ani)}</b> ({INDEX_LABEL[live.indice]}). Consulte o índice acumulado de 12 meses e informe o %.</p>}
            <div className="flex items-end gap-2">
              <Field label="% do reajuste"><NumberInput step={0.01} value={reaj} onChange={setReaj} /></Field>
              <button type="button" className={btnSecondary} disabled={!reaj} onClick={() => { void applyReaj(); }}>Aplicar</button>
            </div>
            {(live.reajustes || []).length > 0 && (
              <ul className="mt-2 space-y-0.5 text-slate-600">
                {live.reajustes.map((r, i) => <li key={i}>{dateBr(r.data)}: {r.pct}% ({INDEX_LABEL[r.indice]}) {money(r.valorAnterior)} → {money(r.valorNovo)}</li>)}
              </ul>
            )}
          </div>
          <div className="border border-slate-200 rounded-2xl p-3 text-xs">
            <h4 className="font-bold mb-2 flex items-center gap-1"><CalendarClock className="w-4 h-4" /> Visitas na agenda</h4>
            {visitas.length === 0 ? <p className="text-slate-400">Nenhuma visita gerada.</p> : (
              <ul className="space-y-0.5">
                {visitas.slice(-8).map(t => <li key={t.id} className={t.concluidaEm ? 'text-emerald-700' : t.vencimento < todayIso() ? 'text-red-600' : ''}>{dateBr(t.vencimento)} — {t.concluidaEm ? 'realizada' : t.vencimento < todayIso() ? 'atrasada' : 'programada'}</li>)}
              </ul>
            )}
            <p className="text-[10px] text-slate-400 mt-2">As visitas dos próximos 3 meses são criadas em Tarefas e follow-ups; conclua-as lá.</p>
          </div>
        </div>
      )}
    </Modal>
  );
};
