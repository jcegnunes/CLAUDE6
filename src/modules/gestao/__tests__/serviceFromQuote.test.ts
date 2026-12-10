import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem: Record<string, string> = {};
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (k in mem ? mem[k] : null),
  setItem: (k: string, v: string) => { mem[k] = String(v); },
  removeItem: (k: string) => { delete mem[k]; },
  clear: () => { Object.keys(mem).forEach(k => delete mem[k]); },
  key: (i: number) => Object.keys(mem)[i] ?? null,
  get length() { return Object.keys(mem).length; }
} as Storage);

import { __resetCache, configureStore, upsertRecord } from '../store';
import { __resetLocalStoreForTests } from '../../../services/localStore';
import { serviceFromQuote } from '../repository';
import { normasDeTexto } from '../rules';
import type { QuoteLine, ServiceItem } from '../types';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
});

describe('salvar orçamento no catálogo de serviços', () => {
  it('nome, descrição, custos dos itens, preço total e códigos da NFS-e', () => {
    const sv = upsertRecord('services', {
      codigo: 'SRV-001', nome: 'Inspeção SPDA', descricao: '', unidade: 'serviço', precoVenda: 1000, ativo: true, params: {} as any,
      costItems: [{ id: 'c1', kind: 'mao_obra', descricao: 'Técnico', unidade: 'diária', quantidade: 1, custoUnitario: 300 }],
      nfse: { cTribNac: '170901', cNBS: '114044300' },
      categoria: 'SPDA e Aterramento', normas: ['ABNT NBR 5419:2015', 'NR-10'],
      instrumentos: [{ id: 'i1', nome: 'Terrômetro digital', descricao: 'Medição de resistência de aterramento', imagem: 'data:image/jpeg;base64,AAAA' }]
    } as Partial<ServiceItem>);
    const lines: QuoteLine[] = [
      { id: 'a', tipo: 'servico', serviceId: sv.id, descricao: 'Inspeção SPDA\ncom laudo', unidade: 'serviço', quantidade: 2, precoUnitario: 1000, custoUnitario: 300 },
      { id: 'b', tipo: 'material', descricao: 'Cabo de cobre 35mm²', unidade: 'm', quantidade: 10, precoUnitario: 30, custoUnitario: 20 },
      { id: 'c', tipo: 'servico', descricao: '', unidade: 'serviço', quantidade: 1, precoUnitario: 0, custoUnitario: 0 }
    ];
    const s = serviceFromQuote({ titulo: 'SPDA Galpão 2', lines, descontoValor: 100 });
    expect(s).toMatchObject({ nome: 'SPDA Galpão 2', descricao: 'Inspeção SPDA; Cabo de cobre 35mm²', unidade: 'serviço', precoVenda: 2200, ativo: true, nfse: { cTribNac: '170901', cNBS: '114044300' } });
    expect(s.costItems!.map(c => [c.kind, c.descricao, c.quantidade, c.custoUnitario])).toEqual([
      ['mao_obra', 'Técnico', 2, 300],
      ['material', 'Cabo de cobre 35mm²', 10, 20]
    ]);
    // categoria, normas e instrumentos vêm do serviço do catálogo (cópia, com novo id)
    expect(s).toMatchObject({ categoria: 'SPDA e Aterramento', normas: ['ABNT NBR 5419:2015', 'NR-10'] });
    expect(s.instrumentos).toHaveLength(1);
    expect(s.instrumentos![0]).toMatchObject({ nome: 'Terrômetro digital', imagem: 'data:image/jpeg;base64,AAAA' });
    expect(s.instrumentos![0].id).not.toBe('i1');
    expect(normasDeTexto(' NBR 5419 \n\nNR-10\nNBR 5419\n')).toEqual(['NBR 5419', 'NR-10']);
    // sem título: o nome vem do 1º item
    expect(serviceFromQuote({ titulo: '', lines: [lines[1]], descontoValor: 0 }).nome).toBe('Cabo de cobre 35mm²');
  });
});
