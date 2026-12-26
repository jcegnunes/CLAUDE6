/**
 * Telas do módulo Gestão na plataforma: cada uma leva o <FeedbackHost /> (avisos
 * e confirmações do módulo), gera os lançamentos recorrentes ao abrir e liga a
 * sincronização com o Supabase enquanto está aberta.
 */
import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CloudOff, Lock, RefreshCw } from 'lucide-react';
import { ensureDefaults, fixDuplicateNumbers, host, runRecurring } from '../repository';
import { runContracts } from '../erp';
import { canSeeView } from '../access';
import { getGestaoSyncStatus, startGestaoSync, subscribeGestaoSync, syncGestao, type GestaoSyncStatus } from '../sync';
import { FeedbackHost, notify } from './ui';
import { AuditView } from './AuditView';
import { ObrasView } from './ObrasView';
import { StockView } from './StockView';
import { PurchasesView } from './PurchasesView';
import { ContractsView } from './ContractsView';
import { CommissionsView } from './CommissionsView';
import { EmployeesView } from './EmployeesView';
import { PayrollMonthView } from './PayrollMonthView';
import { FleetView } from './FleetView';
import { DashboardView } from './DashboardView';
import { QuotesView } from './QuotesView';
import { PricingView } from './PricingView';
import { FinanceView } from './FinanceView';
import { DailyView } from './DailyView';
import { RegistersView } from './RegistersView';
import { SettingsView } from './SettingsView';
import { ConciliacaoView } from './ConciliacaoView';
import { DreView } from './DreView';
import { NfseView } from './NfseView';
import { FunnelView } from './FunnelView';
import { TasksView } from './TasksView';
import { ClientsCrmView } from './ClientsCrmView';

let prepared = '';

const time = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');

const SyncLine: React.FC = () => {
  const [s, setS] = useState<GestaoSyncStatus>(getGestaoSyncStatus());
  useEffect(() => subscribeGestaoSync(setS), []);
  const Icon = s.running ? RefreshCw : s.lastError ? AlertTriangle : s.lastSyncAt ? CheckCircle2 : CloudOff;
  const color = s.lastError ? 'text-amber-700 bg-amber-50 border-amber-200' : 'text-slate-500 bg-white border-slate-200';
  const text = s.running
    ? 'Sincronizando…'
    : s.lastError
      ? s.lastError
      : s.lastSyncAt
        ? `Sincronizado às ${time(s.lastSyncAt)}${s.pending ? ` · ${s.pending} alteração(ões) aguardando envio` : ''}`
        : s.pending ? `${s.pending} alteração(ões) aguardando envio (sem conexão com o servidor)` : 'Dados neste aparelho';
  return (
    <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-[11px] font-semibold ${color}`}>
      <Icon className={`w-3.5 h-3.5 shrink-0 ${s.running ? 'animate-spin' : ''}`} />
      <span className="flex-1 min-w-0">{text}</span>
      {!s.running && (
        <button type="button" className="text-blue-600 hover:underline shrink-0" onClick={() => { void syncGestao(); }}>Sincronizar agora</button>
      )}
    </div>
  );
};

const NoAccess: React.FC = () => (
  <div className="p-8 text-center bg-white rounded-2xl border border-slate-200">
    <Lock className="w-8 h-8 text-slate-300 mx-auto mb-2" />
    <p className="font-bold text-sm text-slate-700">Sem acesso a esta área da Gestão</p>
    <p className="text-xs text-slate-500 mt-1">Peça ao administrador para liberar em Parâmetros da Gestão → Acesso por área.</p>
  </div>
);

const screen = (View: React.FC, viewId?: string): React.FC => {
  const Screen: React.FC = () => {
    const [ready, setReady] = useState(false);
    useEffect(() => {
      let alive = true;
      const stop = startGestaoSync();
      // categorias/conta padrão e recorrentes: depois de receber os dados do servidor
      // (aparelho novo não cria categorias repetidas), uma vez por empresa e dia
      void syncGestao().finally(() => {
        try {
          const key = `${host.companyId()}@${new Date().toISOString().slice(0, 10)}`;
          if (prepared !== key) {
            ensureDefaults(); runRecurring(); runContracts();
            // números repetidos (dois aparelhos sem conexão): renumera os que ainda são internos/rascunho
            const dup = fixDuplicateNumbers();
            if (dup.renumerados.length) notify(`Números repetidos entre aparelhos foram corrigidos: ${dup.renumerados.join(', ')}.`);
            if (dup.pendentes.length) notify(`Atenção: número repetido em orçamento já enviado (${dup.pendentes.map(d => d.numero).join(', ')}). Confira e renumere um deles.`, 'error');
            prepared = key;
          }
        } catch (e) { console.error('[Gestão] preparação:', e); }
        if (alive) setReady(true);
      });
      return () => { alive = false; stop(); };
    }, []);
    return (
      <div className="space-y-3">
        <SyncLine />
        {viewId && !canSeeView(viewId) ? <NoAccess /> : ready ? <View /> : <div className="p-6 text-center text-xs text-slate-500">Carregando os dados da gestão…</div>}
        <FeedbackHost />
      </div>
    );
  };
  return Screen;
};

const Receber: React.FC = () => <FinanceView tipo="receber" />;
const Pagar: React.FC = () => <FinanceView tipo="pagar" />;

export const GestaoDashboardScreen = screen(DashboardView);
export const GestaoQuotesScreen = screen(QuotesView, 'gestao_orcamentos');
export const GestaoFunnelScreen = screen(FunnelView, 'gestao_funil');
export const GestaoTasksScreen = screen(TasksView, 'gestao_tarefas');
export const GestaoClient360Screen = screen(ClientsCrmView, 'gestao_cliente360');
export const GestaoPricingScreen = screen(PricingView, 'gestao_precificacao');
export const GestaoContractsScreen = screen(ContractsView, 'gestao_contratos');
export const GestaoReceberScreen = screen(Receber, 'gestao_receber');
export const GestaoPagarScreen = screen(Pagar, 'gestao_pagar');
export const GestaoConciliacaoScreen = screen(ConciliacaoView, 'gestao_conciliacao');
export const GestaoDreScreen = screen(DreView, 'gestao_dre');
export const GestaoNfseScreen = screen(NfseView, 'gestao_nfse');
export const GestaoDailyScreen = screen(DailyView, 'gestao_diarias');
export const GestaoCommissionsScreen = screen(CommissionsView, 'gestao_comissoes');
export const GestaoObrasScreen = screen(ObrasView, 'gestao_obras');
export const GestaoPurchasesScreen = screen(PurchasesView, 'gestao_compras');
export const GestaoStockScreen = screen(StockView, 'gestao_estoque');
export const GestaoFleetScreen = screen(FleetView, 'gestao_frota');
export const GestaoEmployeesScreen = screen(EmployeesView, 'gestao_funcionarios');
export const GestaoPayrollMonthScreen = screen(PayrollMonthView, 'gestao_folha');
export const GestaoRegistersScreen = screen(() => <RegistersView />, 'gestao_cadastros');
export const GestaoAuditScreen = screen(() => <AuditView />);
export const GestaoSettingsScreen = screen(SettingsView);
