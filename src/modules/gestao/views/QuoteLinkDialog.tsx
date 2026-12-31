/** Link de aprovação do orçamento: gerar, copiar, enviar por WhatsApp/e-mail e cancelar. Mostra a resposta do cliente. */
import React, { useState } from 'react';
import { CheckCircle2, Copy, Link2, Loader2, Mail, MessageCircle, XCircle } from 'lucide-react';
import { applyLinkResponses, cancelQuoteLink, createQuoteLink } from '../quoteLink';
import { active, host } from '../repository';
import { dateBr, docTotals, formatDoc, money } from '../rules';
import type { Quote } from '../types';
import { btnDanger, btnPrimary, btnSecondary, confirmAsk, Modal, notify, notifyError } from './ui';

const dataHora = (iso?: string) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');

/** Registro da resposta do cliente (aprovação assinada ou recusa). */
export const ClientApprovalBox: React.FC<{ q: Quote }> = ({ q }) => {
  const a = q.aprovacaoCliente;
  if (!a) return null;
  const ok = a.decisao === 'aprovado';
  return (
    <div className={`mb-3 p-3 rounded-xl border text-xs ${ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-900'}`}>
      <div className="font-bold mb-1 flex items-center gap-1">
        {ok ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
        {ok ? 'Aprovado e assinado pelo cliente no link' : 'Recusado pelo cliente no link'}
      </div>
      <div className="flex flex-wrap gap-3 items-end">
        <div className="space-y-0.5">
          <div><b>{a.nome}</b>{a.documento ? ` · ${formatDoc(a.documento)}` : ''}{a.email ? ` · ${a.email}` : ''}</div>
          <div>Em {dataHora(a.em)}{a.ip ? ` · IP ${a.ip}` : ''}</div>
          {a.motivo && <div>Motivo: {a.motivo}</div>}
          <div className="font-mono text-[10px] opacity-70 break-all">Código da proposta (SHA-256): {a.docHash}</div>
        </div>
        {a.assinatura && <img src={a.assinatura} alt="Assinatura do cliente" className="h-14 bg-white rounded border border-emerald-200 px-2" />}
      </div>
    </div>
  );
};

export const QuoteLinkDialog: React.FC<{ quote: Quote; onClose: () => void; onChange: (q: Quote) => void }> = ({ quote, onClose, onChange }) => {
  const [q, setQ] = useState(quote);
  const [busy, setBusy] = useState('');
  const link = q.linkAprovacao;
  const pendente = link?.status === 'pendente';
  const c = host.findClient(q.clientId);
  const total = docTotals(q.lines || [], q.descontoValor || 0).total;
  const texto = link ? `Olá${c?.responsavel ? `, ${c.responsavel.split(' ')[0]}` : ''}! Segue a proposta ${q.numero}${q.titulo ? ` (${q.titulo})` : ''}, no valor de ${money(total)}. Para conferir, assinar e aprovar, acesse: ${link.url}` : '';

  const run = async (label: string, fn: () => Promise<Quote | void>) => {
    setBusy(label);
    try { const r = await fn(); if (r) { setQ(r); onChange(r); } } catch (e) { notifyError(e); } finally { setBusy(''); }
  };
  const gerar = () => run('Gerando o link...', async () => {
    if (pendente && !(await confirmAsk('Gerar um novo link?', { detail: 'O link enviado antes deixa de funcionar.', okLabel: 'Gerar novo' }))) return;
    const r = await createQuoteLink(q);
    notify('Link de aprovação gerado.');
    return r.quote;
  });
  const cancelar = () => run('Cancelando...', async () => {
    if (!(await confirmAsk('Cancelar o link de aprovação?', { detail: 'O cliente não consegue mais aprovar por este link.', okLabel: 'Cancelar link', danger: true }))) return;
    const r = await cancelQuoteLink(q);
    notify('Link cancelado.');
    return r;
  });
  const conferir = () => run('Conferindo...', async () => {
    const n = await applyLinkResponses();
    const atual = active('quotes').find(x => x.id === q.id);
    notify(n ? 'Resposta do cliente aplicada.' : 'O cliente ainda não respondeu.');
    return atual;
  });
  const copiar = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link.url); notify('Link copiado.'); } catch { notify('Selecione o link e copie.', 'error'); }
  };
  const fone = (c?.telefone || '').replace(/\D/g, '');
  const whatsapp = () => window.open(`https://wa.me/${fone ? (fone.length <= 11 ? `55${fone}` : fone) : ''}?text=${encodeURIComponent(texto)}`, '_blank');
  const email = () => { window.location.href = `mailto:${encodeURIComponent(c?.email || '')}?subject=${encodeURIComponent(`Proposta ${q.numero}`)}&body=${encodeURIComponent(texto)}`; };

  return (
    <Modal title={`Link de aprovação — ${q.numero}`} onClose={onClose}
      footer={<>
        <button type="button" className={btnSecondary} onClick={onClose}>Fechar</button>
        {pendente && <button type="button" className={btnDanger} disabled={!!busy} onClick={cancelar}><XCircle className="w-4 h-4" /> Cancelar link</button>}
        {pendente && <button type="button" className={btnSecondary} disabled={!!busy} onClick={conferir}>Conferir resposta</button>}
        {q.status !== 'aprovado' && q.status !== 'cancelado' && !q.aprovacaoCliente && (
          <button type="button" className={btnPrimary} disabled={!!busy} onClick={gerar}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />} {busy || (pendente ? 'Gerar novo link' : 'Gerar link')}
          </button>
        )}
      </>}>
      <p className="text-xs text-slate-600 mb-3">
        O cliente abre o link no celular ou no computador, sem login, confere a proposta (com o PDF), assina na tela e aprova ou recusa.
        A resposta volta sozinha: o orçamento fica aprovado (com a obra criada) ou reprovado, com a assinatura registrada.
      </p>
      <ClientApprovalBox q={q} />
      {link && (
        <div className={`p-3 rounded-xl border mb-3 ${pendente ? 'bg-blue-50 border-blue-200' : 'bg-slate-50 border-slate-200'}`}>
          <div className="text-xs font-semibold mb-1">
            {pendente ? `Aguardando o cliente · válido até ${dateBr(link.expiraEm)}` : link.status === 'cancelado' ? 'Link cancelado' : link.status === 'aprovado' ? 'Aprovado pelo cliente' : 'Recusado pelo cliente'}
            <span className="font-normal text-slate-500"> · gerado em {dataHora(link.criadoEm)}</span>
          </div>
          {pendente && <>
            <input readOnly className="w-full text-xs font-mono px-2 py-1.5 rounded border border-blue-200 bg-white mb-2" value={link.url} onFocus={e => e.target.select()} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnSecondary} onClick={copiar}><Copy className="w-4 h-4" /> Copiar link</button>
              <button type="button" className={btnSecondary} onClick={whatsapp}><MessageCircle className="w-4 h-4" /> WhatsApp{fone ? '' : ' (escolher contato)'}</button>
              <button type="button" className={btnSecondary} onClick={email}><Mail className="w-4 h-4" /> E-mail</button>
            </div>
          </>}
        </div>
      )}
      {!link && <p className="text-xs text-slate-500">Nenhum link enviado ainda. Se você mudar a proposta depois de enviar, o link é cancelado e é preciso enviar um novo.</p>}
    </Modal>
  );
};

/** Abre o PDF da proposta já com o link de assinatura (gera o link se faltar). */
export async function openQuotePdfWithLink(q: Quote, onQuote?: (q: Quote) => void): Promise<void> {
  const [{ quoteForPdf }, { openPdf, quotePdf }] = await Promise.all([import('../quoteLink'), import('../pdf')]);
  const { quote, aviso } = await quoteForPdf(q);
  if (quote !== q) onQuote?.(quote);
  if (aviso) notify(aviso, 'error');
  openPdf(quotePdf(quote), `${quote.numero}.pdf`);
}
