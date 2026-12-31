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
import { active, approveQuote, duplicateQuote, newQuoteDraft, saveQuote, setQuoteAndamento, setQuoteStatus, upsertRecord } from '../repository';
import {
  clientContacts, clientTimeline, completeTask, funnel, funnelSummary, importOpenQuotes, lossReasons, moveOpportunity, oppProb, oppWeighted,
  proposalFollowUps, quoteFromOpportunity, quotesOutsideFunnel, saveContact, saveInteraction, saveOpportunity, saveTask, taskBucket, whatsappLink
} from '../crm';
import { addDays, todayIso } from '../rules';
import type { Quote } from '../types';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
});

const linha = (v: number) => ({ id: `l${v}`, descricao: 'Laudo SPDA', unidade: 'serviço', quantidade: 1, precoUnitario: v, custoUnitario: 0 });
const orc = (p: Partial<Quote> = {}) => saveQuote({ ...newQuoteDraft(), clientId: 'c1', titulo: 'Laudo SPDA', lines: [linha(3000)], ...p });
const opp = (id?: string) => active('opportunities').find(o => o.id === id)!;

describe('funil acompanha o orçamento', () => {
  it('orçamento novo cria oportunidade em Proposta; editar não duplica', () => {
    const q = orc();
    expect(q.opportunityId).toBeTruthy();
    expect(opp(q.opportunityId)).toMatchObject({ etapa: 'proposta', valorPrevisto: 3000, clientId: 'c1', titulo: 'Laudo SPDA' });
    // a tela ainda tem a versão sem o vínculo
    saveQuote({ ...q, opportunityId: undefined, lines: [linha(3500)] });
    expect(active('opportunities')).toHaveLength(1);
    expect(opp(q.opportunityId).valorPrevisto).toBe(3500);
  });

  it('aprovar = Ganho; reprovar com motivo = Perdido; revisão (cópia) fica na mesma oportunidade', () => {
    const q = orc();
    const rev = duplicateQuote(q);
    expect(rev.opportunityId).toBe(q.opportunityId);
    setQuoteAndamento({ ...q, motivoPerda: 'Preço acima do esperado' }, 'reprovado');
    // ainda há a revisão em aberto: não perdeu
    expect(opp(q.opportunityId).etapa).toBe('proposta');
    setQuoteStatus({ ...active('quotes').find(x => x.id === rev.id)!, motivoPerda: 'Escolheu concorrente', motivoPerdaObs: 'Empresa X' }, 'recusado');
    expect(opp(q.opportunityId)).toMatchObject({ etapa: 'perdido', motivoPerda: 'Escolheu concorrente', motivoPerdaObs: 'Empresa X', fechadaEm: todayIso() });
    // volta para aguardando: reabre
    setQuoteAndamento(active('quotes').find(x => x.id === rev.id)!, 'aguardando_aprovacao');
    expect(opp(q.opportunityId).etapa).toBe('proposta');
    approveQuote(active('quotes').find(x => x.id === rev.id)!);
    expect(opp(q.opportunityId)).toMatchObject({ etapa: 'ganho', motivoPerda: undefined });
  });

  it('orçamentos antigos em aberto entram no funil pelo botão; aprovados antigos não', () => {
    upsertRecord('quotes', { ...newQuoteDraft(), numero: 'ORC-1', clientId: 'c1', titulo: 'Antigo', lines: [linha(100)], status: 'enviado' } as Partial<Quote>);
    upsertRecord('quotes', { ...newQuoteDraft(), numero: 'ORC-2', clientId: 'c1', titulo: 'Aprovado antigo', lines: [linha(100)], status: 'aprovado' } as Partial<Quote>);
    expect(quotesOutsideFunnel()).toHaveLength(1);
    expect(importOpenQuotes()).toBe(1);
    expect(quotesOutsideFunnel()).toHaveLength(0);
    expect(active('opportunities')).toHaveLength(1);
  });

  it('oportunidade criada no funil gera o orçamento ligado a ela', () => {
    const o = saveOpportunity({ titulo: 'Termografia', clientId: 'c1', etapa: 'visita', valorPrevisto: 2000 });
    const q = quoteFromOpportunity(o);
    expect(q.opportunityId).toBe(o.id);
    expect(active('opportunities')).toHaveLength(1);
    expect(opp(o.id).etapa).toBe('proposta');
    expect(() => quoteFromOpportunity(saveOpportunity({ titulo: 'Lead', prospect: 'Padaria' }))).toThrow(/Cadastre o cliente/);
  });
});

