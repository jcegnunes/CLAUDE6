/**
 * Acesso por área dentro do módulo Gestão (comercial, financeiro, operacional,
 * cadastros). O administrador vê tudo; os demais usuários (perfil administrativo)
 * veem as áreas marcadas em Parâmetros da Gestão → Acesso por área. Sem marcação,
 * o usuário vê todas (comportamento anterior).
 *
 * É um controle de tela e menu: o banco (gestao_records) continua liberado para
 * os perfis admin/administrativo da empresa.
 */
import { host } from './host.platform';
import { configureStore, getSettings } from './store';
import type { GestaoArea } from './types';

configureStore({ companyId: () => host.companyId(), userName: () => host.currentUser()?.name || '', userId: () => host.currentUser()?.id || '' });

export const AREAS: GestaoArea[] = ['comercial', 'financeiro', 'operacional', 'rh', 'cadastros'];

export const AREA_LABEL: Record<GestaoArea, string> = {
  comercial: 'Comercial (funil, tarefas, orçamentos, precificação, contratos)',
  financeiro: 'Financeiro (receber, pagar, NFS-e, diárias, conciliação, DRE, comissões)',
  operacional: 'Operacional (obras, compras, estoque e frota)',
  rh: 'RH (funcionários, salários, folha e férias)',
  cadastros: 'Cadastros (serviços, fornecedores, profissionais, contas, categorias)'
};

/** Área de cada tela do módulo (as que não estão aqui são de todos: Painel). */
export const VIEW_AREA: Record<string, GestaoArea> = {
  gestao_funil: 'comercial',
  gestao_tarefas: 'comercial',
  gestao_cliente360: 'comercial',
  gestao_orcamentos: 'comercial',
  gestao_precificacao: 'comercial',
  gestao_contratos: 'comercial',
  gestao_receber: 'financeiro',
  gestao_nfse: 'financeiro',
  gestao_pagar: 'financeiro',
  gestao_diarias: 'financeiro',
  gestao_conciliacao: 'financeiro',
  gestao_dre: 'financeiro',
  gestao_comissoes: 'financeiro',
  gestao_obras: 'operacional',
  gestao_compras: 'operacional',
  gestao_estoque: 'operacional',
  gestao_frota: 'operacional',
  gestao_funcionarios: 'rh',
  gestao_folha: 'rh',
  gestao_cadastros: 'cadastros'
};

type UserLike = { id: string; role: string } | null | undefined;

export function userAreas(user: UserLike = host.currentUser()): GestaoArea[] {
  if (!user) return [];
  if (user.role === 'admin') return [...AREAS];
  const set = getSettings().acessos?.[user.id];
  return set ? AREAS.filter(a => set.includes(a)) : [...AREAS];
}

export function canAccessArea(area: GestaoArea, user: UserLike = host.currentUser()): boolean {
  return userAreas(user).includes(area);
}

export function canSeeView(viewId: string, user: UserLike = host.currentUser()): boolean {
  const area = VIEW_AREA[viewId];
  return !area || canAccessArea(area, user);
}
