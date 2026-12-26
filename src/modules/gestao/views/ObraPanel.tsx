/**
 * Orçamento aprovado = obra: execução, parcelas a receber e resultado real
 * (diárias trabalhadas e contas a pagar vinculadas x custo orçado).
 * Substitui o antigo menu "Vendas de serviço".
 */
import React, { useState } from 'react';
import { Receipt } from 'lucide-react';
import { active, generateReceivables, saleStatusPatch, saleEntries, saleRealCost, upsertRecord } from '../repository';
import { addDays, dateBr, docTotals, paymentDays, entrySituation, ENTRY_SITUATION_LABEL, money, pct, round2, SALE_STATUS_LABEL, todayIso } from '../rules';
import type { Sale, SaleStatus } from '../types';
import { AccountSelect } from './pickers';
import { obraResult } from '../erp';
import { salePayrollCost } from '../rh';
import { saleFleetCost } from '../fleet';
import { CostTable } from './CostTable';
import { Badge, btnPrimary, btnSecondary, Field, inputCls, Modal, MoneyInput, notify, NumberInput, tdCls, useGestaoData } from './ui';

export const EXEC_STATUS_LABEL: Record<SaleStatus, string> = { ...SALE_STATUS_LABEL, aberta: 'Aguardando início' };
export const EXEC_STATUS_COLOR: Record<SaleStatus, string> = { aberta: 'blue', em_execucao: 'violet', aguardando_pagamento: 'orange', concluida: 'green', cancelada: 'slate' };