describe('oportunidades', () => {
  it('validações, probabilidade e funil', () => {
    expect(() => saveOpportunity({ titulo: '' })).toThrow();
    expect(() => saveOpportunity({ titulo: 'X' })).toThrow(/cliente ou informe o nome do lead/);
    const a = saveOpportunity({ titulo: 'Subestação', prospect: 'Condomínio Y', valorPrevisto: 10000, etapa: 'negociacao' });
    expect(a.numero).toMatch(/^OPT-/);
    expect(oppProb(a)).toBe(75);
    expect(oppWeighted(a)).toBe(7500);
    expect(oppWeighted({ ...a, probabilidade: 90 })).toBe(9000);
    expect(() => moveOpportunity(a, 'perdido')).toThrow(/motivo/);
    const p = moveOpportunity(a, 'perdido', { motivo: 'Prazo de execução' });
    expect(p).toMatchObject({ etapa: 'perdido', motivoPerda: 'Prazo de execução', fechadaEm: todayIso() });
    expect(lossReasons()).toEqual([{ motivo: 'Prazo de execução', qtd: 1, valor: 10000 }]);
    const g = moveOpportunity(p, 'ganho');
    expect(g.motivoPerda).toBeUndefined();
    saveOpportunity({ titulo: 'B', prospect: 'Z', valorPrevisto: 1000, etapa: 'contato' });
    const col = funnel();
    expect(col.find(c => c.etapa === 'contato')).toMatchObject({ total: 1000, ponderado: 100 });
    expect(funnelSummary()).toMatchObject({ abertas: 1, valorAberto: 1000, ganhas: 1, perdidas: 0, conversao: 100 });
  });
});

describe('contatos, interações, tarefas e follow-up', () => {
  it('um só contato principal; link do WhatsApp', () => {
    const a = saveContact({ clientId: 'c1', nome: 'Breno', principal: true });
    saveContact({ clientId: 'c1', nome: 'Ana', principal: true });
    expect(clientContacts('c1').map(c => [c.nome, !!c.principal])).toEqual([['Ana', true], ['Breno', false]]);
    expect(a.id).toBeTruthy();
    expect(whatsappLink('(61) 98530-0679', 'Olá')).toBe('https://wa.me/5561985300679?text=Ol%C3%A1');
    expect(whatsappLink('123')).toBeUndefined();
  });

  it('tarefas por prazo e herança do cliente pela oportunidade', () => {
    const hoje = todayIso();
    expect(taskBucket({ vencimento: addDays(hoje, -1) }, hoje)).toBe('atrasada');
    expect(taskBucket({ vencimento: hoje }, hoje)).toBe('hoje');
    expect(taskBucket({ vencimento: addDays(hoje, 5) }, hoje)).toBe('semana');
    expect(taskBucket({ vencimento: addDays(hoje, 30) }, hoje)).toBe('depois');
    const q = orc();
    const t = saveTask({ titulo: 'Ligar para o Breno', vencimento: hoje, quoteId: q.id });
    expect(t).toMatchObject({ clientId: 'c1', opportunityId: q.opportunityId });
    expect(taskBucket(completeTask(t))).toBe('concluida');
  });

  it('propostas para acompanhar: validade vencendo e enviada sem retorno; somem com tarefa ou contato', () => {
    const hoje = todayIso();
    const vencendo = orc({ status: 'enviado', dataEmissao: addDays(hoje, -13), validadeDias: 15 });
    const parada = orc({ status: 'enviado', dataEmissao: addDays(hoje, -6), validadeDias: 30, statusHistory: [{ status: 'enviado', at: `${addDays(hoje, -6)}T10:00:00Z` }] });
    orc({ status: 'enviado', dataEmissao: hoje, validadeDias: 30 });
    const f = proposalFollowUps(hoje);
    expect(f.map(x => [x.quote.id, x.urgente])).toEqual([[vencendo.id, true], [parada.id, false]]);
    expect(f[0].motivo).toBe('Validade vence em 2 dia(s)');
    saveTask({ titulo: 'Cobrar retorno', vencimento: hoje, quoteId: vencendo.id });
    saveInteraction({ tipo: 'whatsapp', resumo: 'Cliente pediu mais uma semana', quoteId: parada.id });
    expect(proposalFollowUps(hoje)).toHaveLength(0);
  });

  it('linha do tempo junta contatos, orçamentos, aprovação, perda e recebimentos', () => {
    const q = orc();
    saveInteraction({ tipo: 'visita', clientId: 'c1', resumo: 'Visita técnica na subestação', data: '2026-01-05T10:00:00Z' });
    approveQuote(active('quotes').find(x => x.id === q.id)!);
    upsertRecord('entries', { tipo: 'receber', descricao: 'Parcela 1/1', clientId: 'c1', valor: 3000, vencimento: todayIso(), pagoEm: todayIso(), valorPago: 3000 } as never);
    const tl = clientTimeline('c1');
    const titulos = tl.map(e => e.title);
    expect(titulos).toEqual(expect.arrayContaining([expect.stringMatching(/^Oportunidade OPT-/), expect.stringMatching(/aprovado$/), 'Recebido: Parcela 1/1', 'Visita']));
    expect(tl[tl.length - 1].title).toBe('Visita');
    expect(tl.map(e => e.at)).toEqual([...tl.map(e => e.at)].sort().reverse());
  });
});

