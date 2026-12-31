/** Orçamentos / propostas comerciais. */
import React, { useEffect, useMemo, useState } from 'react';
import { FUNNEL_LABEL, LOSS_REASONS, oppStatus } from '../crm';
import { NEW_QUOTE, takeOpenQuote } from '../nav';
import { CheckCircle2, Copy, FileDown, Link2, FileSpreadsheet, FileText, Pencil, Plus, Send, Trash2, XCircle, Paperclip, UserPlus, ReceiptText, BookmarkPlus } from 'lucide-react';
import { NfseEmitDialog } from './NfseView';
import { draftForQuote, nfseOfQuote, type EmissionDraft } from '../nfse/service';
import { PurchaseOrderSection } from './PurchaseOrderSection';
import { ClientApprovalBox, openQuotePdfWithLink, QuoteLinkDialog } from './QuoteLinkDialog';
import { SendQuoteDialog } from './SendQuoteDialog';
import { cancelQuoteLink, quoteChangedForClient } from '../quoteLink';
import { active, approveQuote, clientName, quoteNfseCodes, quoteObjetivoSugerido, serviceFromQuote, duplicateQuote, newQuoteDraft, quoteSale, removeRecord, saveQuote, setQuoteAndamento, setQuoteStatus, sheetForQuote } from '../repository';
import { andamentoOf, bloqueado, mudarStatus } from './quoteStatusActions';
import { SheetEditor } from './PricingSheetView';
import { ServiceEditor } from './PricingView';
import { NfseCodigos } from './NfseCodigos';
import { PaymentFields } from './PaymentFields';
import { getSettings, host } from '../repository';
import { paymentFromClient } from '../clientPayment';
import { EXEC_STATUS_COLOR, EXEC_STATUS_LABEL, ObraPanel } from './ObraPanel';
import { dateBr, docTotals, money, quoteAndamento, QUOTE_ANDAMENTO_COLOR, QUOTE_ANDAMENTO_LABEL, quoteExpiry, quoteSituation, QUOTE_STATUS_LABEL } from '../rules';
import { openPdf, quotePdf } from '../pdf';
import type { PricingSheet, ProposalModel, Quote, QuoteAndamento, ServiceItem } from '../types';
import { LinesEditor, LinesTotals, lineVazia } from './LinesEditor';
import { ClientSelect, PlatformClientForm, ServiceCategorySelect } from './pickers';
import {
  askLossReason, Badge, btnIcon, btnPrimary, btnSecondary, btnSuccess, confirmAsk, EmptyState, Field, inputCls, inputSm, matches, Modal, notify, notifyError,
  NumberInput, PageHeader, SearchBox, Table, tdCls, thCls, useGestaoData
} from './ui';

const ANDAMENTOS = Object.keys(QUOTE_ANDAMENTO_LABEL) as QuoteAndamento[];

/** Texto curto: oportunidade do funil e motivo da perda. */
function funilHint(q: Partial<Quote>): string | undefined {
  const o = q.opportunityId ? active('opportunities').find(x => x.id === q.opportunityId) : undefined;
  const perda = q.status === 'recusado' && q.motivoPerda ? `Motivo: ${q.motivoPerda}${q.motivoPerdaObs ? ` — ${q.motivoPerdaObs}` : ''}` : '';
  return [o && `Funil: ${o.numero} · ${FUNNEL_LABEL[oppStatus(o)]}`, perda].filter(Boolean).join(' · ') || undefined;
}
/** Campo de status do orçamento (Aguardando aprovação → Concluído, ou Reprovado). */
const StatusSelect: React.FC<{ x: Quote; className?: string; onChanged?: (q: Quote) => void }> = ({ x, className, onChanged }) => {
  const a = andamentoOf(x);
  if (!a) return null;
  return (
    <select className={className} value={a} aria-label="Status do orçamento" onChange={async e => { const r = await mudarStatus(x, e.target.value as QuoteAndamento); if (r) onChanged?.(r); }}>
      {ANDAMENTOS.map(s => <option key={s} value={s} disabled={bloqueado(s, x.status)}>{QUOTE_ANDAMENTO_LABEL[s]}</option>)}
    </select>
  );
};

