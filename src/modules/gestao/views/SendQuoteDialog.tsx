/**
 * Enviar a proposta ao cliente: WhatsApp (com o PDF anexado quando o aparelho permite) e
 * e-mail automático pelo servidor. O link de aprovação e o PDF são preparados ao abrir.
 */
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Mail, MessageCircle, Send, UserRound } from 'lucide-react';
import { clientContacts, clientPhones, proposalMessage, quoteForPdf, recordSend, sendQuoteEmail, whatsappPhone, type SendContact } from '../quoteLink';
import { pdfSignUrl } from '../pdfSignLink';
import { quotePdf } from '../pdf';
import { downloadBlob } from '../fileOut';
import { host } from '../repository';
import type { Quote } from '../types';
import { btnPrimary, btnSecondary, btnSuccess, confirmAsk, Field, inputCls, Modal, notify, notifyError } from './ui';

type Bridge = { shareToWhatsApp?: (b64: string, mime: string, name: string, text: string, phone: string) => boolean };
const bridge = () => (window as unknown as { AndroidBridge?: Bridge }).AndroidBridge;

const toBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

/** O aparelho compartilha arquivo (celular): o PDF vai anexado no WhatsApp. */
const canShareFiles = () => {
  try { return !!navigator.canShare?.({ files: [new File([new Blob(['x'])], 'a.pdf', { type: 'application/pdf' })] }); } catch { return false; }
};

