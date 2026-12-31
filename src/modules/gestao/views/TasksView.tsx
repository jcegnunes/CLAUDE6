/** Tarefas e follow-ups do comercial + propostas que pedem acompanhamento. */
import React, { useState } from 'react';
import { BellRing, CalendarDays, CheckSquare, ExternalLink, FileDown, List, MessageSquarePlus, Plus, ShieldAlert, Square } from 'lucide-react';
import { calendarPdf } from '../calendarPdf';
import { openPdf } from '../pdf';
import { MONTH_NAMES } from '../escala';
import { taskResponsible } from '../escala';
import { TaskCalendar } from './TaskCalendar';
import { EscalasDialog } from './EscalaEditor';
import { active, clientName } from '../repository';
import { completeTask, proposalFollowUps, TASK_BUCKET_LABEL, taskBucket, type TaskBucket, taskWorkers } from '../crm';
import { openQuote } from '../nav';
import { addDays, docTotals, money, todayIso } from '../rules';
import type { CrmTask, Quote } from '../types';
import { InteractionQuick, TaskDue, TaskForm } from './crmShared';
import { Badge, btnIcon, btnPrimary, btnSecondary, cardCls, EmptyState, inputCls, Modal, notify, PageHeader, useGestaoData } from './ui';

const ORDER: TaskBucket[] = ['atrasada', 'hoje', 'semana', 'depois', 'concluida'];

