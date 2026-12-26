/** Condições de pagamento do cliente (cadastro): forma padrão + texto, levados para os orçamentos. */
import React from 'react';
import { paymentTermText } from '../rules';
import type { PaymentTerm } from '../types';
import { opcaoDe, termoDe, type Opcao } from './PaymentFields';
import { Field, inputCls, NumberInput } from './ui';

export const ClientPaymentEditor: React.FC<{
  pagamento?: PaymentTerm;
  condicoes?: string;
  onChange: (p: { pagamento?: PaymentTerm; condicoesPagamento?: string }) => void;
}> = ({ pagamento: t, condicoes, onChange }) => {
  const op = opcaoDe(t);
  const setT = (p: Partial<PaymentTerm>) => t && onChange({ pagamento: { ...t, ...p }, condicoesPagamento: condicoes });
  return (
    <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50">
      <span className="block font-bold text-slate-800 text-xs mb-1">Condições de pagamento do cliente</span>
      <p className="text-[11px] text-slate-500 mb-2">Preenchidas automaticamente nos orçamentos e na ficha de precificação deste cliente (você pode mudar em cada orçamento).</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Field label="Forma de pagamento" className="col-span-2">
          <select className={inputCls} value={op} onChange={e => onChange({ pagamento: termoDe(e.target.value as Opcao, t), condicoesPagamento: condicoes })}>
            <option value="">Não definir</option>
            <option value="avista">À vista</option>
            <option value="p30">30 dias</option>
            <option value="p60">60 dias</option>
            <option value="p90">90 dias</option>
            <option value="prazo">Outro prazo (dias)</option>
            <option value="parcelado">Parcelado</option>
          </select>
        </Field>
        {op === 'prazo' && <Field label="Dias"><NumberInput value={t?.dias || 0} min={0} onChange={n => setT({ dias: Math.max(0, Math.floor(n)) })} /></Field>}
        {op === 'parcelado' && <>
          <Field label="Nº de parcelas"><NumberInput value={t?.parcelas || 2} min={2} onChange={n => setT({ parcelas: Math.max(2, Math.floor(n)) })} /></Field>
          <Field label="Intervalo (dias)"><NumberInput value={t?.intervaloDias || 30} min={1} onChange={n => setT({ intervaloDias: Math.max(1, Math.floor(n)) })} /></Field>
          <Field label="1ª parcela" className="col-span-2">
            <select className={inputCls} value={String(t?.primeiraDias ?? 30)} onChange={e => setT({ primeiraDias: Number(e.target.value) })}>
              <option value="0">Na aprovação (entrada)</option>
              {[...new Set([15, 30, 45, 60, t?.primeiraDias ?? 30])].sort((a, b) => a - b).filter(d => d > 0).map(d => <option key={d} value={d}>Em {d} dias</option>)}
            </select>
          </Field>
        </>}
        <Field label="Condições combinadas (texto da proposta)" className="col-span-2 sm:col-span-4">
          <textarea rows={2} className={inputCls} value={condicoes || ''} placeholder="Ex.: faturamento até o dia 25, boleto, pagamento em 28 dias após a medição"
            onChange={e => onChange({ pagamento: t, condicoesPagamento: e.target.value })} />
        </Field>
      </div>
      {t && <p className="text-[11px] text-slate-600 mt-1.5">Na proposta: <b>{paymentTermText(t, 0)}</b></p>}
    </div>
  );
};
