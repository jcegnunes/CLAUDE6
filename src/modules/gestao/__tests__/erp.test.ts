import { describe, expect, it } from 'vitest';
import { merge3, mergeCounters } from '../merge';
import {
  commissionPct, crc16, kindFromCategory, landedUnitCost, normalizePixKey, pixPayload, purchaseTotals, readjusted, simplesEstimate, stockPosition, visitDates
} from '../erpRules';
import type { StockMove } from '../types';

const mv = (o: Partial<StockMove>): StockMove => ({ id: Math.random().toString(36), companyId: 'c', createdAt: '', updatedAt: '', productId: 'p', data: '2026-01-01', tipo: 'entrada', quantidade: 0, custoUnitario: 0, ...o });

describe('merge3 (edições simultâneas)', () => {
  const base = { id: '1', titulo: 'A', valor: 10, status: 'rascunho', updatedAt: 't0' };
  it('junta campos diferentes alterados em cada aparelho', () => {
    const r = merge3(base, { ...base, titulo: 'B', updatedAt: 't1' }, { ...base, valor: 20, updatedAt: 't2' });
    expect(r.merged).toMatchObject({ titulo: 'B', valor: 20 });
    expect(r.conflicts).toEqual([]);
  });
  it('mesmo campo nos dois lados: fica o local e registra conflito', () => {
    const r = merge3(base, { ...base, valor: 15 }, { ...base, valor: 30 });
    expect(r.merged.valor).toBe(15);
    expect(r.conflicts).toEqual(['valor']);
  });
  it('mescla objetos aninhados campo a campo', () => {
    const b = { pedido: { numero: '1', valor: 5 } };
    const r = merge3(b, { pedido: { numero: '2', valor: 5 } }, { pedido: { numero: '1', valor: 9 } });
    expect(r.merged.pedido).toEqual({ numero: '2', valor: 9 });
  });
  it('exclusão de outro aparelho é mantida se aqui não mexeu nela', () => {
    const r = merge3(base, { ...base, titulo: 'X' }, { ...base, deletedAt: 'd' });
    expect(r.merged).toMatchObject({ titulo: 'X', deletedAt: 'd' });
  });
  it('contadores ficam com o maior', () => {
    expect(mergeCounters({ orcamento: 5, venda: 2 }, { orcamento: 7 })).toEqual({ orcamento: 7, venda: 2 });
  });
});

describe('estoque (custo médio ponderado)', () => {
  it('entradas recalculam o custo médio e saídas baixam o saldo', () => {
    const pos = stockPosition([
      mv({ data: '2026-01-01', tipo: 'entrada', quantidade: 10, custoUnitario: 10 }),
      mv({ data: '2026-01-02', tipo: 'entrada', quantidade: 10, custoUnitario: 20 }),
      mv({ data: '2026-01-03', tipo: 'saida', quantidade: 5, custoUnitario: 15 })
    ]);
    expect(pos).toEqual({ saldo: 15, custoMedio: 15, valor: 225 });
  });
  it('respeita a data de corte e ignora excluídos', () => {
    const pos = stockPosition([
      mv({ data: '2026-01-01', quantidade: 4, custoUnitario: 5 }),
      mv({ data: '2026-02-01', quantidade: 4, custoUnitario: 50 }),
      mv({ data: '2026-01-02', quantidade: 100, custoUnitario: 1, deletedAt: 'x' })
    ], 0, '2026-01-31');
    expect(pos.saldo).toBe(4);
    expect(pos.custoMedio).toBe(5);
  });
  it('ajuste negativo baixa sem mudar o custo', () => {
    const pos = stockPosition([mv({ quantidade: 10, custoUnitario: 8 }), mv({ tipo: 'ajuste', quantidade: -2, data: '2026-01-05' })]);
    expect(pos).toMatchObject({ saldo: 8, custoMedio: 8 });
  });
});

