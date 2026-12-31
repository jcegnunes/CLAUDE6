/**
 * Importar a nota do fornecedor (XML, PDF ou foto): lê fornecedor, número, data, valor total e parcelas.
 * Em Compras cria o rascunho da compra; em Contas a pagar lança as parcelas direto.
 */
import React, { useRef, useState } from 'react';
import { AlertTriangle, Camera, FileUp, Loader2 } from 'lucide-react';
import { active, saveSupplier, upsertRecord } from '../repository';
import { batch } from '../store';
import { newPurchaseDraft } from '../erp';
import { duplicateEntry, duplicateOf, findSupplier, installmentsOf, notaDocumento, notaToEntries, type NotaLida } from '../nfeImport';
import { NOTA_ACCEPT, readNotaFile } from '../nfeReader';
import { addDays, dateBr, money, newId, round2, todayIso } from '../rules';
import type { Purchase } from '../types';
import { AccountSelect, CategorySelect, SaleSelect } from './pickers';
import { btnPrimary, btnSecondary, Field, inputCls, Modal, MoneyInput, notify, notifyError } from './ui';

type Mode = 'compra' | 'pagar';
const ORIGEM: Record<NotaLida['origem'], string> = { xml: 'XML da NF-e (leitura exata)', pdf: 'PDF do DANFE', ia: 'Leitura por IA', ocr: 'OCR no aparelho' };
const fmtDoc = (d?: string) => (d && d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : d || '');
/** avisos sobre itens não interessam: o lançamento é pelo valor total */
const avisosDoTotal = (a: string[]) => a.filter(x => !/item|soma dos itens|produtos \+ frete/i.test(x));

/** Celular ou tablet (tela de toque) ou tela estreita: mostra o botão que abre a câmera. */
const temCamera = () => typeof window !== 'undefined' && !!window.matchMedia
  && (window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(max-width: 639px)').matches);

/** Botões "Importar nota" e "Foto da nota". Compras: entrega o rascunho da compra. Contas a pagar: lança as parcelas. */
export const ImportNotaButtons: React.FC<{ mode?: Mode; onDraft?: (p: Partial<Purchase>) => void }> = ({ mode = 'compra', onDraft }) => {
  const file = useRef<HTMLInputElement>(null);
  const cam = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState('');
  const [nota, setNota] = useState<NotaLida | null>(null);
  const [camera] = useState(temCamera);
  const pick = async (f?: File) => {
    if (!f) return;
    setBusy('Lendo a nota...');
    try { setNota(await readNotaFile(f, { onStatus: setBusy })); } catch (e) { notifyError(e); } finally { setBusy(''); }
  };
  const input = (ref: React.RefObject<HTMLInputElement>, extra: Record<string, string> = {}) => (
    <input ref={ref} type="file" className="hidden" {...extra} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; pick(f); }} />
  );
  return (
    <>
      {input(file, { accept: NOTA_ACCEPT })}
      {input(cam, { accept: 'image/*', capture: 'environment' })}
      <button type="button" className={btnSecondary} disabled={!!busy} onClick={() => file.current?.click()} title="XML da NF-e, PDF do DANFE ou foto">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />} {busy || 'Importar nota'}
      </button>
      {camera && <button type="button" className={btnSecondary} disabled={!!busy} onClick={() => cam.current?.click()} title="Abre a câmera do celular para fotografar a nota"><Camera className="w-4 h-4" /> Foto da nota</button>}
      {nota && <ReviewNota mode={mode} nota={nota} onClose={() => setNota(null)} onDraft={p => { setNota(null); onDraft?.(p); }} />}
    </>
  );
};

