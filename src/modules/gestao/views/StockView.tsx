/** Materiais e estoque: cadastro, saldo, custo médio, movimentos e saída para obra. */
import React, { useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Package, Pencil, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { active, removeRecord, saleLabel } from '../repository';
import { lowStock, productMoves, productPosition, saveProduct, saveStockMove, stockValue } from '../erp';
import { moveValue, STOCK_MOVE_LABEL } from '../erpRules';
import { dateBr, money, todayIso } from '../rules';
import type { Product, StockMove, StockMoveKind } from '../types';
import { SaleSelect, SupplierSelect } from './pickers';
import {
  Badge, btnIcon, btnPrimary, btnSecondary, confirmAsk, EmptyState, Field, inputCls, matches, Modal, MoneyInput, notify, notifyError,
  NumberInput, PageHeader, SearchBox, StatCard, Table, tdCls, thCls, useGestaoData
} from './ui';

export const StockView: React.FC = () => {
  useGestaoData();
  const [q, setQ] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [edit, setEdit] = useState<Partial<Product> | null>(null);
  const [move, setMove] = useState<{ product: Product; tipo: StockMoveKind } | null>(null);
  const [hist, setHist] = useState<Product | null>(null);
  const low = lowStock();
  const lowIds = new Set(low.map(l => l.product.id));
  const rows = active('products')
    .filter(p => matches(q, p.nome, p.codigo, p.categoria) && (!onlyLow || lowIds.has(p.id)))
    .sort((a, b) => a.nome.localeCompare(b.nome))
    .map(p => ({ p, pos: productPosition(p) }));

  return (
    <div>
      <PageHeader title="Materiais e estoque" subtitle="Entradas pelas compras recebidas (com frete rateado), saídas para as obras pelo custo médio."
        actions={<button type="button" className={btnPrimary} onClick={() => setEdit({ unidade: 'un', estoqueMinimo: 0, custoReferencia: 0, ativo: true })}><Plus className="w-4 h-4" /> Novo material</button>} />
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
        <StatCard label="Valor em estoque" value={money(stockValue())} hint="saldo × custo médio" />
        <StatCard label="Materiais" value={String(active('products').filter(p => p.ativo).length)} />
        <StatCard label="Abaixo do mínimo" value={String(low.length)} tone={low.length ? 'amber' : 'slate'} onClick={low.length ? () => setOnlyLow(v => !v) : undefined} hint={low.length ? (onlyLow ? 'mostrando só esses' : 'clique para filtrar') : undefined} />
      </div>
      <div className="flex flex-wrap gap-2 mb-3"><SearchBox value={q} onChange={setQ} placeholder="Buscar material..." /></div>
      {rows.length === 0 ? <EmptyState icon={Package} title="Nenhum material" text="Cadastre os materiais que você guarda em estoque (cabos, hastes, conectores...)." /> : (
        <Table head={<><th className={thCls}>Material</th><th className={`${thCls} text-right`}>Saldo</th><th className={`${thCls} text-right`}>Mínimo</th><th className={`${thCls} text-right`}>Custo médio</th><th className={`${thCls} text-right`}>Valor</th><th className={thCls}></th></>}>
          {rows.map(({ p, pos }) => (
            <tr key={p.id} className={p.ativo ? '' : 'opacity-50'}>
              <td className={tdCls}><button type="button" className="text-left hover:underline" onClick={() => setHist(p)}><b>{p.nome}</b></button><br /><span className="text-slate-400">{p.codigo}{p.localizacao ? ` · ${p.localizacao}` : ''}</span></td>
              <td className={`${tdCls} text-right font-semibold`}>{pos.saldo} {p.unidade} {lowIds.has(p.id) && <Badge color="amber">repor</Badge>}</td>
              <td className={`${tdCls} text-right`}>{p.estoqueMinimo || '—'}</td>
              <td className={`${tdCls} text-right`}>{money(pos.custoMedio)}</td>
              <td className={`${tdCls} text-right`}>{money(pos.valor)}</td>
              <td className={`${tdCls} text-right whitespace-nowrap`}>
                <button type="button" className={btnIcon} title="Entrada avulsa" onClick={() => setMove({ product: p, tipo: 'entrada' })}><ArrowDownToLine className="w-4 h-4" /></button>
                <button type="button" className={btnIcon} title="Saída para obra" onClick={() => setMove({ product: p, tipo: 'saida' })}><ArrowUpFromLine className="w-4 h-4" /></button>
                <button type="button" className={btnIcon} title="Ajuste de inventário" onClick={() => setMove({ product: p, tipo: 'ajuste' })}><SlidersHorizontal className="w-4 h-4" /></button>
                <button type="button" className={btnIcon} title="Editar" onClick={() => setEdit(p)}><Pencil className="w-4 h-4" /></button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      {edit && <ProductForm initial={edit} onClose={() => setEdit(null)} />}
      {move && <MoveForm product={move.product} tipo={move.tipo} onClose={() => setMove(null)} />}
      {hist && <MovesModal product={hist} onClose={() => setHist(null)} />}
    </div>
  );
};

const ProductForm: React.FC<{ initial: Partial<Product>; onClose: () => void }> = ({ initial, onClose }) => {
  const [p, setP] = useState<Partial<Product>>(initial);
  const set = (x: Partial<Product>) => setP(prev => ({ ...prev, ...x }));
  const save = () => { try { saveProduct(p); notify('Material salvo.'); onClose(); } catch (e) { notifyError(e); } };
  const del = async () => {
    if (!p.id) return;
    if (productMoves(p.id).length) { notify('Este material tem movimentos: desative em vez de excluir.', 'error'); return; }
    if (await confirmAsk('Excluir este material?', { danger: true, okLabel: 'Excluir' })) { removeRecord('products', p.id); onClose(); }
  };
  return (
    <Modal title={p.id ? `Material ${p.codigo || ''}` : 'Novo material'} onClose={onClose}
      footer={<>{p.id && <button type="button" className={`${btnSecondary} mr-auto text-red-700`} onClick={del}><Trash2 className="w-4 h-4" /> Excluir</button>}<button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Salvar</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nome" className="col-span-2"><input autoFocus className={inputCls} value={p.nome || ''} onChange={e => set({ nome: e.target.value })} placeholder="Ex.: Cabo de cobre nu 50 mm²" /></Field>
        <Field label="Código" hint="Vazio: gera automático"><input className={inputCls} value={p.codigo || ''} onChange={e => set({ codigo: e.target.value })} /></Field>
        <Field label="Unidade"><input className={inputCls} value={p.unidade || ''} onChange={e => set({ unidade: e.target.value })} placeholder="m, un, kg..." /></Field>
        <Field label="Estoque mínimo"><NumberInput value={p.estoqueMinimo || 0} min={0} step={0.01} onChange={n => set({ estoqueMinimo: n })} /></Field>
        <Field label="Custo de referência" hint="Usado até a primeira entrada"><MoneyInput value={p.custoReferencia || 0} onChange={n => set({ custoReferencia: n })} /></Field>
        <Field label="Categoria"><input className={inputCls} value={p.categoria || ''} onChange={e => set({ categoria: e.target.value })} placeholder="SPDA, subestação..." /></Field>
        <Field label="Localização"><input className={inputCls} value={p.localizacao || ''} onChange={e => set({ localizacao: e.target.value })} placeholder="Prateleira, depósito..." /></Field>
        <Field label="Fornecedor habitual" className="col-span-2"><SupplierSelect value={p.fornecedorId} onChange={v => set({ fornecedorId: v || undefined })} /></Field>
        <label className="flex items-center gap-2 text-xs col-span-2"><input type="checkbox" checked={p.ativo !== false} onChange={e => set({ ativo: e.target.checked })} /> Ativo</label>
      </div>
    </Modal>
  );
};

const MoveForm: React.FC<{ product: Product; tipo: StockMoveKind; onClose: () => void }> = ({ product, tipo, onClose }) => {
  const pos = productPosition(product);
  const [m, setM] = useState<Partial<StockMove>>({ productId: product.id, tipo, data: todayIso(), quantidade: tipo === 'ajuste' ? 0 : 1, custoUnitario: tipo === 'entrada' ? pos.custoMedio : 0 });
  const [contado, setContado] = useState(pos.saldo);
  const set = (x: Partial<StockMove>) => setM(prev => ({ ...prev, ...x }));
  const save = () => {
    try {
      const data = tipo === 'ajuste' ? { ...m, quantidade: Math.round((contado - pos.saldo) * 1000) / 1000 } : m;
      if (tipo === 'ajuste' && !data.quantidade) { notify('O saldo contado é igual ao do sistema.'); onClose(); return; }
      if (tipo === 'saida' && !m.saleId) { notify('Escolha a obra que recebe o material.', 'error'); return; }
      saveStockMove(data);
      notify(`${STOCK_MOVE_LABEL[tipo]} lançada.`);
      onClose();
    } catch (e) { notifyError(e); }
  };
  return (
    <Modal title={`${STOCK_MOVE_LABEL[tipo]} — ${product.nome}`} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Lançar</button></>}>
      <p className="text-xs text-slate-500 mb-3">Saldo atual: <b>{pos.saldo} {product.unidade}</b> · custo médio {money(pos.custoMedio)}</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Data"><input type="date" className={inputCls} value={m.data || ''} onChange={e => set({ data: e.target.value })} /></Field>
        {tipo === 'ajuste'
          ? <Field label={`Saldo contado (${product.unidade})`} hint={`Diferença: ${Math.round((contado - pos.saldo) * 1000) / 1000}`}><NumberInput value={contado} step={0.01} onChange={setContado} /></Field>
          : <Field label={`Quantidade (${product.unidade})`}><NumberInput value={m.quantidade || 0} min={0} step={0.01} onChange={n => set({ quantidade: n })} /></Field>}
        {tipo === 'entrada' && <Field label="Custo unitário"><MoneyInput value={m.custoUnitario || 0} onChange={n => set({ custoUnitario: n })} /></Field>}
        {tipo === 'saida' && <Field label="Obra" className="col-span-2"><SaleSelect value={m.saleId} onChange={v => set({ saleId: v || undefined })} placeholder="Escolha a obra..." /></Field>}
        <Field label="Observação" className="col-span-2"><input className={inputCls} value={m.observacao || ''} onChange={e => set({ observacao: e.target.value })} /></Field>
      </div>
      {tipo === 'saida' && <p className="text-[11px] text-slate-500 mt-3">O valor ({money((m.quantidade || 0) * pos.custoMedio)}) entra no custo real da obra.</p>}
      {tipo === 'entrada' && <p className="text-[11px] text-slate-500 mt-3">Para material comprado, prefira receber a <b>Compra</b>: ela lança a entrada e a conta a pagar juntas.</p>}
    </Modal>
  );
};

const MovesModal: React.FC<{ product: Product; onClose: () => void }> = ({ product, onClose }) => {
  useGestaoData();
  const moves = productMoves(product.id).sort((a, b) => b.data.localeCompare(a.data) || b.createdAt.localeCompare(a.createdAt));
  const del = async (m: StockMove) => {
    if (m.purchaseId) { notify('Movimento de compra: desfaça o recebimento na tela de Compras.', 'error'); return; }
    if (await confirmAsk('Excluir este movimento?', { danger: true, okLabel: 'Excluir' })) removeRecord('stockMoves', m.id);
  };
  return (
    <Modal title={`Movimentos — ${product.nome}`} onClose={onClose} size="lg">
      {moves.length === 0 ? <p className="text-xs text-slate-400">Nenhum movimento.</p> : (
        <table className="w-full"><thead><tr><th className={thCls}>Data</th><th className={thCls}>Tipo</th><th className={`${thCls} text-right`}>Qtd.</th><th className={`${thCls} text-right`}>Custo un.</th><th className={`${thCls} text-right`}>Valor</th><th className={thCls}>Destino / obs.</th><th className={thCls}></th></tr></thead>
          <tbody>
            {moves.map(m => (
              <tr key={m.id}>
                <td className={tdCls}>{dateBr(m.data)}</td>
                <td className={tdCls}><Badge color={m.tipo === 'entrada' ? 'green' : m.tipo === 'saida' ? 'orange' : 'slate'}>{STOCK_MOVE_LABEL[m.tipo]}</Badge></td>
                <td className={`${tdCls} text-right`}>{m.tipo === 'saida' ? '−' : m.quantidade > 0 && m.tipo === 'ajuste' ? '+' : ''}{m.quantidade}</td>
                <td className={`${tdCls} text-right`}>{money(m.custoUnitario)}</td>
                <td className={`${tdCls} text-right`}>{money(moveValue(m))}</td>
                <td className={tdCls}>{m.saleId ? saleLabel(m.saleId) : ''}{m.observacao ? <span className="text-slate-400"> {m.observacao}</span> : ''}</td>
                <td className={tdCls}><button type="button" className={btnIcon} title="Excluir" onClick={() => del(m)}><Trash2 className="w-4 h-4" /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
};
