/**
 * Escala de plantão (24x72, 24x48, 12x36) e calendário das tarefas.
 *
 * Revezamento: a equipe entra em ordem, um por turno, a partir de `inicio`.
 * O ciclo de cada pessoa é o do regime (24x72 = 4 dias). Com N pessoas e ciclo C:
 * - N = C: um plantonista todo dia (ex.: 4 técnicos no 24x72);
 * - N < C: dias sem plantonista (avisado);
 * - N > C: o ciclo vira N dias (cada um folga mais que o regime).
 */
import { active, upsertRecord } from './repository';
import { addDays, todayIso } from './rules';
import type { CrmTask, OnCallMember, OnCallSchedule, ShiftRegime } from './types';

export const REGIME_LABEL: Record<ShiftRegime, string> = {
  '24x72': '24x72 (trabalha 1 dia, folga 3)', '24x48': '24x48 (trabalha 1 dia, folga 2)', '12x36': '12x36 (trabalha 12 h, folga 36 h)'
};
/** dias do ciclo de cada pessoa */
export const REGIME_CYCLE: Record<ShiftRegime, number> = { '24x72': 4, '24x48': 3, '12x36': 2 };
/** duração do turno em horas */
export const REGIME_HOURS: Record<ShiftRegime, number> = { '24x72': 24, '24x48': 24, '12x36': 12 };

/** Cores dos plantonistas (fundo e texto), pela posição na equipe. */
export const MEMBER_COLORS = [
  'bg-blue-100 text-blue-800', 'bg-emerald-100 text-emerald-800', 'bg-violet-100 text-violet-800', 'bg-amber-100 text-amber-800',
  'bg-rose-100 text-rose-800', 'bg-cyan-100 text-cyan-800', 'bg-lime-100 text-lime-800', 'bg-fuchsia-100 text-fuchsia-800'
];

export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

const cycleOf = (s: Pick<OnCallSchedule, 'regime' | 'equipe'>) => Math.max(s.equipe.length, REGIME_CYCLE[s.regime]);

/** Quem entra de plantão nesse dia (o turno começa na hora da troca). */
export function onDutyOn(s: OnCallSchedule, date: string): { membro: OnCallMember; index: number } | undefined {
  if (s.ativo === false || !s.equipe.length || !s.inicio || date < s.inicio || (s.fim && date > s.fim)) return undefined;
  const r = daysBetween(s.inicio, date) % cycleOf(s);
  return r < s.equipe.length ? { membro: s.equipe[r], index: r } : undefined;
}

/** Plantonistas do dia em todas as escalas ativas. */
export function onDutyAll(date: string, escalas: OnCallSchedule[] = active('onCall')): Array<{ escala: OnCallSchedule; membro: OnCallMember; index: number }> {
  return escalas.flatMap(escala => { const d = onDutyOn(escala, date); return d ? [{ escala, ...d }] : []; });
}

/** Próximos plantões de uma pessoa. */
export function nextShifts(s: OnCallSchedule, memberId: string, from = todayIso(), count = 5): string[] {
  const out: string[] = [];
  for (let i = 0; i < 366 && out.length < count; i++) {
    const d = addDays(from, i);
    if (onDutyOn(s, d)?.membro.id === memberId) out.push(d);
  }
  return out;
}

/** Aviso sobre a cobertura da escala. */
export function coverageNote(s: Pick<OnCallSchedule, 'regime' | 'equipe'>): string | undefined {
  const n = s.equipe.length, c = REGIME_CYCLE[s.regime];
  if (!n) return 'Inclua a equipe do revezamento.';
  // plantão individual (ex.: o engenheiro no 24x72): os outros dias são folga
  if (n === 1) return undefined;
  if (n < c) return `Com ${n} pessoa(s) no ${s.regime}, ${c - n} dia(s) a cada ${c} ficam sem plantonista. Para cobrir todos os dias, são ${c} pessoas.`;
  if (n > c) return `Com ${n} pessoas, cada uma entra a cada ${n} dias (folga maior que o ${s.regime}).`;
  return undefined;
}