const ReviewNota: React.FC<{ mode: Mode; nota: NotaLida; onClose: () => void; onDraft: (p: Partial<Purchase>) => void }> = ({ mode, nota, onClose, onDraft }) => {
  const pagar = mode === 'pagar';
  const [n, setN] = useState<NotaLida>(nota);
  const [descricao, setDescricao] = useState('');
  const sup = findSupplier(n.fornecedor);
  const [fin, setFin] = useState(() => {
    const cat = sup?.categoriaPadrao && active('categories').some(c => c.id === sup.categoriaPadrao) ? sup.categoriaPadrao : undefined;
    return { categoriaId: cat, contaId: active('accounts')[0]?.id, saleId: undefined as string | undefined, vencimento: addDays(nota.dataEmissao || todayIso(), 30) };
  });
  const set = (x: Partial<NotaLida>) => setN(p => ({ ...p, ...x }));
  const dupCompra = duplicateOf(n, sup?.id);
  const dupConta = duplicateEntry(n, sup?.id);
  const avisos = avisosDoTotal(n.avisos);
  const somaParcelas = round2(n.vencimentos.reduce((s, v) => s + v.valor, 0));
  const parcelasFecham = n.vencimentos.length > 0 && Math.abs(somaParcelas - n.valorTotal) <= 0.05;
  const descPadrao = `${notaDocumento(n) || 'Nota fiscal'} — ${n.fornecedor.nome || 'fornecedor'}`;

  const ensureSupplier = () => {
    if (sup) return sup.id;
    if (!n.fornecedor.nome.trim()) return undefined;
    const id = saveSupplier({ nome: n.fornecedor.nome.trim(), documento: n.fornecedor.cnpj || '', telefone: '', email: '' }).id;
    notify(`Fornecedor cadastrado: ${n.fornecedor.nome}`);
    return id;
  };

  const apply = () => {
    try {
      if (!(n.valorTotal > 0)) throw new Error('Informe o valor total da nota.');
      if (pagar && !parcelasFecham && !fin.vencimento) throw new Error('Informe o vencimento.');
      const supplierId = ensureSupplier();
      if (pagar) {
        const ents = notaToEntries(n, { ...fin, supplierId, descricao: descricao.trim() || descPadrao });
        batch(() => ents.forEach(e => upsertRecord('entries', e)));
        notify(ents.length > 1 ? `${ents.length} parcelas lançadas em Contas a pagar.` : 'Conta a pagar lançada.');
        onClose();
        return;
      }
      onDraft({
        ...newPurchaseDraft(), ...installmentsOf(n), supplierId, data: n.dataEmissao || newPurchaseDraft().data,
        itens: [{ id: newId(), descricao: descricao.trim() || descPadrao, unidade: 'un', quantidade: 1, custoUnitario: round2(n.valorTotal) }],
        frete: 0, desconto: 0, notaNumero: n.numero, notaSerie: n.serie, notaChave: n.chave
      });
    } catch (e) { notifyError(e); }
  };

  return (
    <Modal title="Conferir nota importada" onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={apply}>{pagar ? 'Lançar em Contas a pagar' : 'Criar compra'}</button></>}>
      <p className="text-[11px] text-slate-500 mb-3">{ORIGEM[n.origem]}. {pagar
        ? 'Lança a nota pelo valor total, uma conta por parcela da nota. Use Compras quando o material for para o estoque.'
        : 'A compra é lançada pelo valor total da nota. Confira antes; depois você escolhe o destino (estoque ou obra) e dá o recebimento.'}</p>
      {dupCompra && <div className="mb-3 p-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0" />Esta nota já foi lançada na compra {dupCompra.numero} ({dateBr(dupCompra.data)}).</div>}
      {dupConta && <div className="mb-3 p-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0" />Esta nota já está em Contas a pagar: "{dupConta.descricao}", vencimento {dateBr(dupConta.vencimento)}.</div>}
      {avisos.length > 0 && <ul className="mb-3 p-2 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 list-disc pl-6">{avisos.map((a, i) => <li key={i}>{a}</li>)}</ul>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Fornecedor" className="col-span-2" hint={sup ? `Cadastrado: ${sup.nome}` : n.fornecedor.nome ? 'Novo: será cadastrado' : undefined}>
          <input className={inputCls} value={n.fornecedor.nome} onChange={e => set({ fornecedor: { ...n.fornecedor, nome: e.target.value } })} />
        </Field>
        <Field label="CNPJ"><input className={inputCls} value={fmtDoc(n.fornecedor.cnpj)} onChange={e => set({ fornecedor: { ...n.fornecedor, cnpj: e.target.value.replace(/\D/g, '') || undefined } })} /></Field>
        <Field label="Emissão"><input type="date" className={inputCls} value={n.dataEmissao || ''} onChange={e => set({ dataEmissao: e.target.value || undefined })} /></Field>
        <Field label="Número"><input className={inputCls} value={n.numero || ''} onChange={e => set({ numero: e.target.value || undefined })} /></Field>
        <Field label="Série"><input className={inputCls} value={n.serie || ''} onChange={e => set({ serie: e.target.value || undefined })} /></Field>
        <Field label="Valor total da nota"><MoneyInput value={n.valorTotal} onChange={v => set({ valorTotal: v })} /></Field>
        {pagar && !parcelasFecham
          ? <Field label="Vencimento"><input type="date" className={inputCls} value={fin.vencimento} onChange={e => setFin(f => ({ ...f, vencimento: e.target.value }))} /></Field>
          : <div />}
        <Field label={pagar ? 'Descrição' : 'Descrição na compra'} className="col-span-2" hint="Vazio: número da nota e fornecedor">
          <input className={inputCls} value={descricao} onChange={e => setDescricao(e.target.value)} placeholder={descPadrao} />
        </Field>
        {pagar && <>
          <Field label="Categoria"><CategorySelect tipo="pagar" value={fin.categoriaId} onChange={id => setFin(f => ({ ...f, categoriaId: id || undefined }))} /></Field>
          <Field label="Conta"><AccountSelect value={fin.contaId} onChange={id => setFin(f => ({ ...f, contaId: id || undefined }))} /></Field>
          <Field label="Custo da obra (opcional)" className="col-span-2"><SaleSelect value={fin.saleId} onChange={id => setFin(f => ({ ...f, saleId: id || undefined }))} placeholder="Sem obra (despesa geral)" /></Field>
        </>}
        <Field label="Chave de acesso" className="col-span-2"><input className={`${inputCls} font-mono text-[11px]`} value={n.chave || ''} onChange={e => set({ chave: e.target.value.replace(/\D/g, '') || undefined })} /></Field>
      </div>
      {n.vencimentos.length > 0 && (
        <p className="text-xs text-slate-500 mt-3">
          {n.vencimentos.length} parcela(s) na nota: {n.vencimentos.map(v => `${dateBr(v.data)} ${money(v.valor)}`).join(' · ')}
          {!parcelasFecham && <span className="text-amber-700"> (soma {money(somaParcelas)} difere do total{pagar ? ': será lançada uma conta só, pelo total' : ''})</span>}
        </p>
      )}
    </Modal>
  );
};
