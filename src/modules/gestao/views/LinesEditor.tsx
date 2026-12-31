/**
 * Itens do orçamento em dois blocos: Serviços (catálogo ou avulsos) e Materiais.
 * Cada bloco tem o próprio subtotal; desconto e total valem para o orçamento todo.
 */
import React from 'react';
import { Package, Plus, Trash2, Wrench } from 'lucide-react';
import { active } from '../repository';
import { directCost, docTotals, lineKind, lineTotal, money, newId, pct } from '../rules';
import type { LineKind, QuoteLine } from '../types';
import { btnIcon, btnSecondary, inputCls, inputSm, MoneyInput, NumberInput, tdCls, thCls } from './ui';

const KIND_INFO: Record<LineKind, { title: string; icon: React.ElementType; band: string; empty: string; unit: string }> = {
  servico: { title: 'Serviços', icon: Wrench, band: 'bg-blue-50 text-blue-800 border-blue-200', empty: 'Nenhum serviço. Escolha do catálogo ou inclua um serviço avulso.', unit: 'serviço' },
  material: { title: 'Materiais', icon: Package, band: 'bg-orange-50 text-orange-800 border-orange-200', empty: 'Nenhum material.', unit: 'un' }
};

/** Altura da caixa de descrição: 3 a 8 linhas, conforme o texto (~60 caracteres por linha). */
const descRows = (t = '') => Math.min(8, Math.max(3, t.split('\n').reduce((n, ln) => n + Math.max(1, Math.ceil(ln.length / 60)), 0)));

/** Linha sem nada preenchido (descrição, preço ou serviço do catálogo). */
export const lineVazia = (l: QuoteLine) => !l.serviceId && !(l.descricao || '').trim() && !(Number(l.precoUnitario) > 0);

