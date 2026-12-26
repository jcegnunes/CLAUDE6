import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toGClient, toPlatformClient } from '../host.platform';
import { __resetCache, applyRemote, configureStore, getCollection, getRecord, setLocalChangeHandler, upsertRecord, allRefsOfCompany, type ChangeRef } from '../store';
import type { Client } from '../../../types';
import { __resetLocalStoreForTests } from '../../../services/localStore';

// localStorage em memória (o teste roda no Node)
const mem: Record<string, string> = {};
vi.stubGlobal('localStorage', {
  getItem: k => (k in mem ? mem[k] : null),
  setItem: (k, v) => { mem[k] = String(v); },
  removeItem: k => { delete mem[k]; },
  clear: () => { Object.keys(mem).forEach(k => delete mem[k]); },
  key: i => Object.keys(mem)[i] ?? null,
  get length() { return Object.keys(mem).length; }
} as Storage);

describe('clientes da plataforma no módulo Gestão', () => {
  const base: Client = {
    id: 'c1', companyId: 'emp', module: 'ensaios', razaoSocial: 'Metalúrgica X Ltda', nomeFantasia: 'Metal X', cnpj: '12.345.678/0001-90',
    inscricaoEstadual: '123', endereco: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Betim', estado: 'MG', cep: '32600-000',
    telefone: '', whatsapp: '(31) 99999-0000', email: 'a@x.com', responsavel: 'Ana', cargoResponsavel: 'Compras', createdAt: '2026-01-01', updatedAt: '2026-01-02'
  };

  it('converte o cliente da plataforma (PJ/PF, endereço com número, telefone)', () => {
    const g = toGClient(base);
    expect(g).toMatchObject({ id: 'c1', tipo: 'PJ', documento: '12.345.678/0001-90', endereco: 'Rua A, 10', telefone: '(31) 99999-0000', responsavel: 'Ana' });
    expect(toGClient({ ...base, cnpj: '123.456.789-09' }).tipo).toBe('PF');
  });

  it('ao editar, mantém os campos que só a plataforma tem e o módulo do cliente', () => {
    const p = toPlatformClient({ id: 'c1', razaoSocial: 'Metalúrgica X S/A', documento: '12.345.678/0001-90' }, base);
    expect(p).toMatchObject({ id: 'c1', module: 'ensaios', razaoSocial: 'Metalúrgica X S/A', inscricaoEstadual: '123', bairro: 'Centro', cep: '32600-000', cargoResponsavel: 'Compras' });
  });

  it('cliente novo criado no Gestão fica marcado com o módulo gestao', () => {
    const p = toPlatformClient({ razaoSocial: 'Novo', documento: '' });
    expect(p.module).toBe('gestao');
    expect(p.id).toBeTruthy();
  });
});

describe('armazenamento e sincronização do módulo', () => {
  let refs: ChangeRef[] = [];
  beforeEach(() => {
    Object.keys(mem).forEach(k => delete mem[k]);
    __resetLocalStoreForTests();
    __resetCache();
    configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
    refs = [];
    setLocalChangeHandler(r => { refs.push(...r); });
  });

  it('cada gravação avisa a sincronização com coleção, id e empresa', () => {
    const w = upsertRecord('workers', { nome: 'João', funcao: 'Ajudante' } as never);
    // registro novo vai com base null (sem versão anterior) + o registro de auditoria da criação
    expect(refs.filter(r => r.collection === 'workers')).toEqual([{ collection: 'workers', id: w.id, companyId: 'emp', base: null }]);
    expect(refs.filter(r => r.collection === 'audit')).toHaveLength(1);
  });

  it('edição leva a versão anterior como base e registra o que mudou', () => {
    const w = upsertRecord('workers', { nome: 'João', funcao: 'Ajudante' } as never);
    refs.length = 0;
    upsertRecord('workers', { ...w, funcao: 'Eletricista' } as never);
    const ref = refs.find(r => r.collection === 'workers');
    expect((ref?.base as { funcao: string }).funcao).toBe('Ajudante');
    const audit = (getCollection('audit') as Array<{ action: string; changes?: Array<{ campo: string; de: string; para: string }> }>).filter(a => a.action === 'alterou');
    expect(audit[audit.length - 1].changes).toEqual([{ campo: 'funcao', de: 'Ajudante', para: 'Eletricista' }]);
  });

  it('dados recebidos do servidor entram, sem sobrescrever edição pendente', () => {
    const w = upsertRecord('workers', { id: 'w1', nome: 'Local' } as never);
    const n = applyRemote([
      { id: 'w1', collection: 'workers', company_id: 'emp', payload: { ...w, nome: 'Servidor' }, deleted_at: null, updated_at: '2026-12-01' },
      { id: 'w2', collection: 'workers', company_id: 'emp', payload: { id: 'w2', nome: 'Maria' }, deleted_at: null, updated_at: '2026-12-01' },
      { id: 'emp', collection: 'settings', company_id: 'emp', payload: { companyId: 'emp', quoteValidadeDias: 30 }, deleted_at: null, updated_at: '2026-12-01' }
    ], (c, id) => c === 'workers' && id === 'w1');
    expect(n).toBe(2);
    const nomes = (getCollection('workers') as Array<{ id: string; nome: string; companyId: string }>).map(x => `${x.id}:${x.nome}:${x.companyId}`).sort();
    expect(nomes).toEqual(['w1:Local:emp', 'w2:Maria:emp']);
    expect((getRecord('settings', 'emp') as { quoteValidadeDias: number }).quoteValidadeDias).toBe(30);
  });

  it('exclusão no servidor chega como exclusão lógica', () => {
    applyRemote([{ id: 'w3', collection: 'workers', company_id: 'emp', payload: { id: 'w3', nome: 'X' }, deleted_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02' }], () => false);
    expect((getCollection('workers') as Array<{ deletedAt?: string }>)[0].deletedAt).toBe('2026-12-02T00:00:00Z');
  });

  it('primeiro envio: lista só os registros da empresa atual', () => {
    upsertRecord('workers', { id: 'a', nome: 'A' } as never);
    upsertRecord('workers', { id: 'b', nome: 'B', companyId: 'outra' } as never);
    expect(allRefsOfCompany().filter(r => r.collection === 'workers').map(r => r.id)).toEqual(['a']);
  });
});

describe('cartão do cliente no módulo Gestão', () => {
  it('conta orçamentos e soma só os aprovados', async () => {
    const { quoteStatsByClient } = await import('../clientStats');
    const linha = (v: number) => [{ id: 'l', descricao: 'x', quantidade: 1, unidade: 'un', precoUnitario: v, custoUnitario: 0 }];
    upsertRecord('quotes', { id: 'q1', clientId: 'c1', status: 'aprovado', lines: linha(1000), descontoValor: 100 } as never);
    upsertRecord('quotes', { id: 'q2', clientId: 'c1', status: 'enviado', lines: linha(500), descontoValor: 0 } as never);
    upsertRecord('quotes', { id: 'q3', clientId: 'c2', status: 'aprovado', lines: linha(200), descontoValor: 0, deletedAt: '2026-12-01' } as never);
    const s = quoteStatsByClient();
    expect(s.c1).toEqual({ orcamentos: 2, aprovados: 1, valorAprovado: 900 });
    expect(s.c2).toBeUndefined();
  });
});
