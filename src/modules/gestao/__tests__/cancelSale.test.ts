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
import { active, cancelSale, getCollection, upsertRecord } from '../repository';

import type { FinanceEntry, Sale } from '../types';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
});

describe('cancelar obra pela conciliação', () => {
  it('cancela a obra e as parcelas em aberto; as recebidas ficam', () => {
    const s = upsertRecord('sales', { numero: 'V-1', clientId: 'c1', status: 'aberta', lines: [], descontoValor: 0 } as unknown as Partial<Sale>);
    const paga = upsertRecord('entries', { tipo: 'receber', saleId: s.id, descricao: 'P1', valor: 500, vencimento: '2026-12-01', pagoEm: '2026-12-01', valorPago: 500 } as Partial<FinanceEntry>);
    const aberta = upsertRecord('entries', { tipo: 'receber', saleId: s.id, descricao: 'P2', valor: 500, vencimento: '2027-01-01' } as Partial<FinanceEntry>);
    expect(cancelSale(s)).toEqual({ parcelasCanceladas: 1 });
    expect(active('sales').find(x => x.id === s.id)?.status).toBe('cancelada');
    expect(getCollection('entries').find(x => x.id === aberta.id)?.cancelado).toBe(true);
    expect(getCollection('entries').find(x => x.id === paga.id)?.cancelado).toBeFalsy();
  });
});
