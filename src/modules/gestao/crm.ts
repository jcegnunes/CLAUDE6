/**
 * CRM do módulo Gestão: funil comercial (oportunidades), contatos dos clientes,
 * histórico de interações, tarefas/follow-ups e a linha do tempo do cliente.
 */
import { active, clientName, host, nextNumber, removeRecord, saveQuote, newQuoteDraft, syncOpportunity, syncTaskLabor, upsertRecord } from './repository';
import { batch } from './store';
import { addDays, docTotals, money, quoteExpiry, round2, todayIso } from './rules';
import type { Contact, CrmTask, Interaction, InteractionKind, LeadOrigin, Opportunity, OpportunityStage, Quote } from './types';

// ------------------------------------------------------------------ rótulos

export const STAGES: OpportunityStage[] = ['contato', 'visita', 'proposta', 'negociacao', 'ganho', 'perdido'];
export const OPEN_STAGES: OpportunityStage[] = ['contato', 'visita', 'proposta', 'negociacao'];
export const STAGE_LABEL: Record<OpportunityStage, string> = {
  contato: 'Primeiro contato', visita: 'Visita técnica', proposta: 'Proposta enviada', negociacao: 'Negociação', ganho: 'Ganho', perdido: 'Perdido'
};
export const STAGE_COLOR: Record<OpportunityStage, string> = { contato: 'slate', visita: 'blue', proposta: 'amber', negociacao: 'orange', ganho: 'green', perdido: 'red' };
/** chance padrão de fechar em cada etapa */
export const STAGE_PROB: Record<OpportunityStage, number> = { contato: 10, visita: 25, proposta: 50, negociacao: 75, ganho: 100, perdido: 0 };

export const ORIGIN_LABEL: Record<LeadOrigin, string> = {
  indicacao: 'Indicação', cliente_recorrente: 'Cliente da casa', site: 'Site', whatsapp: 'WhatsApp', telefone: 'Telefone',
  redes_sociais: 'Redes sociais', licitacao: 'Licitação', prospeccao: 'Prospecção ativa', outro: 'Outro'
};

export const INTERACTION_LABEL: Record<InteractionKind, string> = {
  ligacao: 'Ligação', whatsapp: 'WhatsApp', email: 'E-mail', visita: 'Visita', reuniao: 'Reunião', nota: 'Anotação'
};

export const LOSS_REASONS = [
  'Preço acima do esperado', 'Prazo de execução', 'Escolheu concorrente', 'Sem verba / orçamento do cliente',
  'Desistiu do serviço', 'Sem resposta do cliente', 'Fora do escopo da empresa', 'Outro'
];

// ------------------------------------------------------------------ oportunidades

export const oppProb = (o: Pick<Opportunity, 'etapa' | 'probabilidade'>): number =>
  o.etapa === 'ganho' ? 100 : o.etapa === 'perdido' ? 0 : (o.probabilidade ?? STAGE_PROB[o.etapa]);
export const oppWeighted = (o: Opportunity): number => round2((o.valorPrevisto || 0) * oppProb(o) / 100);
export const oppName = (o: Pick<Opportunity, 'clientId' | 'prospect'>): string =>
  (o.clientId ? clientName(o.clientId) : '') || o.prospect || 'Sem cliente';

export function newOpportunityDraft(p: Partial<Opportunity> = {}): Partial<Opportunity> {
  return { titulo: '', etapa: 'visita', valorPrevisto: 0, responsavel: host.currentUser()?.name || '', ...p };
}

export function saveOpportunity(o: Partial<Opportunity>): Opportunity {
  if (!o.titulo?.trim()) throw new Error('Informe o título da oportunidade.');
  if (!o.clientId && !o.prospect?.trim()) throw new Error('Escolha o cliente ou informe o nome do lead.');
  const etapa = o.etapa || 'contato';
  const fechada = etapa === 'ganho' || etapa === 'perdido';
  if (etapa === 'perdido' && !o.motivoPerda) throw new Error('Informe o motivo da perda.');
  return upsertRecord('opportunities', {
    ...o, etapa, numero: o.numero || nextNumber('oportunidade'), valorPrevisto: round2(Number(o.valorPrevisto) || 0),
    fechadaEm: fechada ? (o.fechadaEm || todayIso()) : undefined,
    motivoPerda: etapa === 'perdido' ? o.motivoPerda : undefined, motivoPerdaObs: etapa === 'perdido' ? o.motivoPerdaObs : undefined
  });
}

