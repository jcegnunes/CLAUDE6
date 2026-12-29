/** Manifesto do módulo Gestão Administrativa (lido pelo registro de módulos). */
import { Contact, ListTodo, Target, Handshake, ArrowDownCircle, ArrowUpCircle, ArrowLeftRight, BarChart3, Briefcase, Wallet, Calculator, FileText, FolderOpen, HardHat, LayoutDashboard, ReceiptText, Settings, FileSignature, BadgePercent, Building2, ShoppingCart, Package, Boxes, History, Car, Users, Wallet as WalletIcon, IdCard } from 'lucide-react';
import { canSeeView } from './access';
import { lazyView } from '../../utils/lazyView';
import type { UserRole } from '../../types';
import type { PlatformModule } from '../types';

const ADM: UserRole[] = ['admin', 'administrativo'];
const screen = (name: string) => lazyView(() => import('./views/platformScreens'), name);
/**
 * Telas ocultas por enquanto (Operacional, Pessoas/RH, Comissões e Contratos de manutenção). Os dados e
 * as telas continuam no sistema; para voltar a mostrar, tire o id daqui.
 */
export const GESTAO_TELAS_OCULTAS = new Set([
  'gestao_obras', 'gestao_compras', 'gestao_estoque', 'gestao_frota',
  'gestao_funcionarios', 'gestao_folha',
  'gestao_comissoes',
  'gestao_contratos',
  'gestao_cadastros' // os cadastros ficam dentro de Parâmetros da Gestão
]);

/** Acesso por área (Parâmetros da Gestão): esconde do menu as telas que o usuário não usa. */
const area = (id: string) => () => !GESTAO_TELAS_OCULTAS.has(id) && canSeeView(id);

export const GESTAO_MODULE_ID = 'gestao';

export const gestaoModule: PlatformModule = {
  id: GESTAO_MODULE_ID,
  label: 'Gestão',
  description: 'CRM comercial (funil, tarefas, cliente 360), orçamentos, precificação, contratos de manutenção, obras com custo previsto x realizado, compras e estoque, frota, RH com folha mensal e férias, contas a pagar e a receber com cobrança PIX, comissões, conciliação bancária, DRE e diárias de mão de obra.',
  icon: Briefcase,
  roles: ADM,
  // Clientes (cadastro da plataforma, só os do módulo Gestão) logo abaixo do Painel; sem Ordens de Serviço
  workspace: { topGroups: ['clientes'], sharedGroups: ['sistema'], hiddenItems: ['service_orders'] },
  View: screen('GestaoDashboardScreen'),
  menuItems: [
    { id: 'gestao', label: 'Dashboard', icon: LayoutDashboard, roles: ADM, top: true },
    { id: 'gestao_funil', label: 'Funil comercial', icon: Target, roles: ADM, section: 'comercial', visible: area('gestao_funil'), View: screen('GestaoFunnelScreen') },
    { id: 'gestao_tarefas', label: 'Tarefas e follow-ups', icon: ListTodo, roles: ADM, section: 'comercial', visible: area('gestao_tarefas'), View: screen('GestaoTasksScreen') },
    { id: 'gestao_cliente360', label: 'Cliente 360', icon: Contact, roles: ADM, section: 'comercial', visible: area('gestao_cliente360'), View: screen('GestaoClient360Screen') },
    { id: 'gestao_contratos', label: 'Contratos de manutenção', icon: FileSignature, roles: ADM, section: 'comercial', visible: area('gestao_contratos'), View: screen('GestaoContractsScreen') },
    { id: 'gestao_orcamentos', label: 'Orçamentos', icon: FileText, roles: ADM, visible: area('gestao_orcamentos'), View: screen('GestaoQuotesScreen') },
    { id: 'gestao_precificacao', label: 'Precificação', icon: Calculator, roles: ADM, visible: area('gestao_precificacao'), View: screen('GestaoPricingScreen') },
    { id: 'gestao_obras', label: 'Obras (custos)', icon: Building2, roles: ADM, section: 'operacional', visible: area('gestao_obras'), View: screen('GestaoObrasScreen') },
    { id: 'gestao_compras', label: 'Compras', icon: ShoppingCart, roles: ADM, section: 'operacional', visible: area('gestao_compras'), View: screen('GestaoPurchasesScreen') },
    { id: 'gestao_estoque', label: 'Materiais e estoque', icon: Package, roles: ADM, section: 'operacional', visible: area('gestao_estoque'), View: screen('GestaoStockScreen') },
    { id: 'gestao_frota', label: 'Frota', icon: Car, roles: ADM, section: 'operacional', visible: area('gestao_frota'), View: screen('GestaoFleetScreen') },
    { id: 'gestao_funcionarios', label: 'Funcionários', icon: IdCard, roles: ADM, section: 'rh', visible: area('gestao_funcionarios'), View: screen('GestaoEmployeesScreen') },
    { id: 'gestao_folha', label: 'Folha mensal', icon: WalletIcon, roles: ADM, section: 'rh', visible: area('gestao_folha'), View: screen('GestaoPayrollMonthScreen') },
    { id: 'gestao_receber', label: 'Contas a receber', icon: ArrowUpCircle, roles: ADM, section: 'financeiro', visible: area('gestao_receber'), View: screen('GestaoReceberScreen') },
    { id: 'gestao_nfse', label: 'Emissor NFS-e', icon: ReceiptText, roles: ADM, section: 'financeiro', parent: 'gestao_receber', visible: area('gestao_nfse'), View: screen('GestaoNfseScreen') },
    { id: 'gestao_pagar', label: 'Contas a pagar', icon: ArrowDownCircle, roles: ADM, section: 'financeiro', visible: area('gestao_pagar'), View: screen('GestaoPagarScreen') },
    // subitem de Contas a pagar (pagamento das diárias)
    { id: 'gestao_diarias', label: 'Diárias de mão de obra', icon: HardHat, roles: ADM, section: 'financeiro', parent: 'gestao_pagar', visible: area('gestao_diarias'), View: screen('GestaoDailyScreen') },
    { id: 'gestao_comissoes', label: 'Comissões', icon: BadgePercent, roles: ADM, section: 'financeiro', parent: 'gestao_pagar', visible: area('gestao_comissoes'), View: screen('GestaoCommissionsScreen') },
    { id: 'gestao_conciliacao', label: 'Conciliação', icon: ArrowLeftRight, roles: ADM, section: 'financeiro', visible: area('gestao_conciliacao'), View: screen('GestaoConciliacaoScreen') },
    { id: 'gestao_dre', label: 'Resultado (DRE)', icon: BarChart3, roles: ADM, section: 'financeiro', visible: area('gestao_dre'), View: screen('GestaoDreScreen') },
    { id: 'gestao_cadastros', label: 'Cadastros', icon: FolderOpen, roles: ADM, visible: area('gestao_cadastros'), View: screen('GestaoRegistersScreen') }
  ],
  menuSections: [
    { id: 'comercial', label: 'Comercial (CRM)', icon: Handshake },
    { id: 'operacional', label: 'Operacional', icon: Boxes },
    { id: 'rh', label: 'Pessoas (RH)', icon: Users },
    { id: 'financeiro', label: 'Financeiro', icon: Wallet }
  ],
  settingsItems: [
    { id: 'gestao_config', label: 'Parâmetros da Gestão', icon: Settings, roles: ['admin'], View: screen('GestaoSettingsScreen') },
    { id: 'gestao_historico', label: 'Histórico da Gestão', icon: History, roles: ['admin'], View: screen('GestaoAuditScreen') }
  ]
};
