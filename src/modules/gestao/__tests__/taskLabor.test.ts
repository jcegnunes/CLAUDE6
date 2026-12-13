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
import { active, approveQuote, newSheetDraft, saveSheet, upsertRecord } from '../repository';
import { deleteTask, saveTask } from '../crm';
import type { Quote } from '../types';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
});

const setup = () => {
  const thiago = upsertRecord('workers', { nome: 'Thiago', cpf: '', funcao: 'Técnico', telefone: '', valorDiaria: 300, valorTransporte: 20, valorRefeicao: 30, ativo: true });
  const lucas = upsertRecord('workers', { nome: 'Lucas', cpf: '', funcao: 'Auxiliar', telefone: '', valorDiaria: 200, ativo: true });
  const quote = upsertRecord('quotes', { numero: 'ORC-1', clientId: 'c1', titulo: 'Termografia', status: 'enviado', dataEmissao: '2026-12-01', validade: '2026-12-31', lines: [] } as Partial<Quote>) as Quote;
  const sheet = saveSheet({ ...newSheetDraft(), clientId: 'c1', descricao: 'Termografia', quoteId: quote.id });
  return { thiago, lucas, quote, sheet };
};
const sheetLabor = (id: string) => active('pricingSheets').find(s => s.id === id)!.realizado.maoObraTerceira;
const logs = () => active('dailyLogs');

describe('mão de obra lançada pela agenda', () => {
  it('lança uma diária por colaborador e dia e soma na mão de obra realizada da planilha', () => {
    const { thiago, lucas, quote, sheet } = setup();
    saveTask({ titulo: 'Termografia', vencimento: '2026-12-16', ate: '2026-12-17', quoteId: quote.id, colaboradores: [thiago.id, lucas.id] });
    expect(logs()).toHaveLength(4);
    expect(logs().every(l => l.quoteId === quote.id && l.descricao === 'Termografia — ORC-1')).toBe(true);
    // Thiago: 2 × (300 + 20 + 30) = 700; Lucas: 2 × 200 = 400
    expect(sheetLabor(sheet.id)).toBe(1100);
  });

  it('salvar de novo não duplica; tirar colaborador ou dia remove as diárias não pagas', () => {
    const { thiago, lucas, quote, sheet } = setup();
    const t = saveTask({ titulo: 'T', vencimento: '2026-12-16', ate: '2026-12-17', quoteId: quote.id, colaboradores: [thiago.id, lucas.id] });
    saveTask(t);
    expect(logs()).toHaveLength(4);
    // a diária do Lucas no dia 17 já foi paga: fica
    const pago = logs().find(l => l.workerId === lucas.id && l.data === '2026-12-17')!;
    upsertRecord('dailyLogs', { ...pago, payrollId: 'p1' });
    saveTask({ ...t, ate: undefined, colaboradores: [thiago.id] });
    expect(logs().map(l => `${l.workerId === thiago.id ? 'T' : 'L'} ${l.data}`).sort()).toEqual(['L 2026-12-17', 'T 2026-12-16']);
    expect(sheetLabor(sheet.id)).toBe(350 + 200);
    // renomear a atividade atualiza a descrição das diárias não pagas
    saveTask({ ...active('tasks')[0], titulo: 'Instalação' });
    expect(logs().find(l => l.workerId === thiago.id)!.descricao).toBe('Instalação — ORC-1');
    expect(logs().find(l => l.workerId === lucas.id)!.descricao).toBe('T — ORC-1');
  });

  it('sem orçamento também lança; ligar ou trocar de orçamento move as diárias e atualiza as planilhas', () => {
    const { thiago, quote, sheet } = setup();
    const t = saveTask({ titulo: 'Visita', vencimento: '2026-12-16', colaboradores: [thiago.id] });
    expect(logs().map(l => [l.descricao, l.quoteId, l.saleId])).toEqual([['Visita', undefined, undefined]]);
    expect(sheetLabor(sheet.id)).toBe(0);
    const t2 = saveTask({ ...t, quoteId: quote.id });
    expect(logs()).toHaveLength(1);
    expect(logs()[0].descricao).toBe('Visita — ORC-1');
    expect(sheetLabor(sheet.id)).toBe(350);
    const q2 = upsertRecord('quotes', { numero: 'ORC-2', clientId: 'c1', titulo: 'Hipot', status: 'enviado', dataEmissao: '2026-12-01', validade: '2026-12-31', lines: [] } as Partial<Quote>) as Quote;
    const s2 = saveSheet({ ...newSheetDraft(), clientId: 'c1', descricao: 'Hipot', quoteId: q2.id });
    saveTask({ ...t2, quoteId: q2.id });
    expect(sheetLabor(sheet.id)).toBe(0);
    expect(sheetLabor(s2.id)).toBe(350);
    expect(logs()[0].quoteId).toBe(q2.id);
  });

  it('aprovar o orçamento liga as diárias à obra; excluir a atividade tira as diárias', () => {
    const { thiago, quote, sheet } = setup();
    const t = saveTask({ titulo: 'T', vencimento: '2026-12-16', quoteId: quote.id, colaboradores: [thiago.id] });
    const { sale } = approveQuote(active('quotes').find(q => q.id === quote.id)!);
    expect(logs()[0].saleId).toBe(sale.id);
    deleteTask(active('tasks').find(x => x.id === t.id)!);
    expect(logs()).toHaveLength(0);
    expect(sheetLabor(sheet.id)).toBe(0);
  });
});