export const ObraPanel: React.FC<{ sale: Sale }> = ({ sale: initial }) => {
  useGestaoData();
  const sale = active('sales').find(s => s.id === initial.id) || initial;
  const [gen, setGen] = useState(false);
  const t = docTotals(sale.lines, sale.descontoValor);
  const ents = saleEntries(sale.id).filter(e => e.tipo === 'receber').sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const lancado = round2(ents.filter(e => !e.cancelado).reduce((a, e) => a + e.valor, 0));
  const recebido = round2(ents.filter(e => e.pagoEm && !e.cancelado).reduce((a, e) => a + e.valor, 0));
  const base = saleRealCost(sale.id);
  const folha = salePayrollCost(sale.id);
  const frota = saleFleetCost(sale.id);
  const cost = { ...base, folha, frota, total: round2(base.total + folha + frota) };
  const realMargin = t.total - cost.total;
  const setExec = (p: Partial<Sale>) => upsertRecord('sales', { ...sale, ...p });

  return (
    <div className="mt-5 border-t-2 border-emerald-200 pt-4">
      <h4 className="font-extrabold text-sm text-emerald-800 mb-3">Execução e financeiro do orçamento aprovado</h4>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <Field label="Situação da execução">
          <select className={inputCls} value={sale.status} onChange={e => {
            const st = e.target.value as SaleStatus;
            setExec(saleStatusPatch(sale, st));
          }}>
            {(Object.keys(EXEC_STATUS_LABEL) as SaleStatus[]).map(x => <option key={x} value={x}>{EXEC_STATUS_LABEL[x]}</option>)}
          </select>
        </Field>
        <Field label="Início"><input type="date" className={inputCls} value={sale.dataInicio || ''} onChange={e => setExec({ dataInicio: e.target.value })} /></Field>
        <Field label="Conclusão"><input type="date" className={inputCls} value={sale.dataConclusao || ''} onChange={e => setExec({ dataConclusao: e.target.value })} /></Field>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="border border-slate-200 rounded-2xl p-3">
          <div className="flex items-center justify-between mb-2">
            <h4 className="font-bold text-xs text-slate-800">Parcelas a receber</h4>
            <button type="button" className={btnSecondary} onClick={() => setGen(true)} disabled={lancado >= t.total}><Receipt className="w-4 h-4" /> Gerar parcelas</button>
          </div>
          {ents.length === 0 ? <p className="text-xs text-slate-400">Nenhuma parcela lançada.</p> : (
            <table className="w-full"><tbody>
              {ents.map(e => {
                const sit = entrySituation(e);
                return (
                  <tr key={e.id}>
                    <td className={tdCls}>{e.parcela || '—'}</td><td className={tdCls}>{dateBr(e.vencimento)}</td>
                    <td className={`${tdCls} text-right font-semibold`}>{money(e.valor)}</td>
                    <td className={tdCls}><Badge color={sit === 'pago' ? 'green' : sit === 'vencido' ? 'red' : sit === 'cancelado' ? 'slate' : 'blue'}>{ENTRY_SITUATION_LABEL[sit]}</Badge></td>
                  </tr>
                );
              })}
            </tbody></table>
          )}
          <p className="text-[11px] text-slate-500 mt-2">Lançado {money(lancado)} de {money(t.total)} · recebido {money(recebido)}. A baixa é feita em <b>Contas a receber</b>.</p>
        </div>
        <div className="border border-slate-200 rounded-2xl p-3 text-xs space-y-1">
          <h4 className="font-bold text-xs text-slate-800 mb-2">Resultado real da obra</h4>
          <div className="flex justify-between"><span>Valor do orçamento</span><b>{money(t.total)}</b></div>
          <div className="flex justify-between text-slate-600"><span>Diárias trabalhadas nesta obra</span><span>− {money(cost.diarias)}</span></div>
          <div className="flex justify-between text-slate-600"><span>Contas a pagar e compras vinculadas</span><span>− {money(cost.pagar)}</span></div>
          {cost.estoque > 0 && <div className="flex justify-between text-slate-600"><span>Materiais tirados do estoque</span><span>− {money(cost.estoque)}</span></div>}
          {cost.folha > 0 && <div className="flex justify-between text-slate-600"><span>Funcionários (folha rateada)</span><span>− {money(cost.folha)}</span></div>}
          {cost.frota > 0 && <div className="flex justify-between text-slate-600"><span>Veículos (diário de bordo)</span><span>− {money(cost.frota)}</span></div>}
          <div className={`flex justify-between border-t border-slate-200 pt-1 font-bold ${realMargin < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
            <span>Margem real (antes de impostos)</span><span>{money(realMargin)} ({pct(t.total ? (realMargin / t.total) * 100 : 0)})</span>
          </div>
          <div className="flex justify-between text-slate-400"><span>Custo direto orçado</span><span>{money(t.custo)}</span></div>
          {cost.total > t.custo && t.custo > 0 && <p className="text-amber-700 font-semibold">Custo real {pct(((cost.total - t.custo) / t.custo) * 100)} acima do orçado.</p>}
          <details className="pt-2"><summary className="cursor-pointer font-semibold text-blue-700">Orçado x realizado por natureza</summary><div className="mt-2"><CostTable r={obraResult(sale)} /></div></details>
          <p className="text-[10px] text-slate-400 pt-1">Vincule diárias, contas a pagar, compras e saídas de estoque a esta obra para somar aqui.</p>
        </div>
      </div>
      {gen && <GenerateReceivables sale={sale} restante={round2(t.total - lancado)} onClose={() => setGen(false)} />}
    </div>
  );
};

const GenerateReceivables: React.FC<{ sale: Sale; restante: number; onClose: () => void }> = ({ sale, restante, onClose }) => {
  // começa pela forma de pagamento e pela conta do orçamento
  const quote = sale.quoteId ? active('quotes').find(x => x.id === sale.quoteId) : undefined;
  const dias = quote?.pagamento ? paymentDays(quote.pagamento) : [0];
  const [valor, setValor] = useState(restante);
  const [parcelas, setParcelas] = useState(dias.length);
  const [primeiro, setPrimeiro] = useState(addDays(todayIso(), dias[0]));
  const [intervalo, setIntervalo] = useState<'mensal' | number>(quote?.pagamento?.tipo === 'parcelado' ? quote.pagamento.intervaloDias || 30 : 'mensal');
  const [conta, setConta] = useState(quote?.contaBancariaId || active('accounts')[0]?.id || '');
  const go = () => {
    if (valor <= 0) { notify('Informe o valor.', 'error'); return; }
    generateReceivables(sale, { parcelas, primeiroVencimento: primeiro, intervalo, contaId: conta || undefined, valor });
    notify(`${parcelas} parcela(s) lançada(s) em Contas a receber.`);
    onClose();
  };
  return (
    <Modal title="Gerar parcelas a receber" onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={go}>Gerar</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Valor a parcelar"><MoneyInput value={valor} onChange={setValor} /></Field>
        <Field label="Nº de parcelas"><NumberInput value={parcelas} min={1} onChange={n => setParcelas(Math.max(1, Math.floor(n)))} /></Field>
        <Field label="1º vencimento"><input type="date" className={inputCls} value={primeiro} onChange={e => setPrimeiro(e.target.value)} /></Field>
        <Field label="Intervalo">
          <select className={inputCls} value={String(intervalo)} onChange={e => setIntervalo(e.target.value === 'mensal' ? 'mensal' : Number(e.target.value))}>
            <option value="mensal">Mensal</option>
            {[...new Set([7, 15, 30, 60, ...(typeof intervalo === 'number' ? [intervalo] : [])])].sort((a, b) => a - b).map(d => <option key={d} value={d}>{d} dias</option>)}
          </select>
        </Field>
        <Field label="Conta de recebimento" className="col-span-2"><AccountSelect value={conta} onChange={setConta} /></Field>
      </div>
      {parcelas > 1 && <p className="text-xs text-slate-500 mt-3">{parcelas}× de aproximadamente {money(valor / parcelas)}.</p>}
    </Modal>
  );
};
