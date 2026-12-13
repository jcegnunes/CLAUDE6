/**
 * Telas do módulo Gestão na plataforma: cada uma leva o <FeedbackHost /> (avisos
 * e confirmações do módulo), gera os lançamentos recorrentes ao abrir e liga a
 * sincronização com o Supabase enquanto está aberta.
 */
import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CloudOff, RefreshCw } from 'lucide-react';
import { ensureDefaults, host, runRecurring } from '../repository';
import { getGestaoSyncStatus, startGestaoSync, subscribeGestaoSync, syncGestao, type GestaoSyncStatus } from '../sync';
import { FeedbackHost } from './ui';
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

const screen = (View: React.FC): React.FC => {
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
          if (prepared !== key) { ensureDefaults(); runRecurring(); prepared = key; }
        } catch (e) { console.error('[Gestão] preparação:', e); }
        if (alive) setReady(true);
      });
      return () => { alive = false; stop(); };
    }, []);
    return (
      <div className="space-y-3">
        <SyncLine />
        {ready ? <View /> : <div className="p-6 text-center text-xs text-slate-500">Carregando os dados da gestão…</div>}
        <FeedbackHost />
      </div>
    );
  };
  return Screen;
};

const Receber: React.FC = () => <FinanceView tipo="receber" />;
const Pagar: React.FC = () => <FinanceView tipo="pagar" />;

export const GestaoDashboardScreen = screen(DashboardView);
export const GestaoQuotesScreen = screen(QuotesView);
export const GestaoFunnelScreen = screen(FunnelView);
export const GestaoTasksScreen = screen(TasksView);
export const GestaoClient360Screen = screen(ClientsCrmView);
export const GestaoPricingScreen = screen(PricingView);
export const GestaoReceberScreen = screen(Receber);
export const GestaoPagarScreen = screen(Pagar);
export const GestaoConciliacaoScreen = screen(ConciliacaoView);
export const GestaoDreScreen = screen(DreView);
export const GestaoNfseScreen = screen(NfseView);
export const GestaoDailyScreen = screen(DailyView);
export const GestaoRegistersScreen = screen(() => <RegistersView />);
export const GestaoSettingsScreen = screen(SettingsView);