export const TasksView: React.FC = () => {
  useGestaoData();
  const [task, setTask] = useState<Partial<CrmTask> | null>(null);
  const [contato, setContato] = useState<Quote | null>(null);
  const [resp, setResp] = useState('');
  const [vista, setVista] = useState<'calendario' | 'lista'>('calendario');
  const [mes, setMes] = useState(todayIso().slice(0, 7));
  const [escalas, setEscalas] = useState(false);
  const corte = new Date(Date.now() - 30 * 86400000).toISOString();
  const todas = active('tasks').filter(t => !t.concluidaEm || t.concluidaEm >= corte);
  const responsaveis = [...new Set(todas.map(t => taskResponsible(t)).filter(Boolean) as string[])].sort();
  const tarefas = todas.filter(t => !resp || taskResponsible(t) === resp);
  // calendário: todas do período (inclusive concluídas antigas)
  const doCalendario = active('tasks').filter(t => !resp || taskResponsible(t) === resp);
  const grupos = ORDER.map(b => ({ b, items: tarefas.filter(t => taskBucket(t) === b).sort((x, y) => (b === 'concluida' ? (y.concluidaEm || '').localeCompare(x.concluidaEm || '') : (x.vencimento + (x.hora || '')).localeCompare(y.vencimento + (y.hora || '')))) }));
  const follow = proposalFollowUps();
  const ctx = (t: CrmTask) => [t.clientId && clientName(t.clientId), t.opportunityId && active('opportunities').find(o => o.id === t.opportunityId)?.titulo, t.quoteId && active('quotes').find(q => q.id === t.quoteId)?.numero, taskWorkers(t).join(', ')].filter(Boolean).join(' · ');

  return (
    <div className="max-w-6xl">
      <PageHeader title="Tarefas e follow-ups" subtitle="O próximo passo de cada cliente e oportunidade, e as propostas que precisam de retorno."
        actions={<>
          <div className="inline-flex rounded-xl border border-slate-300 overflow-hidden">
            <button type="button" className={`px-3 py-2 text-xs font-semibold inline-flex items-center gap-1 ${vista === 'calendario' ? 'bg-slate-800 text-white' : 'bg-white text-slate-700'}`} onClick={() => setVista('calendario')}><CalendarDays className="w-4 h-4" /> Calendário</button>
            <button type="button" className={`px-3 py-2 text-xs font-semibold inline-flex items-center gap-1 ${vista === 'lista' ? 'bg-slate-800 text-white' : 'bg-white text-slate-700'}`} onClick={() => setVista('lista')}><List className="w-4 h-4" /> Lista</button>
          </div>
          {vista === 'calendario' && (
            <button type="button" className={btnSecondary} title="Gera o PDF do mês mostrado no calendário (A5 deitado)"
              onClick={() => { const [y, m] = mes.split('-').map(Number); openPdf(calendarPdf(mes, doCalendario, { responsavel: resp || undefined }), `Calendario-${MONTH_NAMES[m - 1]}-${y}.pdf`); }}>
              <FileDown className="w-4 h-4" /> PDF do mês
            </button>
          )}
          <button type="button" className={btnSecondary} onClick={() => setEscalas(true)}><ShieldAlert className="w-4 h-4 text-red-600" /> Escalas de plantão</button>
          <button type="button" className={btnPrimary} onClick={() => setTask({})}><Plus className="w-4 h-4" /> Nova tarefa</button>
        </>} />

      {follow.length > 0 && (
        <div className={`${cardCls} p-3 mb-4 border-amber-200`}>
          <h3 className="font-bold text-sm mb-1 flex items-center gap-1.5"><BellRing className="w-4 h-4 text-amber-500" /> Propostas para acompanhar</h3>
          <p className="text-[11px] text-slate-500 mb-2">Enviadas sem retorno há 5+ dias ou com a validade vencendo. Somem quando você agenda um follow-up ou registra um contato.</p>
          <ul className="divide-y divide-slate-100">
            {follow.map(f => (
              <li key={f.quote.id} className="flex flex-wrap items-center gap-2 py-1.5 text-xs">
                <button type="button" className="font-semibold text-blue-700 hover:underline" onClick={() => openQuote(f.quote.id)}>{f.quote.numero}</button>
                <span className="flex-1 min-w-[160px] truncate">{clientName(f.quote.clientId)} — {f.quote.titulo}</span>
                <span className="text-slate-600">{money(docTotals(f.quote.lines || [], f.quote.descontoValor || 0).total)}</span>
                <Badge color={f.urgente ? 'red' : 'amber'}>{f.motivo}</Badge>
                <button type="button" className={btnSecondary} onClick={() => setContato(f.quote)}><MessageSquarePlus className="w-4 h-4" /> Registrar contato</button>
                <button type="button" className={btnSecondary} onClick={() => setTask({ quoteId: f.quote.id, titulo: `Cobrar retorno da proposta ${f.quote.numero}`, vencimento: addDays(todayIso(), 1) })}><Plus className="w-4 h-4" /> Follow-up</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {responsaveis.length > 1 && (
        <select className={`${inputCls} !w-auto mb-3`} value={resp} onChange={e => setResp(e.target.value)} aria-label="Responsável">
          <option value="">Todos os responsáveis</option>
          {responsaveis.map(r => <option key={r} value={r}>{r}</option>)}
        </select>
      )}

      {vista === 'calendario' && (
        <>
          <TaskCalendar month={mes} onMonth={setMes} tasks={doCalendario} onNew={d => setTask({ vencimento: d })} onEdit={setTask} />
          <p className="text-[11px] text-slate-500 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1"><span className="w-3 h-3 inline-block" style={{ background: '#ff0000' }} /> Plantão (escala)</span>
            <span className="inline-flex items-center gap-1"><span className="w-3 h-3 inline-block border border-slate-300" style={{ background: '#ffffcc' }} /> Fim de semana</span>
            <span>Clique num dia para agendar; clique num compromisso para editar.</span>
            {active('onCall').length === 0 && <button type="button" className="text-blue-700 hover:underline" onClick={() => setEscalas(true)}>Cadastrar a escala de plantão (24x72)</button>}
          </p>
        </>
      )}

      {vista === 'lista' && (tarefas.length === 0 ? (
        <EmptyState icon={CheckSquare} title="Nenhuma tarefa" text="Agende ligações, visitas e retornos para não perder o momento de cada cliente." />
      ) : grupos.filter(g => g.items.length).map(g => (
        <div key={g.b} className={`${cardCls} mb-3`}>
          <h3 className={`px-3 py-2 border-b border-slate-100 font-bold text-xs ${g.b === 'atrasada' ? 'text-red-700' : g.b === 'hoje' ? 'text-amber-700' : 'text-slate-700'}`}>{TASK_BUCKET_LABEL[g.b]} ({g.items.length})</h3>
          <ul className="divide-y divide-slate-100">
            {g.items.map(t => (
              <li key={t.id} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                <button type="button" className={btnIcon} title={t.concluidaEm ? 'Reabrir' : 'Concluir'} onClick={() => { completeTask(t, !t.concluidaEm); if (!t.concluidaEm) notify('Tarefa concluída.'); }}>
                  {t.concluidaEm ? <CheckSquare className="w-4 h-4 text-emerald-600" /> : <Square className="w-4 h-4" />}
                </button>
                <button type="button" className={`flex-1 min-w-0 text-left ${t.concluidaEm ? 'line-through text-slate-400' : ''}`} onClick={() => setTask(t)}>
                  <span className="font-semibold">{t.titulo}</span>
                  {ctx(t) && <span className="block text-[10px] text-slate-500 truncate">{ctx(t)}{taskResponsible(t) ? ` · ${taskResponsible(t)}` : ''}</span>}
                </button>
                {t.quoteId && <button type="button" className={btnIcon} title="Abrir o orçamento" onClick={() => openQuote(t.quoteId!)}><ExternalLink className="w-3.5 h-3.5" /></button>}
                <TaskDue t={t} />
              </li>
            ))}
          </ul>
        </div>
      )))}

      {escalas && <EscalasDialog onClose={() => setEscalas(false)} />}
      {task && <TaskForm initial={task} onClose={() => setTask(null)} />}
      {contato && (
        <Modal title={`Contato sobre a proposta ${contato.numero}`} onClose={() => setContato(null)}>
          <p className="text-[11px] text-slate-500 mb-2">{clientName(contato.clientId)} — {contato.titulo}</p>
          <InteractionQuick clientId={contato.clientId} opportunityId={contato.opportunityId} quoteId={contato.id} onSaved={() => setContato(null)} />
        </Modal>
      )}
    </div>
  );
};
