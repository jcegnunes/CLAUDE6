/** Compras a fornecedores: pedido, recebimento (estoque ou obra) e parcelas a pagar. */
import React, { useState } from 'react';
import { PackageCheck, Plus, ShoppingCart, Trash2, Undo2 } from 'lucide-react';
import { active, removeRecord, saleLabel, supplierName } from '../repository';
import { newPurchaseDraft, productPosition, purchaseEntries, receivePurchase, savePurchase, undoReceivePurchase } from '../erp';
import { PURCHASE_STATUS_COLOR, PURCHASE_STATUS_LABEL, purchaseTotals } from '../erpRules';
import { dateBr, money, newId, todayIso } from '../rules';
import type { Purchase, PurchaseItem, PurchaseStatus } from '../types';
import { AccountSelect, SaleSelect, SupplierSelect } from './pickers';
import { ImportNotaButtons } from './ImportNotaDialog';
import {
  Badge, btnIcon, btnPrimary, btnSecondary, btnSuccess, confirmAsk, EmptyState, Field, inputCls, matches, Modal, MoneyInput, notify, notifyError,
  NumberInput, PageHeader, SearchBox, Table, tdCls, thCls, useGestaoData
} from './ui';

export const PurchasesView: React.FC = () => {
  useGestaoData();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'' | PurchaseStatus>('');
  const [edit, setEdit] = useState<Partial<Purchase> | null>(null);
  const rows = active('purchases')
    .filter(p => (!status || p.status === status) && matches(q, p.numero, supplierName(p.supplierId), ...p.itens.map(i => i.descricao)))
    .sort((a, b) => b.data.localeCompare(a.data) || b.numero.localeCompare(a.numero));

  return (
    <div>
      <PageHeader title="Compras" subtitle="Pedido ao fornecedor. Ao receber: sem obra, os materiais entram no estoque; com obra, o custo vai direto para ela. As parcelas entram em Contas a pagar."
        actions={<><ImportNotaButtons onDraft={setEdit} /><button type="button" className={btnPrimary} onClick={() => setEdit(newPurchaseDraft())}><Plus className="w-4 h-4" /> Nova compra</button></>} />
      <div className="flex flex-wrap gap-2 mb-3">
        <SearchBox value={q} onChange={setQ} placeholder="Buscar compra, fornecedor ou item..." />
        <select className={`${inputCls} max-w-[180px]`} value={status} onChange={e => setStatus(e.target.value as typeof status)}>
          <option value="">Todas</option>
          {(Object.keys(PURCHASE_STATUS_LABEL) as PurchaseStatus[]).map(s => <option key={s} value={s}>{PURCHASE_STATUS_LABEL[s]}</option>)}
        </select>
      </div>
      {rows.length === 0 ? <EmptyState icon={ShoppingCart} title="Nenhuma compra" text="Registre os pedidos de material aos fornecedores." /> : (
        <Table head={<><th className={thCls}>Compra</th><th className={thCls}>Fornecedor</th><th className={thCls}>Destino</th><th className={thCls}>Situação</th><th className={`${thCls} text-right`}>Total</th></>}>
          {rows.map(p => (
            <tr key={p.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setEdit(p)}>
              <td className={tdCls}><b>{p.numero}</b><br /><span className="text-slate-400">{dateBr(p.data)} · {p.itens.length} item(ns){p.notaNumero ? ` · NF ${p.notaNumero}` : ''}</span></td>
              <td className={tdCls}>{supplierName(p.supplierId)}</td>
              <td className={tdCls}>{p.saleId ? saleLabel(p.saleId) : 'Estoque'}</td>
              <td className={tdCls}><Badge color={PURCHASE_STATUS_COLOR[p.status]}>{PURCHASE_STATUS_LABEL[p.status]}</Badge>{p.recebidoEm && <span className="block text-[10px] text-slate-400">em {dateBr(p.recebidoEm)}</span>}</td>
              <td className={`${tdCls} text-right font-semibold`}>{money(purchaseTotals(p).total)}</td>
            </tr>
          ))}
        </Table>
      )}
      {edit && <PurchaseForm initial={edit} onClose={() => setEdit(null)} />}
    </div>
  );
};

const emptyItem = (): PurchaseItem => ({ id: newId(), descricao: '', unidade: 'un', quantidade: 1, custoUnitario: 0 });

