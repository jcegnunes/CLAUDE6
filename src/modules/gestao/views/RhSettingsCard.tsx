/** Parâmetros da folha: tabelas de INSS/IRRF e percentuais (editáveis; confira os vigentes com o contador). */
import React from 'react';
import { DEFAULT_RH, rhSettings } from '../rhRules';
import type { GestaoSettings, RhSettings } from '../types';
import { btnSecondary, cardCls, Field, NumberInput } from './ui';

export const RhSettingsCard: React.FC<{ s: GestaoSettings; setS: React.Dispatch<React.SetStateAction<GestaoSettings>> }> = ({ s, setS }) => {
  const rh = rhSettings(s.rh);
  const set = (p: Partial<RhSettings>) => setS(prev => ({ ...prev, rh: { ...rhSettings(prev.rh), ...p } }));
  const setInss = (i: number, col: 0 | 1, n: number) => set({ inss: rh.inss.map((f, j) => (j === i ? (col === 0 ? [n, f[1]] : [f[0], n]) : f)) as RhSettings['inss'] });
  const setIr = (i: number, col: 0 | 1 | 2, n: number) => set({ irrf: rh.irrf.map((f, j) => (j === i ? f.map((x, k) => (k === col ? n : x)) : f)) as RhSettings['irrf'] });
  return (
    <div className={`${cardCls} p-4 mb-4`}>
      <h3 className="font-bold text-sm text-slate-800 mb-1">Folha de pagamento</h3>
      <p className="text-[11px] text-slate-500 mb-3">Cálculo gerencial da Folha mensal. As tabelas vêm com os últimos valores conhecidos: atualize quando o governo publicar a tabela nova (INSS muda todo ano com o salário mínimo).</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <Field label="FGTS %"><NumberInput step={0.1} value={rh.fgtsPct} onChange={n => set({ fgtsPct: n })} /></Field>
        <Field label="Patronal + RAT + terceiros %" hint="Simples Anexo III/V: 0 (está no DAS). Anexo IV: ~22 a 28%"><NumberInput step={0.1} value={rh.patronalPct} onChange={n => set({ patronalPct: n })} /></Field>
        <Field label="Periculosidade %"><NumberInput step={1} value={rh.periculosidadePct} onChange={n => set({ periculosidadePct: n })} /></Field>
        <Field label="Dia do salário (mês seguinte)"><NumberInput value={rh.diaSalario} min={1} onChange={n => set({ diaSalario: Math.min(31, Math.max(1, Math.floor(n))) })} /></Field>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div>
          <span className="block font-bold text-slate-700 mb-1 text-xs">INSS do empregado (progressivo)</span>
          <table className="w-full text-xs"><thead><tr className="text-slate-500"><th className="text-left">Até (R$)</th><th className="text-left">Alíquota %</th></tr></thead>
            <tbody>{rh.inss.map((f, i) => (
              <tr key={i}><td className="pr-2 pb-1"><NumberInput step={0.01} value={f[0]} onChange={n => setInss(i, 0, n)} /></td><td className="pb-1"><NumberInput step={0.1} value={f[1]} onChange={n => setInss(i, 1, n)} /></td></tr>
            ))}</tbody>
          </table>
          <p className="text-[10px] text-slate-400">A última faixa é o teto de contribuição.</p>
        </div>
        <div>
          <span className="block font-bold text-slate-700 mb-1 text-xs">IRRF mensal</span>
          <table className="w-full text-xs"><thead><tr className="text-slate-500"><th className="text-left">Base até (R$)</th><th className="text-left">%</th><th className="text-left">Deduzir (R$)</th></tr></thead>
            <tbody>{rh.irrf.map((f, i) => (
              <tr key={i}>
                <td className="pr-2 pb-1">{Number.isFinite(f[0]) ? <NumberInput step={0.01} value={f[0]} onChange={n => setIr(i, 0, n)} /> : <span className="text-slate-400">acima</span>}</td>
                <td className="pr-2 pb-1"><NumberInput step={0.1} value={f[1]} onChange={n => setIr(i, 1, n)} /></td>
                <td className="pb-1"><NumberInput step={0.01} value={f[2]} onChange={n => setIr(i, 2, n)} /></td>
              </tr>
            ))}</tbody>
          </table>
          <div className="grid grid-cols-2 gap-2 mt-2">
            <Field label="Por dependente"><NumberInput step={0.01} value={rh.irrfDependente} onChange={n => set({ irrfDependente: n })} /></Field>
            <Field label="Desconto simplificado"><NumberInput step={0.01} value={rh.irrfSimplificado} onChange={n => set({ irrfSimplificado: n })} /></Field>
          </div>
          <label className="flex items-center gap-2 text-xs mt-2"><input type="checkbox" checked={rh.redutorLei15270} onChange={e => set({ redutorLei15270: e.target.checked })} /> Redução do IR até R$ 7.350 (Lei 15.270/2025, isenção até R$ 5.000)</label>
        </div>
      </div>
      <button type="button" className={`${btnSecondary} mt-3`} onClick={() => setS(prev => ({ ...prev, rh: { ...DEFAULT_RH } }))}>Voltar às tabelas padrão</button>
    </div>
  );
};
