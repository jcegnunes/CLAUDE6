/** Peças do CRM usadas em várias telas: tarefa, registro de contato e painel de atividades. */
import React, { useState } from 'react';
import { CalendarPlus, CheckSquare, ExternalLink, Mail, MessageCircle, Phone, Square, Trash2, X } from 'lucide-react';
import { openQuote } from '../nav';
import { active, clientName, host, removeRecord, sheetForQuote, taskDays } from '../repository';
import { ClientSelect } from './pickers';
import { TASK_COLORS, taskResponsible } from '../escala';
import {
  clientContacts, completeTask, deleteTask, taskQuoteOptions, contactName, INTERACTION_LABEL, openTasks, saveInteraction, saveTask, taskBucket, whatsappLink
} from '../crm';
import { addDays, dateBr, money, round2, todayIso } from '../rules';
import type { CrmTask, Interaction, InteractionKind } from '../types';
import { Badge, btnIcon, btnPrimary, btnSecondary, confirmAsk, Field, inputCls, Modal, notify, notifyError } from './ui';

const BUCKET_COLOR = { atrasada: 'red', hoje: 'amber', semana: 'blue', depois: 'slate', concluida: 'green' } as const;

/** Data da tarefa com cor pelo prazo. */
export const TaskDue: React.FC<{ t: CrmTask }> = ({ t }) => {
  const b = taskBucket(t);
  const txt = b === 'hoje' ? 'Hoje' : b === 'concluida' ? `Feita ${dateBr(t.concluidaEm!.slice(0, 10))}` : dateBr(t.vencimento);
  return <Badge color={BUCKET_COLOR[b]}>{txt}{t.hora && b !== 'concluida' ? ` ${t.hora}` : ''}</Badge>;
};

/** Atalhos de data para follow-up. */
const ATALHOS: Array<[string, number]> = [['Hoje', 0], ['Amanhã', 1], ['3 dias', 3], ['1 semana', 7], ['15 dias', 15], ['30 dias', 30]];