const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export const SendQuoteDialog: React.FC<{ quote: Quote; onClose: () => void; onChange: (q: Quote) => void }> = ({ quote, onClose, onChange }) => {
  const c = host.findClient(quote.clientId);
  // responsável do cadastro + representantes: escolhe para quem enviar
  const [contatos] = useState<SendContact[]>(() => clientContacts(c));
  const [sel, setSel] = useState<SendContact | undefined>(() => contatos[0]);
  const [linkUrl, setLinkUrl] = useState<string | undefined>(undefined);
  const [q, setQ] = useState(quote);
  const [prep, setPrep] = useState<'carregando' | 'pronto'>('carregando');
  const [aviso, setAviso] = useState('');
  const [pdf, setPdf] = useState<{ blob: Blob; b64: string; name: string } | null>(null);
  // telefones cadastrados (empresa + representantes): já vem o do cliente, e dá para trocar com um toque
  const [fones] = useState(() => clientPhones(c, contatos));
  const [fone, setFone] = useState(contatos[0]?.telefone || c?.telefone || fones[0]?.telefone || '');
  const [msgZap, setMsgZap] = useState('');
  const [para, setPara] = useState(contatos[0]?.email || '');
  const [msgMail, setMsgMail] = useState('');
  const [busy, setBusy] = useState('');
  const nativo = typeof bridge()?.shareToWhatsApp === 'function';
  const [compartilha] = useState(canShareFiles);

  const atualizar = (n: Quote) => { setQ(n); onChange(n); };

  useEffect(() => {
    let vivo = true;
    (async () => {
      const r = await quoteForPdf(quote);
      if (!vivo) return;
      if (r.quote !== quote) atualizar(r.quote);
      if (r.aviso) setAviso(r.aviso);
      const blob = quotePdf(r.quote).output('blob') as Blob;
      const name = `Proposta-${r.quote.numero}.pdf`;
      const b64 = await toBase64(blob);
      if (!vivo) return;
      setPdf({ blob, b64, name });
      const url = r.quote.linkAprovacao?.status === 'pendente' ? r.quote.linkAprovacao.url : undefined;
      setLinkUrl(url);
      escreverMensagens(r.quote, url, contatos[0]?.nome ?? '');
      setPrep('pronto');
    })().catch(e => { notifyError(e, 'Enviar proposta'); setPrep('pronto'); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const temLink = !!pdfSignUrl(q);

  function escreverMensagens(qq: Quote, url: string | undefined, nome: string) {
    setMsgZap(proposalMessage(qq, url, true, nome));
    setMsgMail(proposalMessage(qq, undefined, false, nome).replace(' Para assinar e aprovar online, use o botão na proposta.', ' Para assinar e aprovar online, use o botão abaixo.'));
  }
  const escolher = (ct: SendContact) => {
    setSel(ct);
    setFone(ct.telefone || c?.telefone || fones[0]?.telefone || '');
    setPara(ct.email || '');
    escreverMensagens(q, linkUrl, ct.nome);
  };
  const quem = (destino: string) => (sel ? `${sel.nome} (${destino})` : destino);

  const enviarZap = async () => {
    if (!pdf) return;
    const tel = whatsappPhone(fone);
    try {
      if (nativo) {
        // APP: abre o WhatsApp na conversa do cliente com o PDF e a mensagem
        if (!bridge()!.shareToWhatsApp!(pdf.b64, 'application/pdf', pdf.name, msgZap, tel)) throw new Error('Não foi possível abrir o WhatsApp.');
      } else if (compartilha) {
        // celular (navegador): escolhe o WhatsApp na lista; o PDF vai anexado
        await navigator.share({ files: [new File([pdf.blob], pdf.name, { type: 'application/pdf' })], text: msgZap, title: `Proposta ${q.numero}` });
      } else {
        // computador: o WhatsApp Web não aceita anexo pelo link: baixa o PDF para anexar
        window.open(`https://wa.me/${tel}?text=${encodeURIComponent(msgZap)}`, '_blank');
        await downloadBlob(pdf.blob, pdf.name);
        notify('WhatsApp aberto com a mensagem. O PDF foi baixado: arraste para a conversa se quiser anexar.');
      }
      // o WhatsApp não avisa se a mensagem saiu: pergunta ao voltar, e só então marca como enviado
      const enviou = await confirmAsk('A proposta foi enviada pelo WhatsApp?', {
        detail: `Confirme depois de tocar em enviar no WhatsApp${sel ? ` para ${sel.nome}` : ''}. Só assim o orçamento fica como "enviado".`,
        okLabel: 'Sim, enviei', cancelLabel: 'Não enviei'
      });
      if (!enviou) return;
      atualizar(recordSend(q, 'whatsapp', quem(tel || 'contato escolhido')));
      notify('Envio pelo WhatsApp registrado.');
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return; // fechou a lista de apps
      notifyError(e, 'WhatsApp');
    }
  };

  const enviarEmail = async () => {
    if (!para.trim()) { notify('Informe o e-mail do cliente.', 'error'); return; }
    setBusy('email');
    try {
      // no histórico, o nome do representante junto do e-mail
      const n = await sendQuoteEmail(q, { para, mensagem: msgMail, copiaEmpresa: false, rotulo: quem(para.trim()) });
      atualizar(n);
      notify(`Proposta enviada por e-mail para ${quem(para.trim())}.`);
    } catch (e) { notifyError(e, 'E-mail'); } finally { setBusy(''); }
  };

  const envios = [...(q.enviosProposta || [])].reverse().slice(0, 5);

  return (
    <Modal title={`Enviar proposta — ${q.numero}`} onClose={onClose} footer={<button type="button" className={btnSecondary} onClick={onClose}>Fechar</button>}>
      {prep === 'carregando' ? (
        <div className="py-10 flex flex-col items-center gap-2 text-sm text-slate-500"><Loader2 className="w-6 h-6 animate-spin" /> Preparando a proposta e o link de assinatura...</div>
      ) : (
        <div className="space-y-4">
          {aviso && <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">{aviso}</div>}
          {temLink && <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-1"><CheckCircle2 className="w-4 h-4" /> O PDF já vai com o botão "Assinar e aprovar online".</div>}

          <section className="p-3 rounded-xl border border-slate-200">
            <h3 className="font-bold text-sm flex items-center gap-1 mb-2"><UserRound className="w-4 h-4 text-slate-600" /> Enviar para</h3>
            {contatos.length === 0 ? (
              <p className="text-xs text-slate-500">Este cliente não tem representantes cadastrados. Preencha o telefone ou o e-mail abaixo, ou cadastre os representantes no cadastro do cliente.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {contatos.map(ct => (
                  <label key={ct.id} className={`flex items-start gap-2 p-2 rounded-xl border cursor-pointer text-xs ${sel?.id === ct.id ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                    <input type="radio" name="enviar-para" className="mt-0.5" checked={sel?.id === ct.id} onChange={() => escolher(ct)} />
                    <span className="min-w-0">
                      <span className="font-semibold text-slate-900">{ct.nome}</span>{ct.cargo && <span className="text-slate-500"> · {ct.cargo}</span>}
                      <span className="block text-slate-500 truncate">{[ct.telefone, ct.email].filter(Boolean).join(' · ') || 'sem telefone e e-mail'}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {contatos.length > 1 && <p className="text-[11px] text-slate-500 mt-1">Para mandar a mais de um representante, envie para um, escolha o próximo e envie de novo.</p>}
          </section>

          <section className="p-3 rounded-xl border border-slate-200">
            <h3 className="font-bold text-sm flex items-center gap-1 mb-2"><MessageCircle className="w-4 h-4 text-emerald-600" /> WhatsApp</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Field label="Telefone do cliente">
                <input className={inputCls} value={fone} onChange={e => setFone(e.target.value)} inputMode="tel" placeholder="(61) 99999-9999" />
                {fones.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {fones.map(f => {
                      const ativo = f.telefone.replace(/\D/g, '').slice(-8) === fone.replace(/\D/g, '').slice(-8);
                      return (
                        <button key={f.telefone} type="button" title={f.telefone} onClick={() => setFone(f.telefone)}
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${ativo ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'}`}>
                          {f.rotulo}: {f.telefone}
                        </button>
                      );
                    })}
                  </div>
                )}
              </Field>
              <Field label="Mensagem" className="md:col-span-2"><textarea className={inputCls} rows={3} value={msgZap} onChange={e => setMsgZap(e.target.value)} /></Field>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              {nativo ? 'Abre o WhatsApp na conversa do cliente, com o PDF anexado e a mensagem.'
                : compartilha ? 'Escolha o WhatsApp na lista: o PDF vai anexado com a mensagem.'
                : 'No computador: abre o WhatsApp Web com a mensagem e o link, e baixa o PDF para você anexar se quiser.'}
            </p>
            <div className="mt-2"><button type="button" className={btnSuccess} disabled={!pdf} onClick={enviarZap}><Send className="w-4 h-4" /> Enviar pelo WhatsApp</button></div>
          </section>

          <section className="p-3 rounded-xl border border-slate-200">
            <h3 className="font-bold text-sm flex items-center gap-1 mb-2"><Mail className="w-4 h-4 text-blue-600" /> E-mail (enviado pelo sistema)</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Field label="E-mail do cliente"><input className={inputCls} type="email" value={para} onChange={e => setPara(e.target.value)} placeholder="cliente@empresa.com.br" /></Field>
              <Field label="Mensagem" className="md:col-span-2"><textarea className={inputCls} rows={3} value={msgMail} onChange={e => setMsgMail(e.target.value)} /></Field>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">Sai do e-mail Google da empresa (Parâmetros da Gestão → E-mail de envio), com o resumo, o PDF anexado e o botão para assinar e aprovar. A resposta do cliente chega na sua caixa.</p>
            <div className="mt-2">
              <button type="button" className={btnPrimary} disabled={!temLink || busy === 'email'} title={temLink ? undefined : 'Precisa do link de aprovação (internet)'} onClick={enviarEmail}>
                {busy === 'email' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />} Enviar e-mail
              </button>
            </div>
          </section>

          {envios.length > 0 && (
            <div className="text-xs text-slate-500">
              <div className="font-semibold text-slate-600 mb-1">Últimos envios</div>
              {envios.map((e, i) => <div key={i}>{dataHora(e.em)} · {e.canal === 'email' ? 'E-mail' : 'WhatsApp'} · {e.para}{e.por ? ` · ${e.por}` : ''}</div>)}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};
