/**
 * Dados "de fora" do módulo Gestão dentro da plataforma JVM: empresa e usuário
 * logado vêm do DielectricStorageService, e os clientes são os do cadastro da
 * plataforma marcados com o módulo "gestao" (+ antigos sem marca, compartilhados),
 * sincronizados com o Supabase pela tabela de clientes que já existe.
 */
import { DielectricStorageService } from '../../services/syncEngine';
import type { Client } from '../../types';
import type { GestaoHost } from './host';
import type { GClient } from './types';

export const GESTAO_CLIENT_MODULE = 'gestao';

const companyId = () => DielectricStorageService.getSessionCompanyId() || DielectricStorageService.getActiveCompany()?.id || '';
const digits = (v?: string) => (v || '').replace(/\D/g, '');

export function toGClient(c: Client): GClient {
  return {
    id: c.id,
    companyId: c.companyId || companyId(),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    deletedAt: c.deletedAt,
    tipo: digits(c.cnpj).length === 11 ? 'PF' : 'PJ',
    razaoSocial: c.razaoSocial || '',
    nomeFantasia: c.nomeFantasia || '',
    documento: c.cnpj || '',
    endereco: [c.endereco, c.numero].filter(Boolean).join(', '),
    cidade: c.cidade || '',
    estado: c.estado || '',
    telefone: c.telefone || c.whatsapp || '',
    email: c.email || '',
    responsavel: c.responsavel || '',
    observacoes: c.observacoes,
    pagamento: c.pagamento,
    condicoesPagamento: c.condicoesPagamento,
    logoUrl: c.logoUrl,
    representantes: c.representantes
  };
}

/** Cliente do módulo → cliente da plataforma (mantém os campos que só a plataforma tem). */
export function toPlatformClient(g: Partial<GClient>, prev?: Client): Client {
  const now = new Date().toISOString();
  return {
    numero: '', bairro: '', cep: '', cargoResponsavel: '', createdAt: now,
    ...prev,
    id: g.id || prev?.id || `cli-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    companyId: prev?.companyId || g.companyId || companyId(),
    module: prev ? prev.module : GESTAO_CLIENT_MODULE,
    razaoSocial: g.razaoSocial ?? prev?.razaoSocial ?? '',
    nomeFantasia: g.nomeFantasia ?? prev?.nomeFantasia ?? '',
    cnpj: g.documento ?? prev?.cnpj ?? '',
    // a plataforma separa o número; aqui o endereço vem inteiro
    endereco: g.endereco ?? prev?.endereco ?? '',
    ...(g.endereco !== undefined && prev ? { numero: '' } : {}),
    cidade: g.cidade ?? prev?.cidade ?? '',
    estado: g.estado ?? prev?.estado ?? '',
    telefone: g.telefone ?? prev?.telefone ?? '',
    email: g.email ?? prev?.email ?? '',
    responsavel: g.responsavel ?? prev?.responsavel ?? '',
    observacoes: g.observacoes ?? prev?.observacoes,
    pagamento: 'pagamento' in g ? g.pagamento : prev?.pagamento,
    condicoesPagamento: g.condicoesPagamento ?? prev?.condicoesPagamento,
    logoUrl: g.logoUrl ?? prev?.logoUrl,
    representantes: g.representantes ?? prev?.representantes,
    updatedAt: now
  } as Client;
}

const findPlatform = (id: string) => DielectricStorageService.getClients('ALL').find(c => c.id === id);

const nameOf = (c: GClient) => c.nomeFantasia || c.razaoSocial;

export const host: GestaoHost = {
  // o módulo cadastra/edita clientes, gravando no cadastro da plataforma
  sharedClients: false,
  companyId,
  currentUser: () => {
    const u = DielectricStorageService.getCurrentUser();
    return u && u.id ? { id: u.id, name: u.name, role: u.role } : null;
  },
  clients: () => DielectricStorageService.getClients(companyId() || undefined, GESTAO_CLIENT_MODULE)
    .map(toGClient)
    .sort((a, b) => nameOf(a).trim().localeCompare(nameOf(b).trim(), 'pt-BR', { sensitivity: 'base', numeric: true })),
  findClient: id => { const c = findPlatform(id); return c ? toGClient(c) : undefined; },
  saveClient: c => {
    let prev = c.id ? findPlatform(c.id) : undefined;
    if (!prev && digits(c.documento).length >= 11) {
      // mesmo CNPJ/CPF já cadastrado em outro módulo: usa o mesmo cliente, que passa a ser
      // compartilhado (aparece nos dois módulos) em vez de mudar de módulo
      const dup = DielectricStorageService.getClients(companyId() || undefined).find(x => digits(x.cnpj) === digits(c.documento));
      if (dup) prev = dup.module && dup.module !== GESTAO_CLIENT_MODULE ? { ...dup, module: '' } : dup;
    }
    return toGClient(DielectricStorageService.saveClient(toPlatformClient({ ...c, id: prev?.id || c.id }, prev)));
  },
  deleteClient: id => DielectricStorageService.deleteClient(id)
};

/**
 * Clientes que vieram do app local (backup da fase local, coleção "clients"):
 * entram no cadastro da plataforma com o mesmo id. Se o CNPJ/CPF já existir na
 * plataforma, a plataforma junta com o cadastro existente: devolve id antigo → id final
 * para religar orçamentos, lançamentos e notas.
 */
export function importLocalClients(list: GClient[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const c of list) {
    if (!c || c.deletedAt || !c.id) continue;
    const saved = host.saveClient({ ...c, companyId: companyId() });
    map[c.id] = saved.id;
  }
  return map;
}

/** Usuários da empresa que usam a Gestão (para o acesso por área e as comissões). */
export function companyUsers(): Array<{ id: string; name: string; role: string }> {
  return DielectricStorageService.getUsers(companyId() || undefined)
    .filter(u => u && u.id && (u.role === 'admin' || u.role === 'administrativo'))
    .map(u => ({ id: u.id, name: u.name, role: u.role }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Dados da empresa em Configurações e Backup (os mesmos dos laudos e certificados), usados nas propostas. */
export interface PlatformCompanyData {
  nome?: string; razaoSocial?: string; cnpj?: string; endereco?: string; cidadeUf?: string;
  phone?: string; email?: string; website?: string; instagram?: string; logoUrl?: string;
  responsavel?: string; responsavelTitulo?: string; crea?: string; creaEmpresa?: string;
}
export function platformCompany(): PlatformCompanyData {
  try {
    const i = DielectricStorageService.getCompanyInfo();
    const id = companyId();
    // dados de outra empresa no aparelho não servem
    if (!i || (i.ownerCompanyId && id && i.ownerCompanyId !== id)) return {};
    const tr = i.technicalResponsible;
    const cidade = [i.neighborhood, [i.city, i.state].filter(Boolean).join('/')].filter(Boolean).join(' – ');
    return {
      nome: i.name, razaoSocial: i.legalName, cnpj: i.cnpj,
      endereco: [i.address, i.number, i.complement].map(x => (x || '').trim()).filter(Boolean).join(', '), cidadeUf: cidade,
      phone: i.phone, email: i.email, website: i.website, instagram: i.instagram, logoUrl: i.logoUrl,
      responsavel: tr?.name, responsavelTitulo: tr?.title, crea: tr?.creaNumber, creaEmpresa: i.creaCompanyRegister
    };
  } catch { return {}; }
}