export const TaskForm: React.FC<{ initial: Partial<CrmTask>; onClose: () => void }> = ({ initial, onClose }) => {
  const [t, setT] = useState<Partial<CrmTask>>({ vencimento: addDays(todayIso(), 1), responsavel: host.currentUser()?.name || '', ...initial });
  const fixoOportunidade = !!initial.opportunityId && !initial.id;
  const set = (p: Partial<CrmTask>) => setT(prev => ({ ...prev, ...p }));
  const escalas = active('onCall').filter(s => s.ativo !== false || s.id === t.escalaId);
  const quotes = taskQuoteOptions(t.clientId);
  const orcamento = t.quoteId ? active('quotes').find(q => q.id === t.quoteId) : undefined;
  const workers = active('workers').filter(w => w.ativo !== false || (t.colaboradores || []).includes(w.id)).sort((a, b) => a.nome.localeCompare(b.nome));
  const diasAtividade = t.vencimento ? taskDays({ vencimento: t.vencimento, ate: t.ate }).length : 0;
  const custoPrevisto = round2((t.colaboradores || []).reduce((a, id) => { const w = workers.find(x => x.id === id); return a + ((w?.valorDiaria || 0) + (w?.valorTransporte || 0) + (w?.valorRefeicao || 0)) * diasAtividade; }, 0));
  const plantonista = t.escalaId && t.vencimento ? taskResponsible({ escalaId: t.escalaId, vencimento: t.vencimento }) : undefined;
  const save = () => {
    try { saveTask(t); notify('Tarefa salva.'); onClose(); } catch (e) { notifyError(e); }
  };
  const ctx = [t.clientId && clientName(t.clientId), t.opportunityId && active('opportunities').find(o => o.id === t.opportunityId)?.titulo].filter(Boolean).join(' · ');
  return (
    <Modal title={t.id ? 'Tarefa' : 'Nova tarefa / follow-up'} onClose={onClose}
      footer={<>
        {t.id && <button type="button" className={`${btnSecondary} mr-auto text-red-700`} onClick={async () => { const n = active('dailyLogs').filter(l => l.taskId === t.id && !l.payrollId).length; if (await confirmAsk('Excluir esta tarefa?', { danger: true, okLabel: 'Excluir', detail: n ? `As ${n} diária(s) lançada(s) por ela em Mão de obra também saem (as já pagas ficam).` : undefined })) { deleteTask(t as CrmTask); onClose(); } }}><Trash2 className="w-4 h-4" /> Excluir</button>}
        <button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button>
        <button type="button" className={btnPrimary} onClick={save}>Salvar</button>
      </>}>
      {ctx && <p className="text-[11px] text-slate-500 mb-3">{ctx}</p>}
      <div className="space-y-3">
        <Field label="O que fazer"><input autoFocus className={inputCls} value={t.titulo || ''} onChange={e => set({ titulo: e.target.value })} placeholder="Ex.: Ligar para o Breno para saber da proposta" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Data"><input type="date" className={inputCls} value={t.vencimento || ''} onChange={e => set({ vencimento: e.target.value })} /></Field>
          <Field label="Hora (opcional)"><input type="time" className={inputCls} value={t.hora || ''} onChange={e => set({ hora: e.target.value || undefined })} /></Field>
        </div>
        <div className="flex flex-wrap gap-1">
          {ATALHOS.map(([l, d]) => <button key={l} type="button" className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] hover:bg-slate-50" onClick={() => set({ vencimento: addDays(todayIso(), d) })}>{l}</button>)}
        </div>
        {!fixoOportunidade && <Field label="Cliente (opcional)"><ClientSelect value={t.clientId || ''} onChange={id => set({ clientId: id || undefined, ...(id && orcamento && orcamento.clientId !== id ? { quoteId: undefined } : {}) })} /></Field>}
        <Field label="Orçamento vinculado (opcional)" hint={orcamento ? undefined : 'A atividade fica ligada ao orçamento e aparece no histórico do cliente.'}>
          <div className="flex gap-1.5">
            <select className={inputCls} value={t.quoteId || ''} onChange={e => { const q = quotes.find(x => x.id === e.target.value); set({ quoteId: q?.id, ...(q ? { clientId: q.clientId, opportunityId: q.opportunityId || t.opportunityId } : {}) }); }}>
              <option value="">Sem orçamento</option>
              {quotes.map(q => <option key={q.id} value={q.id}>{q.numero}{q.titulo ? ` — ${q.titulo}` : ''}{t.clientId ? '' : ` (${clientName(q.clientId)})`}</option>)}
            </select>
            {orcamento && <button type="button" className={btnIcon} title="Abrir o orçamento" onClick={() => { onClose(); openQuote(orcamento.id); }}><ExternalLink className="w-4 h-4" /></button>}
          </div>
        </Field>
        <Field label="Colaboradores da atividade" hint={workers.length ? undefined : 'Cadastre os profissionais em Diárias de mão de obra para escolher aqui.'}>
          <div className="flex flex-wrap items-center gap-1.5">
            {(t.colaboradores || []).map(id => (
              <span key={id} className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-lg bg-slate-100 text-xs font-semibold">
                {workers.find(w => w.id === id)?.nome || 'Profissional removido'}
                <button type="button" aria-label="Tirar da atividade" className="p-0.5 rounded hover:bg-slate-200" onClick={() => set({ colaboradores: (t.colaboradores || []).filter(x => x !== id) })}><X className="w-3 h-3" /></button>
              </span>
            ))}
            {workers.some(w => !(t.colaboradores || []).includes(w.id)) && (
              <select className={`${inputCls} !w-auto`} value="" aria-label="Incluir colaborador" onChange={e => { if (e.target.value) set({ colaboradores: [...(t.colaboradores || []), e.target.value] }); }}>
                <option value="">+ Incluir colaborador…</option>
                {workers.filter(w => !(t.colaboradores || []).includes(w.id)).map(w => <option key={w.id} value={w.id}>{w.nome}{w.funcao ? ` (${w.funcao})` : ''}</option>)}
              </select>
            )}
          </div>
        </Field>
        <Field label="Último dia (opcional)" hint="Para compromissos de vários dias, como uma viagem.">
          <input type="date" className={inputCls} value={t.ate || ''} min={t.vencimento} onChange={e => set({ ate: e.target.value || undefined })} />
        </Field>
        <Field label="Cor no calendário">
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => set({ cor: undefined })} className={`px-2 h-7 rounded-lg border text-[11px] ${!t.cor ? 'border-slate-800 ring-2 ring-slate-300' : 'border-slate-200'}`}>Automática</button>
            {Object.entries(TASK_COLORS).map(([k, c]) => (
              <button key={k} type="button" title={c.label} aria-label={c.label} onClick={() => set({ cor: k })}
                className={`w-7 h-7 rounded-lg border ${t.cor === k ? 'border-slate-800 ring-2 ring-slate-300' : 'border-slate-200'}`} style={{ background: c.bg }} />
            ))}
          </div>
        </Field>
        {(t.colaboradores || []).length > 0 && (
          <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1.5">
            Ao salvar, entra em <b>Diárias de mão de obra</b> uma diária por colaborador e dia ({diasAtividade} dia(s) × {(t.colaboradores || []).length} = {money(custoPrevisto)}){!orcamento ? <>. Sem orçamento vinculado, elas não entram em nenhuma planilha de precificação.</> : sheetForQuote(orcamento.id) ? <>, e o total vai para a <b>mão de obra realizada</b> da planilha de precificação do {orcamento.numero}.</> : <>. O {orcamento.numero} não tem planilha de precificação; se ele ganhar uma, o botão “Atualizar mão de obra da agenda” dela traz o valor.</>}
          </p>
        )}
        {escalas.length > 0 && (
          <Field label="Atribuir ao plantão" hint={t.escalaId ? (plantonista ? `Plantonista neste dia: ${plantonista}.` : 'Ninguém da escala está de plantão neste dia; fica com o responsável abaixo.') : 'O responsável passa a ser quem estiver de plantão na data.'}>
            <select className={inputCls} value={t.escalaId || ''} onChange={e => set({ escalaId: e.target.value || undefined })}>
              <option value="">Não (responsável informado)</option>
              {escalas.map(s => <option key={s.id} value={s.id}>{s.nome} ({s.regime})</option>)}
            </select>
          </Field>
        )}
        <Field label={t.escalaId && plantonista ? 'Responsável (se não houver plantonista)' : 'Responsável'}><input className={inputCls} value={t.responsavel || ''} onChange={e => set({ responsavel: e.target.value })} /></Field>
        <Field label="Observações"><textarea rows={2} className={inputCls} value={t.observacoes || ''} onChange={e => set({ observacoes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
};

const KIND_ICON: Record<InteractionKind, React.ElementType> = { ligacao: Phone, whatsapp: MessageCircle, email: Mail, visita: CalendarPlus, reuniao: CalendarPlus, nota: CheckSquare };

/** Registro rápido de contato (ligação, WhatsApp, visita...). */
export const InteractionQuick: React.FC<{ clientId?: string; opportunityId?: string; quoteId?: string; onSaved?: (i: Interaction) => void }> = ({ clientId, opportunityId, quoteId, onSaved }) => {
  const [tipo, setTipo] = useState<InteractionKind>('ligacao');
  const [resumo, setResumo] = useState('');
  const [contatoId, setContatoId] = useState('');
  const [data, setData] = useState('');
  const contatos = clientId ? clientContacts(clientId) : [];
  const save = () => {
    try {
      const i = saveInteraction({ tipo, resumo, clientId, opportunityId, quoteId, contatoId: contatoId || undefined, data: data ? new Date(data).toISOString() : undefined });
      setResumo(''); setData('');
      notify('Contato registrado.');
      onSaved?.(i);
    } catch (e) { notifyError(e); }
  };
  return (
    <div className="p-2 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        <select className={`${inputCls} !w-auto`} value={tipo} onChange={e => setTipo(e.target.value as InteractionKind)} aria-label="Tipo de contato">
          {(Object.keys(INTERACTION_LABEL) as InteractionKind[]).map(k => <option key={k} value={k}>{INTERACTION_LABEL[k]}</option>)}
        </select>
        {contatos.length > 0 && (
          <select className={`${inputCls} !w-auto`} value={contatoId} onChange={e => setContatoId(e.target.value)} aria-label="Contato">
            <option value="">Com quem?</option>
            {contatos.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        )}
        <input type="datetime-local" className={`${inputCls} !w-auto`} value={data} onChange={e => setData(e.target.value)} title="Quando (vazio = agora)" />
      </div>
      <textarea rows={2} className={inputCls} value={resumo} onChange={e => setResumo(e.target.value)} placeholder="O que foi conversado? Ex.: cliente pediu para reenviar a proposta com prazo de 10 dias" />
      <div className="flex justify-end"><button type="button" className={btnPrimary} disabled={!resumo.trim()} onClick={save}>Registrar contato</button></div>
    </div>
  );
};

/** Tarefas em aberto + histórico de contatos de um cliente ou oportunidade. */
export const ActivityPanel: React.FC<{ clientId?: string; opportunityId?: string; quoteId?: string; compact?: boolean }> = ({ clientId, opportunityId, quoteId, compact }) => {
  const [task, setTask] = useState<Partial<CrmTask> | null>(null);
  const tarefas = openTasks(opportunityId ? { opportunityId } : { clientId });
  const historico = active('interactions')
    .filter(i => (opportunityId ? i.opportunityId === opportunityId : i.clientId === clientId))
    .sort((a, b) => b.data.localeCompare(a.data));
  const shown = compact ? historico.slice(0, 8) : historico;
  return (
    <div className="space-y-3">
      <div>
        <div className="flex items-center justify-between mb-1">
          <h4 className="font-bold text-xs text-slate-800">Próximas tarefas</h4>
          <button type="button" className={btnSecondary} onClick={() => setTask({ clientId, opportunityId, quoteId })}><CalendarPlus className="w-4 h-4" /> Tarefa</button>
        </div>
        {tarefas.length === 0 ? <p className="text-[11px] text-slate-400">Nenhuma tarefa em aberto. Agende o próximo passo.</p> : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {tarefas.map(t => (
              <li key={t.id} className="flex items-center gap-2 px-2 py-1.5 text-xs">
                <button type="button" className={btnIcon} title="Concluir" onClick={() => { completeTask(t); notify('Tarefa concluída.'); }}><Square className="w-4 h-4" /></button>
                <button type="button" className="flex-1 min-w-0 text-left truncate hover:underline" onClick={() => setTask(t)}>{t.titulo}</button>
                <TaskDue t={t} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h4 className="font-bold text-xs text-slate-800 mb-1">Histórico de contatos</h4>
        <InteractionQuick clientId={clientId} opportunityId={opportunityId} quoteId={quoteId} />
        <ul className="mt-2 space-y-1.5">
          {shown.map(i => {
            const Icon = KIND_ICON[i.tipo];
            return (
              <li key={i.id} className="flex gap-2 text-xs">
                <Icon className="w-3.5 h-3.5 mt-0.5 text-slate-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] text-slate-500">{new Date(i.data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · {INTERACTION_LABEL[i.tipo]}{i.contatoId ? ` com ${contactName(i.contatoId)}` : ''}{i.autor ? ` · ${i.autor}` : ''}</p>
                  <p className="text-slate-800 whitespace-pre-line">{i.resumo}</p>
                </div>
                <button type="button" className={`${btnIcon} self-start`} aria-label="Excluir registro" onClick={async () => { if (await confirmAsk('Excluir este registro de contato?', { danger: true, okLabel: 'Excluir' })) removeRecord('interactions', i.id); }}><Trash2 className="w-3.5 h-3.5" /></button>
              </li>
            );
          })}
          {historico.length === 0 && <li className="text-[11px] text-slate-400">Nenhum contato registrado.</li>}
          {compact && historico.length > shown.length && <li className="text-[11px] text-slate-400">+ {historico.length - shown.length} registro(s) mais antigos</li>}
        </ul>
      </div>
      {task && <TaskForm initial={task} onClose={() => setTask(null)} />}
    </div>
  );
};

/** Botões de contato rápido (telefone, WhatsApp, e-mail). */
export const ContactLinks: React.FC<{ telefone?: string; whatsapp?: string; email?: string }> = ({ telefone, whatsapp, email }) => {
  const wa = whatsappLink(whatsapp || telefone);
  return (
    <span className="inline-flex gap-1">
      {telefone && <a className={btnIcon} href={`tel:${telefone.replace(/[^\d+]/g, '')}`} title={`Ligar ${telefone}`}><Phone className="w-3.5 h-3.5" /></a>}
      {wa && <a className={`${btnIcon} text-emerald-600`} href={wa} target="_blank" rel="noreferrer" title="Abrir WhatsApp"><MessageCircle className="w-3.5 h-3.5" /></a>}
      {email && <a className={btnIcon} href={`mailto:${email}`} title={`E-mail ${email}`}><Mail className="w-3.5 h-3.5" /></a>}
    </span>
  );
};
