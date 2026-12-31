import { ViewErrorBoundary } from './components/ViewErrorBoundary';
import React, { useState, useEffect, Suspense } from 'react';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { MobileBottomNav } from './components/MobileBottomNav';

import { AndroidAppShell } from './components/AndroidAppShell';

import { User, TestRecord, Equipment } from './types';
import { DielectricStorageService } from './services/syncEngine';
import { AuthService } from './services/authService';
import { SupabaseService } from './services/supabaseService';
import { LoginView } from './views/LoginView';
import { createDefaultCompanyForUser } from './views/CompanySetupView';
import { EMPTY_USER } from './services/syncEngine';
import { lazyView } from './utils/lazyView';
import { isPortalOnlyHost, isPortalOnlyPath, validationCodeFromLocation } from './config/validationPortalConfig';
import { ModalErrorBoundary } from './components/ModalErrorBoundary';
import { startPhotoStorage } from './services/photoExternalizer';
import { PLATFORM_MODULES, canSeeModule, isModuleEnabled } from './modules/registry';
import { canUseModule, getAvailableWorkspaces, loadSavedWorkspace, saveWorkspace, type Workspace } from './modules/workspaces';
import { ModuleLauncherView } from './views/ModuleLauncherView';
import { APP_ONLY_MODULE, APP_TARGET } from './appTarget';
import { SpdaAppBottomNav, SpdaAppTopBar } from './components/SpdaAppBars';
import { requestServiceOrderInspection, requestServiceOrderReport, requestNewInspection } from './modules/spda/views/navigation';

/** APP JVM SPDA: barras no padrão do app de Ensaios de EPI e menu sempre em gaveta. */
const IS_SPDA_APP = APP_TARGET === 'spda';

/** Motivo exato de o usuário não entrar no APP JVM SPDA, e como liberar. */
function spdaAccessProblem(user: User, moduleId = APP_ONLY_MODULE || 'spda'): string {
  const info = DielectricStorageService.getCompanyInfo();
  const company = DielectricStorageService.getActiveCompany()?.name || 'a empresa';
  const labels: Record<string, string> = { ensaios: 'Ensaios de EPI', treinamentos: 'Treinamentos', spda: 'SPDA', gestao: 'Gestão' };
  const nome = labels[moduleId] || moduleId;
  if (!isModuleEnabled(info, moduleId)) {
    return `O módulo ${nome} está desligado para ${company}. Um administrador da empresa liga em Configurações & Backup → Módulos do sistema (plataforma web).`;
  }
  const mod = PLATFORM_MODULES.find(m => m.id === moduleId);
  if (mod && !mod.roles.includes(user.role)) {
    return `O perfil do usuário ${user.name} (${user.role}) não tem acesso ao módulo ${nome}. Um administrador muda o perfil em Configurações & Backup → Usuários.`;
  }
  if (!canUseModule(user, moduleId)) {
    const liberados = (user.allowedModules || []).map(m => labels[m] || m).join(' + ') || 'nenhum módulo';
    return `O cadastro de ${user.name} libera só: ${liberados}. Um administrador marca o módulo ${nome} para este usuário em Configurações & Backup → Usuários (plataforma web).`;
  }
  return `O usuário ${user.name} não tem o módulo ${nome} liberado. Peça ao administrador para liberar na plataforma.`;
}

// Telas carregadas sob demanda (arquivos separados)
const DashboardView = lazyView(() => import('./views/DashboardView'), 'DashboardView');
const TestWizardView = lazyView(() => import('./views/TestWizardView'), 'TestWizardView');
const TestsListView = lazyView(() => import('./views/TestsListView'), 'TestsListView');
const EquipmentView = lazyView(() => import('./views/EquipmentView'), 'EquipmentView');
const ServiceOrdersView = lazyView(() => import('./views/ServiceOrdersView'), 'ServiceOrdersView');
const ClientsView = lazyView(() => import('./views/ClientsView'), 'ClientsView');
const LabInstrumentsView = lazyView(() => import('./views/LabInstrumentsView'), 'LabInstrumentsView');
const NormsView = lazyView(() => import('./views/NormsView'), 'NormsView');
const SyncManagerView = lazyView(() => import('./views/SyncManagerView'), 'SyncManagerView');
const AuditLogsView = lazyView(() => import('./views/AuditLogsView'), 'AuditLogsView');
const BackupSettingsView = lazyView(() => import('./views/BackupSettingsView'), 'BackupSettingsView');
const ReportEmissionView = lazyView(() => import('./views/ReportEmissionView'), 'ReportEmissionView');
const AndroidFieldModeView = lazyView(() => import('./views/AndroidFieldModeView'), 'AndroidFieldModeView');
const MobileCameraCompanionView = lazyView(() => import('./views/MobileCameraCompanionView'), 'MobileCameraCompanionView');
const CertificateValidationView = lazyView(() => import('./components/CertificateValidationView'), 'CertificateValidationView');
// Janelas (PDF, QR Code, câmera, instalação): baixadas só quando abertas
const QRCodeScannerModal = lazyView(() => import('./components/QRCodeScannerModal'), 'QRCodeScannerModal');
const LaudoViewModal = lazyView(() => import('./components/LaudoViewModal'), 'LaudoViewModal');
const CertificadoViewModal = lazyView(() => import('./components/CertificadoViewModal'), 'CertificadoViewModal');
const AndroidInstallModal = lazyView(() => import('./components/AndroidInstallModal'), 'AndroidInstallModal');
const MobileCameraBridgeModal = lazyView(() => import('./components/MobileCameraBridgeModal'), 'MobileCameraBridgeModal');
const LocalDeviceFilesManagerModal = lazyView(() => import('./components/LocalDeviceFilesManagerModal'), 'LocalDeviceFilesManagerModal');

