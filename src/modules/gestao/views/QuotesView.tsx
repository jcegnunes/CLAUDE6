/** Orçamentos / propostas comerciais. */
import React, { useMemo, useState } from 'react';
import { CheckCircle2, Copy, FileDown, FileSpreadsheet, FileText, Pencil, Plus, Send, Trash2, XCircle, Paperclip, UserPlus, ReceiptText } from 'lucide-react';
import { NfseEmitDialog } from './NfseView';
import { draftForQuote, nfseOfQuote, type EmissionDraft } from '../nfse/service';
import { PurchaseOrderSection } from './PurchaseOrderSection';
import { active, approveQuote, clientName, duplicateQuote, newQuoteDraft, quoteSale, removeRecord, saveQuote, setQuoteStatus, sheetForQuote } from '../repository';
import { SheetEditor } from './PricingSheetView';
import { EXEC_STATUS_COLOR, EXEC_STATUS_LABEL, ObraPanel } from './ObraPanel';
import { dateBr, docTotals, money, quoteExpiry, quoteSituation, QUOTE_STATUS_LABEL } from '../rules';
import { openPdf, quotePdf } from '../pdf';
import type { PricingSheet, Quote } from '../types';
import { LinesEditor } from './LinesEditor';
import { ClientSelect, PlatformClientForm } from './pickers';
import {
  Badge, btnIcon, btnPrimary, btnSecondary, btnSuccess, confirmAsk, EmptyState, Field, inputCls, inputSm, matches, Modal, notify, notifyError,
  NumberInput, PageHeader, SearchBox, Table, tdCls, thCls, useGestaoData
} from './ui';

const SIT_COLOR: Record<string, string> = { rascunho: 'slate', enviado: 'blue', aprovado: 'green', recusado: 'red', cancelado: 'slate', vencido: 'amber' };

