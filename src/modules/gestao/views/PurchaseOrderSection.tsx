/** Pedido de compra do cliente ligado ao orçamento: nº, data, valor, referências e anexos. */
import React, { useRef, useState } from 'react';
import { CheckCircle2, ExternalLink, FileText, Paperclip, ShoppingCart, Trash2, Upload } from 'lucide-react';
import { deleteAttachment, MAX_ATTACHMENT_MB, openAttachment, saveAttachment, sizeLabel } from '../attachments';
import { dateBr, money } from '../rules';
import type { PurchaseOrder, Quote } from '../types';
import { btnIcon, btnSecondary, btnSuccess, confirmAsk, Field, inputCls, MoneyInput, notify, notifyError } from './ui';

export const PurchaseOrderSection: React.FC<{ q: Partial<Quote>; set: (p: Partial<Quote>) => void; total: number; onApprove?: () => void }> = ({ q, set, total, onApprove }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(!!q.pedido);
  const p: PurchaseOrder = q.pedido || { numero: '', anexos: [] };
  const setP = (patch: Partial<PurchaseOrder>) => set({ pedido: { ...p, ...patch } });
  const diff = p.valor ? Math.round((p.valor - total) * 100) / 100 : 0;

  const attach = async (files: FileList) => {
    setBusy(true);
    const novos = [...p.anexos];
    for (const f of Array.from(files)) {
      try { novos.push(await saveAttachment(f)); } catch (e) { notifyError(e, `Não foi possível anexar ${f.name}`); }
    }
    setBusy(false);
    setP({ anexos: novos });
    if (novos.length > p.anexos.length) notify(`${novos.length - p.anexos.length} arquivo(s) anexado(s). Clique em Salvar para gravar no orçamento.`);
  };

  const remove = async (id: string, nome: string) => {
    if (!(await confirmAsk(`Remover o anexo "${nome}"?`, { danger: true, okLabel: 'Remover' }))) return;
    setP({ anexos: p.anexos.filter(a => a.id !== id) });
    try { await deleteAttachment(id); } catch { /* o registro já não aponta para ele */ }
  };

  if (!open) {
    return (
      <div className="mt-4">
        <button type="button" className={btnSecondary} onClick={() => setOpen(true)}><ShoppingCart className="w-4 h-4" /> Vincular pedido de compra do cliente</button>
      </div>
    );
  }

  return (
    <div className="mt-5 border border-violet-200 rounded-2xl overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2 bg-violet-50 border-b border-violet-200">
        <span className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-violet-800"><ShoppingCart className="w-4 h-4" /> Pedido de compra do cliente</span>
        {!p.numero && !p.anexos.length && <button type="button" className="text-[11px] text-slate-500 hover:text-slate-800" onClick={() => { set({ pedido: undefined }); setOpen(false); }}>Fechar</button>}
      </div>
      <div className="p-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <Field label="Nº do pedido (PC / OC)"><input className={inputCls} value={p.numero} onChange={e => setP({ numero: e.target.value.trim() })} placeholder="Ex.: 6007" /></Field>
          <Field label="Data do pedido"><input type="date" className={inputCls} value={p.data || ''} onChange={e => setP({ data: e.target.value || undefined })} /></Field>
          <Field label="Valor do pedido" hint={p.valor ? (Math.abs(diff) < 0.01 ? 'Igual ao orçamento.' : `${diff > 0 ? 'Acima' : 'Abaixo'} do orçamento em ${money(Math.abs(diff))}.`) : `Orçamento: ${money(total)}`}>
            <MoneyInput value={p.valor || 0} onChange={n => setP({ valor: n || undefined })} />
          </Field>
          <Field label="Comprador / contato"><input className={inputCls} value={p.comprador || ''} onChange={e => setP({ comprador: e.target.value })} /></Field>
          <Field label="Outras referências do cliente" className="md:col-span-2" hint="Requisição, OS, contrato... Servem para ligar a nota fiscal a este orçamento automaticamente.">
            <input className={inputCls} value={p.referencias || ''} onChange={e => setP({ referencias: e.target.value })} placeholder="Ex.: REQ 17039, OS 9205607" />
          </Field>
          <Field label="Observações" className="md:col-span-2"><input className={inputCls} value={p.observacoes || ''} onChange={e => setP({ observacoes: e.target.value })} /></Field>
        </div>
        {p.valor && Math.abs(diff) >= 0.01 ? <p className="text-[11px] font-semibold text-amber-700 mt-2">O valor do pedido ({money(p.valor)}) é diferente do total do orçamento ({money(total)}). Confira antes de faturar.</p> : null}

        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <button type="button" className={btnSecondary} disabled={busy} onClick={() => fileRef.current?.click()}><Upload className="w-4 h-4" /> {busy ? 'Anexando...' : 'Anexar pedido (PDF, imagem...)'}</button>
            <input ref={fileRef} type="file" multiple accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx,.eml,.msg" className="hidden" onChange={e => { if (e.target.files?.length) attach(e.target.files); e.target.value = ''; }} />
            <span className="text-[10px] text-slate-400">Até {MAX_ATTACHMENT_MB} MB por arquivo. Os arquivos ficam guardados neste navegador e entram no backup.</span>
          </div>
          {p.anexos.length === 0 ? <p className="text-[11px] text-slate-400">Nenhum arquivo anexado.</p> : (
            <ul className="border border-slate-200 rounded-xl divide-y divide-slate-100">
              {p.anexos.map(a => (
                <li key={a.id} className="flex items-center gap-2 px-3 py-2 text-xs">
                  {/pdf/.test(a.tipo) ? <FileText className="w-4 h-4 text-red-500" /> : <Paperclip className="w-4 h-4 text-slate-400" />}
                  <button type="button" className="flex-1 text-left font-semibold text-slate-800 hover:text-blue-700 truncate" onClick={() => openAttachment(a).catch(e => notifyError(e, 'Não foi possível abrir'))}>{a.nome}</button>
                  <span className="text-[10px] text-slate-400 whitespace-nowrap">{sizeLabel(a.tamanho)} · {dateBr(a.enviadoEm.slice(0, 10))}</span>
                  <button type="button" className={btnIcon} title="Abrir" onClick={() => openAttachment(a).catch(e => notifyError(e, 'Não foi possível abrir'))}><ExternalLink className="w-4 h-4" /></button>
                  <button type="button" className={btnIcon} title="Remover anexo" onClick={() => remove(a.id, a.nome)}><Trash2 className="w-4 h-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {onApprove && p.numero && (
          <div className="mt-3 flex flex-wrap items-center gap-2 p-2 rounded-xl bg-emerald-50 border border-emerald-200">
            <span className="text-xs text-emerald-800 flex-1">Recebeu o pedido de compra? Aprove o orçamento para liberar a execução e as parcelas a receber.</span>
            <button type="button" className={btnSuccess} onClick={onApprove}><CheckCircle2 className="w-4 h-4" /> Aprovar com o pedido {p.numero}</button>
          </div>
        )}
      </div>
    </div>
  );
};
