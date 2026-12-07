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

const LinesBlock: React.FC<{ kind: LineKind; lines: QuoteLine[]; all: QuoteLine[]; onChange: (l: QuoteLine[]) => void; readOnly?: boolean }> = ({ kind, lines, all, onChange, readOnly }) => {
  const info = KIND_INFO[kind];
  const Icon = info.icon;
  const services = active('services').filter(s => s.ativo !== false);
  const set = (id: string, patch: Partial<QuoteLine>) => onChange(all.map(l => (l.id === id ? { ...l, ...patch } : l)));
  const add = (l: Omit<QuoteLine, 'id' | 'tipo'>) => onChange([...all, { id: newId(), tipo: kind, ...l }]);
  const subtotal = lines.reduce((s, l) => s + lineTotal(l), 0);

  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden mb-3">
      <div className={`flex items-center justify-between px-3 py-2 border-b text-xs font-extrabold uppercase tracking-wide ${info.band}`}>
        <span className="flex items-center gap-1.5"><Icon className="w-4 h-4" /> {info.title}</span>
        <span>Subtotal {money(subtotal)}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px]">
          <thead>
            <tr>
              <th className={thCls}>Descrição</th>
              <th className={`${thCls} w-20`}>Un.</th>
              <th className={`${thCls} w-20 text-right`}>Qtd.</th>
              <th className={`${thCls} w-28 text-right`}>Custo unit.</th>
              <th className={`${thCls} w-28 text-right`}>Preço unit.</th>
              <th className={`${thCls} w-28 text-right`}>Total</th>
              {!readOnly && <th className={`${thCls} w-10`} />}
            </tr>
          </thead>
          <tbody>
            {lines.map(l => (
              <tr key={l.id}>
                <td className={tdCls}>{readOnly ? l.descricao : <input className={inputCls} value={l.descricao} onChange={e => set(l.id, { descricao: e.target.value })} />}</td>
                <td className={tdCls}>{readOnly ? l.unidade : <input className={inputCls} value={l.unidade} onChange={e => set(l.id, { unidade: e.target.value })} />}</td>
                <td className={`${tdCls} text-right`}>{readOnly ? l.quantidade : <NumberInput value={l.quantidade} step={0.5} min={0} onChange={n => set(l.id, { quantidade: n })} />}</td>
                <td className={`${tdCls} text-right text-slate-500`}>{readOnly ? money(l.custoUnitario) : <MoneyInput value={l.custoUnitario} onChange={n => set(l.id, { custoUnitario: n })} />}</td>
                <td className={`${tdCls} text-right`}>{readOnly ? money(l.precoUnitario) : <MoneyInput value={l.precoUnitario} onChange={n => set(l.id, { precoUnitario: n })} />}</td>
                <td className={`${tdCls} text-right font-bold`}>{money(lineTotal(l))}</td>
                {!readOnly && <td className={tdCls}><button type="button" className={btnIcon} onClick={() => onChange(all.filter(x => x.id !== l.id))} aria-label="Remover item"><Trash2 className="w-4 h-4" /></button></td>}
              </tr>
            ))}
            {lines.length === 0 && <tr><td colSpan={7} className={`${tdCls} text-center text-slate-400 py-4`}>{info.empty}</td></tr>}
          </tbody>
        </table>
      </div>
      {!readOnly && (
        <div className="flex flex-wrap gap-2 p-2 bg-slate-50 border-t border-slate-200">
          {kind === 'servico' && (
            <select className={`${inputSm} w-72`} value="" onChange={e => {
              const s = services.find(x => x.id === e.target.value);
              if (s) add({ serviceId: s.id, descricao: s.nome + (s.descricao ? ` — ${s.descricao}` : ''), unidade: s.unidade, quantidade: 1, precoUnitario: s.precoVenda, custoUnitario: directCost(s.costItems) });
            }}>
              <option value="">+ Serviço do catálogo...</option>
              {services.map(s => <option key={s.id} value={s.id}>{s.codigo} — {s.nome} ({money(s.precoVenda)})</option>)}
            </select>
          )}
          <button type="button" className={btnSecondary} onClick={() => add({ descricao: '', unidade: info.unit, quantidade: 1, precoUnitario: 0, custoUnitario: 0 })}>
            <Plus className="w-4 h-4" /> {kind === 'servico' ? 'Serviço avulso' : 'Material'}
          </button>
        </div>
      )}
    </div>
  );
};

export const LinesEditor: React.FC<{ lines: QuoteLine[]; onChange: (l: QuoteLine[]) => void; desconto: number; onDesconto: (n: number) => void; readOnly?: boolean }> = ({ lines, onChange, desconto, onDesconto, readOnly }) => {
  const t = docTotals(lines, desconto);
  return (
    <div>
      <LinesBlock kind="servico" lines={lines.filter(l => lineKind(l) === 'servico')} all={lines} onChange={onChange} readOnly={readOnly} />
      <LinesBlock kind="material" lines={lines.filter(l => lineKind(l) === 'material')} all={lines} onChange={onChange} readOnly={readOnly} />
      <div className="flex justify-end">
        <div className="w-80 text-xs space-y-1">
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