export function saveOnCall(s: Partial<OnCallSchedule>): OnCallSchedule {
  if (!s.nome?.trim()) throw new Error('Dê um nome à escala (ex.: Plantão manutenção).');
  if (!s.inicio) throw new Error('Informe o dia de início do revezamento.');
  const equipe = (s.equipe || []).map(m => ({ ...m, nome: m.nome.trim() })).filter(m => m.nome);
  if (!equipe.length) throw new Error('Inclua ao menos uma pessoa na equipe.');
  if (s.fim && s.fim < s.inicio) throw new Error('O fim não pode ser antes do início.');
  return upsertRecord('onCall', { regime: '24x72', horaTroca: '07:00', ativo: true, ...s, nome: s.nome.trim(), equipe });
}

/** Responsável da tarefa: o plantonista do dia (se ligada à escala) ou o informado. */
export function taskResponsible(t: Pick<CrmTask, 'escalaId' | 'responsavel' | 'vencimento'>, escalas: OnCallSchedule[] = active('onCall')): string | undefined {
  if (t.escalaId) {
    const s = escalas.find(e => e.id === t.escalaId);
    const d = s && onDutyOn(s, t.vencimento);
    if (d) return d.membro.nome;
  }
  return t.responsavel || undefined;
}

/** Semanas do mês (domingo a sábado), com os dias do mês anterior/seguinte para completar. */
export function monthMatrix(ym: string): string[][] {
  const first = `${ym}-01`;
  const dow = new Date(`${first}T12:00:00Z`).getUTCDay();
  let d = addDays(first, -dow);
  const weeks: string[][] = [];
  do {
    const w: string[] = [];
    for (let i = 0; i < 7; i++) { w.push(d); d = addDays(d, 1); }
    weeks.push(w);
  } while (d.slice(0, 7) === ym);
  return weeks;
}

// ------------------------------------------------------------------ calendário

/** Cores dos compromissos no calendário (como na planilha de agenda). */
export const TASK_COLORS: Record<string, { label: string; bg: string; fg: string }> = {
  azul: { label: 'Azul', bg: '#0070c0', fg: '#ffffff' },
  azul_claro: { label: 'Azul claro', bg: '#5b9bd5', fg: '#0b1f3a' },
  roxo: { label: 'Roxo', bg: '#7030a0', fg: '#ffffff' },
  cinza: { label: 'Cinza', bg: '#adb9ca', fg: '#0b1f3a' },
  amarelo: { label: 'Amarelo', bg: '#ffff00', fg: '#0b1f3a' },
  verde: { label: 'Verde', bg: '#70ad47', fg: '#ffffff' },
  laranja: { label: 'Laranja', bg: '#ed7d31', fg: '#ffffff' }
};
const AUTO_COLORS = ['azul', 'roxo', 'cinza', 'azul_claro', 'verde', 'laranja'];

/** Cor do compromisso: a escolhida ou, sem escolha, uma fixa por cliente. */
export function taskColor(t: Pick<CrmTask, 'cor' | 'clientId' | 'titulo'>): { bg: string; fg: string } {
  if (t.cor && TASK_COLORS[t.cor]) return TASK_COLORS[t.cor];
  const key = t.clientId || t.titulo || '';
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TASK_COLORS[AUTO_COLORS[h % AUTO_COLORS.length]];
}

/** Compromissos que ocupam o dia (inclui os de vários dias). */
export const tasksOnDay = (date: string, tasks: CrmTask[]): CrmTask[] =>
  tasks.filter(t => t.vencimento <= date && date <= (t.ate && t.ate > t.vencimento ? t.ate : t.vencimento))
    .sort((a, b) => Number(!!b.ate) - Number(!!a.ate) || (a.hora || '').localeCompare(b.hora || ''));

export const MONTH_NAMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
export const WEEKDAY_NAMES = ['Domingo', 'Segunda-Feira', 'Terça-Feira', 'Quarta-Feira', 'Quinta-Feira', 'Sexta-Feira', 'Sábado'];