/** Muda a etapa (arrastar no funil). Perdido exige motivo. */
export function moveOpportunity(o: Opportunity, etapa: OpportunityStage, perda?: { motivo: string; obs?: string }): Opportunity {
  return saveOpportunity({ ...o, etapa, fechadaEm: etapa === o.etapa ? o.fechadaEm : undefined, motivoPerda: perda?.motivo ?? o.motivoPerda, motivoPerdaObs: perda?.obs ?? o.motivoPerdaObs });
}

export const opportunityQuotes = (id: string): Quote[] =>
  active('quotes').filter(q => q.opportunityId === id).sort((a, b) => (b.dataEmissao || '').localeCompare(a.dataEmissao || ''));

/** Cria o orçamento da oportunidade (rascunho) e leva a oportunidade para "Proposta enviada". */
export function quoteFromOpportunity(o: Opportunity): Quote {
  if (!o.clientId) throw new Error('Cadastre o cliente antes de criar o orçamento (o lead ainda não tem cadastro).');
  return saveQuote({ ...newQuoteDraft(), clientId: o.clientId, titulo: o.titulo, opportunityId: o.id });
}

export function deleteOpportunity(o: Opportunity): void {
  for (const q of opportunityQuotes(o.id)) upsertRecord('quotes', { ...q, opportunityId: undefined });
  for (const t of active('tasks').filter(t => t.opportunityId === o.id && !t.concluidaEm)) removeRecord('tasks', t.id);
  removeRecord('opportunities', o.id);
}

/** Orçamentos em aberto (rascunho/enviado) que ainda não estão no funil. */
export const quotesOutsideFunnel = (): Quote[] =>
  active('quotes').filter(q => (q.status === 'rascunho' || q.status === 'enviado') && !q.opportunityId);

/** Leva os orçamentos em aberto para o funil (uma oportunidade por orçamento). */
export function importOpenQuotes(): number {
  const list = quotesOutsideFunnel();
  list.forEach(q => syncOpportunity(q));
  return list.length;
}

export interface FunnelColumn { etapa: OpportunityStage; items: Opportunity[]; total: number; ponderado: number }