const PurchaseForm: React.FC<{ initial: Partial<Purchase>; onClose: () => void }> = ({ initial, onClose }) => {
  useGestaoData();
  const [p, setP] = useState<Partial<Purchase>>({ ...initial, itens: initial.itens?.length ? initial.itens : [emptyItem()] });
  const live = p.id ? active('purchases').find(x => x.id === p.id) : undefined;
  const status = live?.status || p.status || 'rascunho';
  const locked = status === 'recebido' || status === 'cancelado';
  const set = (x: Partial<Purchase>) => setP(prev => ({ ...prev, ...x }));
  const setItem = (id: string, x: Partial<PurchaseItem>) => set({ itens: (p.itens || []).map(i => (i.id === id ? { ...i, ...x } : i)) });
  const products = active('products').filter(x => x.ativo).sort((a, b) => a.nome.localeCompare(b.nome));
  const tot = purchaseTotals({ itens: p.itens || [], frete: p.frete, desconto: p.desconto });
  const itens = (p.itens || []).filter(i => i.descricao.trim() || i.productId);

  const persist = (extra: Partial<Purchase> = {}): Purchase => savePurchase({ ...p, ...extra, itens });
  const save = (st?: PurchaseStatus) => { try { persist(st ? { status: st } : {}); notify('Compra salva.'); onClose(); } catch (e) { notifyError(e); } };
  const receive = async () => {
    try {
      const saved = persist();
      const semMaterial = !saved.saleId && saved.itens.some(i => !i.productId);
      if (!(await confirmAsk('Receber a compra?', {
        okLabel: 'Receber',
        detail: `${saved.saleId ? `O custo vai para a obra ${saleLabel(saved.saleId)}.` : 'Os itens com material cadastrado entram no estoque.'}${semMaterial ? '\nItens sem material cadastrado não entram no estoque (só na conta a pagar).' : ''}\nSerão lançadas ${saved.parcelas || 1} parcela(s) em Contas a pagar.`
      }))) return;
      receivePurchase(saved);
      notify('Compra recebida.');
      onClose();
    } catch (e) { notifyError(e); }
  };
  const undo = async () => {
    if (!live) return;
    if (!(await confirmAsk('Desfazer o recebimento?', { detail: 'Remove as entradas no estoque e as parcelas a pagar (em aberto).', danger: true, okLabel: 'Desfazer' }))) return;
    try { undoReceivePurchase(live); notify('Recebimento desfeito.'); } catch (e) { notifyError(e); }
  };
  const del = async () => {
    if (!live) return;
    if (live.status === 'recebido') { notify('Desfaça o recebimento antes de excluir.', 'error'); return; }
    if (await confirmAsk('Excluir esta compra?', { danger: true, okLabel: 'Excluir' })) { removeRecord('purchases', live.id); onClose(); }
  };
  const ents = live ? purchaseEntries(live.id) : [];

  return (
    <Modal size="lg" title={`${p.numero ? `Compra ${p.numero}` : 'Nova compra'}${p.notaNumero ? ` — NF ${p.notaNumero}` : ''}`} onClose={onClose}
      footer={<>
        {live && !locked && <button type="button" className={`${btnSecondary} mr-auto text-red-700`} onClick={del}><Trash2 className="w-4 h-4" /> Excluir</button>}
        {live?.status === 'recebido' && <button type="button" className={`${btnSecondary} mr-auto`} onClick={undo}><Undo2 className="w-4 h-4" /> Desfazer recebimento</button>}
        <button type="button" className={btnSecondary} onClick={onClose}>Fechar</button>
        {!locked && <button type="button" className={btnSecondary} onClick={() => save(status === 'rascunho' ? 'enviado' : undefined)}>{status === 'rascunho' ? 'Salvar como enviado' : 'Salvar'}</button>}
        {!locked && <button type="button" className={btnSuccess} onClick={receive}><PackageCheck className="w-4 h-4" /> Receber</button>}
      </>}>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <Field label="Fornecedor" className="col-span-2"><SupplierSelect value={p.supplierId} onChange={v => set({ supplierId: v || undefined })} /></Field>
        <Field label="Data"><input type="date" disabled={locked} className={inputCls} value={p.data || todayIso()} onChange={e => set({ data: e.target.value })} /></Field>
        <Field label="Previsão de entrega"><input type="date" disabled={locked} className={inputCls} value={p.previsaoEntrega || ''} onChange={e => set({ previsaoEntrega: e.target.value || undefined })} /></Field>
        <Field label="Destino" className="col-span-2 sm:col-span-4" hint="Sem obra: entra no estoque. Com obra: vai direto para o custo dela.">
          {locked ? <input disabled className={inputCls} value={p.saleId ? saleLabel(p.saleId) : 'Estoque'} /> : <SaleSelect value={p.saleId} onChange={v => set({ saleId: v || undefined })} placeholder="Estoque (sem obra)" />}
        </Field>
      </div>

      <table className="w-full mb-2">
        <thead><tr><th className={thCls}>Material / descrição</th><th className={`${thCls} w-20`}>Un.</th><th className={`${thCls} w-24 text-right`}>Qtd.</th><th className={`${thCls} w-32 text-right`}>Custo un.</th><th className={`${thCls} w-28 text-right`}>Total</th><th className={`${thCls} w-8`}></th></tr></thead>
        <tbody>
          {(p.itens || []).map(i => (
            <tr key={i.id}>
              <td className={tdCls}>
                {!locked && (
                  <select className={`${inputCls} mb-1`} value={i.productId || ''} onChange={e => {
                    const prod = products.find(x => x.id === e.target.value);
                    setItem(i.id, prod ? { productId: prod.id, descricao: prod.nome, unidade: prod.unidade, custoUnitario: i.custoUnitario || productPosition(prod).custoMedio } : { productId: undefined });
                  }}>
                    <option value="">Item avulso (sem estoque)</option>
                    {products.map(x => <option key={x.id} value={x.id}>{x.codigo} — {x.nome}</option>)}
                  </select>
                )}
                <input disabled={locked} className={inputCls} value={i.descricao} onChange={e => setItem(i.id, { descricao: e.target.value })} placeholder="Descrição" />
              </td>
              <td className={tdCls}><input disabled={locked} className={inputCls} value={i.unidade} onChange={e => setItem(i.id, { unidade: e.target.value })} /></td>
              <td className={tdCls}>{locked ? i.quantidade : <NumberInput value={i.quantidade} min={0} step={0.01} onChange={n => setItem(i.id, { quantidade: n })} />}</td>
              <td className={tdCls}><MoneyInput disabled={locked} value={i.custoUnitario} onChange={n => setItem(i.id, { custoUnitario: n })} /></td>
              <td className={`${tdCls} text-right`}>{money(i.quantidade * i.custoUnitario)}</td>
              <td className={tdCls}>{!locked && <button type="button" className={btnIcon} onClick={() => set({ itens: (p.itens || []).filter(x => x.id !== i.id) })}><Trash2 className="w-4 h-4" /></button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!locked && <button type="button" className={`${btnSecondary} mb-4`} onClick={() => set({ itens: [...(p.itens || []), emptyItem()] })}><Plus className="w-4 h-4" /> Item</button>}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Field label="Frete" hint="Rateado no custo dos materiais"><MoneyInput disabled={locked} value={p.frete || 0} onChange={n => set({ frete: n })} /></Field>
        <Field label="Desconto"><MoneyInput disabled={locked} value={p.desconto || 0} onChange={n => set({ desconto: n })} /></Field>
        <Field label="Parcelas"><NumberInput value={p.parcelas || 1} min={1} onChange={n => set({ parcelas: Math.max(1, Math.floor(n)) })} /></Field>
        <Field label="Intervalo (dias)"><NumberInput value={p.intervaloDias || 30} min={1} onChange={n => set({ intervaloDias: Math.max(1, Math.floor(n)) })} /></Field>
        <Field label="1º vencimento" hint="Vazio: recebimento + intervalo"><input type="date" disabled={locked} className={inputCls} value={p.primeiroVencimento || ''} onChange={e => set({ primeiroVencimento: e.target.value || undefined })} /></Field>
        <Field label="Conta de pagamento"><AccountSelect value={p.contaId} onChange={v => set({ contaId: v || undefined })} /></Field>
        <div className="col-span-2 flex items-end justify-end text-sm">Total: <b className="ml-2 text-lg">{money(tot.total)}</b></div>
        <Field label="Observações" className="col-span-2 sm:col-span-4"><textarea rows={2} className={inputCls} value={p.observacoes || ''} onChange={e => set({ observacoes: e.target.value })} /></Field>
      </div>
      {ents.length > 0 && (
        <p className="text-xs text-slate-500 mt-3">Parcelas: {ents.sort((a, b) => a.vencimento.localeCompare(b.vencimento)).map(e => `${dateBr(e.vencimento)} ${money(e.valor)}${e.pagoEm ? ' (paga)' : ''}`).join(' · ')}</p>
      )}
    </Modal>
  );
};