describe('compras', () => {
  const p = { itens: [{ id: 'a', descricao: 'Cabo', unidade: 'm', quantidade: 100, custoUnitario: 3 }, { id: 'b', descricao: 'Haste', unidade: 'un', quantidade: 10, custoUnitario: 70 }], frete: 100, desconto: 0 };
  it('total com frete', () => expect(purchaseTotals(p)).toEqual({ itens: 1000, total: 1100 }));
  it('rateia o frete pelo valor dos itens', () => {
    expect(landedUnitCost(p, p.itens[0])).toBe(3.3);
    expect(landedUnitCost(p, p.itens[1])).toBe(77);
  });
});

describe('natureza do custo pela categoria', () => {
  it.each([
    ['Materiais', 'material'], ['Combustível e deslocamento', 'deslocamento'], ['Aluguel de equipamentos', 'equipamento'],
    ['Serviços de terceiros', 'terceiro'], ['Mão de obra (diárias)', 'mao_obra'], ['Despesas administrativas', 'outro']
  ])('%s → %s', (nome, kind) => expect(kindFromCategory(nome)).toBe(kind));
});

describe('contratos', () => {
  it('visitas trimestrais até a data limite', () => {
    expect(visitDates({ inicio: '2026-01-15', visitas: 'trimestral' }, '2026-12-31')).toEqual(['2026-01-15', '2026-04-15', '2026-07-15', '2026-10-15']);
  });
  it('respeita o fim do contrato e o dia escolhido', () => {
    expect(visitDates({ inicio: '2026-01-10', fim: '2026-03-31', visitas: 'mensal', diaVisita: 20 }, '2026-12-31')).toEqual(['2026-01-20', '2026-02-20', '2026-03-20']);
  });
  it('reajuste', () => expect(readjusted(1000, 4.5)).toBe(1045));
});

describe('comissão', () => {
  const cfg = { padraoPct: 3, porVendedor: { Ana: 5 } };
  it('orçamento > vendedor > padrão', () => {
    expect(commissionPct({ vendedor: 'Ana', comissaoPct: 2 }, cfg)).toBe(2);
    expect(commissionPct({ vendedor: 'Ana' }, cfg)).toBe(5);
    expect(commissionPct({ vendedor: 'Bia' }, cfg)).toBe(3);
    expect(commissionPct({}, cfg)).toBe(0);
  });
});

describe('PIX copia e cola', () => {
  it('CRC16-CCITT', () => expect(crc16('123456789')).toBe('29B1'));
  it('monta o payload com valor e CRC válido', () => {
    const p = pixPayload({ chave: '12.345.678/0001-95', nome: 'JVM Engenharia Elétrica Ltda', cidade: 'Brasília', valor: 1500.5, txid: 'ORC-2026-0001' });
    expect(p.startsWith('000201')).toBe(true);
    expect(p).toContain('0014br.gov.bcb.pix011412345678000195');
    expect(p).toContain('54071500.50');
    expect(p).toContain('5802BR');
    expect(p).toContain('6008BRASILIA');
    expect(p).toContain('0511ORC20260001');
    expect(p.slice(-4)).toBe(crc16(p.slice(0, -4)));
  });
  it('normaliza chaves', () => {
    expect(normalizePixKey('(61) 99999-8888')).toBe('+5561999998888');
    expect(normalizePixKey('123.456.789-09')).toBe('12345678909');
    expect(normalizePixKey('Financeiro@Empresa.com')).toBe('financeiro@empresa.com');
  });
  it('sem chave: erro', () => expect(() => pixPayload({ chave: '', nome: 'x', cidade: 'y' })).toThrow());
});

describe('Simples Nacional', () => {
  it('anexo III, 2ª faixa', () => {
    const e = simplesEstimate(300000, 'III');
    expect(e.faixa).toBe(2);
    expect(e.efetiva).toBe(8.08); // (300000×11,2% − 9360) / 300000
  });
  it('anexo V com fator R ≥ 28% vai para o III', () => {
    const e = simplesEstimate(300000, 'V', 90000);
    expect(e.fatorR).toBe(30);
    expect(e.anexo).toBe('III');
  });
  it('1ª faixa = alíquota nominal', () => expect(simplesEstimate(100000, 'IV').efetiva).toBe(4.5));
});
