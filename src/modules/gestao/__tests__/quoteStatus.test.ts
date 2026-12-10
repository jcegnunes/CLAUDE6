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
import { newQuoteDraft, quoteSale, saveQuote, setQuoteAndamento, setQuoteStatus } from '../repository';
import { quoteAndamento } from '../rules';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
});

const novo = () => saveQuote({ ...newQuoteDraft(), clientId: 'c1', titulo: 'SPDA', lines: [{ id: 'l1', descricao: 'Inspeção', unidade: 'vb', quantidade: 1, precoUnitario: 1000, custoUnitario: 0 }] });

describe('status do orçamento', () => {
  it('regra: aprovação + andamento da obra', () => {
    expect(quoteAndamento({ status: 'rascunho' })).toBe('aguardando_aprovacao');
    expect(quoteAndamento({ status: 'enviado' })).toBe('aguardando_aprovacao');
    expect(quoteAndamento({ status: 'aprovado' }, 'aberta')).toBe('aprovado');
    expect(quoteAndamento({ status: 'aprovado' }, 'em_execucao')).toBe('em_andamento');
    expect(quoteAndamento({ status: 'aprovado' }, 'aguardando_pagamento')).toBe('aguardando_pagamento');
    expect(quoteAndamento({ status: 'aprovado' }, 'concluida')).toBe('concluido');
    expect(quoteAndamento({ status: 'recusado' })).toBe('reprovado');
    expect(quoteAndamento({ status: 'cancelado' })).toBeNull();
  });

  it('reprovado: marca e volta para aguardando aprovação; aprovado não pode ser reprovado', () => {
    const q = setQuoteStatus(novo(), 'enviado');
    const rep = setQuoteAndamento(q, 'reprovado').quote;
    expect(rep.status).toBe('recusado');
    expect(quoteAndamento(rep)).toBe('reprovado');
    const volta = setQuoteAndamento(rep, 'aguardando_aprovacao').quote;
    expect(volta.status).toBe('enviado');
    const aprovado = setQuoteAndamento(volta, 'aprovado').quote;
    expect(() => setQuoteAndamento(aprovado, 'reprovado')).toThrow(/já foi aprovado/);
  });

  it('mudar o status aprova (uma vez) e leva o status para a obra, com as datas', () => {
    const q = novo();
    const r1 = setQuoteAndamento(q, 'em_andamento');
    expect(r1.quote.status).toBe('aprovado');
    const sale = quoteSale(r1.quote)!;
    expect(sale).toMatchObject({ status: 'em_execucao' });
    expect(sale.dataInicio).toBeTruthy();
    expect(sale.dataConclusao).toBeUndefined();

    const r2 = setQuoteAndamento(r1.quote, 'aguardando_pagamento');
    expect(quoteSale(r2.quote)!.id).toBe(sale.id); // a mesma obra
    expect(quoteSale(r2.quote)).toMatchObject({ status: 'aguardando_pagamento' });
    expect(quoteSale(r2.quote)!.dataConclusao).toBeTruthy();

    const r3 = setQuoteAndamento(r2.quote, 'concluido');
    expect(quoteAndamento(r3.quote, quoteSale(r3.quote)!.status)).toBe('concluido');
    expect(() => setQuoteAndamento(r3.quote, 'aguardando_aprovacao')).toThrow(/já foi aprovado/);
  });
});
