/** Comissões de venda: pendentes por vendedor (sobre o recebido) e fechamentos (geram a conta a pagar). */
import React, { useState } from 'react';
import { BadgePercent, Undo2 } from 'lucide-react';
import { active, clientName } from '../repository';
import { closeCommissions, commissionLines, undoCommissionPayout } from '../erp';
import { dateBr, money, round2 } from '../rules';
import type { CommissionPayout } from '../types';
import { btnIcon, btnPrimary, confirmAsk, EmptyState, notify, notifyError, PageHeader, StatCard, Table, tdCls, thCls, useGestaoData } from './ui';

export const CommissionsView: React.FC = () => {
  useGestaoData();
  const [open, setOpen] = useState<string | null>(null);
  const pend = commissionLines({ pendentes: true });
  const byVendedor = new Map<string, typeof pend>();
  pend.forEach(l => byVendedor.set(l.vendedor, [...(byVendedor.get(l.vendedor) || []), l]));
  const payouts = active('commissionPayouts').sort((a, b) => b.data.localeCompare(a.data));
  const entries = active('entries');

  const close = async (v: string, total: number) => {
    if (!(await confirmAsk(`Fechar as comissões de ${v}?`, { detail: `Lança ${money(total)} em Contas a pagar (categoria Comissões).`, okLabel: 'Fechar' }))) return;
    try { const p = closeCommissions(v); notify(`Fechamento ${p.numero} lançado em Contas a pagar.`); } catch (e) { notifyError(e); }
  };
  const undo = async (p: CommissionPayout) => {
    if (!(await confirmAsk(`Desfazer o fechamento ${p.numero}?`, { detail: 'A conta a pagar é removida e as parcelas voltam para pendentes.', danger: true, okLabel: 'Desfazer' }))) return;
    try { undoCommissionPayout(p); notify('Fechamento desfeito.'); } catch (e) { notifyError(e); }
  };

  return (
    <div>
      <PageHeader title="Comissões" subtitle="Calculadas sobre as parcelas recebidas das obras cujo orçamento tem vendedor. Percentuais em Parâmetros da Gestão e no próprio orçamento." />
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
        <StatCard label="A pagar (pendente)" value={money(round2(pend.reduce((s, l) => s + l.valor, 0)))} tone="amber" hint={`${byVendedor.size} vendedor(es)`} />
        <StatCard label="Fechamentos" value={String(payouts.length)} />
      </div>

      <h3 className="font-bold text-sm text-slate-800 mb-2">Pendentes</h3>
      {byVendedor.size === 0 ? <EmptyState icon={BadgePercent} title="Nada pendente" text="Informe o vendedor no orçamento: quando as parcelas da obra forem recebidas, a comissão aparece aqui." /> : (
        <div className="space-y-3 mb-6">
          {[...byVendedor.entries()].map(([v, lines]) => {
            const total = round2(lines.reduce((s, l) => s + l.valor, 0));
            return (
              <div key={v} className="bg-white border border-slate-200 rounded-2xl p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button type="button" className="text-left" onClick={() => setOpen(open === v ? null : v)}>
                    <b className="text-sm">{v}</b> <span className="text-xs text-slate-500">· {lines.length} parcela(s) · comissão <b>{money(total)}</b></span>
                  </button>
                  <button type="button" className={btnPrimary} onClick={() => close(v, total)}>Fechar e lançar a pagar</button>
                </div>
                {open === v && (
                  <table className="w-full mt-2"><tbody>
                    {lines.map(l => (
                      <tr key={l.entry.id}>
                        <td className={tdCls}>{l.quote.numero} — {clientName(l.quote.clientId)}</td>
                        <td className={tdCls}>{l.entry.parcela || ''} recebida {dateBr(l.entry.pagoEm)}</td>
                        <td className={`${tdCls} text-right`}>{money(l.entry.valorPago ?? l.entry.valor)}</td>
                        <td className={`${tdCls} text-right`}>{l.pct}%</td>
                        <td className={`${tdCls} text-right font-semibold`}>{money(l.valor)}</td>
                      </tr>
                    ))}
                  </tbody></table>
                )}
              </div>
            );
          })}
        </div>
      )}

      <h3 className="font-bold text-sm text-slate-800 mb-2">Fechamentos</h3>
      {payouts.length === 0 ? <p className="text-xs text-slate-400">Nenhum fechamento.</p> : (
        <Table head={<><th className={thCls}>Fechamento</th><th className={thCls}>Vendedor</th><th className={`${thCls} text-right`}>Base recebida</th><th className={`${thCls} text-right`}>Comissão</th><th className={thCls}>Pagamento</th><th className={thCls}></th></>}>
          {payouts.map(p => {
            const pay = entries.find(e => e.id === p.entryId);
            return (
              <tr key={p.id}>
                <td className={tdCls}><b>{p.numero}</b><br /><span className="text-slate-400">{dateBr(p.data)} · {p.entryIds.length} parcela(s)</span></td>
                <td className={tdCls}>{p.vendedor}</td>
                <td className={`${tdCls} text-right`}>{money(p.base)}</td>
                <td className={`${tdCls} text-right font-semibold`}>{money(p.total)}</td>
                <td className={tdCls}>{pay?.pagoEm ? `pago em ${dateBr(pay.pagoEm)}` : pay ? `vence ${dateBr(pay.vencimento)}` : '—'}</td>
                <td className={tdCls}>{!pay?.pagoEm && <button type="button" className={btnIcon} title="Desfazer" onClick={() => undo(p)}><Undo2 className="w-4 h-4" /></button>}</td>
              </tr>
            );
          })}
        </Table>
      )}
    </div>
  );
};
