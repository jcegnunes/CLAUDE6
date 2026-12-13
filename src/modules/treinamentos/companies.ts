/**
 * Empresas (clientes) cadastradas no módulo Treinamentos, para escolher a
 * empresa do colaborador na emissão. No certificado sai a razão social.
 */
import type { Client } from '../../types';
import { onlyDigits } from './rules';

export type RegisteredCompany = Pick<Client, 'id' | 'razaoSocial' | 'nomeFantasia' | 'cnpj'>;

const fold = (v: string) => (v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9&]+/g, ' ').trim();

/** Nome impresso no certificado: razão social (senão o nome fantasia). */
export function companyLabel(c: Pick<RegisteredCompany, 'razaoSocial' | 'nomeFantasia'>): string {
  return (c.razaoSocial || c.nomeFantasia || '').replace(/\s+/g, ' ').trim();
}

/** Texto da opção: razão social e, se diferente, o nome fantasia. */
export function companyOptionText(c: RegisteredCompany): string {
  const label = companyLabel(c);
  const fantasy = (c.nomeFantasia || '').trim();
  return fantasy && fold(fantasy) !== fold(label) ? `${label} (${fantasy})` : label;
}

/** Empresas com nome, sem repetir o mesmo nome impresso, em ordem alfabética. */
export function companyChoices(clients: RegisteredCompany[]): RegisteredCompany[] {
  const seen = new Set<string>();
  return clients
    .filter(c => companyLabel(c))
    .filter(c => { const k = fold(companyLabel(c)); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => companyLabel(a).localeCompare(companyLabel(b), 'pt-BR'));
}

/** Empresa cadastrada que corresponde ao texto (razão social, nome fantasia ou CNPJ). */
export function matchRegisteredCompany(text: string, clients: RegisteredCompany[]): RegisteredCompany | undefined {
  const key = fold(text);
  if (!key) return undefined;
  const digits = onlyDigits(text);
  return clients.find(c => (digits.length === 14 && onlyDigits(c.cnpj || '') === digits)
    || (!!c.razaoSocial && fold(c.razaoSocial) === key)
    || (!!c.nomeFantasia && fold(c.nomeFantasia) === key));
}

/** Nome padronizado: o do cadastro quando reconhecido; senão o texto como veio. */
export function normalizeCompanyName(text: string, clients: RegisteredCompany[]): string {
  const hit = matchRegisteredCompany(text, clients);
  return hit ? companyLabel(hit) : (text || '').replace(/\s+/g, ' ').trim();
}
