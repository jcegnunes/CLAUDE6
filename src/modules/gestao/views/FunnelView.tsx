/** Funil comercial (CRM): oportunidades em colunas por etapa, arrastar para mudar de etapa. */
import React, { useState } from 'react';
import { CalendarClock, FilePlus2, Plus, Trash2 } from 'lucide-react';
import { active, clientName } from '../repository';
import {
  deleteOpportunity, funnel, funnelSummary, importOpenQuotes, LOSS_REASONS, lossReasons, moveOpportunity, newOpportunityDraft, oppName, oppProb,
  openTasks, opportunityQuotes, ORIGIN_LABEL, quoteFromOpportunity, quotesOutsideFunnel, saveOpportunity, STAGE_PROB,
  FUNNEL_COLOR, FUNNEL_LABEL, FUNNEL_OPEN, FUNNEL_STATUSES, funnelByStatus, monthLabel, oppDate, oppMainQuote, oppStatus, type FunnelOrder, type FunnelStatus
} from '../crm';
import { bloqueado, mudarStatus } from './quoteStatusActions';
import { openNewQuote, openQuote } from '../nav';
import { dateBr, docTotals, money, QUOTE_STATUS_LABEL, todayIso } from '../rules';
import { categoryNames } from '../serviceCategories';
import type { LeadOrigin, Opportunity, OpportunityStage } from '../types';
import { ActivityPanel, TaskDue } from './crmShared';
import { ClientSelect } from './pickers';
import {
  askLossReason, Badge, btnPrimary, btnSecondary, cardCls, confirmAsk, Field, inputCls, matches, Modal, MoneyInput, notify, notifyError,
  PageHeader, SearchBox, StatCard, useGestaoData
} from './ui';

const HEAD_COLOR: Record<FunnelStatus, string> = {
  sem_orcamento: 'border-t-slate-400', aguardando_aprovacao: 'border-t-amber-500', aprovado: 'border-t-blue-500', em_andamento: 'border-t-violet-500',
  aguardando_pagamento: 'border-t-orange-500', concluido: 'border-t-emerald-500', reprovado: 'border-t-red-500'
};

/**
 * Arrastar para uma coluna muda o status do orçamento principal da oportunidade
 * (as mesmas regras da tela de orçamentos). Sem orçamento: só pode ir para Reprovado (perdida).
 */
async function mover(o: Opportunity, destino: FunnelStatus): Promise<void> {
  const atual = oppStatus(o);
  if (atual === destino) return;
  const q = oppMainQuote(o);
  try {
    if (!q) {
      if (destino === 'reprovado') {
        const r = await askLossReason(`Oportunidade "${o.titulo}" perdida`, LOSS_REASONS);
        if (!r) return;
        moveOpportunity(o, 'perdido', { motivo: r.motivo, obs: r.obs });
        notify(`${o.titulo}: perdida.`);
      } else if (destino === 'sem_orcamento') {
        moveOpportunity(o, 'visita', { motivo: '', obs: '' });
        notify(`${o.titulo}: Visita técnica.`);
      } else notifyError(new Error('Esta oportunidade ainda não tem orçamento. Abra o cartão e use "Criar orçamento".'));
      return;
    }
    if (destino === 'sem_orcamento') { notifyError(new Error(`Ela já tem o orçamento ${q.numero}. Para voltar à Visita técnica, exclua ou cancele o orçamento.`)); return; }
    await mudarStatus(q, destino);
  } catch (e) { notifyError(e); }
}

const Card: React.FC<{ o: Opportunity; onOpen: () => void }> = ({ o, onOpen }) => {
  const prox = openTasks({ opportunityId: o.id })[0];
  const st = oppStatus(o);
  const q = oppMainQuote(o);
  const aberta = FUNNEL_OPEN.includes(st);
  const atrasada = o.previsaoFechamento && o.previsaoFechamento < todayIso() && aberta;
  return (
    <div draggable onDragStart={e => { e.dataTransfer.setData('text/plain', o.id); e.dataTransfer.effectAllowed = 'move'; }}
      onClick={onOpen} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') onOpen(); }}
      className="p-2 rounded-xl border border-slate-200 bg-white shadow-sm hover:border-blue-300 cursor-pointer space-y-1">
      <p className="text-[10px] text-slate-500 truncate">{q ? <b className="text-slate-700">{q.numero} · </b> : null}{oppName(o)}</p>
      {oppDate(o) && <p className="text-[10px] text-slate-400">{q ? 'Emitido' : 'Cadastrado'} em {dateBr(oppDate(o))}</p>}
      <p className="text-xs font-semibold text-slate-900 leading-snug">{o.titulo}</p>
      <div className="flex items-center justify-between gap-1">
        <span className="text-xs font-bold text-slate-800">{money(o.valorPrevisto || 0)}</span>
        {aberta && <span className="text-[10px] text-slate-500">{oppProb(o)}%</span>}
      </div>
      {st === 'reprovado' && (q?.motivoPerda || o.motivoPerda) && <p className="text-[10px] text-red-700">{q?.motivoPerda || o.motivoPerda}</p>}
      <div className="flex flex-wrap items-center gap-1">
        {o.previsaoFechamento && aberta && <Badge color={atrasada ? 'red' : 'slate'}>Fecha {dateBr(o.previsaoFechamento)}</Badge>}
        {prox ? <TaskDue t={prox} /> : aberta && <Badge color="amber">Sem próximo passo</Badge>}
      </div>
    </div>
  );
};

