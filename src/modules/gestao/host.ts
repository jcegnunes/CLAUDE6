/**
 * Dados "de fora" do módulo Gestão: empresa, usuário e clientes.
 *
 * - Fase local (pasta gestao, app independente): host.standalone.ts — cadastros próprios.
 * - Na plataforma JVM 11: host.platform.ts — lê o DielectricStorageService
 *   (mesmo padrão do módulo SPDA), e os clientes passam a ser os da plataforma.
 */
import type { GClient } from './types';

export interface GestaoHostUser {
  id: string;
  name: string;
  role: string;
}

export interface GestaoHost {
  companyId(): string;
  currentUser(): GestaoHostUser | null;
  clients(): GClient[];
  findClient(id: string): GClient | undefined;
  saveClient(c: GClient): GClient;
  deleteClient(id: string): void;
  /** true = clientes são do cadastro da plataforma (tela própria fica só leitura) */
  sharedClients: boolean;
}
