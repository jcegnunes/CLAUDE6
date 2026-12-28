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
import { approveQuote, getCollection, newSheetDraft, quoteFromSheet, saveQuote, saveSheet } from '../repository';
import { calcSheet, docTotals, newId } from '../rules';
import type { PricingSheet } from '../types';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
});

describe('orçamento gerado pela ficha de precificação', () => {
  const sheet = () => saveSheet({ ...newSheetDraft(), clientId: 'c1', descricao: 'Instalação SPDA', dias: 3, ajudantes: 2, materiais: 5000 } as Partial<PricingSheet>);

  it('valor total como prestação de serviço, sem linha de materiais', () => {
    const s = sheet();
    const c = calcSheet(s);
    const q = quoteFromSheet(s);
    expect(q.lines).toHaveLength(1);
    expect(q.lines[0]).toMatchObject({ tipo: 'servico', descricao: 'Instalação SPDA', quantidade: 1, fromSheet: true });
    const t = docTotals(q.lines, q.descontoValor);
    expect(t.materiais).toBe(0);
    expect(t.total).toBe(Math.round(c.valorProposta * 100) / 100);
    expect(q.lines[0].custoUnitario).toBe(Math.round(c.subtotal * 100) / 100); // custo segue com os materiais
  });

  it('mantém materiais incluídos no próprio orçamento e descarta a verba antiga da ficha', () => {
    const s = sheet();
    const q = quoteFromSheet(s);
    saveQuote({ ...q, lines: [...q.lines,
      { id: newId(), tipo: 'material', descricao: 'Cabo de cobre 35mm²', unidade: 'm', quantidade: 50, precoUnitario: 40, custoUnitario: 30 },
      { id: newId(), tipo: 'material', descricao: 'Materiais', unidade: 'vb', quantidade: 1, precoUnitario: 999, custoUnitario: 900 }] });
    const q2 = quoteFromSheet(getCollection('pricingSheets').find(x => x.id === s.id)!);
    expect(q2.lines.map(l => [l.tipo, l.descricao])).toEqual([['servico', 'Instalação SPDA'], ['material', 'Cabo de cobre 35mm²']]);
    expect(docTotals(q2.lines, q2.descontoValor).materiais).toBe(2000);
  });
});

describe('categoria do serviço', () => {
  it('vai da planilha para o orçamento, a oportunidade e a obra', () => {
    const s = saveSheet({ ...newSheetDraft(), clientId: 'c1', descricao: 'Termografia painéis', dias: 1, categoria: 'Termografia' } as Partial<PricingSheet>);
    const q = quoteFromSheet(s);
    expect(q.categoria).toBe('Termografia');
    const enviado = saveQuote({ ...q, status: 'enviado' });
    const opp = getCollection('opportunities').find(o => o.id === enviado.opportunityId);
    expect(opp?.categoria).toBe('Termografia');
    const { sale } = approveQuote(getCollection('quotes').find(x => x.id === q.id)!);
    expect(sale.categoria).toBe('Termografia');
  });

  it('a escolhida no orçamento não é apagada se a planilha estiver sem categoria', () => {
    const s = saveSheet({ ...newSheetDraft(), clientId: 'c1', descricao: 'Serviço', dias: 1 } as Partial<PricingSheet>);
    const q = quoteFromSheet(s);
    saveQuote({ ...q, categoria: 'Consultoria' });
    expect(quoteFromSheet(getCollection('pricingSheets').find(x => x.id === s.id)!).categoria).toBe('Consultoria');
  });
});
