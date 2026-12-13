import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem: Record<string, string> = {};
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (k in mem ? mem[k] : null),
  setItem: (k: string, v: string) => { mem[k] = String(v); },
  removeItem: (k: string) => { delete mem[k]; },
  clear: () => { Object.keys(mem).forEach(k => delete mem[k]); },
  key: (i: number) => Object.keys(mem)[i] ?? null,
  get length() { return Object.keys(mem).length; }
} as Storage);

import { __resetCache, configureStore } from '../store';
import { __resetLocalStoreForTests } from '../../../services/localStore';
import { coverageNote, monthMatrix, nextShifts, onDutyAll, onDutyOn, saveOnCall, taskResponsible } from '../escala';
import type { OnCallSchedule } from '../types';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
});

const equipe = (...n: string[]) => n.map((nome, i) => ({ id: `m${i}`, nome }));
const escala = (p: Partial<OnCallSchedule> = {}) => saveOnCall({ nome: 'Plantão', regime: '24x72', inicio: '2026-12-01', equipe: equipe('Ana', 'Beto', 'Caio', 'Davi'), ...p });

describe('escala de plantão', () => {
  it('24x72 com 4 pessoas: um por dia, cada um a cada 4 dias', () => {
    const s = escala();
    const dias = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-31'].map(d => onDutyOn(s, d)?.membro.nome);
    expect(dias).toEqual(['Ana', 'Beto', 'Caio', 'Davi', 'Ana', 'Caio']);
    expect(nextShifts(s, 'm1', '2026-12-01', 3)).toEqual(['2026-12-02', '2026-12-06', '2026-12-10']);
    expect(onDutyOn(s, '2026-11-30')).toBeUndefined();
    expect(coverageNote(s)).toBeUndefined();
  });

  it('menos pessoas que o ciclo deixa dias sem plantonista; mais pessoas alonga o ciclo', () => {
    const dois = escala({ equipe: equipe('Ana', 'Beto') });
    expect(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map(d => onDutyOn(dois, d)?.membro.nome)).toEqual(['Ana', 'Beto', undefined, undefined, 'Ana']);
    expect(coverageNote(dois)).toMatch(/2 dia\(s\) a cada 4 ficam sem plantonista/);
    const cinco = escala({ equipe: equipe('A', 'B', 'C', 'D', 'E') });
    expect(onDutyOn(cinco, '2026-12-06')?.membro.nome).toBe('A');
    expect(coverageNote(cinco)).toMatch(/a cada 5 dias/);
    const doze = escala({ regime: '12x36', equipe: equipe('A', 'B') });
    expect(['2026-12-01', '2026-12-02', '2026-12-03'].map(d => onDutyOn(doze, d)?.membro.nome)).toEqual(['A', 'B', 'A']);
  });

  it('fim, inativa, várias escalas e validações', () => {
    const s = escala({ fim: '2026-12-10' });
    expect(onDutyOn(s, '2026-12-11')).toBeUndefined();
    escala({ nome: 'Plantão elétrico', inicio: '2026-12-02', equipe: equipe('Zé') , regime: '24x48' });
    escala({ nome: 'Desligada', ativo: false });
    expect(onDutyAll('2026-12-02').map(x => `${x.escala.nome}: ${x.membro.nome}`)).toEqual(['Plantão: Beto', 'Plantão elétrico: Zé']);
    expect(() => saveOnCall({ nome: '', inicio: '2026-12-01', equipe: equipe('A') })).toThrow();
    expect(() => saveOnCall({ nome: 'X', inicio: '2026-12-01', equipe: equipe(' ') })).toThrow(/ao menos uma pessoa/);
    expect(() => saveOnCall({ nome: 'X', inicio: '2026-12-05', fim: '2026-12-01', equipe: equipe('A') })).toThrow(/fim/);
  });

  it('tarefa ligada à escala: responsável é o plantonista do dia', () => {
    const s = escala();
    expect(taskResponsible({ escalaId: s.id, vencimento: '2026-12-03', responsavel: 'Fulano' })).toBe('Caio');
    expect(taskResponsible({ escalaId: s.id, vencimento: '2026-11-01', responsavel: 'Fulano' })).toBe('Fulano');
    expect(taskResponsible({ vencimento: '2026-12-03', responsavel: 'Fulano' })).toBe('Fulano');
  });

  it('calendário do mês: semanas de domingo a sábado', () => {
    const m = monthMatrix('2026-12');
    expect(m[0][0]).toBe('2026-11-29'); // 01/12/2026 é terça
    expect(m[0][2]).toBe('2026-12-01');
    expect(m[m.length - 1]).toContain('2026-12-31');
    expect(m.every(w => w.length === 7)).toBe(true);
    expect(monthMatrix('2026-02')).toHaveLength(4); // fev/2026 começa no domingo e tem 28 dias
  });
});

