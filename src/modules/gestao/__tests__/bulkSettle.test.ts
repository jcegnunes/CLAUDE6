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
import { getCollection, settleEntries, upsertRecord } from '../repository';

import type { FinanceEntry } from '../types';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
});

describe('baixa de várias contas de uma vez', () => {
  it('baixa as abertas pelo valor, mantém a conta de cada uma e pula as já pagas', () => {
    const a = upsertRecord('entries', { tipo: 'pagar', descricao: 'Aluguel', valor: 1500, vencimento: '2026-12-10', contaId: 'c1' } as Partial<FinanceEntry>);
    const b = upsertRecord('entries', { tipo: 'pagar', descricao: 'Energia', valor: 320.5, vencimento: '2026-12-15', contaId: 'c2' } as Partial<FinanceEntry>);
    const c = upsertRecord('entries', { tipo: 'pagar', descricao: 'Já paga', valor: 99, vencimento: '2026-12-01', pagoEm: '2026-12-01', valorPago: 99 } as Partial<FinanceEntry>);
    const feitas = settleEntries([a, b, c], { pagoEm: '2026-12-26', formaPagamento: 'pix' });
    expect(feitas.map(e => e.descricao)).toEqual(['Aluguel', 'Energia']);
    const get = (id: string) => getCollection('entries').find(e => e.id === id)!;
    expect(get(a.id)).toMatchObject({ pagoEm: '2026-12-26', valorPago: 1500, formaPagamento: 'pix', contaId: 'c1', jurosMulta: 0, desconto: 0 });
    expect(get(b.id)).toMatchObject({ pagoEm: '2026-12-26', valorPago: 320.5, contaId: 'c2' });
    expect(get(c.id).pagoEm).toBe('2026-12-01');
  });

  it('com conta escolhida, todas saem dela', () => {
    const a = upsertRecord('entries', { tipo: 'pagar', descricao: 'X', valor: 10, vencimento: '2026-12-10', contaId: 'c1' } as Partial<FinanceEntry>);
    settleEntries([a], { pagoEm: '2026-12-26', formaPagamento: 'boleto', contaId: 'c9' });
    expect(getCollection('entries').find(e => e.id === a.id)?.contaId).toBe('c9');
  });
});
