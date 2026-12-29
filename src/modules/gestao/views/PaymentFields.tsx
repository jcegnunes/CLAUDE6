/** Orçamento: forma de pagamento (à vista, 30/60/90 dias, parcelado) e dados bancários da proposta. */
import React from 'react';
import { accountsWithBankData, defaultProposalAccount, quoteBankAccount } from '../repository';
import { bankDetailsLines, paymentTermText } from '../rules';
import type { PaymentTerm, Quote } from '../types';
import { Field, inputCls, NumberInput } from './ui';

export type Opcao = '' | 'avista' | 'p30' | 'p60' | 'p90' | 'prazo' | 'parcelado';

export const opcaoDe = (t?: PaymentTerm): Opcao => {
  if (!t) return '';
  if (t.tipo === 'prazo') return t.dias === 30 ? 'p30' : t.dias === 60 ? 'p60' : t.dias === 90 ? 'p90' : 'prazo';
  return t.tipo;
};

export const termoDe = (o: Opcao, prev?: PaymentTerm): PaymentTerm | undefined => {
  switch (o) {
    case '': return undefined;
    case 'avista': return { tipo: 'avista' };
    case 'p30': return { tipo: 'prazo', dias: 30 };
    case 'p60': return { tipo: 'prazo', dias: 60 };
    case 'p90': return { tipo: 'prazo', dias: 90 };
    case 'prazo': return { tipo: 'prazo', dias: prev?.tipo === 'prazo' ? prev.dias : 45 };
    case 'parcelado': return { tipo: 'parcelado', parcelas: prev?.parcelas || 3, primeiraDias: prev?.primeiraDias ?? 30, intervaloDias: prev?.intervaloDias || 30 };
  }
};

export const PaymentFields: React.FC<{ q: Partial<Quote>; set: (p: Partial<Quote>) => void; total: number }> = ({ q, set, total }) => {
  const t = q.pagamento;
  const op = opcaoDe(t);
  const setT = (p: Partial<PaymentTerm>) => t && set({ pagamento: { ...t, ...p } });
  const contas = accountsWithBankData();
  const conta = quoteBankAccount(q);
  const padrao = defaultProposalAccount() || contas[0];
  const valorConta = q.ocultarDadosBancarios ? '__ocultar__' : (contas.some(a => a.id === q.contaBancariaId) ? q.contaBancariaId! : '');

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4 p-3 rounded-xl border border-slate-200 bg-slate-50">
      <div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Field label="Forma de pagamento" className="col-span-2">
            <select className={inputCls} value={op} onChange={e => set({ pagamento: termoDe(e.target.value as Opcao, t) })}>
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
        </div>
        <p className="text-[11px] text-slate-600 mt-1.5">{t ? <>Na proposta: <b>{paymentTermText(t, total)}</b></> : 'Sem forma definida: a proposta mostra só o texto de condições de pagamento.'}</p>
      </div>
      <div>
        <Field label="Dados bancários na proposta" hint={contas.length ? undefined : 'Cadastre banco, agência, conta ou PIX em Parâmetros da Gestão → Contas / caixa.'}>
          <select className={inputCls} value={valorConta} onChange={e => {
            const v = e.target.value;
            set(v === '__ocultar__' ? { ocultarDadosBancarios: true } : { ocultarDadosBancarios: undefined, contaBancariaId: v || undefined });
          }}>
            <option value="">Padrão{padrao ? ` (${padrao.nome})` : ''}</option>
            {contas.map(a => <option key={a.id} value={a.id}>{a.nome}</option>)}
            <option value="__ocultar__">Não mostrar</option>
          </select>
        </Field>
        {conta && <div className="text-[11px] text-slate-600 mt-1.5 space-y-0.5">{bankDetailsLines(conta).map(l => <div key={l}>{l}</div>)}</div>}
      </div>
    </div>
  );
};
