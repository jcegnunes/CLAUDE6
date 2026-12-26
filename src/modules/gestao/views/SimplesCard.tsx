/** Estimativa da alíquota efetiva do Simples Nacional pela receita recebida nos últimos 12 meses. */
import React from 'react';
import { Calculator } from 'lucide-react';
import { applySimplesRate, currentSimples } from '../erp';
import { money } from '../rules';
import { getSettings } from '../repository';
import { btnSecondary, cardCls, confirmAsk, notify } from './ui';

export const SimplesCard: React.FC = () => {
  const s = currentSimples();
  const st = getSettings();
  const atual = st.nfse?.pTotTribSN;
  const apply = async () => {
    if (!(await confirmAsk(`Usar ${s.efetiva}% como alíquota?`, { detail: 'Atualiza os tributos aproximados da NFS-e e o % de impostos padrão da precificação. Confirme com o seu contador.', okLabel: 'Usar' }))) return;
    applySimplesRate(s.efetiva);
    notify('Alíquota atualizada.');
  };
  return (
    <div className={`${cardCls} p-4 mb-4 flex flex-wrap items-center gap-4`}>
      <Calculator className="w-6 h-6 text-slate-400" />
      <div className="flex-1 min-w-[240px] text-xs text-slate-600">
        <b className="text-slate-800">Simples Nacional — Anexo {s.anexo}{s.fatorR !== undefined ? ` (fator R ${s.fatorR}%)` : ''}, faixa {s.faixa}</b><br />
        Receita recebida nos 12 meses anteriores: <b>{money(s.rbt12)}</b> · alíquota nominal {s.nominal}% · dedução {money(s.deducao)}
      </div>
      <div className="text-right">
        <div className="text-[10px] uppercase font-bold text-slate-500">Alíquota efetiva estimada</div>
        <div className="text-xl font-extrabold text-slate-900">{s.efetiva}%</div>
        {atual !== undefined && atual !== s.efetiva && <div className="text-[10px] text-amber-700">NFS-e usa {atual}%</div>}
      </div>
      <button type="button" className={btnSecondary} onClick={apply} disabled={!s.rbt12}>Usar esta alíquota</button>
    </div>
  );
};