import { funnelByStatus, moveOpportunity, oppMainQuote, oppStatus, saveOpportunity } from '../crm';
import { saveQuote, setQuoteAndamento, setQuoteStatus } from '../repository';

describe('funil com os status do orçamento', () => {
  const novoOrc = (extra: Partial<Quote> = {}) => saveQuote({ clientId: 'c1', titulo: 'Serviço', status: 'enviado', dataEmissao: '2026-12-01', validade: '2026-12-31', lines: [], ...extra } as Partial<Quote>);
  const opp = (id: string) => active('opportunities').find(o => o.id === id)!;

  it('a coluna segue o status do orçamento até concluído', () => {
    const q = novoOrc();
    const o = opp(q.opportunityId!);
    expect(oppStatus(o)).toBe('aguardando_aprovacao');
    setQuoteAndamento(active('quotes').find(x => x.id === q.id)!, 'em_andamento');
    expect(oppStatus(opp(o.id))).toBe('em_andamento');
    setQuoteAndamento(active('quotes').find(x => x.id === q.id)!, 'concluido');
    expect(oppStatus(opp(o.id))).toBe('concluido');
    expect(funnelByStatus().find(c => c.status === 'concluido')!.items.map(x => x.id)).toEqual([o.id]);
  });

  it('sem orçamento fica em prospecção; perdida vai para Reprovado; o aprovado mais adiantado vence', () => {
    const lead = saveOpportunity({ titulo: 'Lead', prospect: 'Fulano', etapa: 'contato' });
    expect(oppStatus(lead)).toBe('sem_orcamento');
    expect(oppStatus(moveOpportunity(lead, 'perdido', { motivo: 'Preço acima do esperado' }))).toBe('reprovado');

    const q1 = novoOrc();
    const q2 = novoOrc({ opportunityId: q1.opportunityId });
    setQuoteStatus(active('quotes').find(x => x.id === q1.id)!, 'recusado');
    expect(oppMainQuote(opp(q1.opportunityId!))!.id).toBe(q2.id);
    expect(oppStatus(opp(q1.opportunityId!))).toBe('aguardando_aprovacao');
    setQuoteAndamento(active('quotes').find(x => x.id === q2.id)!, 'aguardando_pagamento');
    expect(oppStatus(opp(q1.opportunityId!))).toBe('aguardando_pagamento');
  });
});