const LinesBlock: React.FC<{ kind: LineKind; lines: QuoteLine[]; all: QuoteLine[]; onChange: (l: QuoteLine[]) => void; readOnly?: boolean }> = ({ kind, lines, all, onChange, readOnly }) => {
  const info = KIND_INFO[kind];
  const Icon = info.icon;
  const services = active('services').filter(s => s.ativo !== false);
  // id fixo da linha em branco: ao virar item mantém o foco na caixa enquanto digita
  const NOVA = React.useRef(newId()).current;
  const add = (l: Omit<QuoteLine, 'id' | 'tipo'>) => onChange([...all, { id: newId(), tipo: kind, ...l }]);
  // sem serviços: uma linha em branco já pronta para digitar (vira item ao editar)
  const rows: QuoteLine[] = kind === 'servico' && !readOnly && lines.length === 0
    ? [{ id: NOVA, tipo: kind, descricao: '', unidade: info.unit, quantidade: 1, precoUnitario: 0, custoUnitario: 0 }] : lines;
  const set = (id: string, patch: Partial<QuoteLine>) => (id === NOVA && !all.some(l => l.id === NOVA)
    ? onChange([...all, { ...rows[0], ...patch }])
    : onChange(all.map(l => (l.id === id ? { ...l, ...patch } : l))));
  const subtotal = lines.reduce((s, l) => s + lineTotal(l), 0);
  const addBlank = () => add({ descricao: '', unidade: info.unit, quantidade: 1, precoUnitario: 0, custoUnitario: 0 });
  // sem materiais: só o botão (a tabela aparece quando houver item)
  if (kind === 'material' && lines.length === 0) {
    if (readOnly) return null;
    return <div className="mb-3"><button type="button" className={btnSecondary} onClick={addBlank}><Plus className="w-4 h-4" /> Material</button></div>;
  }

  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden mb-3">
      <div className={`flex items-center justify-between px-3 py-2 border-b text-xs font-extrabold uppercase tracking-wide ${info.band}`}>
        <span className="flex items-center gap-1.5"><Icon className="w-4 h-4" /> {info.title}</span>
        <span>Subtotal {money(subtotal)}</span>
      </div>
      {/* celular: cada item vira um cartão com os campos empilhados (sem rolar para o lado) */}
      <div className="md:hidden divide-y divide-slate-200">
        {rows.map(l => (
          <div key={l.id} className="p-2 space-y-2">
            <label className="block">
              <span className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Descrição</span>
              {readOnly ? <span className="text-xs whitespace-pre-line">{l.descricao}</span> : <textarea className={`${inputCls} resize-y min-h-[4.5rem]`} rows={descRows(l.descricao)} value={l.descricao} onChange={e => set(l.id, { descricao: e.target.value })} placeholder={kind === 'servico' ? 'Descreva o serviço...' : 'Descreva o material...'} />}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Un.</span>
                {readOnly ? <span className="text-xs">{l.unidade}</span> : <input className={inputCls} value={l.unidade} onChange={e => set(l.id, { unidade: e.target.value })} />}</label>
              <label className="block"><span className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Qtd.</span>
                {readOnly ? <span className="text-xs">{l.quantidade}</span> : <NumberInput value={l.quantidade} step={0.5} min={0} onChange={n => set(l.id, { quantidade: n })} />}</label>
              <label className="block"><span className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Custo unit.</span>
                {readOnly ? <span className="text-xs text-slate-500">{money(l.custoUnitario)}</span> : <MoneyInput value={l.custoUnitario} onChange={n => set(l.id, { custoUnitario: n })} />}</label>
              <label className="block"><span className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Preço unit.</span>
                {readOnly ? <span className="text-xs">{money(l.precoUnitario)}</span> : <MoneyInput value={l.precoUnitario} onChange={n => set(l.id, { precoUnitario: n })} />}</label>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs">Total: <b>{money(lineTotal(l))}</b></span>
              {!readOnly && (l.id !== NOVA || lines.length > 0) && <button type="button" className={btnIcon} onClick={() => onChange(all.filter(x => x.id !== l.id))} aria-label="Remover item"><Trash2 className="w-4 h-4" /></button>}
            </div>
          </div>
        ))}
        {rows.length === 0 && <p className="text-xs text-center text-slate-400 py-4">{info.empty}</p>}
      </div>
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full min-w-[860px]">
          <thead>
            <tr>
              <th className={`${thCls} min-w-[320px]`}>Descrição</th>
              <th className={`${thCls} w-20`}>Un.</th>
              <th className={`${thCls} w-20 text-right`}>Qtd.</th>
              <th className={`${thCls} w-28 text-right`}>Custo unit.</th>
              <th className={`${thCls} w-28 text-right`}>Preço unit.</th>
              <th className={`${thCls} w-28 text-right`}>Total</th>
              {!readOnly && <th className={`${thCls} w-10`} />}
            </tr>
          </thead>
          <tbody>
            {rows.map(l => (
              <tr key={l.id}>
                <td className={`${tdCls} align-top`}>{readOnly ? <span className="whitespace-pre-line">{l.descricao}</span> : <textarea className={`${inputCls} resize-y min-h-[4.5rem]`} rows={descRows(l.descricao)} value={l.descricao} onChange={e => set(l.id, { descricao: e.target.value })} placeholder={kind === 'servico' ? 'Descreva o serviço...' : 'Descreva o material...'} />}</td>
                <td className={`${tdCls} align-top`}>{readOnly ? l.unidade : <input className={inputCls} value={l.unidade} onChange={e => set(l.id, { unidade: e.target.value })} />}</td>
                <td className={`${tdCls} align-top text-right`}>{readOnly ? l.quantidade : <NumberInput value={l.quantidade} step={0.5} min={0} onChange={n => set(l.id, { quantidade: n })} />}</td>
                <td className={`${tdCls} align-top text-right text-slate-500`}>{readOnly ? money(l.custoUnitario) : <MoneyInput value={l.custoUnitario} onChange={n => set(l.id, { custoUnitario: n })} />}</td>
                <td className={`${tdCls} align-top text-right`}>{readOnly ? money(l.precoUnitario) : <MoneyInput value={l.precoUnitario} onChange={n => set(l.id, { precoUnitario: n })} />}</td>
                <td className={`${tdCls} align-top text-right font-bold pt-3`}>{money(lineTotal(l))}</td>
                {!readOnly && <td className={`${tdCls} align-top`}>{(l.id !== NOVA || lines.length > 0) && <button type="button" className={btnIcon} onClick={() => onChange(all.filter(x => x.id !== l.id))} aria-label="Remover item"><Trash2 className="w-4 h-4" /></button>}</td>}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className={`${tdCls} text-center text-slate-400 py-4`}>{info.empty}</td></tr>}
          </tbody>
        </table>
      </div>
      {!readOnly && (
        <div className="flex flex-wrap gap-2 p-2 bg-slate-50 border-t border-slate-200">
          {kind === 'servico' && (
            <select className={`${inputSm} w-full sm:w-72`} value="" onChange={e => {
              const s = services.find(x => x.id === e.target.value);
              if (!s) return;
              const item = { serviceId: s.id, descricao: s.nome + (s.descricao ? ` — ${s.descricao}` : ''), unidade: s.unidade, quantidade: 1, precoUnitario: s.precoVenda, custoUnitario: directCost(s.costItems) };
              // preenche a linha em branco (a do início ou uma ainda vazia); senão inclui outra
              const vazia = rows.find(lineVazia);
              if (vazia) set(vazia.id, item); else add(item);
            }}>
              <option value="">+ Serviço do catálogo...</option>
              {services.map(s => <option key={s.id} value={s.id}>{s.codigo} — {s.nome} ({money(s.precoVenda)})</option>)}
            </select>
          )}
          <button type="button" className={btnSecondary} onClick={addBlank}>
            <Plus className="w-4 h-4" /> {kind === 'servico' ? 'Serviço avulso' : 'Material'}
          </button>
        </div>
      )}
    </div>
  );
};

/** Itens (serviços e materiais), sem os totais: use LinesTotals onde quiser mostrá-los. */
export const LinesEditor: React.FC<{ lines: QuoteLine[]; onChange: (l: QuoteLine[]) => void; readOnly?: boolean }> = ({ lines, onChange, readOnly }) => (
  <div>
    <LinesBlock kind="servico" lines={lines.filter(l => lineKind(l) === 'servico')} all={lines} onChange={onChange} readOnly={readOnly} />
    <LinesBlock kind="material" lines={lines.filter(l => lineKind(l) === 'material')} all={lines} onChange={onChange} readOnly={readOnly} />
  </div>
);

/** Totais, desconto e margem do orçamento. */
export const LinesTotals: React.FC<{ lines: QuoteLine[]; desconto: number; onDesconto: (n: number) => void; readOnly?: boolean }> = ({ lines, desconto, onDesconto, readOnly }) => {
  const t = docTotals(lines, desconto);
  return (
    <div>
      <div className="flex justify-end">
        <div className="w-full sm:w-80 text-xs space-y-1">
          <div className="flex justify-between"><span className="text-slate-500">Total de serviços</span><span className="font-semibold">{money(t.servicos)}</span></div>
          <div className="flex justify-between"><span className="text-slate-500">Total de materiais</span><span className="font-semibold">{money(t.materiais)}</span></div>
          <div className="flex justify-between items-center gap-2"><span className="text-slate-500">Desconto (R$)</span>
            {readOnly ? <span>{money(t.desconto)}</span> : <MoneyInput className="w-32" value={desconto} onChange={onDesconto} />}
          </div>
          <div className="flex justify-between text-sm border-t border-slate-200 pt-1"><span className="font-bold">Total do orçamento</span><span className="font-extrabold text-blue-700">{money(t.total)}</span></div>
          <div className="flex justify-between text-slate-500"><span>Custo direto estimado</span><span>{money(t.custo)}</span></div>
          <div className={`flex justify-between font-semibold ${t.margemPct < 15 ? 'text-red-600' : 'text-emerald-700'}`}><span>Margem bruta</span><span>{money(t.margem)} ({pct(t.margemPct)})</span></div>
        </div>
      </div>
    </div>
  );
};
