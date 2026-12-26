/** Obras como centro de custo: valor, custo orçado x realizado, margem real e recebimento. */
import React, { useState } from 'react';
import { HardHat } from 'lucide-react';
import { active, clientName } from '../repository';
import { obraResult, type ObraResult } from '../erp';
import { money, pct, round2 } from '../rules';
import { CostTable } from './CostTable';
import { openQuote } from '../nav';
import type { SaleStatus } from '../types';
import { EXEC_STATUS_COLOR, EXEC_STATUS_LABEL } from './ObraPanel';
import { Badge, EmptyState, inputCls, matches, PageHeader, SearchBox, StatCard, Table, tdCls, thCls, useGestaoData } from './ui';

const sum = (rows: ObraResult[], f: (r: ObraResult) => number) => round2(rows.reduce((s, r) => s + f(r), 0));

export const ObrasView: React.FC = () => {
  useGestaoData();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'' | 'abertas' | SaleStatus>('abertas');
  const rows = active('sales')
    .filter(s => (status === 'abertas' ? s.status !== 'concluida' && s.status !== 'cancelada' : !status || s.status === status))
    .map(obraResult)
    .filter(r => matches(q, r.sale.titulo, r.quote?.numero, clientName(r.sale.clientId)))
    .sort((a, b) => (b.sale.dataVenda || '').localeCompare(a.sale.dataVenda || ''));
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div>
      <PageHeader title="Obras (centro de custo)" subtitle="Cada orçamento aprovado é uma obra. O custo real soma diárias, contas a pagar e compras vinculadas e materiais tirados do estoque para ela." />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <StatCard label="Valor das obras" value={money(sum(rows, r => r.valor))} hint={`${rows.length} obra(s)`} />
        <StatCard label="Custo orçado" value={money(sum(rows, r => r.custoOrcado))} />
        <StatCard label="Custo real" value={money(sum(rows, r => r.custoReal))} tone={sum(rows, r => r.custoReal) > sum(rows, r => r.custoOrcado) ? 'red' : 'slate'} />
        <StatCard label="Margem real" value={money(sum(rows, r => r.margemReal))} tone={sum(rows, r => r.margemReal) < 0 ? 'red' : 'green'} hint={`a receber ${money(sum(rows, r => r.aReceber))}`} />
      </div>
      <div className="flex flex-wrap gap-2 mb-3">
        <SearchBox value={q} onChange={setQ} placeholder="Buscar obra, orçamento ou cliente..." />
        <select className={`${inputCls} max-w-[200px]`} value={status} onChange={e => setStatus(e.target.value as typeof status)}>
          <option value="abertas">Em andamento</option>
          <option value="">Todas</option>
          {(Object.keys(EXEC_STATUS_LABEL) as SaleStatus[]).map(s => <option key={s} value={s}>{EXEC_STATUS_LABEL[s]}</option>)}
        </select>
      </div>
      {rows.length === 0 ? <EmptyState icon={HardHat} title="Nenhuma obra" text="Aprove um orçamento para ele virar obra." /> : (
        <Table head={<><th className={thCls}>Obra</th><th className={thCls}>Situação</th><th className={`${thCls} text-right`}>Valor</th><th className={`${thCls} text-right`}>Custo orçado</th><th className={`${thCls} text-right`}>Custo real</th><th className={`${thCls} text-right`}>Margem real</th><th className={`${thCls} text-right`}>Recebido</th></>}>
          {rows.map(r => {
            const estouro = r.custoOrcado > 0 && r.custoReal > r.custoOrcado;
            return (
              <React.Fragment key={r.sale.id}>
                <tr className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(open === r.sale.id ? null : r.sale.id)}>
                  <td className={tdCls}>
                    <b>{r.quote?.numero || r.sale.numero}</b> — {r.sale.titulo}<br />
                    <span className="text-slate-400">{clientName(r.sale.clientId)}</span>
                  </td>
                  <td className={tdCls}><Badge color={EXEC_STATUS_COLOR[r.sale.status]}>{EXEC_STATUS_LABEL[r.sale.status]}</Badge></td>
                  <td className={`${tdCls} text-right font-semibold`}>{money(r.valor)}</td>
                  <td className={`${tdCls} text-right`}>{money(r.custoOrcado)}</td>
                  <td className={`${tdCls} text-right ${estouro ? 'text-red-600 font-bold' : ''}`}>{money(r.custoReal)}</td>
                  <td className={`${tdCls} text-right font-bold ${r.margemReal < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{money(r.margemReal)}<br /><span className="font-normal text-[10px]">{pct(r.margemPct)}</span></td>
                  <td className={`${tdCls} text-right`}>{money(r.recebido)}</td>
                </tr>
                {open === r.sale.id && (
                  <tr><td colSpan={7} className="bg-slate-50 px-4 py-3">
                    <CostTable r={r} />
                    {r.quote && <button type="button" className="mt-2 text-xs text-blue-600 hover:underline" onClick={() => openQuote(r.quote!.id)}>Abrir o orçamento {r.quote.numero}</button>}
                  </td></tr>
                )}
              </React.Fragment>
            );
          })}
        </Table>
      )}
    </div>
  );
};