import { taskColor, tasksOnDay, TASK_COLORS } from '../escala';
import type { CrmTask } from '../types';

describe('compromissos no calendário', () => {
  const tk = (p: Partial<CrmTask>) => ({ id: p.titulo, titulo: 'x', vencimento: '2026-11-02', ...p }) as CrmTask;
  it('compromisso de vários dias aparece em cada dia; os de vários dias vêm primeiro', () => {
    const viagem = tk({ titulo: 'Viagem', vencimento: '2026-11-01', ate: '2026-11-06' });
    const ensaio = tk({ titulo: 'Ensaio', vencimento: '2026-11-04', hora: '08:00' });
    expect(tasksOnDay('2026-11-04', [ensaio, viagem]).map(t => t.titulo)).toEqual(['Viagem', 'Ensaio']);
    expect(tasksOnDay('2026-11-07', [ensaio, viagem])).toHaveLength(0);
  });
  it('cor escolhida ou fixa por cliente', () => {
    expect(taskColor(tk({ cor: 'amarelo' }))).toBe(TASK_COLORS.amarelo);
    expect(taskColor(tk({ clientId: 'c1', titulo: 'a' }))).toBe(taskColor(tk({ clientId: 'c1', titulo: 'b' })));
  });
});

import { saveTask, taskQuoteOptions, taskWorkers } from '../crm';
import { upsertRecord } from '../repository';

describe('atividade com colaboradores e orçamento', () => {
  it('guarda a equipe sem repetir, puxa o cliente do orçamento e lista os orçamentos do cliente', () => {
    const w1 = upsertRecord('workers', { nome: 'Thiago', cpf: '', funcao: 'Técnico', telefone: '', valorDiaria: 0, ativo: true });
    const w2 = upsertRecord('workers', { nome: 'Lucas', cpf: '', funcao: 'Auxiliar', telefone: '', valorDiaria: 0, ativo: true });
    const q1 = upsertRecord('quotes', { numero: 'ORC-1', clientId: 'c1', titulo: 'Termografia', status: 'rascunho', dataEmissao: '2026-12-01', validade: '2026-12-31', lines: [] } as never);
    upsertRecord('quotes', { numero: 'ORC-2', clientId: 'c2', titulo: 'Hipot', status: 'rascunho', dataEmissao: '2026-12-01', validade: '2026-12-31', lines: [] } as never);
    const t = saveTask({ titulo: 'Termografia União Química', vencimento: '2026-12-16', quoteId: q1.id, clientId: 'c2', colaboradores: [w1.id, w2.id, w1.id] });
    expect(t.clientId).toBe('c1');
    expect(taskWorkers(t)).toEqual(['Thiago', 'Lucas']);
    expect(taskQuoteOptions('c1').map(q => q.numero)).toEqual(['ORC-1']);
    expect(taskQuoteOptions().map(q => q.numero)).toEqual(['ORC-2', 'ORC-1']);
  });
});