export function funnel(list: Opportunity[] = active('opportunities')): FunnelColumn[] {
  return STAGES.map(etapa => {
    const items = list.filter(o => o.etapa === etapa)
      .sort((a, b) => (a.previsaoFechamento || '9999').localeCompare(b.previsaoFechamento || '9999') || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return { etapa, items, total: round2(items.reduce((s, o) => s + (o.valorPrevisto || 0), 0)), ponderado: round2(items.reduce((s, o) => s + oppWeighted(o), 0)) };
  });
}

/** Resumo comercial: aberto, ponderado, ganhos/perdidos no período e conversão. */
export function funnelSummary(desde = addDays(todayIso(), -90)) {
  const all = active('opportunities');
  const abertas = all.filter(o => OPEN_STAGES.includes(o.etapa));
  const fechadas = all.filter(o => (o.etapa === 'ganho' || o.etapa === 'perdido') && (o.fechadaEm || '') >= desde);
  const ganhas = fechadas.filter(o => o.etapa === 'ganho');
  return {
    abertas: abertas.length,
    valorAberto: round2(abertas.reduce((s, o) => s + (o.valorPrevisto || 0), 0)),
    ponderado: round2(abertas.reduce((s, o) => s + oppWeighted(o), 0)),
    ganhas: ganhas.length,
    valorGanho: round2(ganhas.reduce((s, o) => s + (o.valorPrevisto || 0), 0)),
    perdidas: fechadas.length - ganhas.length,
    conversao: fechadas.length ? Math.round((ganhas.length / fechadas.length) * 100) : 0
  };
}

/** Motivos de perda (quantidade e valor) no período. */
export function lossReasons(desde = addDays(todayIso(), -365)): Array<{ motivo: string; qtd: number; valor: number }> {
  const map = new Map<string, { qtd: number; valor: number }>();
  for (const o of active('opportunities')) {
    if (o.etapa !== 'perdido' || (o.fechadaEm || '') < desde) continue;
    const k = o.motivoPerda || 'Não informado';
    const m = map.get(k) || { qtd: 0, valor: 0 };
    m.qtd++; m.valor = round2(m.valor + (o.valorPrevisto || 0));
    map.set(k, m);
  }
  return [...map.entries()].map(([motivo, m]) => ({ motivo, ...m })).sort((a, b) => b.qtd - a.qtd);
}

// ------------------------------------------------------------------ contatos

export const clientContacts = (clientId: string): Contact[] =>
  active('contacts').filter(c => c.clientId === clientId).sort((a, b) => Number(!!b.principal) - Number(!!a.principal) || a.nome.localeCompare(b.nome));

export function saveContact(c: Partial<Contact>): Contact {
  if (!c.clientId) throw new Error('Contato sem cliente.');
  if (!c.nome?.trim()) throw new Error('Informe o nome do contato.');
  const saved = upsertRecord('contacts', { ...c, nome: c.nome.trim() });
  // um só principal por cliente
  if (saved.principal) for (const o of clientContacts(saved.clientId)) if (o.id !== saved.id && o.principal) upsertRecord('contacts', { ...o, principal: false });
  return saved;
}

export const contactName = (id?: string): string => (id ? active('contacts').find(c => c.id === id)?.nome || '' : '');

/** Link do WhatsApp (somente dígitos; acrescenta 55 se vier sem DDI). */
export function whatsappLink(fone?: string, texto?: string): string | undefined {
  let d = (fone || '').replace(/\D/g, '');
  if (d.length < 10) return undefined;
  if (d.length <= 11) d = '55' + d;
  return `https://wa.me/${d}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
}

// ------------------------------------------------------------------ interações

export function saveInteraction(i: Partial<Interaction>): Interaction {
  if (!i.resumo?.trim()) throw new Error('Descreva o contato.');
  // ligada a oportunidade/orçamento: herda o cliente
  const q = i.quoteId ? active('quotes').find(x => x.id === i.quoteId) : undefined;
  const opportunityId = i.opportunityId || q?.opportunityId;
  const opp = opportunityId ? active('opportunities').find(o => o.id === opportunityId) : undefined;
  const clientId = i.clientId || opp?.clientId || q?.clientId;
  if (!clientId && !opportunityId) throw new Error('Interação sem cliente nem oportunidade.');
  return upsertRecord('interactions', {
    tipo: 'ligacao', data: new Date().toISOString(), autor: host.currentUser()?.name || undefined,
    ...i, resumo: i.resumo.trim(), clientId, opportunityId
  });
}

export const lastInteraction = (f: { clientId?: string; opportunityId?: string }): Interaction | undefined =>
  active('interactions')
    .filter(i => (f.opportunityId ? i.opportunityId === f.opportunityId : i.clientId === f.clientId))
    .sort((a, b) => b.data.localeCompare(a.data))[0];

// ------------------------------------------------------------------ tarefas

export function saveTask(t: Partial<CrmTask>): CrmTask {
  if (!t.titulo?.trim()) throw new Error('Informe a tarefa.');
  if (!t.vencimento) throw new Error('Informe a data.');
  if (t.ate && t.ate < t.vencimento) throw new Error('O último dia não pode ser antes do primeiro.');
  const opp = t.opportunityId ? active('opportunities').find(o => o.id === t.opportunityId) : undefined;
  const q = t.quoteId ? active('quotes').find(x => x.id === t.quoteId) : undefined;
  const saved = upsertRecord('tasks', {
    responsavel: host.currentUser()?.name || undefined, ...t, titulo: t.titulo.trim(),
    clientId: q?.clientId || t.clientId || opp?.clientId, opportunityId: t.opportunityId || q?.opportunityId,
    colaboradores: t.colaboradores?.length ? [...new Set(t.colaboradores)] : undefined
  });
  // colaboradores numa atividade com orçamento: diárias lançadas e mão de obra realizada na planilha
  if (saved.colaboradores?.length || active('dailyLogs').some(l => l.taskId === saved.id)) syncTaskLabor(saved);
  return saved;
}

/** Exclui a atividade e as diárias que ela lançou (as já pagas ficam). */
export function deleteTask(t: CrmTask): void {
  batch(() => { removeRecord('tasks', t.id); syncTaskLabor({ ...t, deletedAt: new Date().toISOString() }); });
}

/** Nomes dos colaboradores da atividade. */
export const taskWorkers = (t: Pick<CrmTask, 'colaboradores'>): string[] =>
  (t.colaboradores || []).map(id => active('workers').find(w => w.id === id)?.nome).filter(Boolean) as string[];

/** Orçamentos para vincular à atividade (do cliente, se escolhido), mais recentes primeiro. */
export const taskQuoteOptions = (clientId?: string) =>
  active('quotes').filter(q => !clientId || q.clientId === clientId).sort((a, b) => b.numero.localeCompare(a.numero));

export const completeTask = (t: CrmTask, done = true): CrmTask => upsertRecord('tasks', { ...t, concluidaEm: done ? new Date().toISOString() : undefined });

export type TaskBucket = 'atrasada' | 'hoje' | 'semana' | 'depois' | 'concluida';
export const TASK_BUCKET_LABEL: Record<TaskBucket, string> = { atrasada: 'Atrasadas', hoje: 'Hoje', semana: 'Próximos 7 dias', depois: 'Mais adiante', concluida: 'Concluídas (últimos 30 dias)' };

export function taskBucket(t: Pick<CrmTask, 'vencimento' | 'concluidaEm'>, hoje = todayIso()): TaskBucket {
  if (t.concluidaEm) return 'concluida';
  if (t.vencimento < hoje) return 'atrasada';
  if (t.vencimento === hoje) return 'hoje';
  return t.vencimento <= addDays(hoje, 7) ? 'semana' : 'depois';
}

export const openTasks = (f: { clientId?: string; opportunityId?: string } = {}): CrmTask[] =>
  active('tasks')
    .filter(t => !t.concluidaEm && (!f.opportunityId || t.opportunityId === f.opportunityId) && (!f.clientId || t.clientId === f.clientId))
    .sort((a, b) => (a.vencimento + (a.hora || '')).localeCompare(b.vencimento + (b.hora || '')));

// ------------------------------------------------------------------ follow-up de propostas

export interface FollowUp { quote: Quote; motivo: string; dias: number; urgente: boolean }

/**
 * Propostas em aberto que pedem acompanhamento:
 * validade vencendo em até 3 dias (ou vencida há até 15) e enviada há 5+ dias sem contato.
 * Some quando há tarefa aberta para o orçamento/oportunidade.
 */
export function proposalFollowUps(hoje = todayIso()): FollowUp[] {
  const tarefas = active('tasks').filter(t => !t.concluidaEm);
  const out: FollowUp[] = [];
  for (const q of active('quotes')) {
    if (q.status !== 'enviado' && q.status !== 'rascunho') continue;
    if (tarefas.some(t => t.quoteId === q.id || (q.opportunityId && t.opportunityId === q.opportunityId))) continue;
    const vence = quoteExpiry(q);
    const diasValidade = Math.round((Date.parse(vence) - Date.parse(hoje)) / 86400000);
    if (q.status === 'enviado' && diasValidade >= -15 && diasValidade <= 3) {
      out.push({ quote: q, dias: diasValidade, urgente: true, motivo: diasValidade < 0 ? `Validade vencida há ${-diasValidade} dia(s)` : diasValidade === 0 ? 'Validade vence hoje' : `Validade vence em ${diasValidade} dia(s)` });
      continue;
    }
    if (q.status !== 'enviado') continue;
    const enviado = [...(q.statusHistory || [])].reverse().find(h => h.status === 'enviado')?.at?.slice(0, 10) || q.dataEmissao;
    const ult = lastInteraction({ opportunityId: q.opportunityId, clientId: q.opportunityId ? undefined : q.clientId });
    const desde = [enviado, ult?.data.slice(0, 10) || ''].sort().pop()!;
    const dias = Math.round((Date.parse(hoje) - Date.parse(desde)) / 86400000);
    if (dias >= 5) out.push({ quote: q, dias, urgente: false, motivo: `Enviada há ${dias} dia(s) sem retorno registrado` });
  }
  return out.sort((a, b) => Number(b.urgente) - Number(a.urgente) || a.dias - b.dias);
}

// ------------------------------------------------------------------ linha do tempo do cliente

export type TimelineKind = 'interacao' | 'tarefa' | 'oportunidade' | 'orcamento' | 'obra' | 'nfse' | 'recebimento';
export interface TimelineEvent { at: string; kind: TimelineKind; title: string; detail?: string; color: string; ref?: { collection: string; id: string } }

/** Tudo o que aconteceu com o cliente, do mais recente para o mais antigo. */
export function clientTimeline(clientId: string): TimelineEvent[] {
  const ev: TimelineEvent[] = [];
  for (const i of active('interactions').filter(x => x.clientId === clientId)) {
    ev.push({ at: i.data, kind: 'interacao', color: 'blue', title: `${INTERACTION_LABEL[i.tipo]}${i.contatoId ? ` com ${contactName(i.contatoId)}` : ''}`, detail: [i.resumo, i.autor && `por ${i.autor}`].filter(Boolean).join(' — '), ref: { collection: 'interactions', id: i.id } });
  }
  for (const t of active('tasks').filter(x => x.clientId === clientId && x.concluidaEm)) {
    ev.push({ at: t.concluidaEm!, kind: 'tarefa', color: 'slate', title: `Tarefa concluída: ${t.titulo}`, ref: { collection: 'tasks', id: t.id } });
  }
  for (const o of active('opportunities').filter(x => x.clientId === clientId)) {
    ev.push({ at: o.createdAt, kind: 'oportunidade', color: 'amber', title: `Oportunidade ${o.numero}: ${o.titulo}`, detail: `${FUNNEL_LABEL[oppStatus(o)]} · ${money(o.valorPrevisto || 0)}`, ref: { collection: 'opportunities', id: o.id } });
    if (o.etapa === 'perdido' && o.fechadaEm) ev.push({ at: `${o.fechadaEm}T23:59:00`, kind: 'oportunidade', color: 'red', title: `Perdida: ${o.titulo}`, detail: [o.motivoPerda, o.motivoPerdaObs].filter(Boolean).join(' — ') });
  }
  for (const q of active('quotes').filter(x => x.clientId === clientId)) {
    const total = money(docTotals(q.lines || [], q.descontoValor || 0).total);
    ev.push({ at: `${q.dataEmissao}T12:00:00`, kind: 'orcamento', color: 'amber', title: `Orçamento ${q.numero}${q.titulo?.trim() ? `: ${q.titulo.trim()}` : ''}`, detail: total, ref: { collection: 'quotes', id: q.id } });
    for (const h of q.statusHistory || []) {
      if (h.status === 'aprovado') ev.push({ at: h.at, kind: 'orcamento', color: 'green', title: `Orçamento ${q.numero} aprovado`, detail: total });
      if (h.status === 'recusado') ev.push({ at: h.at, kind: 'orcamento', color: 'red', title: `Orçamento ${q.numero} reprovado`, detail: [q.motivoPerda, q.motivoPerdaObs].filter(Boolean).join(' — ') || undefined });
    }
  }
  for (const s of active('sales').filter(x => x.clientId === clientId)) {
    if (s.dataConclusao) ev.push({ at: `${s.dataConclusao}T18:00:00`, kind: 'obra', color: 'green', title: `Obra ${s.numero} concluída: ${s.titulo}` });
    else if (s.dataInicio) ev.push({ at: `${s.dataInicio}T08:00:00`, kind: 'obra', color: 'blue', title: `Obra ${s.numero} iniciada: ${s.titulo}` });
  }
  for (const n of active('nfse').filter(x => x.clientId === clientId && x.status === 'autorizada')) {
    ev.push({ at: n.dataEmissao.length > 10 ? n.dataEmissao : `${n.dataEmissao}T12:00:00`, kind: 'nfse', color: 'slate', title: `NFS-e ${n.numero || ''} emitida`, detail: money(n.valorServico || 0) });
  }
  for (const e of active('entries').filter(x => x.clientId === clientId && x.tipo === 'receber' && x.pagoEm && !x.cancelado)) {
    ev.push({ at: `${e.pagoEm}T12:00:00`, kind: 'recebimento', color: 'green', title: `Recebido: ${e.descricao}`, detail: money(e.valorPago ?? e.valor) });
  }
  return ev.sort((a, b) => b.at.localeCompare(a.at));
}

/** Resumo do relacionamento com o cliente (cartão do Cliente 360). */
export function clientCrmSummary(clientId: string) {
  const quotes = active('quotes').filter(q => q.clientId === clientId);
  const aprovados = quotes.filter(q => q.status === 'aprovado');
  const faturado = active('entries').filter(e => e.clientId === clientId && e.tipo === 'receber' && e.pagoEm && !e.cancelado).reduce((s, e) => s + (e.valorPago ?? e.valor), 0);
  const ult = lastInteraction({ clientId });
  return {
    oportunidadesAbertas: active('opportunities').filter(o => o.clientId === clientId && OPEN_STAGES.includes(o.etapa)).length,
    orcamentos: quotes.length,
    aprovados: aprovados.length,
    valorAprovado: round2(aprovados.reduce((s, q) => s + docTotals(q.lines || [], q.descontoValor || 0).total, 0)),
    recebido: round2(faturado),
    ultimoContato: ult?.data,
    proximaTarefa: openTasks({ clientId })[0]
  };
}

// ------------------------------------------------------------------ funil pelos status do orçamento
import { quoteAndamento, QUOTE_ANDAMENTO_LABEL, QUOTE_ANDAMENTO_COLOR } from './rules';
import type { QuoteAndamento } from './types';

/** Colunas do funil: os mesmos status do orçamento, mais os leads ainda sem orçamento. */
export type FunnelStatus = 'sem_orcamento' | QuoteAndamento;
export const FUNNEL_STATUSES: FunnelStatus[] = ['sem_orcamento', 'aguardando_aprovacao', 'aprovado', 'em_andamento', 'aguardando_pagamento', 'concluido', 'reprovado'];
export const FUNNEL_LABEL: Record<FunnelStatus, string> = { sem_orcamento: 'Visita técnica (prospecção)', ...QUOTE_ANDAMENTO_LABEL };
export const FUNNEL_COLOR: Record<FunnelStatus, string> = { sem_orcamento: 'slate', ...QUOTE_ANDAMENTO_COLOR };
/** em aberto = ainda não aprovado nem reprovado */
export const FUNNEL_OPEN: FunnelStatus[] = ['sem_orcamento', 'aguardando_aprovacao'];
const ORDEM_APROVADO: QuoteAndamento[] = ['aprovado', 'em_andamento', 'aguardando_pagamento', 'concluido'];

const andamentoDe = (q: Quote) => quoteAndamento(q, q.saleId ? active('sales').find(s => s.id === q.saleId)?.status : undefined);

/**
 * Orçamento que define a coluna da oportunidade: o aprovado mais adiantado; senão o
 * mais recente aguardando aprovação; senão o reprovado mais recente. Cancelados não contam.
 */
export function oppMainQuote(o: Pick<Opportunity, 'id'>): Quote | undefined {
  const qs = opportunityQuotes(o.id).map(q => ({ q, a: andamentoDe(q) })).filter(x => x.a);
  const aprovados = qs.filter(x => ORDEM_APROVADO.includes(x.a!)).sort((a, b) => ORDEM_APROVADO.indexOf(b.a!) - ORDEM_APROVADO.indexOf(a.a!));
  return (aprovados[0] || qs.find(x => x.a === 'aguardando_aprovacao') || qs.find(x => x.a === 'reprovado'))?.q;
}

/** Coluna do funil (status do orçamento principal; sem orçamento: prospecção, ou Reprovado se perdida). */
export function oppStatus(o: Opportunity): FunnelStatus {
  const q = oppMainQuote(o);
  if (q) return andamentoDe(q)!;
  return o.etapa === 'perdido' ? 'reprovado' : 'sem_orcamento';
}

export interface FunnelStatusColumn { status: FunnelStatus; items: Opportunity[]; total: number }

/** Data do cartão no funil: emissão do orçamento principal; sem orçamento, a data de cadastro da oportunidade. */
export function oppDate(o: Opportunity): string {
  return (oppMainQuote(o)?.dataEmissao || o.createdAt || o.updatedAt || '').slice(0, 10);
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
/** 'AAAA-MM' -> 'dezembro/2026' */
export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return MESES[(m || 1) - 1] ? `${MESES[m - 1]}/${y}` : ym;
}

/** Ordem dos cartões: padrão (previsão de fechamento), mais recentes ou mais antigos primeiro. */
export type FunnelOrder = 'padrao' | 'recentes' | 'antigos';

export function funnelByStatus(list: Opportunity[] = active('opportunities'), ordem: FunnelOrder = 'padrao'): FunnelStatusColumn[] {
  const por = new Map(list.map(o => [o.id, oppStatus(o)]));
  return FUNNEL_STATUSES.map(status => {
    const items = list.filter(o => por.get(o.id) === status)
      .sort((a, b) => ordem === 'recentes' ? oppDate(b).localeCompare(oppDate(a)) || (b.updatedAt || '').localeCompare(a.updatedAt || '')
        : ordem === 'antigos' ? (oppDate(a) || '9999').localeCompare(oppDate(b) || '9999') || (a.updatedAt || '').localeCompare(b.updatedAt || '')
        : (a.previsaoFechamento || '9999').localeCompare(b.previsaoFechamento || '9999') || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return { status, items, total: round2(items.reduce((s, o) => s + (o.valorPrevisto || 0), 0)) };
  });
}
