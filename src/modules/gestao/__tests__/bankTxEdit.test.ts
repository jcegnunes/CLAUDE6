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
import { active, getCollection, upsertRecord } from '../repository';
import { deleteBankTxs, importStatement, reconcile, updateBankTxs } from '../conciliacao/repo';

import type { BankTx, FinanceEntry } from '../types';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
});

const linhas = [
  { data: '2026-12-10', valor: 1200, descricao: 'PIX RECEBIDO ALFA', fitid: 'f1' },
  { data: '2026-12-11', valor: -80, descricao: 'TARIFA', fitid: 'f2' },
  { data: '2026-12-12', valor: 300, descricao: 'PIX RECEBIDO BETA', fitid: 'f3' }
];
const txs = () => active('bankTxs').slice().sort((a, b) => a.fitid.localeCompare(b.fitid));
const entry = () => upsertRecord('entries', { tipo: 'receber', descricao: 'Parcela 1', valor: 1200, vencimento: '2026-12-10', contaId: 'c1' } as Partial<FinanceEntry>);

describe('editar e excluir lançamentos do extrato', () => {
  it('edita a descrição de um conciliado sem desfazer a conciliação', () => {
    importStatement('c1', linhas, 'x.ofx');
    const e = entry(); reconcile(txs()[0], e);
    expect(updateBankTxs([txs()[0]], { descricao: 'Recebimento Alfa' })).toBe(0);
    expect(txs()[0]).toMatchObject({ descricao: 'Recebimento Alfa', status: 'conciliado' });
    expect(getCollection('entries').find(x => x.id === e.id)?.pagoEm).toBeTruthy();
  });

  it('mudar o valor de um conciliado desfaz a conciliação e estorna a baixa', () => {
    importStatement('c1', linhas, 'x.ofx');
    const e = entry(); reconcile(txs()[0], e);
    expect(updateBankTxs([txs()[0]], { valor: 1150 })).toBe(1);
    expect(txs()[0]).toMatchObject({ valor: 1150, status: 'pendente' });
    expect(getCollection('entries').find(x => x.id === e.id)?.pagoEm).toBeFalsy();
  });

  it('edita vários de uma vez (muda a conta) e exclui vários, estornando o conciliado', () => {
    importStatement('c1', linhas, 'x.ofx');
    const e = entry(); reconcile(txs()[0], e);
    updateBankTxs(txs().slice(1), { contaId: 'c2' });
    expect(txs().map(t => t.contaId)).toEqual(['c1', 'c2', 'c2']);
    const r = deleteBankTxs(txs().slice(0, 2) as BankTx[]);
    expect(r).toEqual({ excluidos: 2, desfeitas: 1 });
    expect(txs().map(t => t.fitid)).toEqual(['f3']);
    expect(getCollection('entries').find(x => x.id === e.id)?.pagoEm).toBeFalsy();
    // importar de novo traz o excluído de volta
    expect(importStatement('c1', [linhas[0]], 'x.ofx').novos).toBe(1);
  });
});