const STATUS_TXT: Record<string, string> = { amber: 'text-amber-700', blue: 'text-blue-700', violet: 'text-violet-700', orange: 'text-orange-700', green: 'text-emerald-700', red: 'text-red-700' };
const SIT_COLOR: Record<string, string> = { rascunho: 'slate', enviado: 'blue', aprovado: 'green', recusado: 'red', cancelado: 'slate', vencido: 'amber' };

export const QuotesView: React.FC = () => {
  useGestaoData();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<Partial<Quote> | null>(null);
  // enviar a proposta (WhatsApp / e-mail) direto da lista
  const [sending, setSending] = useState<Quote | null>(null);
  const [sheetEditing, setSheetEditing] = useState<PricingSheet | null>(null);
  const [nfse, setNfse] = useState<EmissionDraft | null>(null);
  const emitir = async (x: Quote) => { const d = await quoteNfseDraft(x); if (d) setNfse(d); };
  /** Orçamento gerado pela planilha de precificação: editar abre a planilha. */
  const edit = (x: Quote) => { const sh = sheetForQuote(x.id); if (sh) setSheetEditing(sh); else setEditing(x); };
  // aberto a partir do funil, do cliente ou das tarefas
  useEffect(() => {
    const abrir = () => {
      const id = takeOpenQuote();
      if (id === NEW_QUOTE) { setEditing(newQuoteDraft()); return; }
      const x = id ? active('quotes').find(y => y.id === id) : undefined;
      if (x) edit(x);
    };
    abrir();
    window.addEventListener('gestao-open-quote', abrir);
    return () => window.removeEventListener('gestao-open-quote', abrir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const quotes = active('quotes').slice().sort((a, b) => b.numero.localeCompare(a.numero));
  const list = quotes.filter(x => matches(q, x.numero, x.titulo, clientName(x.clientId), x.pedido?.numero, x.pedido?.referencias) && (!status || andamentoOf(x) === status || quoteSituation(x) === status));

  const totals = useMemo(() => {
    const open = quotes.filter(x => ['rascunho', 'enviado'].includes(quoteSituation(x)));
    const approved = quotes.filter(x => x.status === 'aprovado');
    const decided = quotes.filter(x => ['aprovado', 'recusado'].includes(x.status));
    return {
      open: open.reduce((s, x) => s + docTotals(x.lines, x.descontoValor).total, 0), openCount: open.length,
      approved: approved.reduce((s, x) => s + docTotals(x.lines, x.descontoValor).total, 0),
      conv: decided.length ? Math.round((approved.length / decided.length) * 100) : 0
    };
  }, [quotes]);

  const approve = async (x: Quote) => {
    if (!(await confirmAsk(`Aprovar o orçamento ${x.numero}?`, { detail: 'O orçamento passa a controlar a execução, as parcelas a receber e o resultado real (diárias e despesas vinculadas).', okLabel: 'Aprovar' }))) return;
    try { const r = approveQuote(x); notify('Orçamento aprovado. Gere as parcelas a receber abaixo.'); setEditing(r.quote); } catch (e) { notifyError(e); }
  };

  return (
    <div>
      {sending && <SendQuoteDialog quote={sending} onClose={() => setSending(null)} onChange={setSending} />}
      <PageHeader title="Orçamentos" subtitle="Propostas comerciais com itens do catálogo, margem e PDF para o cliente."
        actions={<button type="button" className={btnPrimary} onClick={() => setEditing(newQuoteDraft())}><Plus className="w-4 h-4" /> Novo orçamento</button>} />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4 text-xs">
        <div className="bg-white rounded-2xl border border-slate-200 p-3"><span className="text-slate-500">Em aberto ({totals.openCount})</span><div className="text-lg font-extrabold text-blue-700">{money(totals.open)}</div></div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3"><span className="text-slate-500">Aprovados (total)</span><div className="text-lg font-extrabold text-emerald-700">{money(totals.approved)}</div></div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3"><span className="text-slate-500">Taxa de aprovação</span><div className="text-lg font-extrabold text-slate-900">{totals.conv}%</div></div>
      </div>

      <div className="flex flex-wrap gap-2 mb-3">
        <SearchBox value={q} onChange={setQ} placeholder="Buscar nº, título, cliente ou pedido..." />
        <select className={`${inputSm} w-44`} value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">Todos os status</option>
          {ANDAMENTOS.map(s => <option key={s} value={s}>{QUOTE_ANDAMENTO_LABEL[s]}</option>)}
          <option value="vencido">Vencido</option><option value="cancelado">Cancelado</option>
        </select>
      </div>

      {quotes.length === 0 ? (
        <EmptyState icon={FileText} title="Nenhum orçamento ainda" text="Cadastre seus serviços em Parâmetros da Gestão → Catálogo de serviços para montar orçamentos com custo e margem calculados."
          action={<button type="button" className={btnPrimary} onClick={() => setEditing(newQuoteDraft())}><Plus className="w-4 h-4" /> Novo orçamento</button>} />
      ) : (
        <Table head={<>
          <th className={thCls}>Número</th><th className={thCls}>Cliente / título</th><th className={thCls}>Emissão</th><th className={thCls}>Validade</th>
          <th className={`${thCls} text-right`}>Total</th><th className={thCls}>Status</th><th className={`${thCls} text-right`}>Ações</th>
        </>}>
          {list.map(x => {
            const sit = quoteSituation(x);
            const t = docTotals(x.lines, x.descontoValor);
            return (
              <tr key={x.id} className="hover:bg-slate-50">
                <td className={`${tdCls} font-bold`}>{x.numero}{x.pedido?.numero && <div className="text-[10px] font-semibold text-violet-700 flex items-center gap-0.5">PC {x.pedido.numero}{x.pedido.anexos.length > 0 && <Paperclip className="w-3 h-3" />}</div>}</td>
                <td className={tdCls}><div className="font-semibold text-slate-900">{clientName(x.clientId)}</div><div className="text-slate-500">{x.titulo}</div>{x.categoria && <div className="text-[11px] text-sky-700 font-semibold">{x.categoria}</div>}</td>
                <td className={tdCls}>{dateBr(x.dataEmissao)}</td>
                <td className={tdCls}>{dateBr(quoteExpiry(x))}</td>
                <td className={`${tdCls} text-right`}><div className="font-bold">{money(t.total)}</div>
                  <div className="text-[10px] text-slate-500">{t.servicos > 0 && `serv. ${money(t.servicos)}`}{t.servicos > 0 && t.materiais > 0 && ' · '}{t.materiais > 0 && `mat. ${money(t.materiais)}`}</div></td>
                <td className={tdCls}>{(() => {
                  const a = andamentoOf(x);
                  if (!a) return <Badge color={SIT_COLOR[sit] || 'slate'}>{sit === 'vencido' ? 'Vencido' : QUOTE_STATUS_LABEL[sit as Quote['status']] || EXEC_STATUS_LABEL.cancelada}</Badge>;
                  return <>
                    <StatusSelect x={x} className={`${inputSm} w-48 font-semibold ${STATUS_TXT[QUOTE_ANDAMENTO_COLOR[a]] || ''}`} />
                    {a === 'aguardando_aprovacao' && <div className="mt-1"><Badge color={SIT_COLOR[sit]}>{sit === 'vencido' ? 'Vencido' : QUOTE_STATUS_LABEL[sit as Quote['status']]}</Badge></div>}
                  
                    {x.aprovacaoCliente?.decisao === 'aprovado' ? <div className="mt-1"><Badge color="green">Assinado pelo cliente</Badge></div>
                      : x.linkAprovacao?.status === 'pendente' ? <div className="mt-1"><Badge color="blue">Link enviado</Badge></div> : null}
                  </>;
                })()}</td>
                <td className={`${tdCls} text-right whitespace-nowrap`}>
                  <button type="button" className={btnIcon} title={`PDF da proposta (${x.modeloProposta === 'completa' ? 'completa' : 'simplificada'})`} onClick={() => { openQuotePdfWithLink(x).catch(e => notifyError(e, 'PDF')); }}><FileDown className="w-4 h-4" /></button>
                  <button type="button" className={btnIcon} title={sheetForQuote(x.id) ? 'Editar na planilha de precificação' : 'Editar'} onClick={() => edit(x)}>{sheetForQuote(x.id) ? <FileSpreadsheet className="w-4 h-4 text-emerald-700" /> : <Pencil className="w-4 h-4" />}</button>
                  {podeEmitir(x) && <button type="button" className={btnIcon} title={nfseLabel(x) || 'Emitir NFS-e deste orçamento'} onClick={() => emitir(x)}><ReceiptText className={`w-4 h-4 ${nfseLabel(x) ? 'text-emerald-600' : ''}`} /></button>}
                  <button type="button" className={btnIcon} title="Duplicar" onClick={() => { duplicateQuote(x); notify('Orçamento duplicado.'); }}><Copy className="w-4 h-4" /></button>
                  {x.status !== 'cancelado' && x.status !== 'recusado' && !x.aprovacaoCliente && <button type="button" className={btnIcon} title="Enviar ao cliente (WhatsApp ou e-mail)" onClick={() => setSending(x)}><Send className="w-4 h-4 text-emerald-700" /></button>}
                  {['rascunho', 'enviado'].includes(x.status) && <>
                    <button type="button" className={`${btnIcon} text-emerald-600`} title="Aprovar" onClick={() => approve(x)}><CheckCircle2 className="w-4 h-4" /></button>
                    <button type="button" className={`${btnIcon} text-red-600`} title="Reprovado pelo cliente" onClick={() => { void mudarStatus(x, 'reprovado'); }}><XCircle className="w-4 h-4" /></button>
                  </>}
                  {!x.saleId && <button type="button" className={btnIcon} title="Excluir" onClick={async () => { if (await confirmAsk(`Excluir o orçamento ${x.numero}?`, { danger: true, okLabel: 'Excluir' })) { removeRecord('quotes', x.id); notify('Orçamento excluído.'); } }}><Trash2 className="w-4 h-4" /></button>}
                </td>
              </tr>
            );
          })}
          {list.length === 0 && <tr><td colSpan={7} className={`${tdCls} text-center text-slate-400 py-6`}>Nenhum orçamento encontrado.</td></tr>}
        </Table>
      )}

      {editing && <QuoteEditor initial={editing} onClose={() => setEditing(null)} onApprove={x => { setEditing(null); approve(x); }} onOpenSheet={sh => { setEditing(null); setSheetEditing(sh); }} onEmitNfse={emitir} />}
      {nfse && <NfseEmitDialog initial={nfse} onClose={() => setNfse(null)} />}
      {sheetEditing && <SheetEditor initial={sheetEditing} onClose={() => setSheetEditing(null)} onOpenQuote={qq => { setSheetEditing(null); setEditing(qq); }} />}
    </div>
  );
};

/** Orçamento recusado ou cancelado não gera nota. */
const podeEmitir = (x: Quote) => x.status !== 'recusado' && x.status !== 'cancelado';
const nfseLabel = (x: Quote) => { const ns = nfseOfQuote(x.id); return ns.length ? 'NFS-e já emitida: ' + ns.map(n => (n.numero || 'pendente') + (n.ambiente === 2 ? ' (homologação)' : '')).join(', ') : ''; };

/** Rascunho da NFS-e do orçamento; se já houver nota dele, pergunta antes. */
async function quoteNfseDraft(x: Quote): Promise<EmissionDraft | null> {
  const ja = nfseOfQuote(x.id).filter(n => n.status !== 'cancelada');
  if (ja.length && !(await confirmAsk('Este orçamento já tem NFS-e. Emitir outra?', { detail: nfseLabel(x) + '. Use só para outra parcela ou etapa do serviço.', okLabel: 'Emitir outra' }))) return null;
  if (x.status !== 'aprovado' && !(await confirmAsk('Orçamento ainda não aprovado. Emitir a NFS-e mesmo assim?', { detail: 'Aprovar antes liga a nota à obra e às parcelas a receber.', okLabel: 'Continuar' }))) return null;
  return draftForQuote(x);
}

const QuoteEditor: React.FC<{ initial: Partial<Quote>; onClose: () => void; onApprove: (q: Quote) => void; onOpenSheet: (s: PricingSheet) => void; onEmitNfse: (q: Quote) => void }> = ({ initial, onClose, onApprove, onOpenSheet, onEmitNfse }) => {
  // orçamento novo já com cliente (ex.: aberto do Cliente 360): traz as condições de pagamento do cadastro
  const [q, setQ] = useState<Partial<Quote>>(() => (!initial.id && initial.clientId
    ? { ...initial, ...paymentFromClient(initial, host.findClient(initial.clientId), undefined, getSettings().quoteCondicoes) } : initial));
  const set = (p: Partial<Quote>) => setQ(prev => ({ ...prev, ...p }));
  const obra = q.id ? quoteSale(q) : undefined;
  const sheet = sheetForQuote(q.id);
  const nfseCodes = quoteNfseCodes({ lines: q.lines || [], nfse: q.nfse, categoria: q.categoria }) || { cTribNac: '' };
  // cadastro de cliente pelo botão do topo: o cliente novo já fica selecionado no orçamento
  const [newClient, setNewClient] = useState(false);
  // salvar o orçamento como serviço do catálogo (abre o cadastro preenchido para conferir)
  const [toCatalog, setToCatalog] = useState<Partial<ServiceItem> | null>(null);
  // link de aprovação (o cliente assina e aprova pelo link)
  const [linkFor, setLinkFor] = useState<Quote | null>(null);
  const [sendFor, setSendFor] = useState<Quote | null>(null);
  const saveToCatalog = () => {
    const lines = (q.lines || []).filter(l => !lineVazia(l));
    if (!lines.length) { notify('Inclua ao menos um item para salvar no catálogo.', 'error'); return; }
    setToCatalog(serviceFromQuote({ titulo: q.titulo || '', lines, descontoValor: q.descontoValor || 0, nfse: q.nfse }));
  };

  const save = (): Quote | null => {
    if (!q.clientId) { notify('Selecione o cliente.', 'error'); return null; }
    // linhas deixadas em branco não entram no orçamento
    const lines = (q.lines || []).filter(l => !lineVazia(l));
    if (!lines.length) { notify('Inclua ao menos um item.', 'error'); return null; }
    try {
      const antes = q.id ? active('quotes').find(x => x.id === q.id) : undefined;
      const saved = saveQuote({ ...q, lines });
      setQ(saved);
      notify(`Orçamento ${saved.numero} salvo.`);
      // a proposta mudou depois de enviada: o link antigo deixa de valer (o cliente não aprova outra versão)
      if (antes?.linkAprovacao?.status === 'pendente' && quoteChangedForClient(antes, saved)) {
        cancelQuoteLink(saved)
          .then(s => { setQ(s); notify('A proposta mudou: o link de aprovação enviado foi cancelado. Envie um novo link ao cliente.', 'error'); })
          .catch(() => notify('A proposta mudou, mas sem internet o link enviado não foi cancelado. Abra Link de aprovação e gere um novo.', 'error'));
      }
      return saved;
    } catch (e) { notifyError(e); return null; }
  };

  return (
    <Modal size="xl" title={q.numero ? `Orçamento ${q.numero}` : 'Novo orçamento'} onClose={onClose}
      headerActions={<button type="button" className={btnSecondary} onClick={() => setNewClient(true)}><UserPlus className="w-4 h-4" /> Cadastrar cliente</button>}
      footer={<>
        <button type="button" className={btnSecondary} onClick={onClose}>Fechar</button>
        {q.id && <button type="button" className={btnSecondary} title="PDF da proposta, com o botão para o cliente assinar e aprovar online" onClick={() => { const s = q.status === 'aprovado' ? (q as Quote) : save(); if (s) openQuotePdfWithLink(s, setQ).catch(e => notifyError(e, 'PDF')); }}><FileDown className="w-4 h-4" /> PDF</button>}
        {q.id && podeEmitir(q as Quote) && <button type="button" className={btnSecondary} title={nfseLabel(q as Quote) || undefined} onClick={() => { const s = save(); if (s) onEmitNfse(s); }}><ReceiptText className="w-4 h-4" /> Emitir NFS-e</button>}
        <button type="button" className={btnSecondary} title="Cria um serviço no catálogo (Parâmetros da Gestão → Catálogo de serviços) com os itens, custos e o valor deste orçamento" onClick={saveToCatalog}><BookmarkPlus className="w-4 h-4" /> Salvar no catálogo</button>
        {q.status !== 'cancelado' && q.status !== 'recusado' && !q.aprovacaoCliente && <button type="button" className={btnSecondary} title="Enviar ao cliente por WhatsApp ou e-mail, com o PDF e o link para assinar" onClick={() => { const s = q.status === 'aprovado' ? (q as Quote) : save(); if (s) setSendFor(s); }}><Send className="w-4 h-4" /> Enviar</button>}
        {q.status !== 'cancelado' && <button type="button" className={btnSecondary} title="O cliente assina e aprova a proposta pelo link" onClick={() => { const s = q.status === 'aprovado' && q.id ? (q as Quote) : save(); if (s) setLinkFor(s); }}><Link2 className="w-4 h-4" /> Link de aprovação</button>}
        <button type="button" className={btnPrimary} onClick={save}>Salvar</button>
        {q.status !== 'aprovado' && q.status !== 'recusado' && <button type="button" className={btnSuccess} onClick={() => { const s = save(); if (s) onApprove(s); }}><CheckCircle2 className="w-4 h-4" /> Salvar e aprovar</button>}
      </>}>
      {toCatalog && <ServiceEditor initial={toCatalog} onClose={() => setToCatalog(null)} />}
      {linkFor && <QuoteLinkDialog quote={linkFor} onClose={() => setLinkFor(null)} onChange={setQ} />}
      {sendFor && <SendQuoteDialog quote={sendFor} onClose={() => setSendFor(null)} onChange={setQ} />}
      {q.id && <ClientApprovalBox q={q as Quote} />}
      {q.linkAprovacao?.status === 'pendente' && !q.aprovacaoCliente && <div className="mb-3 p-2 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800">Link de aprovação enviado: aguardando o cliente assinar (válido até {dateBr(q.linkAprovacao.expiraEm)}). Mudar itens, valores ou condições cancela o link.</div>}
      {newClient && <PlatformClientForm onClose={() => setNewClient(false)} onSaved={c => set({ clientId: c.id })} />}
      {sheet && (
        <div className="mb-3 p-2 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800 flex flex-wrap items-center justify-between gap-2">
          <span>Valores gerados pela planilha de precificação <b>{sheet.numero}</b>. Para mudar os valores, edite a planilha (ao salvar, o orçamento é atualizado).</span>
          <button type="button" className={btnSecondary} onClick={() => onOpenSheet(sheet)}><FileSpreadsheet className="w-4 h-4" /> Abrir planilha</button>
        </div>
      )}
      {q.status === 'aprovado' && <div className="mb-3 p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">Orçamento aprovado. Alterar itens ou desconto muda o valor da obra; parcelas já geradas não são alteradas.</div>}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
        <Field label="Cliente" className="md:col-span-2"><ClientSelect value={q.clientId || ''} onChange={id => {
          const pay = paymentFromClient(q, id ? host.findClient(id) : undefined, q.clientId ? host.findClient(q.clientId) : undefined, getSettings().quoteCondicoes);
          set({ clientId: id, ...pay });
          if (pay.condicoesPagamento || pay.pagamento) notify('Condições de pagamento do cliente aplicadas.');
        }} /></Field>
        <Field label="Data de emissão"><input type="date" className={inputCls} value={q.dataEmissao} onChange={e => set({ dataEmissao: e.target.value })} /></Field>
        <Field label="Validade (dias)" hint={q.dataEmissao ? `Até ${dateBr(quoteExpiry({ dataEmissao: q.dataEmissao, validadeDias: q.validadeDias || 0 }))}` : undefined}>
          <NumberInput value={q.validadeDias || 0} min={0} onChange={n => set({ validadeDias: n })} />
        </Field>
        <Field label="Categoria do serviço" hint={sheet ? 'Também pode ser escolhida na planilha de precificação.' : 'Preenchida pelo serviço do catálogo, se vazia.'}><ServiceCategorySelect value={q.categoria} onChange={v => set({ categoria: v })} /></Field>
        <Field label="Título / objeto da proposta" className="md:col-span-2"><input className={inputCls} value={q.titulo} onChange={e => set({ titulo: e.target.value })} placeholder="Ex.: Inspeção de SPDA e laudo — Galpão 2" /></Field>
        <Field label="Modelo da proposta (PDF)" hint={(q.modeloProposta || 'simplificada') === 'completa' ? 'Capa, dados da empresa e do cliente, objetivo, ensaios e equipamentos, descritivo, valor por extenso e apresentação' : 'Itens, valores e as normas de referência'}>
          <select className={inputCls} value={q.modeloProposta || 'simplificada'} onChange={e => set({ modeloProposta: e.target.value as ProposalModel })}>
            <option value="simplificada">Simplificada</option>
            <option value="completa">Completa</option>
          </select>
        </Field>
        <Field label="Status" hint={funilHint(q)}>
          {q.status === 'cancelado'
            ? <div className="py-2"><Badge color={SIT_COLOR[q.status]}>{QUOTE_STATUS_LABEL[q.status]}</Badge></div>
            : <select className={inputCls} value={andamentoOf(q as Quote) || 'aguardando_aprovacao'} onChange={async e => {
                const a = e.target.value as QuoteAndamento;
                // salva antes (valida cliente e itens; aprovar usa o orçamento gravado)
                const atual = save();
                if (!atual) return;
                const r = await mudarStatus(atual, a);
                if (r) setQ(r);
              }}>
                {ANDAMENTOS.map(s => <option key={s} value={s} disabled={bloqueado(s, q.status)}>{QUOTE_ANDAMENTO_LABEL[s]}</option>)}
              </select>}
        </Field>
      </div>
      <LinesEditor lines={q.lines || []} onChange={lines => {
        // serviço do catálogo recém-incluído: a categoria dele vira a do orçamento (se ainda não houver)
        const antes = new Set((q.lines || []).map(l => l.serviceId).filter(Boolean));
        const novo = !q.categoria ? lines.map(l => l.serviceId && !antes.has(l.serviceId) ? active('services').find(s => s.id === l.serviceId)?.categoria : undefined).find(Boolean) : undefined;
        set({ lines, ...(novo ? { categoria: novo } : {}) });
      }} />
      {q.modeloProposta === 'completa' && (
        <div className="mt-1 mb-4 p-3 rounded-xl border border-blue-200 bg-blue-50/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-xs text-slate-800">Proposta completa</h4>
            <label className="flex items-center gap-1.5 text-xs text-slate-700" title={host.findClient(q.clientId || '')?.logoUrl ? undefined : 'Cadastre a logo no cadastro do cliente (menu Clientes)'}>
              <input type="checkbox" checked={!!q.exibirLogoCliente} onChange={e => set({ exibirLogoCliente: e.target.checked })} />
              Exibir a logo do cliente{q.clientId && !host.findClient(q.clientId)?.logoUrl ? ' (cliente sem logo cadastrada)' : ''}
            </label>
          </div>
          <p className="text-[11px] text-slate-500 mb-2">Ensaios, equipamentos, descritivo e normas vêm dos serviços do catálogo usados nos itens. Dados da empresa, papel timbrado, fotos e "Quem somos" ficam em Configurações.</p>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <Field label="A/C (aos cuidados de)"><input className={inputCls} value={q.contato || ''} onChange={e => set({ contato: e.target.value })} placeholder="Ex.: Breno" /></Field>
            <Field label="Objetivo" className="md:col-span-3" hint={q.objetivo?.trim() ? undefined : 'Vazio: usa o objetivo/escopo dos serviços do catálogo.'}>
              <textarea rows={4} className={inputCls + " resize-y"} value={q.objetivo || ''} onChange={e => set({ objetivo: e.target.value })} placeholder={quoteObjetivoSugerido({ lines: q.lines || [] }) || 'Este orçamento visa realizar...'} />
              {!q.objetivo?.trim() && quoteObjetivoSugerido({ lines: q.lines || [] }) && (
                <button type="button" className="text-[11px] text-blue-700 hover:underline mt-1" onClick={() => set({ objetivo: quoteObjetivoSugerido({ lines: q.lines || [] }) })}>Copiar o texto do catálogo para editar</button>
              )}
            </Field>
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
        <Field label="Condições de pagamento"><textarea rows={3} className={inputCls} value={q.condicoesPagamento} onChange={e => set({ condicoesPagamento: e.target.value })} /></Field>
        <Field label="Prazo de execução"><textarea rows={3} className={inputCls} value={q.prazoExecucao} onChange={e => set({ prazoExecucao: e.target.value })} /></Field>
        <Field label="Observações"><textarea rows={3} className={inputCls} value={q.observacoes} onChange={e => set({ observacoes: e.target.value })} /></Field>
      </div>
      <PaymentFields q={q} set={set} total={docTotals(q.lines || [], q.descontoValor || 0).total} />
      <div className="mt-4"><LinesTotals lines={q.lines || []} desconto={q.descontoValor || 0} onDesconto={n => set({ descontoValor: n })} /></div>
      <PurchaseOrderSection q={q} set={set} total={docTotals(q.lines || [], q.descontoValor || 0).total} onApprove={q.status !== 'aprovado' && q.status !== 'recusado' ? () => { const s = save(); if (s) onApprove(s); } : undefined} />
      <div className="mt-4 p-3 rounded-xl border border-slate-200 bg-slate-50">
        <h4 className="font-bold text-xs text-slate-800">Nota fiscal (NFS-e)</h4>
        <p className="text-[11px] text-slate-500 mb-2">Códigos usados ao emitir a NFS-e deste orçamento. {!q.nfse?.cTribNac && quoteNfseCodes({ lines: q.lines || [], categoria: q.categoria }) ? (quoteNfseCodes({ lines: [], categoria: q.categoria }) ? `Vindos da categoria "${q.categoria}" (Parâmetros da Gestão → Categorias de serviço e NFS-e); altere se precisar. ` : 'Sugeridos pelo serviço do catálogo; altere se precisar. ') : ''}Digite um número ou uma palavra (ex.: laudo, SPDA, instalação) para buscar. Confirme com o contador.</p>
        <NfseCodigos value={nfseCodes} onChange={c => set({ nfse: { ...nfseCodes, ...c } })} />
      </div>
      {obra && <ObraPanel sale={obra} />}
    </Modal>
  );
};
