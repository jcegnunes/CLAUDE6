/** Escalas de plantão: lista e cadastro (regime, início, troca e equipe do revezamento). */
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
import { active, removeRecord } from '../repository';
import { coverageNote, MEMBER_COLORS, onDutyOn, REGIME_LABEL, saveOnCall } from '../escala';
import { addDays, dateBr, newId, todayIso } from '../rules';
import type { OnCallMember, OnCallSchedule, ShiftRegime } from '../types';
import { Badge, btnIcon, btnPrimary, btnSecondary, confirmAsk, Field, inputCls, Modal, notify, notifyError, useGestaoData } from './ui';

const DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const dow = (d: string) => DOW[new Date(`${d}T12:00:00Z`).getUTCDay()];

const ScheduleForm: React.FC<{ initial: Partial<OnCallSchedule>; onClose: () => void }> = ({ initial, onClose }) => {
  const [s, setS] = useState<Partial<OnCallSchedule>>(initial);
  const [nome, setNome] = useState('');
  const set = (p: Partial<OnCallSchedule>) => setS(prev => ({ ...prev, ...p }));
  const equipe = s.equipe || [];
  const workers = active('workers').filter(w => w.ativo !== false && !equipe.some(m => m.workerId === w.id));
  const add = (m: Omit<OnCallMember, 'id'>) => { if (m.nome.trim()) set({ equipe: [...equipe, { id: newId(), ...m, nome: m.nome.trim() }] }); };
  const move = (i: number, d: -1 | 1) => { const e = [...equipe]; [e[i], e[i + d]] = [e[i + d], e[i]]; set({ equipe: e }); };
  const save = () => { try { saveOnCall(s); notify('Escala salva.'); onClose(); } catch (e) { notifyError(e); } };
  const nota = coverageNote({ regime: (s.regime || '24x72') as ShiftRegime, equipe });
  const previa = s.inicio && equipe.length ? Array.from({ length: 8 }, (_, i) => addDays(s.inicio! > todayIso() ? s.inicio! : todayIso(), i)) : [];
  const prev = { ...s, regime: s.regime || '24x72', equipe, ativo: true } as OnCallSchedule;

  return (
    <Modal size="lg" title={s.id ? `Escala: ${s.nome}` : 'Nova escala de plantão'} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Salvar</button></>}>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <Field label="Nome da escala" className="md:col-span-2"><input autoFocus className={inputCls} value={s.nome || ''} onChange={e => set({ nome: e.target.value })} placeholder="Ex.: Plantão de manutenção elétrica" /></Field>
        <Field label="Regime">
          <select className={inputCls} value={s.regime || '24x72'} onChange={e => set({ regime: e.target.value as ShiftRegime })}>
            {(Object.keys(REGIME_LABEL) as ShiftRegime[]).map(r => <option key={r} value={r}>{REGIME_LABEL[r]}</option>)}
          </select>
        </Field>
        <Field label="Troca de plantão às"><input type="time" className={inputCls} value={s.horaTroca || '07:00'} onChange={e => set({ horaTroca: e.target.value })} /></Field>
        <Field label="Início do revezamento" hint="Neste dia entra o 1º da equipe."><input type="date" className={inputCls} value={s.inicio || ''} onChange={e => set({ inicio: e.target.value })} /></Field>
        <Field label="Fim (opcional)"><input type="date" className={inputCls} value={s.fim || ''} onChange={e => set({ fim: e.target.value || undefined })} /></Field>
        <Field label="Situação">
          <select className={inputCls} value={s.ativo === false ? '0' : '1'} onChange={e => set({ ativo: e.target.value === '1' })}><option value="1">Ativa</option><option value="0">Inativa</option></select>
        </Field>
      </div>

      <div className="mt-4 p-3 rounded-xl border border-slate-200 bg-slate-50">
        <h4 className="font-bold text-xs text-slate-800">Equipe do revezamento (na ordem de entrada)</h4>
        <p className="text-[11px] text-slate-500 mb-2">No 24x72, 4 pessoas cobrem todos os dias: cada uma trabalha 24 h e folga 72 h.</p>
        <ol className="space-y-1 mb-2">
          {equipe.map((m, i) => (
            <li key={m.id} className="flex items-center gap-2 text-xs">
              <span className={`px-2 py-0.5 rounded-lg font-semibold ${MEMBER_COLORS[i % MEMBER_COLORS.length]}`}>{i + 1}º</span>
              <input className={`${inputCls} flex-1`} value={m.nome} onChange={e => set({ equipe: equipe.map(x => (x.id === m.id ? { ...x, nome: e.target.value } : x)) })} />
              <input className={`${inputCls} !w-36`} value={m.telefone || ''} placeholder="Telefone" onChange={e => set({ equipe: equipe.map(x => (x.id === m.id ? { ...x, telefone: e.target.value } : x)) })} />
              <button type="button" className={btnIcon} disabled={i === 0} aria-label="Subir" onClick={() => move(i, -1)}><ArrowUp className="w-3.5 h-3.5" /></button>
              <button type="button" className={btnIcon} disabled={i === equipe.length - 1} aria-label="Descer" onClick={() => move(i, 1)}><ArrowDown className="w-3.5 h-3.5" /></button>
              <button type="button" className={btnIcon} aria-label="Tirar da equipe" onClick={() => set({ equipe: equipe.filter(x => x.id !== m.id) })}><Trash2 className="w-3.5 h-3.5" /></button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-1.5">
          <input className={`${inputCls} flex-1 min-w-[160px]`} value={nome} onChange={e => setNome(e.target.value)} placeholder="Nome do técnico"
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add({ nome }); setNome(''); } }} />
          <button type="button" className={btnSecondary} onClick={() => { add({ nome }); setNome(''); }}><UserPlus className="w-4 h-4" /> Incluir</button>
          {workers.length > 0 && (
            <select className={`${inputCls} !w-auto`} value="" onChange={e => { const w = workers.find(x => x.id === e.target.value); if (w) add({ nome: w.nome, workerId: w.id, telefone: w.telefone || undefined }); }} aria-label="Incluir do cadastro de profissionais">
              <option value="">+ Do cadastro de profissionais…</option>
              {workers.map(w => <option key={w.id} value={w.id}>{w.nome}{w.funcao ? ` (${w.funcao})` : ''}</option>)}
            </select>
          )}
        </div>
        {nota && <p className="text-[11px] text-amber-700 mt-2">{nota}</p>}
      </div>

      {previa.length > 0 && (
        <div className="mt-3">
          <h4 className="font-bold text-xs text-slate-800 mb-1">Próximos dias</h4>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-1">
            {previa.map(d => {
              const p = onDutyOn(prev, d);
              return (
                <div key={d} className="p-1.5 rounded-lg border border-slate-200 text-center">
                  <p className="text-[10px] text-slate-500">{dow(d)} {dateBr(d).slice(0, 5)}</p>
                  {p ? <p className={`mt-0.5 text-[10px] font-semibold rounded px-1 truncate ${MEMBER_COLORS[p.index % MEMBER_COLORS.length]}`}>{p.membro.nome}</p> : <p className="mt-0.5 text-[10px] text-slate-400">—</p>}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Modal>
  );
};

/** Lista de escalas (abre o cadastro). */
export const EscalasDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  useGestaoData();
  const [edit, setEdit] = useState<Partial<OnCallSchedule> | null>(null);
  const escalas = active('onCall').slice().sort((a, b) => a.nome.localeCompare(b.nome));
  const hoje = todayIso();
  return (
    <Modal size="lg" title="Escalas de plantão" onClose={onClose}
      footer={<button type="button" className={btnPrimary} onClick={() => setEdit({ regime: '24x72', horaTroca: '07:00', inicio: hoje, equipe: [], ativo: true })}><Plus className="w-4 h-4" /> Nova escala</button>}>
      {escalas.length === 0 ? <p className="text-xs text-slate-500">Nenhuma escala. Crie uma (ex.: 24x72 com 4 técnicos) para ver o plantonista de cada dia no calendário.</p> : (
        <ul className="divide-y divide-slate-100">
          {escalas.map(s => {
            const h = onDutyOn(s, hoje);
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
                <div className="flex-1 min-w-[200px]">
                  <p className="font-semibold">{s.nome} <Badge color="slate">{s.regime}</Badge> {s.ativo === false && <Badge color="red">Inativa</Badge>}</p>
                  <p className="text-[11px] text-slate-500">{s.equipe.map(m => m.nome).join(' → ')} · troca às {s.horaTroca} · desde {dateBr(s.inicio)}{s.fim ? ` até ${dateBr(s.fim)}` : ''}</p>
                  {h && <p className="text-[11px] text-slate-700">Hoje: <b>{h.membro.nome}</b>{h.membro.telefone ? ` · ${h.membro.telefone}` : ''}</p>}
                </div>
                <button type="button" className={btnIcon} aria-label="Editar escala" onClick={() => setEdit(s)}><Pencil className="w-4 h-4" /></button>
                <button type="button" className={btnIcon} aria-label="Excluir escala" onClick={async () => {
                  if (await confirmAsk(`Excluir a escala "${s.nome}"?`, { detail: 'Tarefas ligadas a ela voltam para o responsável informado nelas.', danger: true, okLabel: 'Excluir' })) removeRecord('onCall', s.id);
                }}><Trash2 className="w-4 h-4" /></button>
              </li>
            );
          })}
        </ul>
      )}
      {edit && <ScheduleForm initial={edit} onClose={() => setEdit(null)} />}
    </Modal>
  );
};