export const FunnelView: React.FC = () => {
  useGestaoData();
  const [busca, setBusca] = useState('');
  const [resp, setResp] = useState('');
  const [editing, setEditing] = useState<Partial<Opportunity> | null>(null);
  const [over, setOver] = useState<FunnelStatus | null>(null);
  // ordenar por data e ver um mês (fica guardado neste aparelho)
  const [ordem, setOrdemSt] = useState<FunnelOrder>(() => (localStorage.getItem('gestao.funil.ordem') as FunnelOrder) || 'padrao');
  const setOrdem = (v: FunnelOrder) => { setOrdemSt(v); try { localStorage.setItem('gestao.funil.ordem', v); } catch { /* sem armazenamento */ } };
  const [mes, setMes] = useState('');
  const todas = active('opportunities');
  const meses = [...new Set(todas.map(o => oppDate(o).slice(0, 7)).filter(m => /^\d{4}-\d{2}$/.test(m)))].sort().reverse();
  const responsaveis = [...new Set(todas.map(o => o.responsavel).filter(Boolean) as string[])].sort();
  // fechadas há mais de 60 dias saem do quadro (continuam no histórico do cliente)
  const corte = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  // concluídos e reprovados saem do quadro 60 dias depois (continuam no histórico do cliente)
  // com um mês escolhido, mostra tudo daquele mês (inclusive concluídos/reprovados antigos)
  const lista = todas.filter(o => { if (mes) return oppDate(o).startsWith(mes); const st = oppStatus(o); return (st !== 'concluido' && st !== 'reprovado') || (o.updatedAt || o.fechadaEm || '') >= corte; })
    .filter(o => (!resp || o.responsavel === resp) && matches(busca, o.titulo, o.numero, oppName(o), o.categoria));
  const cols = funnelByStatus(lista, ordem);
  // totais dos cartões do topo: as mesmas colunas do quadro (respeitam a busca e o responsável)
  const tot = (sts: FunnelStatus[]) => cols.filter(c => sts.includes(c.status)).reduce((a, c) => ({ valor: a.valor + c.total, qtd: a.qtd + c.items.length }), { valor: 0, qtd: 0 });
  const fora = quotesOutsideFunnel();
  const perdas = lossReasons();

  return (
    <div>
      <PageHeader title="Funil comercial" subtitle="As mesmas etapas do status do orçamento. Arraste o cartão para mudar o status do orçamento."
        actions={<>
          <button type="button" className={btnSecondary} onClick={() => setEditing(newOpportunityDraft())} title="Registra a visita técnica / oportunidade antes do orçamento"><CalendarClock className="w-4 h-4" /> Visita técnica</button>
          <button type="button" className={btnPrimary} onClick={openNewQuote} title="Abre um orçamento novo; ao salvar, ele entra no funil"><FilePlus2 className="w-4 h-4" /> Novo orçamento</button>
        </>} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        <StatCard label="Em negociação" value={money(tot(['sem_orcamento', 'aguardando_aprovacao']).valor)}
          hint={`${tot(['aguardando_aprovacao']).qtd} aguardando aprovação · ${tot(['sem_orcamento']).qtd} em visita técnica`} tone="blue" />
        <StatCard label="Aprovado" value={money(tot(['aprovado', 'em_andamento']).valor)}
          hint={`${tot(['aprovado']).qtd} a iniciar · ${tot(['em_andamento']).qtd} em andamento`} tone="slate" />
        <StatCard label="Aguardando pagamento" value={money(tot(['aguardando_pagamento']).valor)} hint={`${tot(['aguardando_pagamento']).qtd} serviço(s) entregue(s)`} tone="amber" />
        <StatCard label="Pago" value={money(tot(['concluido']).valor)} hint={`${tot(['concluido']).qtd} concluído(s) ${mes ? `em ${monthLabel(mes)}` : 'nos últimos 60 dias'}`} tone="green" />
      </div>

      {fora.length > 0 && (
        <div className="mb-3 p-2 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 flex flex-wrap items-center gap-2">
          <span className="flex-1">{fora.length} orçamento(s) em aberto ainda não estão no funil (feitos antes do CRM).</span>
          <button type="button" className={btnSecondary} onClick={() => notify(`${importOpenQuotes()} orçamento(s) levados para o funil.`)}>Trazer para o funil</button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-3">
        <div className="flex-1 min-w-[200px]"><SearchBox value={busca} onChange={setBusca} placeholder="Buscar por cliente, título, número…" /></div>
        {responsaveis.length > 1 && (
          <select className={`${inputCls} !w-auto`} value={resp} onChange={e => setResp(e.target.value)} aria-label="Responsável">
            <option value="">Todos os responsáveis</option>
            {responsaveis.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        )}
        <select className={`${inputCls} !w-auto`} value={ordem} onChange={e => setOrdem(e.target.value as FunnelOrder)} aria-label="Ordenar">
          <option value="padrao">Ordem: previsão de fechamento</option>
          <option value="recentes">Data: mais recentes primeiro</option>
          <option value="antigos">Data: mais antigos primeiro</option>
        </select>
        <select className={`${inputCls} !w-auto`} value={mes} onChange={e => setMes(e.target.value)} aria-label="Mês">
          <option value="">Todos os meses</option>
          {meses.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
      </div>
      {mes && <p className="text-[11px] text-slate-500 -mt-2 mb-2">Mostrando as oportunidades de {monthLabel(mes)} (data de emissão do orçamento, ou de cadastro quando ainda não tem orçamento), inclusive as concluídas e reprovadas.</p>}

      <div className="flex gap-2 overflow-x-auto pb-2">
        {cols.map(c => (
          <div key={c.status}
            onDragOver={e => { e.preventDefault(); setOver(c.status); }} onDragLeave={() => setOver(o => (o === c.status ? null : o))}
            onDrop={e => { e.preventDefault(); setOver(null); const o = todas.find(x => x.id === e.dataTransfer.getData('text/plain')); if (o) void mover(o, c.status); }}
            className={`min-w-[200px] w-[200px] shrink-0 rounded-2xl border border-slate-200 border-t-4 ${HEAD_COLOR[c.status]} ${over === c.status ? 'bg-blue-50' : 'bg-slate-50'} p-2`}>
            <div className="mb-2">
              <p className="text-xs font-bold text-slate-800">{FUNNEL_LABEL[c.status]} <span className="text-slate-400 font-normal">({c.items.length})</span></p>
              <p className="text-[10px] text-slate-500">{money(c.total)}</p>
            </div>
            <div className="space-y-2 min-h-[60px]">
              {c.items.map(o => <Card key={o.id} o={o} onOpen={() => setEditing(o)} />)}
            </div>
          </div>
        ))}
      </div>
      <p className="text-[10px] text-slate-400 mt-1">Concluídos e reprovados somem do quadro 60 dias depois (ficam no histórico do cliente). Aprovar pelo funil pede confirmação e cria a obra, como na tela de orçamentos.</p>

      {perdas.length > 0 && (
        <div className={`${cardCls} p-3 mt-4 max-w-xl`}>
          <h3 className="font-bold text-sm mb-2">Por que perdemos (12 meses)</h3>
          {perdas.map(p => {
            const max = perdas[0].qtd;
            return (
              <div key={p.motivo} className="flex items-center gap-2 text-xs mb-1">
                <span className="w-48 truncate">{p.motivo}</span>
                <div className="flex-1 h-2 bg-slate-100 rounded"><div className="h-2 bg-red-400 rounded" style={{ width: `${(p.qtd / max) * 100}%` }} /></div>
                <span className="w-24 text-right text-slate-600">{p.qtd} · {money(p.valor)}</span>
              </div>
            );
          })}
        </div>
      )}

      {editing && <OpportunityEditor initial={editing} onClose={() => setEditing(null)} />}
    </div>
  );
};

export const OpportunityEditor: React.FC<{ initial: Partial<Opportunity>; onClose: () => void }> = ({ initial, onClose }) => {
  useGestaoData();
  const [o, setO] = useState<Partial<Opportunity>>(initial);
  const set = (p: Partial<Opportunity>) => setO(prev => ({ ...prev, ...p }));
  // a oportunidade pode ter mudado por fora (orçamento aprovado/reprovado): mostra a etapa gravada
  const gravada = o.id ? active('opportunities').find(x => x.id === o.id) : undefined;
  const etapa = gravada && gravada.etapa !== initial.etapa && o.etapa === initial.etapa ? gravada.etapa : o.etapa || 'contato';
  const quotes = o.id ? opportunityQuotes(o.id) : [];
  const principal = gravada ? oppMainQuote(gravada) : undefined;
  const statusAtual = gravada ? oppStatus(gravada) : 'sem_orcamento';

  const salvar = async (fechar = true): Promise<Opportunity | null> => {
    try {
      let dados: Partial<Opportunity> = { ...gravada, ...o, etapa };
      if (etapa === 'perdido' && !dados.motivoPerda) {
        const r = await askLossReason(`Oportunidade "${o.titulo || ''}" perdida`, LOSS_REASONS);
        if (!r) return null;
        dados = { ...dados, motivoPerda: r.motivo, motivoPerdaObs: r.obs };
      }
      const saved = saveOpportunity(dados);
      setO(saved);
      if (fechar) { notify(`Oportunidade ${saved.numero} salva.`); onClose(); }
      return saved;
    } catch (e) { notifyError(e); return null; }
  };

  const criarOrcamento = async () => {
    const saved = await salvar(false);
    if (!saved) return;
    try {
      const q = quoteFromOpportunity(saved);
      notify(`Orçamento ${q.numero} criado.`);
      onClose();
      openQuote(q.id);
    } catch (e) { notifyError(e); }
  };

  return (
    <Modal size="xl" title={o.numero ? `Oportunidade ${o.numero}` : 'Visita técnica'} onClose={onClose}
      footer={<>
        {o.id && <button type="button" className={`${btnSecondary} mr-auto text-red-700`} onClick={async () => {
          if (await confirmAsk(`Excluir a oportunidade "${o.titulo}"?`, { detail: 'Os orçamentos continuam; só saem do funil. Tarefas em aberto dela são excluídas.', danger: true, okLabel: 'Excluir' })) { deleteOpportunity(o as Opportunity); onClose(); }
        }}><Trash2 className="w-4 h-4" /> Excluir</button>}
        <button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button>
        <button type="button" className={btnPrimary} onClick={() => { void salvar(); }}>Salvar</button>
      </>}>
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="lg:col-span-3 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Título" className="md:col-span-2"><input autoFocus className={inputCls} value={o.titulo || ''} onChange={e => set({ titulo: e.target.value })} placeholder="Ex.: Manutenção preventiva da subestação — Bloco B" /></Field>
            <Field label="Cliente" hint={!o.clientId ? 'Ainda não é cliente? Preencha o lead ao lado e cadastre quando for fazer o orçamento.' : undefined}>
              <ClientSelect value={o.clientId || ''} onChange={id => set({ clientId: id || undefined, ...(id ? { prospect: undefined } : {}) })} />
            </Field>
            <Field label="Lead (sem cadastro)"><input className={inputCls} value={o.prospect || ''} disabled={!!o.clientId} onChange={e => set({ prospect: e.target.value })} placeholder="Empresa / pessoa e telefone" /></Field>
            <Field label="Status" hint={principal ? `Segue o orçamento ${principal.numero}; mudar aqui muda o status dele.` : 'Em visita técnica (sem orçamento): crie o orçamento para seguir no funil.'}>
              {principal ? (
                <select className={inputCls} value={statusAtual} onChange={async e => { const novo = await mudarStatus(principal, e.target.value as FunnelStatus as never); if (novo) setO(prev => ({ ...prev })); }}>
                  {FUNNEL_STATUSES.filter(s => s !== 'sem_orcamento').map(s => <option key={s} value={s} disabled={bloqueado(s as never, principal.status)}>{FUNNEL_LABEL[s]}</option>)}
                </select>
              ) : (
                <select className={inputCls} value={etapa === 'perdido' ? 'reprovado' : 'sem_orcamento'} onChange={e => set({ etapa: e.target.value === 'reprovado' ? 'perdido' : 'visita', probabilidade: undefined })}>
                  <option value="sem_orcamento">{FUNNEL_LABEL.sem_orcamento}</option>
                  <option value="reprovado">Reprovado (perdida)</option>
                </select>
              )}
            </Field>
            <Field label="Origem">
              <select className={inputCls} value={o.origem || ''} onChange={e => set({ origem: (e.target.value || undefined) as LeadOrigin | undefined })}>
                <option value="">—</option>
                {(Object.keys(ORIGIN_LABEL) as LeadOrigin[]).map(k => <option key={k} value={k}>{ORIGIN_LABEL[k]}</option>)}
              </select>
            </Field>
            <Field label="Valor previsto"><MoneyInput value={o.valorPrevisto || 0} onChange={n => set({ valorPrevisto: n })} /></Field>
            <Field label="Chance de fechar (%)" hint={`Padrão da etapa: ${STAGE_PROB[etapa]}%`}>
              <input type="number" min={0} max={100} className={inputCls} value={o.probabilidade ?? ''} placeholder={String(STAGE_PROB[etapa])}
                onChange={e => set({ probabilidade: e.target.value === '' ? undefined : Math.max(0, Math.min(100, Number(e.target.value))) })} />
            </Field>
            <Field label="Previsão de fechamento"><input type="date" className={inputCls} value={o.previsaoFechamento || ''} onChange={e => set({ previsaoFechamento: e.target.value || undefined })} /></Field>
            <Field label="Categoria do serviço">
              <select className={inputCls} value={o.categoria || ''} onChange={e => set({ categoria: e.target.value || undefined })}>
                <option value="">—</option>
                {[...categoryNames(), ...(o.categoria && !categoryNames().includes(o.categoria) ? [o.categoria] : [])].map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Responsável"><input className={inputCls} value={o.responsavel || ''} onChange={e => set({ responsavel: e.target.value })} /></Field>
            {etapa === 'perdido' && (
              <Field label="Motivo da perda" className="md:col-span-2">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <select className={inputCls} value={o.motivoPerda || gravada?.motivoPerda || ''} onChange={e => set({ motivoPerda: e.target.value || undefined })}>
                    <option value="">Escolha…</option>
                    {LOSS_REASONS.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                  <input className={inputCls} value={o.motivoPerdaObs ?? gravada?.motivoPerdaObs ?? ''} onChange={e => set({ motivoPerdaObs: e.target.value })} placeholder="Detalhes" />
                </div>
              </Field>
            )}
            <Field label="Observações" className="md:col-span-2"><textarea rows={3} className={inputCls} value={o.observacoes || ''} onChange={e => set({ observacoes: e.target.value })} placeholder="Necessidade do cliente, equipamentos, urgência, concorrentes…" /></Field>
          </div>

          <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
            <div className="flex items-center justify-between mb-2">
              <h4 className="font-bold text-xs text-slate-800">Orçamentos</h4>
              <button type="button" className={btnSecondary} onClick={() => { void criarOrcamento(); }} title={o.clientId ? 'Cria o orçamento ligado a esta oportunidade' : 'Escolha ou cadastre o cliente primeiro'}><FilePlus2 className="w-4 h-4" /> Criar orçamento</button>
            </div>
            {quotes.length === 0 ? <p className="text-[11px] text-slate-400">Nenhum orçamento ainda.</p> : (
              <ul className="divide-y divide-slate-200">
                {quotes.map(q => (
                  <li key={q.id} className="flex items-center gap-2 py-1.5 text-xs">
                    <button type="button" className="font-semibold text-blue-700 hover:underline" onClick={() => { onClose(); openQuote(q.id); }}>{q.numero}</button>
                    <span className="flex-1 truncate">{q.titulo}</span>
                    <span>{money(docTotals(q.lines || [], q.descontoValor || 0).total)}</span>
                    <Badge color={q.status === 'aprovado' ? 'green' : q.status === 'recusado' ? 'red' : 'slate'}>{QUOTE_STATUS_LABEL[q.status]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="lg:col-span-2">
          {o.id ? <ActivityPanel opportunityId={o.id} clientId={o.clientId} compact /> : (
            <div className="p-3 rounded-xl border border-dashed border-slate-300 text-[11px] text-slate-500 flex items-start gap-2">
              <CalendarClock className="w-4 h-4 shrink-0" />Salve a oportunidade para agendar tarefas e registrar os contatos.
            </div>
          )}
          {gravada && <p className="mt-3 text-[10px] text-slate-400">Status no funil: <Badge color={FUNNEL_COLOR[statusAtual]}>{FUNNEL_LABEL[statusAtual]}</Badge>{gravada.clientId ? ` · ${clientName(gravada.clientId)}` : ''}</p>}
        </div>
      </div>
    </Modal>
  );
};
