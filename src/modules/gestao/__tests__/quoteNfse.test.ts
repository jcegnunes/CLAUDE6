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
import { active, applyQuoteNfse, generateReceivables, quoteSale, saveQuote, setQuoteAndamento, upsertRecord } from '../repository';
import { quoteAndamento } from '../rules';
import type { NfseNote, PaymentTerm, Quote } from '../types';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
});

const orc = (pagamento?: PaymentTerm) => saveQuote({
  clientId: 'c1', titulo: 'Termografia', status: 'enviado', dataEmissao: '2026-12-01', validade: '2026-12-31', pagamento, contaBancariaId: 'conta1',
  lines: [{ id: 'l1', tipo: 'servico', descricao: 'Serviço', unidade: 'sv', quantidade: 1, precoUnitario: 3000, custoUnitario: 0 }]
} as Partial<Quote>);
const nota = (q: Quote, p: Partial<NfseNote> = {}) => upsertRecord('nfse', {
  status: 'autorizada', ambiente: 2, numero: '77', nDPS: 5, dataEmissao: '2026-12-20T10:00:00-03:00', quoteId: q.id, clientId: 'c1',
  valorServico: 3000, desconto: 0, valorLiquido: 3000, ...p
} as Partial<NfseNote>);
const statusDe = (id: string) => { const q = active('quotes').find(x => x.id === id)!; return quoteAndamento(q, quoteSale(q)?.status); };
const receber = () => active('entries').filter(e => e.tipo === 'receber').sort((a, b) => a.vencimento.localeCompare(b.vencimento));

describe('NFS-e emitida a partir do orçamento', () => {
  it('orçamento ainda não aprovado: aprova, vai para Aguardando pagamento e parcela pelo prazo a partir da emissão', () => {
    const q = orc({ tipo: 'parcelado', parcelas: 3, primeiraDias: 30, intervaloDias: 30 });
    applyQuoteNfse(nota(q));
    expect(statusDe(q.id)).toBe('aguardando_pagamento');
    expect(receber().map(e => [e.vencimento, e.valor, e.parcela, e.documento, e.contaId])).toEqual([
      ['2027-01-19', 1000, '1/3', 'NFS-e 77', 'conta1'], ['2027-02-18', 1000, '2/3', 'NFS-e 77', 'conta1'], ['2027-03-20', 1000, '3/3', 'NFS-e 77', 'conta1']
    ]);
    expect(receber().every(e => e.saleId === quoteSale(active('quotes').find(x => x.id === q.id)!)!.id)).toBe(true);
  });

  it('a prazo usa o valor líquido; à vista vence na emissão; sem forma de pagamento = à vista', () => {
    applyQuoteNfse(nota(orc({ tipo: 'prazo', dias: 45 }), { valorLiquido: 2850 }));
    expect(receber().map(e => [e.vencimento, e.valor])).toEqual([['2027-02-03', 2850]]);
    const q2 = orc();
    applyQuoteNfse(nota(q2, { numero: '78' }));
    expect(receber().find(e => e.documento === 'NFS-e 78')!.vencimento).toBe('2026-12-20');
  });

  it('substitui as parcelas em aberto da obra, mantém as pagas e não lança duas vezes', () => {
    const q = orc({ tipo: 'prazo', dias: 30 });
    const { sale } = setQuoteAndamento(q, 'em_andamento');
    const plano = generateReceivables(sale!, { parcelas: 2, primeiroVencimento: '2026-12-10', intervalo: 30, valor: 3000 });
    upsertRecord('entries', { ...plano[0], pagoEm: '2026-12-10', valorPago: 1500 });
    const n = nota(active('quotes').find(x => x.id === q.id)!, { valorLiquido: 1500, valorServico: 1500 });
    applyQuoteNfse(n);
    applyQuoteNfse(active('nfse').find(x => x.id === n.id)!);
    expect(receber().map(e => [e.vencimento, e.valor, !!e.pagoEm])).toEqual([['2026-12-10', 1500, true], ['2027-01-19', 1500, false]]);
    expect(statusDe(q.id)).toBe('aguardando_pagamento');
  });

  it('concluído continua concluído', () => {
    const q = orc();
    setQuoteAndamento(q, 'concluido');
    applyQuoteNfse(nota(active('quotes').find(x => x.id === q.id)!));
    expect(statusDe(q.id)).toBe('concluido');
  });
});
