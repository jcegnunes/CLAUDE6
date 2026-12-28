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
import { getCollection, newSheetDraft, saveQuote, saveSheet } from '../repository';
import { newId } from '../rules';
import type { PricingSheet } from '../types';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
});

import { approveQuote, getSettings, quoteNfseCodes } from '../repository';
import { categoryNames, findCategory, saveServiceCategories, serviceCategories } from '../serviceCategories';
import { draftFor, draftForQuote } from '../nfse/service';
import type { Quote } from '../types';

const quote = (p: Partial<Quote> = {}) => saveQuote({ clientId: 'c1', titulo: 'Manutenção da subestação', dataEmissao: '2026-12-26', validadeDias: 15, descontoValor: 0,
  condicoesPagamento: '', prazoExecucao: '', observacoes: '', status: 'rascunho', statusHistory: [],
  lines: [{ id: newId(), tipo: 'servico', descricao: 'Manutenção preventiva', unidade: 'serviço', quantidade: 1, precoUnitario: 5000, custoUnitario: 0 }], ...p });

describe('categorias de serviço', () => {
  it('sem cadastro usa a lista padrão', () => {
    expect(categoryNames()).toContain('Manutenção em Subestação');
    expect(serviceCategories()).toHaveLength(14);
  });

  it('renomear atualiza orçamentos, planilhas e obras; inativa some da lista', () => {
    const q = quote({ categoria: 'Termografia' });
    saveSheet({ ...newSheetDraft(), clientId: 'c1', descricao: 'x', categoria: 'Termografia' } as Partial<PricingSheet>);
    const list = serviceCategories().map(c => (c.nome === 'Termografia' ? { ...c, nome: 'Termografia Infravermelha' } : c.nome === 'Outra' ? { ...c, ativo: false } : c));
    expect(saveServiceCategories(list).renomeados).toBeGreaterThanOrEqual(2);
    expect(getCollection('quotes').some(x => x.categoria === 'Termografia')).toBe(false);
    expect(getCollection('quotes').find(x => x.id === q.id)?.categoria).toBe('Termografia Infravermelha');
    expect(getCollection('pricingSheets')[0].categoria).toBe('Termografia Infravermelha');
    expect(categoryNames()).not.toContain('Outra');
    expect(getSettings().categoriasServico).toHaveLength(14);
  });

  it('a NFS-e do orçamento usa os dados da categoria', () => {
    const nfse = { cTribNac: '140101', cNBS: '120011000' };
    saveServiceCategories(serviceCategories().map(c => c.nome === 'Manutenção em Subestação'
      ? { ...c, nfse, descricaoNota: 'Manutenção em subestação de energia elétrica', issRetido: true, issAliq: 5 } : c));
    const q = quote({ categoria: 'Manutenção em Subestação' });
    expect(quoteNfseCodes(q)?.cTribNac).toBe('140101');
    const d = draftForQuote(q, undefined);
    expect(d.cTribNac).toBe('140101');
    expect(d.cNBS).toBe('120011000');
    expect(d.descricao.split('\n')[0]).toBe('Manutenção em subestação de energia elétrica');
    expect(d.issRetido).toBe(true);
    expect(d.pAliq).toBe(5);
    // códigos digitados no próprio orçamento continuam valendo
    expect(quoteNfseCodes({ ...q, nfse: { cTribNac: '070101' } })?.cTribNac).toBe('070101');
    // parcela a receber da obra: a categoria vem da obra
    const { sale } = approveQuote(getCollection('quotes').find(x => x.id === q.id)!);
    const p = draftFor({ saleId: sale.id, valor: 2500, descricao: 'Parcela 1/2' });
    expect([p.cTribNac, p.issRetido, p.descricao]).toEqual(['140101', true, 'Manutenção em subestação de energia elétrica\nParcela 1/2']);
    expect(findCategory('manutenção em subestação ')?.issAliq).toBe(5);
  });
});
