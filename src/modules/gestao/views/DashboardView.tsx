/** Painel do módulo Gestão: resumo financeiro, fluxo de caixa e pendências. */
import React, { useState } from 'react';
import { ListTodo, Target, AlertTriangle, ArrowDownCircle, ArrowUpCircle, Briefcase, FileText, HardHat, Landmark } from 'lucide-react';
import { accountBalance, active, clientName, workerName } from '../repository';
import {
  addDays, cashFlowByMonth, dailyLogTotal, dateBr, docTotals, entrySituation, financeSummary, money, monthLabel, monthRange, quoteSituation, todayIso
} from '../rules';
import { go } from '../nav';
import { openParametros } from './SettingsView';
import { funnelSummary, openTasks, proposalFollowUps, taskBucket } from '../crm';
import { Badge, cardCls, PageHeader, StatCard, tdCls, useGestaoData } from './ui';

export const DashboardView: React.FC = () => {
  useGestaoData();
  const today = todayIso();
  const [month, setMonth] = useState(today.slice(0, 7));
  const entries = active('entries');
  const monthEnd = addDays(addDays(month + '-01', 31).slice(0, 7) + '-01', -1);
  const s = financeSummary(entries, month + '-01', monthEnd, today);
  const months = monthRange(addDays(today.slice(0, 7) + '-01', -150).slice(0, 7), 9);
  const flow = cashFlowByMonth(entries, months);
  const maxBar = Math.max(1, ...flow.map(r => Math.max(r.entradasRealizadas + r.entradasPrevistas, r.saidasRealizadas + r.saidasPrevistas)));

  const saldoContas = active('accounts').reduce((a, c) => a + accountBalance(c.id), 0);
  const openQuotes = active('quotes').filter(q => ['rascunho', 'enviado'].includes(quoteSituation(q, today)));
  const salesRunning = active('sales').filter(x => x.status === 'aberta' || x.status === 'em_execucao');
  const diariasAbertas = active('dailyLogs').filter(l => !l.payrollId);
  const diariasValor = diariasAbertas.reduce((a, l) => a + dailyLogTotal(l), 0);

  const funil = funnelSummary();
  const tarefas = openTasks();
  const atrasadas = tarefas.filter(t => taskBucket(t, today) === 'atrasada').length;
  const deHoje = tarefas.filter(t => taskBucket(t, today) === 'hoje').length;
  const follow = proposalFollowUps(today).length;

  const upcoming = entries.filter(e => !e.pagoEm && !e.cancelado && e.vencimento <= addDays(today, 7)).sort((a, b) => a.vencimento.localeCompare(b.vencimento)).slice(0, 12);

  return (
    <div>
      <PageHeader title="Dashboard" subtitle="Visão geral de orçamentos, obras, contas e mão de obra."
        actions={<input type="month" value={month} onChange={e => setMonth(e.target.value || today.slice(0, 7))} className="p-2 border border-slate-300 rounded-xl bg-white text-xs" />} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <StatCard label="Saldo em contas" value={money(saldoContas)} tone={saldoContas < 0 ? 'red' : 'slate'} icon={Landmark} onClick={() => openParametros('contas')} />
        <StatCard label="A receber (aberto)" value={money(s.receberAberto)} hint={s.receberVencido ? `${money(s.receberVencido)} vencido` : 'nada vencido'} tone="blue" icon={ArrowUpCircle} onClick={() => go('gestao_receber')} />
        <StatCard label="A pagar (aberto)" value={money(s.pagarAberto)} hint={s.pagarVencido ? `${money(s.pagarVencido)} vencido` : 'nada vencido'} tone="red" icon={ArrowDownCircle} onClick={() => go('gestao_pagar')} />
        <StatCard label={`Resultado ${monthLabel(month)}`} value={money(s.recebidoPeriodo - s.pagoPeriodo)} hint={`entrou ${money(s.recebidoPeriodo)} · saiu ${money(s.pagoPeriodo)}`} tone={s.recebidoPeriodo - s.pagoPeriodo < 0 ? 'red' : 'green'} />
        <StatCard label="Funil comercial" value={money(funil.valorAberto)} hint={`${funil.abertas} em aberto · previsão ${money(funil.ponderado)}`} tone="blue" icon={Target} onClick={() => go('gestao_funil')} />
        <StatCard label="Tarefas do comercial" value={`${deHoje} hoje`} hint={[atrasadas && `${atrasadas} atrasada(s)`, follow && `${follow} proposta(s) sem retorno`].filter(Boolean).join(' · ') || 'em dia'} tone={atrasadas || follow ? 'amber' : 'slate'} icon={ListTodo} onClick={() => go('gestao_tarefas')} />
        <StatCard label="Orçamentos em aberto" value={String(openQuotes.length)} hint={money(openQuotes.reduce((a, q) => a + docTotals(q.lines, q.descontoValor).total, 0))} icon={FileText} onClick={() => go('gestao_orcamentos')} />
        <StatCard label="Obras em andamento" value={String(salesRunning.length)} hint={money(salesRunning.reduce((a, x) => a + docTotals(x.lines, x.descontoValor).total, 0))} icon={Briefcase} onClick={() => go('gestao_orcamentos')} />
        <StatCard label="Diárias a fechar" value={money(diariasValor)} hint={`${diariasAbertas.reduce((a, l) => a + l.quantidade, 0).toLocaleString('pt-BR')} diária(s) em aberto`} tone="amber" icon={HardHat} onClick={() => go('gestao_diarias')} />
        <StatCard label="Previsto (saldo + receber − pagar)" value={money(saldoContas + s.receberAberto - s.pagarAberto)} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div className={`${cardCls} p-4 xl:col-span-3`}>
          <div className="flex justify-between items-center mb-3">
            <h3 className="font-bold text-sm text-slate-900">Fluxo de caixa mensal</h3>
            <div className="flex gap-3 text-[10px] text-slate-500">
              <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> Entradas</span>
              <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" /> Saídas</span>
              <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-emerald-200 inline-block" /><i className="w-2.5 h-2.5 rounded-sm bg-rose-200 inline-block" /> Previsto (em aberto)</span>
            </div>
          </div>
          <div className="flex items-end gap-2 h-48">
            {flow.map(r => {
              const ein = r.entradasRealizadas + r.entradasPrevistas;
              const eout = r.saidasRealizadas + r.saidasPrevistas;
              const h = (v: number) => `${(v / maxBar) * 100}%`;
              return (
                <div key={r.mes} className="flex-1 flex flex-col items-center h-full" title={`${monthLabel(r.mes)}\nEntradas: ${money(r.entradasRealizadas)} (+${money(r.entradasPrevistas)} previsto)\nSaídas: ${money(r.saidasRealizadas)} (+${money(r.saidasPrevistas)} previsto)`}>
                  <div className="flex-1 w-full flex items-end justify-center gap-0.5">
                    <div className="w-1/2 max-w-5 flex flex-col justify-end h-full">
                      <div className="bg-emerald-200 rounded-t-sm" style={{ height: h(r.entradasPrevistas) }} />
                      <div className="bg-emerald-500" style={{ height: h(r.entradasRealizadas) }} />
                    </div>
                    <div className="w-1/2 max-w-5 flex flex-col justify-end h-full">
                      <div className="bg-rose-200 rounded-t-sm" style={{ height: h(r.saidasPrevistas) }} />
                      <div className="bg-rose-500" style={{ height: h(r.saidasRealizadas) }} />
                    </div>
                  </div>
                  <span className={`text-[10px] mt-1 ${r.mes === today.slice(0, 7) ? 'font-bold text-blue-700' : 'text-slate-500'}`}>{monthLabel(r.mes)}</span>
                  <span className={`text-[9px] ${ein - eout < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{(ein - eout) >= 0 ? '+' : ''}{Math.round(ein - eout).toLocaleString('pt-BR')}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className={`${cardCls} p-4 xl:col-span-2`}>
          <h3 className="font-bold text-sm text-slate-900 mb-2 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4 text-amber-500" /> Vencidos e próximos 7 dias</h3>
          {upcoming.length === 0 ? <p className="text-xs text-slate-500">Nada pendente nos próximos dias.</p> : (
            <table className="w-full"><tbody>
              {upcoming.map(e => {
                const sit = entrySituation(e, today);
                return (
                  <tr key={e.id} className="cursor-pointer hover:bg-slate-50" onClick={() => go('gestao_' + e.tipo)}>
                    <td className={`${tdCls} whitespace-nowrap`}>{dateBr(e.vencimento)}</td>
                    <td className={tdCls}><div className="font-semibold truncate max-w-[110px] sm:max-w-[180px]">{e.descricao}</div><div className="text-[10px] text-slate-500">{e.clientId ? clientName(e.clientId) : e.workerId ? workerName(e.workerId) : ''}</div></td>
                    <td className={`${tdCls} text-right font-bold whitespace-nowrap ${e.tipo === 'receber' ? 'text-blue-700' : 'text-red-700'}`}>{e.tipo === 'receber' ? '+' : '−'}{money(e.valor)}
                      {/* celular: a situação vai embaixo do valor */}
                      <div className="sm:hidden font-normal">{sit === 'vencido' ? <Badge color="red">Vencido</Badge> : sit === 'vence_hoje' ? <Badge color="amber">Hoje</Badge> : null}</div></td>
                    <td className={`${tdCls} hidden sm:table-cell`}>{sit === 'vencido' ? <Badge color="red">Vencido</Badge> : sit === 'vence_hoje' ? <Badge color="amber">Hoje</Badge> : null}</td>
                  </tr>
                );
              })}
            </tbody></table>
          )}
        </div>
      </div>
    </div>
  );
};