describe('funil: ordenar por data e mês', () => {
  it('ordena os cartões pela data, crescente ou decrescente', async () => {
    const { funnelByStatus, oppDate, monthLabel } = await import('../crm');
    const mk = (id: string, createdAt: string) => ({ id, titulo: id, etapa: 'visita', createdAt, updatedAt: createdAt } as never);
    const l = [mk('b', '2026-11-05T10:00:00Z'), mk('a', '2026-10-01T10:00:00Z'), mk('c', '2026-12-20T10:00:00Z')];
    const col = (o: 'recentes' | 'antigos') => funnelByStatus(l, o).find(c => c.status === 'sem_orcamento')!.items.map(x => x.id);
    expect(col('recentes')).toEqual(['c', 'b', 'a']);
    expect(col('antigos')).toEqual(['a', 'b', 'c']);
    expect(oppDate(l[0])).toBe('2026-11-05');
    expect(monthLabel('2026-12')).toBe('dezembro/2026');
  });
});

describe('PDF do calendário', () => {
  it('gera o mês em A5 deitado com os compromissos', async () => {
    const { calendarPdf } = await import('../calendarPdf');
    const tasks = [
      { id: 't1', titulo: 'Ensaio luvas', vencimento: '2026-12-10', hora: '09:00', cor: 'azul' },
      { id: 't2', titulo: 'Obra longa', vencimento: '2026-12-14', ate: '2026-12-18' },
      ...Array.from({ length: 12 }, (_, i) => ({ id: `x${i}`, titulo: `Visita ${i}`, vencimento: '2026-12-22' }))
    ] as never[];
    const doc = calendarPdf('2026-12', tasks, { responsavel: 'Fulano' });
    expect(doc.getNumberOfPages()).toBe(1);
    expect(Math.round(doc.internal.pageSize.getWidth())).toBe(210);
    expect(doc.internal.pageSize.getWidth()).toBeGreaterThan(doc.internal.pageSize.getHeight());
    const txt = doc.output();
    expect(txt).toContain('Dezembro 2026');
    expect(txt).toContain('09:00 Ensaio luvas');
    expect(txt).toMatch(/\+ \d+ mais/);
  });
});