const viewFallback = (
  <div className="flex items-center justify-center py-24 text-[14px] text-[#5E6A78]" role="status">Carregando…</div>
);

export default function App() {
  // Check for Mobile Camera Companion Mode (?cam=JVM-CAM-XXXX or #cam=JVM-CAM-XXXX)
  const urlParams = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, '?'));
  const initialCamSession = urlParams.get('cam') || hashParams.get('cam');
  const [mobileCamSessionId, setMobileCamSessionId] = useState<string | null>(initialCamSession);

  // Check if current URL is a public validation URL like /validar/VAL-JVM-2026-A8B1C4
  const currentPath = window.location.pathname;
  // Só a consulta de certificados (sem login): /validador, o antigo validador.jvmlab.com.br
  // e qualquer tela aberta dentro de outro site (quadro do Wix)
  const isFramed = (() => { try { return window.self !== window.top; } catch { return true; } })();
  const isPortalHost = isPortalOnlyHost(window.location.hostname) || isPortalOnlyPath(currentPath) || isFramed;
  const isDirectValidation = isPortalHost || currentPath.startsWith('/validar');
  const pathValidationCode = isDirectValidation ? validationCodeFromLocation(currentPath, window.location.search) : '';

  // Auth & Multi-Company Login State
  // login vence a cada 7 dias (AuthService.SESSION_MAX_DAYS): ao abrir já vai para a tela de login com o aviso
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => { AuthService.enforceSessionLimit(); return AuthService.isAuthenticated(); });

  // ...e também com o sistema aberto (aparelho que fica ligado de um dia para o outro)
  useEffect(() => {
    if (!isAuthenticated) return;
    // prazo de 7 dias + usuário bloqueado/excluído no cadastro (confere no banco quando há internet)
    let lastAccessCheck = 0;
    const check = () => {
      if (AuthService.enforceSessionLimit()) return;
      if (Date.now() - lastAccessCheck < 60000) return;
      lastAccessCheck = Date.now();
      void AuthService.enforceAccountAccess();
    };
    check();
    const timer = window.setInterval(check, 60000);
    window.addEventListener('online', check);
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
    };
  }, [isAuthenticated]);

  // App Navigation & User State
  const [activeView, setActiveView] = useState<string>(isDirectValidation ? 'validar' : 'dashboard');
  const [currentUser, setCurrentUser] = useState<User>(() => {
    const storedUser = AuthService.getCurrentUser();
    if (storedUser) return storedUser;
    return EMPTY_USER;
  });

  // Módulo escolhido depois do login (Ensaios de EPI, Treinamentos...).
  // Reabrindo o app com a sessão ativa, volta ao último módulo usado.
  const [workspaceId, setWorkspaceId] = useState<string | null>(() => {
    const u = AuthService.getCurrentUser();
    return u && u.id ? loadSavedWorkspace(u.id) : null;
  });
  // APP JVM SPDA: só o módulo do app (o usuário precisa ter acesso a ele)
  const availableWorkspaces = isAuthenticated && currentUser.id
    ? getAvailableWorkspaces(DielectricStorageService.getCompanyInfo(), currentUser).filter(w => !APP_ONLY_MODULE || w.id === APP_ONLY_MODULE)
    : [];
  const currentWorkspace = availableWorkspaces.find(w => w.id === workspaceId)
    || (availableWorkspaces.length === 1 ? availableWorkspaces[0] : undefined);
  const homeView = currentWorkspace?.home || 'dashboard';
  // módulo ativo já na renderização: as telas filhas leem a lista de clientes ao montar,
  // antes dos efeitos do App; com o módulo ainda vazio, apareciam os clientes de todos os módulos
  DielectricStorageService.setSessionModule(currentWorkspace?.id);
  const chooseWorkspace = (ws: Workspace) => {
    saveWorkspace(currentUser.id, ws.id);
    setWorkspaceId(ws.id);
    setActiveView(ws.home);
  };
  // "Trocar" no menu: volta para a tela de escolha (o último usado fica marcado)
  const switchWorkspace = availableWorkspaces.length > 1 ? () => setWorkspaceId(null) : undefined;

  // Tela inicial do módulo: o painel dos Ensaios de EPI ("dashboard") nunca abre dentro de outro módulo
  // (login, troca de usuário e empresa nova pedem "dashboard"; no SPDA vai para o Painel do SPDA)
  useEffect(() => {
    if (currentWorkspace && (activeView === 'dashboard' || activeView === 'android_home') && currentWorkspace.home !== 'dashboard') {
      setActiveView(currentWorkspace.home);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentWorkspace?.id, activeView]);

  // módulo ativo da sessão: novos clientes/instrumentos entram no módulo atual (cada módulo com sua lista)
  useEffect(() => {
    DielectricStorageService.setSessionModule(currentWorkspace?.id);
  }, [currentWorkspace?.id]);

  /**
   * Sessão da empresa: remove do aparelho dados de outras empresas e inicia a
   * sincronização (restrita à empresa do usuário) com o Supabase.
   */
  const startCompanySession = (companyId: string) => {
    DielectricStorageService.purgeOtherCompanies(companyId);
    SupabaseService.startAutoSync();
    SupabaseService.syncNow().catch(() => {});
  };

  // Primeiro acesso: o usuário sem empresa cadastrada vê a tela "Cadastre sua empresa".
  // null = verificando (consulta a empresa do usuário no banco, se preciso)
  const [needsCompanySetup, setNeedsCompanySetup] = useState<boolean | null>(null);

  useEffect(() => {
    if (!isAuthenticated || isDirectValidation || initialCamSession) {
      setNeedsCompanySetup(false);
      return;
    }
    let cancelled = false;
    // Com internet, exige a sessão do Supabase Auth (versões anteriores do
    // app não tinham): sem ela o banco não entrega nem recebe dados.
    AuthService.hasValidServerSession().then(valid => {
      if (!cancelled && !valid) {
        AuthService.logout('Por segurança, entre novamente com seu usuário e senha.');
      }
    });
    const companyId = currentUser?.companyId;
    const local = companyId ? DielectricStorageService.getCompanyById(companyId) : undefined;
    if (local && (local.cnpj || local.legalName)) { // empresa cadastrada (CNPJ é opcional: basta a razão social ou o nome)
      if (DielectricStorageService.getActiveCompany().id !== local.id) {
        DielectricStorageService.setActiveCompany(local);
      }
      startCompanySession(local.id);
      setNeedsCompanySetup(false);
      return;
    }
    if (!companyId) {
      setNeedsCompanySetup(true);
      return;
    }
    setNeedsCompanySetup(null);
    SupabaseService.fetchCompanyById(companyId).then(found => {
      if (cancelled) return;
      setNeedsCompanySetup(!(found && (found.cnpj || found.legalName)));
      if (found && (found.cnpj || found.legalName)) startCompanySession(found.id);
      if (found) setDataVersion(v => v + 1);
    });
    return () => { cancelled = true; };
  }, [isAuthenticated, currentUser?.id, currentUser?.companyId]);

  // Sem a tela "Cadastre sua empresa": quem ainda não tem empresa ganha um cadastro mínimo
  // (pessoa física, no nome dele) e entra direto; empresa existente incompleta só é aberta.
  useEffect(() => {
    if (needsCompanySetup !== true) return;
    if (currentUser.companyId) {
      startCompanySession(currentUser.companyId);
      setNeedsCompanySetup(false);
      return;
    }
    try {
      const user = createDefaultCompanyForUser(currentUser);
      setCurrentUser(user);
      if (user.companyId) startCompanySession(user.companyId);
      setActiveView('dashboard');
      setDataVersion(v => v + 1);
    } finally {
      setNeedsCompanySetup(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsCompanySetup]);

  // Offline / Online & Sync
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [syncToast, setSyncToast] = useState<{ show: boolean; message: string; type: 'success' | 'info' | 'error' } | null>(null);

  // Field / Android Mode
  const [isFieldMode, setIsFieldMode] = useState<boolean>(false);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState<boolean>(false);

  // Modals & Active Records
  const [isQRScannerOpen, setIsQRScannerOpen] = useState<boolean>(false);
  // Menu com todas as telas (celular)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [isGlobalMobileCamOpen, setIsGlobalMobileCamOpen] = useState<boolean>(false);
  const [isDeviceFilesModalOpen, setIsDeviceFilesModalOpen] = useState<boolean>(false);
  const [activeLaudoTest, setActiveLaudoTest] = useState<TestRecord | null>(null);
  const [activeCertificadoTest, setActiveCertificadoTest] = useState<TestRecord | null>(null);
  const [validationCodeForPortal, setValidationCodeForPortal] = useState<string>(pathValidationCode || '');

  // Pre-selected parameters for wizard
  const [wizardPreSelectedEqId, setWizardPreSelectedEqId] = useState<string | undefined>();
  const [wizardPreSelectedOSId, setWizardPreSelectedOSId] = useState<string | undefined>();
  const [editingTest, setEditingTest] = useState<TestRecord | null>(null);
  const [equipmentViewSelectedEq, setEquipmentViewSelectedEq] = useState<Equipment | null>(null);

  // Pre-selected parameters for report emission
  const [reportPreSelectedOSId, setReportPreSelectedOSId] = useState<string | undefined>();
  const [reportPreSelectedClientId, setReportPreSelectedClientId] = useState<string | undefined>();

  // Versão dos dados: incrementada a cada alteração local ou recebida do Supabase
  const [dataVersion, setDataVersion] = useState<number>(0);

  // Update pending queue count
  const refreshSyncCount = () => {
    const stats = DielectricStorageService.getPendingStats();
    // conflitos de edição aguardando escolha também aparecem no contador
    setPendingSyncCount(stats.totalPending + DielectricStorageService.getOpenConflicts().length);
  };

  useEffect(() => {
    refreshSyncCount();
    // Fotos dos ensaios: guardadas à parte no aparelho, lidas só quando exibidas
    startPhotoStorage();

    // Sincronização automática com o Supabase (banco único): envio da fila
    // local, download incremental, Realtime e reenvio ao voltar a conexão.
    // Não roda no portal público de validação nem na câmera remota.
    // (iniciada somente após o login, com a empresa do usuário definida)

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    const handleDataChanged = () => {
      setDataVersion(v => v + 1);
      refreshSyncCount();
    };
    const handleAuthChanged = (e: any) => {
      if (e.detail?.user) {
        setCurrentUser(e.detail.user);
        setIsAuthenticated(true);
      } else {
        setIsAuthenticated(false);
      }
      setDataVersion(v => v + 1);
    };

    const handleStorageQuota = () => {
      setSyncToast({
        show: true,
        type: 'error',
        message: 'Armazenamento do aparelho cheio. Conecte-se à internet para enviar os ensaios e fotos pendentes ao Supabase.'
      });
      setTimeout(() => setSyncToast(null), 7000);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('jvm-data-changed', handleDataChanged);
    window.addEventListener('jvm-auth-changed', handleAuthChanged);
    window.addEventListener('jvm-storage-quota', handleStorageQuota);
    // atalhos dos módulos (ex.: Painel do Treinamentos → Certificados)
    const handleNavigate = (e: Event) => { const view = (e as CustomEvent<string>).detail; if (view) setActiveView(view); };
    window.addEventListener('jvm-navigate', handleNavigate);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('jvm-data-changed', handleDataChanged);
      window.removeEventListener('jvm-auth-changed', handleAuthChanged);
      window.removeEventListener('jvm-storage-quota', handleStorageQuota);
      window.removeEventListener('jvm-navigate', handleNavigate);
    };
  }, []);

  /** Troca de usuário (senha conferida): recomeça como num novo login */
  const handleUserSwitched = (user: User) => {
    setCurrentUser(user);
    setWorkspaceId(null);
    setActiveView('dashboard');
    setIsMobileMenuOpen(false);
    setDataVersion(v => v + 1);
  };

  const handleLogout = () => {
    AuthService.logout();
    setIsAuthenticated(false);
    setWorkspaceId(null);
  };

  // Trigger manual sync
  const handleTriggerSync = async () => {
    setIsSyncing(true);
    try {
      // Envia a fila local e baixa as alterações feitas em outros dispositivos
      const res = await DielectricStorageService.syncWithCentralServer(isOnline);
      refreshSyncCount();

      if (res.success) {
        setSyncToast({
          show: true,
          type: 'success',
          message: res.message || `${res.pushedCount} item(ns) sincronizado(s) com a plataforma!`
        });
      } else {
        setSyncToast({
          show: true,
          type: 'info',
          message: res.error || 'Dispositivo offline. Todos os arquivos e registros estão salvos com segurança na memória local.'
        });
      }
    } catch (err: any) {
      console.warn('Sync notice:', err);
      setSyncToast({
        show: true,
        type: 'error',
        message: 'Aviso de sincronização: dados salvos localmente no dispositivo.'
      });
    } finally {
      setIsSyncing(false);
      setTimeout(() => setSyncToast(null), 5000);
    }
  };

  // Start new test helper
  const handleStartTest = (equipmentId?: string, osId?: string) => {
    setEditingTest(null);
    setWizardPreSelectedEqId(equipmentId);
    setWizardPreSelectedOSId(osId);
    setActiveView('wizard');
  };

  // Edit existing test helper
  const handleEditTest = (test: TestRecord) => {
    setEditingTest(test);
    setWizardPreSelectedEqId(test.equipmentId);
    setWizardPreSelectedOSId(test.serviceOrderId);
    setActiveView('wizard');
  };

  // Completed Test Callback from Wizard
  const handleTestFinished = (test: TestRecord) => {
    setEditingTest(null);
    refreshSyncCount();
    setActiveLaudoTest(test);
    setActiveView('tests');
  };

  // Módulo SPDA: 'Executar Ensaios' e 'Relatório' da OS abrem a inspeção/relatório SPDA (não os ensaios de EPI)
  const openSpdaInspectionForOS = (osId: string) => { requestServiceOrderInspection(osId); setActiveView('spda'); };
  const openSpdaReportForOS = (osId: string) => { requestServiceOrderReport(osId); setActiveView('spda_relatorio'); };

  // Menu "Nova Inspeção" (SPDA): dispara o diálogo de nova inspeção e abre a tela de Inspeções e laudos.
  const handleModuleNavigate = (view: string) => {
    if (view === 'spda_nova') { requestNewInspection(); setActiveView('spda'); return; }
    setActiveView(view);
  };

  // Open Report Emission with optional filters
  const handleOpenReportEmission = (osId?: string, clientId?: string) => {
    setReportPreSelectedOSId(osId);
    setReportPreSelectedClientId(clientId);
    setActiveView('reports');
  };

  // Telas dos módulos (src/modules): só se o módulo estiver ligado e o perfil tiver acesso
  const renderModuleView = (prefix: string) => PLATFORM_MODULES
    .filter(m => activeView === m.id
      && isModuleEnabled(DielectricStorageService.getCompanyInfo(), m.id)
      && m.roles.includes(currentUser.role)
      && canSeeModule(m, currentUser)
      && canUseModule(currentUser, m.id))
    // sem dataVersion na chave: a sincronização dos ensaios não fecha o que está sendo editado
    .map(m => <m.View key={`${prefix}_${m.id}`} />)
    .concat(PLATFORM_MODULES
      .filter(m => isModuleEnabled(DielectricStorageService.getCompanyInfo(), m.id) && canSeeModule(m, currentUser) && canUseModule(currentUser, m.id))
      .flatMap(m => [...(m.settingsItems || []), ...(m.menuItems || [])]
        .filter(it => it.id === activeView && it.id !== m.id && it.roles.includes(currentUser.role)
          && (!('visible' in it) || !it.visible || it.visible())))
      .map(it => (it.View ? <it.View key={`${prefix}_${it.id}`} /> : null)));

  // If this device was opened by scanning the remote camera QR code on a mobile phone
  if (mobileCamSessionId) {
    return (
      <Suspense fallback={viewFallback}>
      <MobileCameraCompanionView
        sessionId={mobileCamSessionId}
        onExit={() => {
          // Clear query params and return to regular web app
          window.history.replaceState({}, '', window.location.pathname);
          setMobileCamSessionId(null);
        }}
      />
      </Suspense>
    );
  }

  // If user is directly on public validation portal
  if (activeView === 'validar') {
    return (
      <Suspense fallback={viewFallback}>
      <CertificateValidationView
        initialCode={validationCodeForPortal}
        onBackToApp={isPortalHost ? undefined : () => {
          setValidationCodeForPortal('');
          setActiveView('dashboard');
          if (window.history.pushState) {
            window.history.pushState(null, '', '/');
          }
        }}
      />
      </Suspense>
    );
  }

  // If not authenticated, show Multi-User & Multi-Company Login Screen
  if (!isAuthenticated) {
    return (
      <LoginView
        onLoginSuccess={(user) => {
          setNeedsCompanySetup(null);
          setCurrentUser(user);
          setIsAuthenticated(true);
          // a cada login o usuário escolhe o módulo
          setWorkspaceId(null);
          setDataVersion(v => v + 1);
        }}
      />
    );
  }

  // Verificando a empresa do usuário no banco
  if (needsCompanySetup === null) {
    return (
      <div className="min-h-screen bg-[#EEF1F4] flex items-center justify-center">
        <p className="text-[14px] text-[#5E6A78]" role="status">Carregando dados da empresa…</p>
      </div>
    );
  }

  // Usuário ainda sem empresa: o cadastro é criado sozinho (pessoa física, no nome dele) e ele entra
  // direto na plataforma, sem a tela "Cadastre sua empresa". Os dados completos ficam em Configurações.
  // (contas aprovadas pelo "Criar conta" já chegam com a empresa criada no banco)
  if (needsCompanySetup) {
    return (
      <div className="min-h-screen bg-[#EEF1F4] flex items-center justify-center">
        <p className="text-[14px] text-[#5E6A78]" role="status">Preparando o seu acesso…</p>
      </div>
    );
  }

  // APP de um módulo só (APP JVM SPDA) e usuário sem acesso a ele
  if (APP_ONLY_MODULE && availableWorkspaces.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 p-6">
        <div className="max-w-sm w-full bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-3 text-center">
          <h1 className="text-lg font-black text-slate-900">Sem acesso ao módulo {APP_ONLY_MODULE === 'gestao' ? 'Gestão' : 'SPDA'}</h1>
          <p className="text-sm text-slate-600">{spdaAccessProblem(currentUser)}</p>
          <p className="text-[11px] text-slate-500">Depois de liberado na plataforma web, toque em Sair e entre de novo.</p>
          <button type="button" onClick={handleLogout} className="w-full rounded-xl bg-[#0A2540] text-white font-bold py-2.5">Sair</button>
        </div>
      </div>
    );
  }

  // Depois do login: escolha do módulo do sistema
  if (!currentWorkspace) {
    return (
      <ModuleLauncherView
        user={currentUser}
        companyName={DielectricStorageService.getActiveCompany()?.name || ''}
        workspaces={availableWorkspaces}
        lastWorkspaceId={loadSavedWorkspace(currentUser.id)}
        onSelect={chooseWorkspace}
        onLogout={handleLogout}
      />
    );
  }

  // If user is in Android Mode, render the full Android Application Shell
  if (isFieldMode) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col justify-start antialiased text-slate-800">
        <AndroidAppShell
          currentUser={currentUser}
          onUserChange={setCurrentUser}
          onUserSwitched={handleUserSwitched}
          activeView={activeView}
          onNavigate={handleModuleNavigate}
          isOnline={isOnline}
          onToggleOnline={() => setIsOnline(!isOnline)}
          pendingSyncCount={pendingSyncCount}
          onTriggerSync={handleTriggerSync}
          isSyncing={isSyncing}
          onOpenQRScanner={() => setIsQRScannerOpen(true)}
          onStartNewTest={(eqId, osId) => handleStartTest(eqId, osId)}
          onOpenLaudo={(t) => setActiveLaudoTest(t)}
          onOpenCertificado={(t) => setActiveCertificadoTest(t)}
          onSelectEquipment={(eq) => {
            setEquipmentViewSelectedEq(eq);
            setActiveView('equipment');
          }}
          onOpenInstallModal={() => setIsInstallModalOpen(true)}
          onOpenDeviceFilesModal={() => setIsDeviceFilesModalOpen(true)}
          onExitAndroidMode={() => setIsFieldMode(false)}
          onLogout={handleLogout}
        >
          {/* Main Content inside Android App Frame (100% of fields and views preserved) */}
          <ViewErrorBoundary resetKey={activeView} onGoHome={() => setActiveView(homeView)}>
          <Suspense fallback={viewFallback}>
          {(activeView === 'dashboard' || activeView === 'android_home') && (
            <AndroidFieldModeView
              key={`android_dash_${dataVersion}`}
              currentUser={currentUser}
              onOpenQRScanner={() => setIsQRScannerOpen(true)}
              onStartNewTest={(eqId) => handleStartTest(eqId)}
              onNavigate={setActiveView}
              isOnline={isOnline}
              onToggleOnline={() => setIsOnline(!isOnline)}
              pendingSyncCount={pendingSyncCount}
              onTriggerSync={handleTriggerSync}
              isSyncing={isSyncing}
              onOpenTestLaudo={(t) => setActiveLaudoTest(t)}
              onOpenCertificado={(t) => setActiveCertificadoTest(t)}
              onOpenInstallModal={() => setIsInstallModalOpen(true)}
              onOpenDeviceFiles={() => setIsDeviceFilesModalOpen(true)}
            />
          )}

          {activeView === 'wizard' && (
            <TestWizardView
              key={`android_wiz_${editingTest?.id || wizardPreSelectedEqId || 'new'}_${wizardPreSelectedOSId || 'none'}`}
              currentUser={currentUser}
              onFinishTest={handleTestFinished}
              editingTest={editingTest}
              onCancelEdit={() => {
                setEditingTest(null);
                setActiveView('tests');
              }}
              preSelectedEquipmentId={wizardPreSelectedEqId}
              preSelectedOSId={wizardPreSelectedOSId}
            />
          )}

          {activeView === 'tests' && (
            <TestsListView
              key={`android_tests_${dataVersion}`}
              onOpenLaudo={(t) => setActiveLaudoTest(t)}
              onOpenCertificado={(t) => setActiveCertificadoTest(t)}
              onStartNewTest={() => handleStartTest()}
              onEditTest={handleEditTest}
              onValidateOnline={(code) => {
                setValidationCodeForPortal(code);
                setActiveView('validar');
              }}
              onOpenReportEmission={() => setActiveView('reports')}
            />
          )}

          {activeView === 'reports' && (
            <ReportEmissionView
              key={`android_reports_${dataVersion}_${reportPreSelectedOSId || 'none'}`}
              currentUser={currentUser}
              onOpenTestLaudo={(t) => setActiveLaudoTest(t)}
              preSelectedOSId={reportPreSelectedOSId}
              preSelectedClientId={reportPreSelectedClientId}
            />
          )}

          {activeView === 'equipment' && (
            <EquipmentView
              key={`android_eq_${dataVersion}`}
              onStartNewTest={(eqId) => handleStartTest(eqId)}
              onOpenTestLaudo={(t) => setActiveLaudoTest(t)}
              initialSelectedEquipment={equipmentViewSelectedEq}
            />
          )}

          {activeView === 'service_orders' && (
            <ServiceOrdersView
              key={`android_so_${dataVersion}`}
              onStartTestForOS={(osId, eqId) => (currentWorkspace.id === 'spda' ? openSpdaInspectionForOS(osId) : handleStartTest(eqId, osId))}
              onOpenReportForOS={currentWorkspace.id === 'spda' ? openSpdaReportForOS : handleOpenReportEmission}
              spdaMode={currentWorkspace.id === 'spda'}
            />
          )}

          {activeView === 'clients' && <ClientsView key={`android_clients_${dataVersion}`} />}

          {/* sem dataVersion na chave: um evento de dados (sync/gravação) não fecha o cadastro em andamento */}
          {activeView === 'instruments' && <LabInstrumentsView key="android_inst" />}

          {activeView === 'norms' && <NormsView key={`android_norms_${dataVersion}`} />}

          {activeView === 'sync' && (
            <SyncManagerView
              key={`android_sync_${dataVersion}`}
              isOnline={isOnline}
              onToggleOnline={() => setIsOnline(!isOnline)}
              onManualSync={handleTriggerSync}
              isSyncing={isSyncing}
            />
          )}

          {activeView === 'audit' && <AuditLogsView key={`android_audit_${dataVersion}`} />}

          {activeView === 'backup' && <BackupSettingsView key={`android_backup_${dataVersion}`} workspaceId={currentWorkspace.id} />}
          {renderModuleView('android')}
          </Suspense>
          </ViewErrorBoundary>
        </AndroidAppShell>

        {/* MODAL: QR Code Live Scanner & Lookup */}
        {isQRScannerOpen && (
          <ModalErrorBoundary onClose={() => setIsQRScannerOpen(false)}>
            <Suspense fallback={null}>
              <QRCodeScannerModal
                isOpen={isQRScannerOpen}
                onClose={() => setIsQRScannerOpen(false)}
                onSelectEquipment={(eq) => {
                  setEquipmentViewSelectedEq(eq);
                  setActiveView('equipment');
                }}
                onSelectValidationCode={(code) => {
                  setValidationCodeForPortal(code);
                  setActiveView('validar');
                }}
              />
            </Suspense>
          </ModalErrorBoundary>
        )}

        {/* MODAL: Laudo Técnico PDF Viewer */}
        {activeLaudoTest && (
          <ModalErrorBoundary onClose={() => setActiveLaudoTest(null)}>
            <Suspense fallback={null}>
              <LaudoViewModal
                test={activeLaudoTest}
                isOpen={!!activeLaudoTest}
                onClose={() => setActiveLaudoTest(null)}
                onEditTest={handleEditTest}
              />
            </Suspense>
          </ModalErrorBoundary>
        )}

        {/* MODAL: Certificado de Conformidade PDF Viewer */}
        {activeCertificadoTest && (
          <ModalErrorBoundary onClose={() => setActiveCertificadoTest(null)}>
            <Suspense fallback={null}>
              <CertificadoViewModal
                test={activeCertificadoTest}
                isOpen={!!activeCertificadoTest}
                onClose={() => setActiveCertificadoTest(null)}
                onEditTest={handleEditTest}
              />
            </Suspense>
          </ModalErrorBoundary>
        )}

        {/* MODAL: Guia de Instalação Android PWA / APK */}
        {isInstallModalOpen && (
          <ModalErrorBoundary onClose={() => setIsInstallModalOpen(false)}>
            <Suspense fallback={null}>
              <AndroidInstallModal
                isOpen={isInstallModalOpen}
                onClose={() => setIsInstallModalOpen(false)}
                onLaunchAndroidMode={() => setIsFieldMode(true)}
              />
            </Suspense>
          </ModalErrorBoundary>
        )}

        {/* MODAL: Gerenciador de Arquivos e Laudos Salvos no Dispositivo */}
        {isDeviceFilesModalOpen && (
          <ModalErrorBoundary onClose={() => setIsDeviceFilesModalOpen(false)}>
            <Suspense fallback={null}>
              <LocalDeviceFilesManagerModal
                isOpen={isDeviceFilesModalOpen}
                onClose={() => setIsDeviceFilesModalOpen(false)}
              />
            </Suspense>
          </ModalErrorBoundary>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col antialiased text-slate-800 relative">
      {/* Floating Sync Notification Toast */}
      {syncToast && (
        <div className="fixed top-4 right-4 z-50 max-w-md animate-bounce-short shadow-2xl rounded-2xl overflow-hidden border">
          <div className={`p-4 flex items-start gap-3 ${
            syncToast.type === 'success'
              ? 'bg-emerald-900 border-emerald-500 text-white'
              : syncToast.type === 'error'
              ? 'bg-red-900 border-red-500 text-white'
              : 'bg-slate-900 border-slate-700 text-white'
          }`}>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 font-bold ${
              syncToast.type === 'success' ? 'bg-emerald-500 text-white' : 'bg-orange-500 text-white'
            }`}>
              ✓
            </div>
            <div className="flex-1 text-xs">
              <p className="font-bold text-sm">
                {syncToast.type === 'success' ? 'Sincronização com a Nuvem' : 'Aviso de Armazenamento'}
              </p>
              <p className="text-slate-200 mt-0.5 leading-relaxed">{syncToast.message}</p>
            </div>
            <button
              onClick={() => setSyncToast(null)}
              className="text-slate-400 hover:text-white text-xs font-bold px-1"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Top Main Navigation Bar (APP JVM SPDA: barra no padrão do app de Ensaios de EPI) */}
      {IS_SPDA_APP ? (
        <SpdaAppTopBar
          onOpenMenu={() => setIsMobileMenuOpen(true)}
          onSync={() => { void handleTriggerSync(); void import('./modules/spda/sync').then(m => m.syncSpda()); }}
          isSyncing={isSyncing}
          pendingSyncCount={pendingSyncCount}
          isOnline={isOnline}
          onLogout={handleLogout}
          userName={currentUser.name}
          userRole={currentUser.role}
          companyName={DielectricStorageService.getActiveCompany()?.name || ''}
        />
      ) : (
      <Navbar
        currentUser={currentUser}
        onUserChange={setCurrentUser}
          onUserSwitched={handleUserSwitched}
        isOnline={isOnline}
        onToggleOnline={() => setIsOnline(!isOnline)}
        onOpenQRScanner={() => setIsQRScannerOpen(true)}
        onOpenMobileCamera={() => setIsGlobalMobileCamOpen(true)}
        isFieldMode={isFieldMode}
        onToggleFieldMode={() => setIsFieldMode(!isFieldMode)}
        onOpenInstallModal={() => setIsInstallModalOpen(true)}
        pendingSyncCount={pendingSyncCount}
        onTriggerSync={handleTriggerSync}
        isSyncing={isSyncing}
        onNavigate={setActiveView}
        activeView={activeView}
        onLogout={handleLogout}
      />
      )}

      {/* Main Container Layout */}
      <div className="flex-1 flex overflow-hidden">
        {/* Desktop Sidebar (no APP JVM SPDA o menu é sempre a gaveta, também no tablet) */}
        {!IS_SPDA_APP && <Sidebar
          activeView={activeView}
          onNavigate={handleModuleNavigate}
          userRole={currentUser.role}
          pendingSyncCount={pendingSyncCount}
          onToggleFieldMode={() => setIsFieldMode(!isFieldMode)}
          onOpenInstallModal={() => setIsInstallModalOpen(true)}
          workspace={currentWorkspace}
          onSwitchWorkspace={switchWorkspace}
        />}

        {/* Dynamic Content Canvas */}
        <main className={IS_SPDA_APP ? 'flex-1 overflow-y-auto p-3 sm:p-5 pb-[calc(7rem+env(safe-area-inset-bottom))] bg-[#F1F5F9]' : 'flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8'}>
          <ViewErrorBoundary resetKey={activeView} onGoHome={() => setActiveView(homeView)}>
          <Suspense fallback={viewFallback}>
          {activeView === 'dashboard' && (
            <DashboardView
              key={`desk_dash_${dataVersion}`}
              onNavigate={setActiveView}
              onOpenTestLaudo={(t) => setActiveLaudoTest(t)}
              onOpenTestCertificado={(t) => setActiveCertificadoTest(t)}
              onEditTest={handleEditTest}
              onSelectEquipment={(eq) => {
                setEquipmentViewSelectedEq(eq);
                setActiveView('equipment');
              }}
              onStartNewTestWithEquipment={(eqId) => handleStartTest(eqId)}
            />
          )}

          {activeView === 'wizard' && (
            <TestWizardView
              key={`desk_wiz_${editingTest?.id || wizardPreSelectedEqId || 'new'}_${wizardPreSelectedOSId || 'none'}`}
              currentUser={currentUser}
              onFinishTest={handleTestFinished}
              editingTest={editingTest}
              onCancelEdit={() => {
                setEditingTest(null);
                setActiveView('tests');
              }}
              preSelectedEquipmentId={wizardPreSelectedEqId}
              preSelectedOSId={wizardPreSelectedOSId}
            />
          )}

          {activeView === 'tests' && (
            <TestsListView
              key={`desk_tests_${dataVersion}`}
              onOpenLaudo={(t) => setActiveLaudoTest(t)}
              onOpenCertificado={(t) => setActiveCertificadoTest(t)}
              onStartNewTest={() => handleStartTest()}
              onEditTest={handleEditTest}
              onValidateOnline={(code) => {
                setValidationCodeForPortal(code);
                setActiveView('validar');
              }}
              onOpenReportEmission={() => setActiveView('reports')}
            />
          )}

          {activeView === 'reports' && (
            <ReportEmissionView
              key={`desk_reports_${dataVersion}_${reportPreSelectedOSId || 'none'}`}
              currentUser={currentUser}
              onOpenTestLaudo={(t) => setActiveLaudoTest(t)}
              preSelectedOSId={reportPreSelectedOSId}
              preSelectedClientId={reportPreSelectedClientId}
            />
          )}

          {activeView === 'equipment' && (
            <EquipmentView
              key={`desk_eq_${dataVersion}`}
              onStartNewTest={(eqId) => handleStartTest(eqId)}
              onOpenTestLaudo={(t) => setActiveLaudoTest(t)}
              initialSelectedEquipment={equipmentViewSelectedEq}
            />
          )}

          {activeView === 'service_orders' && (
            <ServiceOrdersView
              key={`desk_so_${dataVersion}`}
              onStartTestForOS={(osId, eqId) => (currentWorkspace.id === 'spda' ? openSpdaInspectionForOS(osId) : handleStartTest(eqId, osId))}
              onOpenReportForOS={currentWorkspace.id === 'spda' ? openSpdaReportForOS : handleOpenReportEmission}
              spdaMode={currentWorkspace.id === 'spda'}
            />
          )}

          {activeView === 'clients' && <ClientsView key={`desk_clients_${dataVersion}`} />}

          {activeView === 'instruments' && <LabInstrumentsView key="desk_inst" />}

          {activeView === 'norms' && <NormsView key={`desk_norms_${dataVersion}`} />}

          {activeView === 'sync' && (
            <SyncManagerView
              key={`desk_sync_${dataVersion}`}
              isOnline={isOnline}
              onToggleOnline={() => setIsOnline(!isOnline)}
              onManualSync={handleTriggerSync}
              isSyncing={isSyncing}
            />
          )}

          {activeView === 'audit' && <AuditLogsView key={`desk_audit_${dataVersion}`} />}

          {activeView === 'backup' && <BackupSettingsView key={`desk_backup_${dataVersion}`} workspaceId={currentWorkspace.id} />}
          {renderModuleView('desk')}
          </Suspense>
          </ViewErrorBoundary>
        </main>
      </div>

      {/* Mobile Android Bottom Nav (visible only on small screens) */}
      {IS_SPDA_APP ? (
        <SpdaAppBottomNav activeView={activeView} onNavigate={setActiveView} onOpenMenu={() => setIsMobileMenuOpen(true)} />
      ) : (
      <MobileBottomNav
        activeView={activeView}
        onNavigate={setActiveView}
        onOpenQRScanner={() => setIsQRScannerOpen(true)}
        pendingSyncCount={pendingSyncCount}
        onOpenMenu={() => setIsMobileMenuOpen(true)}
        homeView={homeView}
        showTestShortcuts={currentWorkspace.id === 'ensaios'}
      />
      )}

      {/* Menu com todas as telas (celular): a barra lateral abre como gaveta */}
      {isMobileMenuOpen && (
        <div className={`${IS_SPDA_APP ? '' : 'md:hidden '}fixed inset-0 z-50 flex`} role="dialog" aria-modal="true" aria-label="Menu do sistema">
          <Sidebar
            variant="drawer"
            activeView={activeView}
            onNavigate={(view) => { handleModuleNavigate(view); setIsMobileMenuOpen(false); }}
            userRole={currentUser.role}
            pendingSyncCount={pendingSyncCount}
            onToggleFieldMode={() => { setIsMobileMenuOpen(false); setIsFieldMode(!isFieldMode); }}
            onOpenInstallModal={() => { setIsMobileMenuOpen(false); setIsInstallModalOpen(true); }}
            workspace={currentWorkspace}
            onSwitchWorkspace={switchWorkspace ? () => { setIsMobileMenuOpen(false); switchWorkspace(); } : undefined}
          />
          <button
            type="button"
            className="flex-1 bg-slate-900/60"
            aria-label="Fechar menu"
            onClick={() => setIsMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* MODAL: QR Code Live Scanner & Lookup */}
      {isQRScannerOpen && (
        <ModalErrorBoundary onClose={() => setIsQRScannerOpen(false)}>
          <Suspense fallback={null}>
            <QRCodeScannerModal
              isOpen={isQRScannerOpen}
              onClose={() => setIsQRScannerOpen(false)}
              onSelectEquipment={(eq) => {
                setEquipmentViewSelectedEq(eq);
                setActiveView('equipment');
              }}
              onSelectValidationCode={(code) => {
                setValidationCodeForPortal(code);
                setActiveView('validar');
              }}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {/* MODAL: Laudo Técnico PDF Viewer */}
      {activeLaudoTest && (
        <ModalErrorBoundary onClose={() => setActiveLaudoTest(null)}>
          <Suspense fallback={null}>
            <LaudoViewModal
              test={activeLaudoTest}
              isOpen={!!activeLaudoTest}
              onClose={() => setActiveLaudoTest(null)}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {/* MODAL: Certificado de Conformidade PDF Viewer */}
      {activeCertificadoTest && (
        <ModalErrorBoundary onClose={() => setActiveCertificadoTest(null)}>
          <Suspense fallback={null}>
            <CertificadoViewModal
              test={activeCertificadoTest}
              isOpen={!!activeCertificadoTest}
              onClose={() => setActiveCertificadoTest(null)}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {/* MODAL: Guia de Instalação Android PWA / APK */}
      {isInstallModalOpen && (
        <ModalErrorBoundary onClose={() => setIsInstallModalOpen(false)}>
          <Suspense fallback={null}>
            <AndroidInstallModal
              isOpen={isInstallModalOpen}
              onClose={() => setIsInstallModalOpen(false)}
              onLaunchAndroidMode={() => setIsFieldMode(true)}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}

      {/* MODAL: Global Mobile Camera Connection Bridge */}
      <Suspense fallback={null}>
        <MobileCameraBridgeModal
          isOpen={isGlobalMobileCamOpen}
          onClose={() => setIsGlobalMobileCamOpen(false)}
          userName={currentUser.name}
          onScanReceived={(code) => {
            setIsGlobalMobileCamOpen(false);
            const allEq = DielectricStorageService.getEquipment();
            const match = allEq.find(e => e.serialNumber.toLowerCase() === code.toLowerCase() || e.qrCode.toLowerCase() === code.toLowerCase() || e.tag?.toLowerCase() === code.toLowerCase() || e.assetNumber?.toLowerCase() === code.toLowerCase());
            if (match) {
              setEquipmentViewSelectedEq(match);
              setActiveView('equipment');
            } else {
              setValidationCodeForPortal(code);
              setActiveView('validar');
            }
          }}
        />
      </Suspense>

      {/* MODAL: Gerenciador de Arquivos e Laudos Salvos no Dispositivo */}
      {isDeviceFilesModalOpen && (
        <ModalErrorBoundary onClose={() => setIsDeviceFilesModalOpen(false)}>
          <Suspense fallback={null}>
            <LocalDeviceFilesManagerModal
              isOpen={isDeviceFilesModalOpen}
              onClose={() => setIsDeviceFilesModalOpen(false)}
            />
          </Suspense>
        </ModalErrorBoundary>
      )}
    </div>
  );
}
