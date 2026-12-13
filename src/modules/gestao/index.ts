/** Manifesto do módulo Gestão Administrativa (lido pelo registro de módulos). */
import { Contact, ListTodo, Target, Handshake, ArrowDownCircle, ArrowUpCircle, ArrowLeftRight, BarChart3, Briefcase, Wallet, Calculator, FileText, FolderOpen, HardHat, LayoutDashboard, ReceiptText, Settings } from 'lucide-react';
import { lazyView } from '../../utils/lazyView';
import type { UserRole } from '../../types';
import type { PlatformModule } from '../types';

const ADM: UserRole[] = ['admin', 'administrativo'];
const screen = (name: string) => lazyView(() => import('./views/platformScreens'), name);

export const GESTAO_MODULE_ID = 'gestao';

export const gestaoModule: PlatformModule = {
  id: GESTAO_MODULE_ID,
  label: 'Gestão',
  description: 'CRM comercial (funil, tarefas, cliente 360), orçamentos, precificação, contas a pagar e a receber, conciliação bancária, DRE e diárias de mão de obra.',
  icon: Briefcase,
  roles: ADM,
  // Clientes (cadastro da plataforma, só os do módulo Gestão) logo abaixo do Painel; sem Ordens de Serviço
  workspace: { topGroups: ['clientes'], sharedGroups: ['sistema'], hiddenItems: ['service_orders'] },
  View: screen('GestaoDashboardScreen'),
  menuItems: [
    { id: 'gestao', label: 'Painel', icon: LayoutDashboard, roles: ADM, top: true },
    { id: 'gestao_funil', label: 'Funil comercial', icon: Target, roles: ADM, section: 'comercial', View: screen('GestaoFunnelScreen') },
    { id: 'gestao_tarefas', label: 'Tarefas e follow-ups', icon: ListTodo, roles: ADM, section: 'comercial', View: screen('GestaoTasksScreen') },
    { id: 'gestao_cliente360', label: 'Cliente 360', icon: Contact, roles: ADM, section: 'comercial', View: screen('GestaoClient360Screen') },
    { id: 'gestao_orcamentos', label: 'Orçamentos', icon: FileText, roles: ADM, View: screen('GestaoQuotesScreen') },
    { id: 'gestao_precificacao', label: 'Precificação', icon: Calculator, roles: ADM, View: screen('GestaoPricingScreen') },
    { id: 'gestao_receber', label: 'Contas a receber', icon: ArrowUpCircle, roles: ADM, section: 'financeiro', View: screen('GestaoReceberScreen') },
    { id: 'gestao_nfse', label: 'NFS-e', icon: ReceiptText, roles: ADM, section: 'financeiro', parent: 'gestao_receber', View: screen('GestaoNfseScreen') },
    { id: 'gestao_pagar', label: 'Contas a pagar', icon: ArrowDownCircle, roles: ADM, section: 'financeiro', View: screen('GestaoPagarScreen') },
    // subitem de Contas a pagar (pagamento das diárias)
    { id: 'gestao_diarias', label: 'Diárias de mão de obra', icon: HardHat, roles: ADM, section: 'financeiro', parent: 'gestao_pagar', View: screen('GestaoDailyScreen') },
    { id: 'gestao_conciliacao', label: 'Conciliação', icon: ArrowLeftRight, roles: ADM, section: 'financeiro', View: screen('GestaoConciliacaoScreen') },
    { id: 'gestao_dre', label: 'Resultado (DRE)', icon: BarChart3, roles: ADM, section: 'financeiro', View: screen('GestaoDreScreen') },
    { id: 'gestao_cadastros', label: 'Cadastros', icon: FolderOpen, roles: ADM, View: screen('GestaoRegistersScreen') }
  ],
  menuSections: [
    { id: 'comercial', label: 'Comercial (CRM)', icon: Handshake },
    { id: 'financeiro', label: 'Financeiro', icon: Wallet }
  ],
  settingsItems: [
    { id: 'gestao_config', label: 'Parâmetros da Gestão', icon: Settings, roles: ['admin'], View: screen('GestaoSettingsScreen') }
  ]
};
