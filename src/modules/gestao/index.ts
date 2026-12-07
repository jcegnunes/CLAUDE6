/** Manifesto do módulo Gestão Administrativa (lido pelo registro de módulos). */
import { ArrowDownCircle, ArrowUpCircle, ArrowLeftRight, BarChart3, Briefcase, Calculator, FileText, FolderOpen, HardHat, LayoutDashboard, Settings } from 'lucide-react';
import { lazyView } from '../../utils/lazyView';
import type { UserRole } from '../../types';
import type { PlatformModule } from '../types';

const ADM: UserRole[] = ['admin', 'administrativo'];
const screen = (name: string) => lazyView(() => import('./views/platformScreens'), name);

export const GESTAO_MODULE_ID = 'gestao';

export const gestaoModule: PlatformModule = {
  id: GESTAO_MODULE_ID,
  label: 'Gestão',
  description: 'Orçamentos, precificação, contas a pagar e a receber, conciliação bancária, DRE e diárias de mão de obra.',
  icon: Briefcase,
  roles: ADM,
  // só o bloco do módulo e a configuração do sistema (clientes ficam em Cadastros do módulo)
  workspace: { sharedGroups: ['sistema'] },
  View: screen('GestaoDashboardScreen'),
  menuItems: [
    { id: 'gestao', label: 'Painel', icon: LayoutDashboard, roles: ADM, top: true },
    { id: 'gestao_orcamentos', label: 'Orçamentos', icon: FileText, roles: ADM, View: screen('GestaoQuotesScreen') },
    { id: 'gestao_precificacao', label: 'Precificação', icon: Calculator, roles: ADM, View: screen('GestaoPricingScreen') },
    { id: 'gestao_receber', label: 'Contas a receber', icon: ArrowUpCircle, roles: ADM, View: screen('GestaoReceberScreen') },
    { id: 'gestao_pagar', label: 'Contas a pagar', icon: ArrowDownCircle, roles: ADM, View: screen('GestaoPagarScreen') },
    { id: 'gestao_conciliacao', label: 'Conciliação', icon: ArrowLeftRight, roles: ADM, View: screen('GestaoConciliacaoScreen') },
    { id: 'gestao_dre', label: 'Resultado (DRE)', icon: BarChart3, roles: ADM, View: screen('GestaoDreScreen') },
    { id: 'gestao_diarias', label: 'Diárias de mão de obra', icon: HardHat, roles: ADM, View: screen('GestaoDailyScreen') },
    { id: 'gestao_cadastros', label: 'Cadastros', icon: FolderOpen, roles: ADM, View: screen('GestaoRegistersScreen') }
  ],
  settingsItems: [
    { id: 'gestao_config', label: 'Parâmetros da Gestão', icon: Settings, roles: ['admin'], View: screen('GestaoSettingsScreen') }
  ]
};
