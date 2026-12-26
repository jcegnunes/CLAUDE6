/** Calendário do mês (como a planilha de agenda): plantões em vermelho e compromissos em blocos coloridos. */
import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { active, clientName } from '../repository';
import { taskWorkers } from '../crm';
import { MONTH_NAMES, monthMatrix, onDutyAll, taskColor, tasksOnDay, WEEKDAY_NAMES } from '../escala';
import { addDays, todayIso } from '../rules';
import { holidaysOn } from '../holidays';
import { btnPrimary, Modal } from './ui';
import type { CrmTask } from '../types';

const NAVY = '#1f3864';
const WEEKEND = '#ffffcc';
const PLANTAO = '#ff0000';
/** feriado (nacional ou do DF) */
const FERIADO = '#fde2e2';
/** compromissos mostrados por dia; o resto fica em "+N mais" */
const MAX_DIA = 4;

const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

export const TaskCalendar: React.FC<{
  month: string;
  onMonth: (ym: string) => void;
  tasks: CrmTask[];
  onNew: (date: string) => void;
  onEdit: (t: CrmTask) => void;
}> = ({ month, onMonth, tasks, onNew, onEdit }) => {
  const escalas = active('onCall');
  const hoje = todayIso();
  const [y, m] = month.split('-').map(Number);
  const weeks = monthMatrix(month);
  const variasEscalas = escalas.filter(e => e.ativo !== false).length > 1;
  const [dia, setDia] = useState<string | null>(null);

  return (
    <div className="overflow-x-auto rounded-xl border-2" style={{ borderColor: NAVY }}>
      <div className="min-w-[980px]">
        <div className="flex items-center justify-between px-3 py-1.5 text-white" style={{ background: NAVY }}>
          <button type="button" className="p-1 rounded hover:bg-white/15" aria-label="Mês anterior" onClick={() => onMonth(addMonths(month, -1))}><ChevronLeft className="w-5 h-5" /></button>
          <div className="flex items-center gap-3">
            <h3 className="text-lg font-bold tracking-wide">{MONTH_NAMES[m - 1]} {y}</h3>
            {month !== hoje.slice(0, 7) && <button type="button" className="text-[11px] px-2 py-0.5 rounded border border-white/40 hover:bg-white/15" onClick={() => onMonth(hoje.slice(0, 7))}>Hoje</button>}
          </div>
          <button type="button" className="p-1 rounded hover:bg-white/15" aria-label="Próximo mês" onClick={() => onMonth(addMonths(month, 1))}><ChevronRight className="w-5 h-5" /></button>
        </div>
        <div className="grid grid-cols-7 text-white text-xs font-bold text-center border-t border-white/30" style={{ background: NAVY }}>
          {WEEKDAY_NAMES.map(d => <div key={d} className="py-1 border-l border-white/30 first:border-l-0">{d}</div>)}
        </div>
        {weeks.map(w => (
          <div key={w[0]} className="grid grid-cols-7">
            {w.map((d, i) => {
              const fora = d.slice(0, 7) !== month;
              const fimDeSemana = i === 0 || i === 6;
              const plantoes = fora ? [] : onDutyAll(d, escalas);
              const items = fora ? [] : tasksOnDay(d, tasks);
              const feriados = fora ? [] : holidaysOn(d);
              const feriado = feriados.some(h => h.tipo !== 'facultativo');
              return (
                <div key={d} role="button" tabIndex={fora ? -1 : 0} onClick={() => { if (!fora) onNew(d); }}
                  onKeyDown={e => { if (!fora && e.key === 'Enter') onNew(d); }}
                  title={fora ? undefined : [...feriados.map(h => `${h.nome}${h.tipo === 'facultativo' ? ' (ponto facultativo)' : h.tipo === 'distrital' ? ' (feriado no DF)' : ' (feriado nacional)'}`), 'Clique para agendar neste dia'].join('\n')}
                  className={`min-h-[172px] flex flex-col border-r border-b border-slate-400 ${fora ? '' : 'cursor-pointer hover:brightness-95'} ${d === hoje ? 'outline outline-2 -outline-offset-2 outline-blue-500' : ''}`}
                  style={{ background: feriado ? FERIADO : fimDeSemana ? WEEKEND : '#ffffff' }}>
                  <span className={`px-1.5 pt-0.5 text-sm font-bold ${fora ? 'text-slate-300' : ''}`} style={fora ? undefined : { color: feriado ? '#b91c1c' : NAVY }}>{Number(d.slice(8))}</span>
                  {feriados.map(h => (
                    <span key={h.nome} className={`px-1.5 -mt-0.5 mb-0.5 text-[10px] leading-tight font-semibold truncate ${h.tipo === 'facultativo' ? 'text-slate-500 italic' : 'text-red-700'}`}>
                      {h.nome}{h.tipo === 'facultativo' ? ' · facultativo' : ''}
                    </span>
                  ))}
                  <div className="flex-1 flex flex-col gap-px" style={plantoes.length ? { background: PLANTAO } : undefined}>
                    {items.slice(0, MAX_DIA).map(t => {
                      const c = taskColor(t);
                      const varios = !!t.ate && t.ate > t.vencimento;
                      // em compromisso de vários dias, o texto aparece no 1º dia e em cada domingo (como uma faixa)
                      const comTexto = !varios || d === t.vencimento || i === 0;
                      const inicioFaixa = !varios || d === t.vencimento;
                      const fimFaixa = !varios || d === t.ate;
                      const equipe = taskWorkers(t);
                      const orc = t.quoteId ? active('quotes').find(q => q.id === t.quoteId) : undefined;
                      return (
                        <button key={t.id} type="button" onClick={e => { e.stopPropagation(); onEdit(t); }}
                          title={[t.hora, t.titulo, varios ? `até ${t.ate!.split('-').reverse().join('/')}` : '', t.clientId ? clientName(t.clientId) : '', orc ? `Orçamento ${orc.numero}` : '', equipe.length ? `Equipe: ${equipe.join(', ')}` : ''].filter(Boolean).join(' · ')}
                          className={`w-full px-1 py-1 text-[11px] font-bold leading-tight text-center ${t.concluidaEm ? 'opacity-50 line-through' : ''} ${inicioFaixa ? '' : '-ml-px'} ${fimFaixa ? '' : '-mr-px'}`}
                          style={{ background: c.bg, color: c.fg, minHeight: 22 }}>
                          {comTexto ? <>
                            <span className="block truncate">{t.hora && !varios ? `${t.hora} ` : ''}{t.titulo}</span>
                            {(orc || equipe.length > 0) && <span className="block truncate text-[10px] font-semibold opacity-90">{[orc?.numero, equipe.join(', ')].filter(Boolean).join(' · ')}</span>}
                          </> : ' '}
                        </button>
                      );
                    })}
                    {items.length > MAX_DIA && (
                      <button type="button" onClick={e => { e.stopPropagation(); setDia(d); }}
                        className={`w-full py-0.5 text-[11px] font-bold hover:underline ${plantoes.length ? 'text-white' : 'text-blue-700'}`}>
                        + {items.length - MAX_DIA} mais
                      </button>
                    )}
                    {plantoes.length > 0 && (
                      <div className="mt-auto px-1 pb-0.5 text-[10px] font-semibold text-white text-center leading-tight">
                        {plantoes.map(p => (variasEscalas ? `${p.escala.nome}: ${p.membro.nome}` : `Plantão ${p.escala.regime} · ${p.membro.nome}`)).join(' / ')}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-4 px-3 py-1.5 text-[11px] text-slate-600 border-t border-slate-300 bg-white">
        <span className="inline-flex items-center gap-1"><span className="w-3 h-3 rounded-sm border border-red-300" style={{ background: FERIADO }} /> Feriado nacional ou do DF</span>
        <span className="italic text-slate-500">Ponto facultativo: Carnaval, Cinzas e Corpus Christi</span>
      </div>
      {dia && (
        <Modal title={`Compromissos de ${dia.split('-').reverse().join('/')}`} onClose={() => setDia(null)}
          footer={<button type="button" className={btnPrimary} onClick={() => { const d = dia; setDia(null); onNew(d); }}>Agendar neste dia</button>}>
          <div className="space-y-1.5">
            {tasksOnDay(dia, tasks).map(t => {
              const c = taskColor(t);
              const equipe = taskWorkers(t);
              const orc = t.quoteId ? active('quotes').find(q => q.id === t.quoteId) : undefined;
              return (
                <button key={t.id} type="button" onClick={() => { setDia(null); onEdit(t); }}
                  className={`w-full text-left px-2 py-1.5 rounded-lg text-xs font-bold ${t.concluidaEm ? 'opacity-50 line-through' : ''}`} style={{ background: c.bg, color: c.fg }}>
                  {t.hora ? `${t.hora} ` : ''}{t.titulo}
                  <span className="block text-[11px] font-semibold opacity-90">{[t.clientId && clientName(t.clientId), orc?.numero, equipe.join(', ')].filter(Boolean).join(' · ')}</span>
                </button>
              );
            })}
          </div>
        </Modal>
      )}
    </div>
  );
};

/** Próximo dia de plantão de alguém (para a legenda). */
export const nextDutyDay = (from = todayIso()): string | undefined => {
  for (let i = 0; i < 60; i++) { const d = addDays(from, i); if (onDutyAll(d).length) return d; }
  return undefined;
};