export const QuotesView: React.FC = () => {
  useGestaoData();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<Partial<Quote> | null>(null);
  const [sheetEditing, setSheetEditing] = useState<PricingSheet | null>(null);
  const [nfse, setNfse] = useState<EmissionDraft | null>(null);
  const emitir = async (x: Quote) => { const d = await quoteNfseDraft(x); if (d) setNfse(d); };
  /** Orçamento gerado pela planilha de precificação: editar abre a planilha. */
  const edit = (x: Quote) => { const sh = sheetForQuote(x.id); if (sh) setSheetEditing(sh); else setEditing(x); };
  const quotes = active('quotes').slice().sort((a, b) => b.numero.localeCompare(a.numero));
  const list = quotes.filter(x => matches(q, x.numero, x.titulo, clientName(x.clientId), x.pedido?.numero, x.pedido?.referencias) && (!status || quoteSituation(x) === status));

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
          <option value="">Todas as situações</option>
          {['rascunho', 'enviado', 'vencido', 'aprovado', 'recusado', 'cancelado'].map(s => <option key={s} value={s}>{s === 'vencido' ? 'Vencido' : QUOTE_STATUS_LABEL[s as Quote['status']]}</option>)}
        </select>
      </div>

      {quotes.length === 0 ? (
        <EmptyState icon={FileText} title="Nenhum orçamento ainda" text="Cadastre seus serviços em Precificação para montar orçamentos com custo e margem calculados."
          action={<button type="button" className={btnPrimary} onClick={() => setEditing(newQuoteDraft())}><Plus className="w-4 h-4" /> Novo orçamento</button>} />
      ) : (
        <Table head={<>
          <th className={thCls}>Número</th><th className={thCls}>Cliente / título</th><th className={thCls}>Emissão</th><th className={thCls}>Validade</th>
          <th className={`${thCls} text-right`}>Total</th><th className={thCls}>Situação</th><th className={`${thCls} text-right`}>Ações</th>
        </>}>
          {list.map(x => {
            const sit = quoteSituation(x);
            const t = docTotals(x.lines, x.descontoValor);
            return (
              <tr key={x.id} className="hover:bg-slate-50">
                <td className={`${tdCls} font-bold`}>{x.numero}{x.pedido?.numero && <div className="text-[10px] font-semibold text-violet-700 flex items-center gap-0.5">PC {x.pedido.numero}{x.pedido.anexos.length > 0 && <Paperclip className="w-3 h-3" />}</div>}</td>
                <td className={tdCls}><div className="font-semibold text-slate-900">{clientName(x.clientId)}</div><div className="text-slate-500">{x.titulo}</div></td>
                <td className={tdCls}>{dateBr(x.dataEmissao)}</td>
                <td className={tdCls}>{dateBr(quoteExpiry(x))}</td>
                <td className={`${tdCls} text-right`}><div className="font-bold">{money(t.total)}</div>
                  <div className="text-[10px] text-slate-500">{t.servicos > 0 && `serv. ${money(t.servicos)}`}{t.servicos > 0 && t.materiais > 0 && ' · '}{t.materiais > 0 && `mat. ${money(t.materiais)}`}</div></td>
                <td className={tdCls}><Badge color={SIT_COLOR[sit]}>{sit === 'vencido' ? 'Vencido' : QUOTE_STATUS_LABEL[sit]}</Badge>
                  {(() => { const o = quoteSale(x); return o ? <div className="mt-1"><Badge color={EXEC_STATUS_COLOR[o.status]}>{EXEC_STATUS_LABEL[o.status]}</Badge></div> : null; })()}</td>
                <td className={`${tdCls} text-right whitespace-nowrap`}>
                  <button type="button" className={btnIcon} title="PDF" onClick={() => openPdf(quotePdf(x), `${x.numero}.pdf`)}><FileDown className="w-4 h-4" /></button>
                  <button type="button" className={btnIcon} title={sheetForQuote(x.id) ? 'Editar na planilha de precificação' : 'Editar'} onClick={() => edit(x)}>{sheetForQuote(x.id) ? <FileSpreadsheet className="w-4 h-4 text-emerald-700" /> : <Pencil className="w-4 h-4" />}</button>
                  {podeEmitir(x) && <button type="button" className={btnIcon} title={nfseLabel(x) || 'Emitir NFS-e deste orçamento'} onClick={() => emitir(x)}><ReceiptText className={`w-4 h-4 ${nfseLabel(x) ? 'text-emerald-600' : ''}`} /></button>}
                  <button type="button" className={btnIcon} title="Duplicar" onClick={() => { duplicateQuote(x); notify('Orçamento duplicado.'); }}><Copy className="w-4 h-4" /></button>
                  {x.status === 'rascunho' && <button type="button" className={btnIcon} title="Marcar como enviado" onClick={() => { setQuoteStatus(x, 'enviado'); notify('Marcado como enviado.'); }}><Send className="w-4 h-4" /></button>}
                  {['rascunho', 'enviado'].includes(x.status) && <>
                    <button type="button" className={`${btnIcon} text-emerald-600`} title="Aprovar" onClick={() => approve(x)}><CheckCircle2 className="w-4 h-4" /></button>
                    <button type="button" className={`${btnIcon} text-red-600`} title="Recusado pelo cliente" onClick={async () => { if (await confirmAsk(`Marcar ${x.numero} como recusado?`)) setQuoteStatus(x, 'recusado'); }}><XCircle className="w-4 h-4" /></button>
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
  const [q, setQ] = useState<Partial<Quote>>(initial);
  const set = (p: Partial<Quote>) => setQ(prev => ({ ...prev, ...p }));
  const obra = q.id ? quoteSale(q) : undefined;
  const sheet = sheetForQuote(q.id);
  // cadastro de cliente pelo botão do topo: o cliente novo já fica selecionado no orçamento
  const [newClient, setNewClient] = useState(false);

  const save = (): Quote | null => {
    if (!q.clientId) { notify('Selecione o cliente.', 'error'); return null; }
    if (!q.lines?.length) { notify('Inclua ao menos um item.', 'error'); return null; }
    try {
      const saved = saveQuote(q);
      setQ(saved);
      notify(`Orçamento ${saved.numero} salvo.`);
      return saved;
    } catch (e) { notifyError(e); return null; }
  };

  return (
    <Modal size="xl" title={q.numero ? `Orçamento ${q.numero}` : 'Novo orçamento'} onClose={onClose}
      headerActions={<button type="button" className={btnSecondary} onClick={() => setNewClient(true)}><UserPlus className="w-4 h-4" /> Cadastrar cliente</button>}
      footer={<>
        <button type="button" className={btnSecondary} onClick={onClose}>Fechar</button>
        {q.id && <button type="button" className={btnSecondary} onClick={() => openPdf(quotePdf(q as Quote), `${q.numero}.pdf`)}><FileDown className="w-4 h-4" /> PDF</button>}
        {q.id && podeEmitir(q as Quote) && <button type="button" className={btnSecondary} title={nfseLabel(q as Quote) || undefined} onClick={() => { const s = save(); if (s) onEmitNfse(s); }}><ReceiptText className="w-4 h-4" /> Emitir NFS-e</button>}
        <button type="button" className={btnPrimary} onClick={save}>Salvar</button>
        {q.status !== 'aprovado' && q.status !== 'recusado' && <button type="button" className={btnSuccess} onClick={() => { const s = save(); if (s) onApprove(s); }}><CheckCircle2 className="w-4 h-4" /> Salvar e aprovar</button>}
      </>}>
      {newClient && <PlatformClientForm onClose={() => setNewClient(false)} onSaved={c => set({ clientId: c.id })} />}
      {sheet && (
        <div className="mb-3 p-2 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800 flex flex-wrap items-center justify-between gap-2">
          <span>Valores gerados pela planilha de precificação <b>{sheet.numero}</b>. Para mudar os valores, edite a planilha (ao salvar, o orçamento é atualizado).</span>
          <button type="button" className={btnSecondary} onClick={() => onOpenSheet(sheet)}><FileSpreadsheet className="w-4 h-4" /> Abrir planilha</button>
        </div>
      )}
      {q.status === 'aprovado' && <div className="mb-3 p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">Orçamento aprovado. Alterar itens ou desconto muda o valor da obra; parcelas já geradas não são alteradas.</div>}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
        <Field label="Cliente" className="md:col-span-2"><ClientSelect value={q.clientId || ''} onChange={id => set({ clientId: id })} /></Field>
        <Field label="Data de emissão"><input type="date" className={inputCls} value={q.dataEmissao} onChange={e => set({ dataEmissao: e.target.value })} /></Field>
        <Field label="Validade (dias)" hint={q.dataEmissao ? `Até ${dateBr(quoteExpiry({ dataEmissao: q.dataEmissao, validadeDias: q.validadeDias || 0 }))}` : undefined}>
          <NumberInput value={q.validadeDias || 0} min={0} onChange={n => set({ validadeDias: n })} />
        </Field>
        <Field label="Título / objeto da proposta" className="md:col-span-4"><input className={inputCls} value={q.titulo} onChange={e => set({ titulo: e.target.value })} placeholder="Ex.: Inspeção de SPDA e laudo — Galpão 2" /></Field>
      </div>
      <LinesEditor lines={q.lines || []} onChange={lines => set({ lines })} desconto={q.descontoValor || 0} onDesconto={n => set({ descontoValor: n })} />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
        <Field label="Condições de pagamento"><textarea rows={3} className={inputCls} value={q.condicoesPagamento} onChange={e => set({ condicoesPagamento: e.target.value })} /></Field>
        <Field label="Prazo de execução"><textarea rows={3} className={inputCls} value={q.prazoExecucao} onChange={e => set({ prazoExecucao: e.target.value })} /></Field>
        <Field label="Observações"><textarea rows={3} className={inputCls} value={q.observacoes} onChange={e => set({ observacoes: e.target.value })} /></Field>
      </div>
      <PurchaseOrderSection q={q} set={set} total={docTotals(q.lines || [], q.descontoValor || 0).total} onApprove={q.status !== 'aprovado' && q.status !== 'recusado' ? () => { const s = save(); if (s) onApprove(s); } : undefined} />
      {obra && <ObraPanel sale={obra} />}
    </Modal>
  );
};
