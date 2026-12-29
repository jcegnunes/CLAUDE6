/**
 * Categorias de serviço: cadastro (Parâmetros da Gestão → Categorias de serviço e NFS-e) com os dados da NFS-e
 * de cada uma. Sem cadastro salvo, vale a lista padrão (SERVICE_CATEGORIES).
 * Orçamentos, planilhas, serviços, oportunidades e obras guardam o NOME da categoria.
 */
import { active, batch, getSettings, saveSettings, upsertRecord } from './store';
import { SERVICE_CATEGORIES } from './rules';
import type { GestaoSettings, ServiceCategory, ServiceNfseCodes } from './types';

const slug = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const norm = (t?: string) => (t || '').trim().toLowerCase();

export function serviceCategories(s: GestaoSettings = getSettings()): ServiceCategory[] {
  return s.categoriasServico?.length ? s.categoriasServico : SERVICE_CATEGORIES.map(nome => ({ id: `cat-${slug(nome)}`, nome, ativo: true }));
}

/** nomes das categorias ativas (para as listas de escolha) */
export const categoryNames = (s?: GestaoSettings): string[] => serviceCategories(s).filter(c => c.ativo !== false).map(c => c.nome);

export function findCategory(nome?: string, s?: GestaoSettings): ServiceCategory | undefined {
  return nome?.trim() ? serviceCategories(s).find(c => norm(c.nome) === norm(nome)) : undefined;
}

/** códigos da NFS-e da categoria (só se o código de tributação estiver preenchido) */
export function categoryNfse(nome?: string, s?: GestaoSettings): ServiceNfseCodes | undefined {
  const c = findCategory(nome, s);
  return c?.nfse?.cTribNac ? c.nfse : undefined;
}

/**
 * Salva o cadastro. Categoria renomeada: os registros que usavam o nome antigo
 * passam a usar o novo (orçamentos, planilhas, serviços, oportunidades e obras).
 */
export function saveServiceCategories(list: ServiceCategory[]): { renomeados: number } {
  const antes = new Map(serviceCategories().map(c => [c.id, c.nome]));
  const limpa = list.map(c => ({ ...c, nome: c.nome.trim() })).filter(c => c.nome);
  const ren = limpa.filter(c => antes.has(c.id) && norm(antes.get(c.id)) !== norm(c.nome)).map(c => [norm(antes.get(c.id)), c.nome] as const);
  let renomeados = 0;
  batch(() => {
    saveSettings({ categoriasServico: limpa });
    if (!ren.length) return;
    const troca = (v?: string) => ren.find(([de]) => de === norm(v))?.[1];
    for (const col of ['quotes', 'pricingSheets', 'services', 'opportunities', 'sales'] as const) {
      for (const r of active(col) as Array<{ id: string; categoria?: string }>) {
        const novo = troca(r.categoria);
        if (novo) { upsertRecord(col, { ...r, categoria: novo } as never); renomeados++; }
      }
    }
  });
  return { renomeados };
}
