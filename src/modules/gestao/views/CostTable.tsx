import React from 'react';
import type { ObraResult } from '../erp';
import { COST_KINDS } from '../erpRules';
import { EXPENSE_KIND_LABEL, money, round2 } from '../rules';

/** Previsto x realizado por natureza do custo. */
export const CostTable: React.FC<{ r: ObraResult }> = ({ r }) => (
  <table className="w-full max-w-xl text-xs">
    <thead><tr className="text-slate-500"><th className="text-left py-1">Natureza</th><th className="text-right py-1">Orçado</th><th className="text-right py-1">Realizado</th><th className="text-right py-1">Diferença</th></tr></thead>
    <tbody>
      {COST_KINDS.filter(k => r.orcado[k] || r.real[k]).map(k => {
        const d = round2(r.real[k] - r.orcado[k]);
        return (
          <tr key={k} className="border-t border-slate-200">
            <td className="py-1">{EXPENSE_KIND_LABEL[k]}</td>
            <td className="py-1 text-right">{money(r.orcado[k])}</td>
            <td className="py-1 text-right">{money(r.real[k])}</td>
            <td className={`py-1 text-right font-semibold ${d > 0 ? 'text-red-600' : 'text-emerald-700'}`}>{d > 0 ? '+' : ''}{money(d)}</td>
          </tr>
        );
      })}
      <tr className="border-t-2 border-slate-300 font-bold">
        <td className="py-1">Total</td><td className="py-1 text-right">{money(r.custoOrcado)}</td><td className="py-1 text-right">{money(r.custoReal)}</td>
        <td className={`py-1 text-right ${r.custoReal > r.custoOrcado ? 'text-red-600' : 'text-emerald-700'}`}>{money(round2(r.custoReal - r.custoOrcado))}</td>
      </tr>
    </tbody>
  </table>
);
