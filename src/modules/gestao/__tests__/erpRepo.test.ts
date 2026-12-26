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

import { __resetCache, configureStore } from '../store';
import { __resetLocalStoreForTests } from '../../../services/localStore';
import { active, duplicateNumbers, fixDuplicateNumbers, nextNumber, saveSettings, settleEntry, upsertRecord } from '../repository';
import {
  closeCommissions, commissionLines, obraResult, productPosition, receivePurchase, saveContract, saveProduct, savePurchase, saveStockMove,
  syncContractVisits, undoCommissionPayout, undoReceivePurchase
} from '../erp';
import type { FinanceEntry, Quote, Sale } from '../types';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste', userId: () => 'u1' });
});

const obra = () => {
  const quote = upsertRecord('quotes', {
    numero: 'ORC-2026-0001', clientId: 'c1', titulo: 'SPDA', status: 'aprovado', dataEmissao: '2026-12-01', validadeDias: 15, descontoValor: 0,
    lines: [{ id: 'l1', tipo: 'material', descricao: 'Cabo', unidade: 'm', quantidade: 100, precoUnitario: 10, custoUnitario: 4 }], statusHistory: [],
    vendedor: 'Ana', comissaoPct: 5
  } as Partial<Quote>) as Quote;
  const sale = upsertRecord('sales', { numero: 'VND-1', clientId: 'c1', quoteId: quote.id, titulo: 'SPDA', dataVenda: '2026-12-01', lines: quote.lines, descontoValor: 0, status: 'em_execucao', observacoes: '' } as Partial<Sale>) as Sale;
  upsertRecord('quotes', { ...quote, saleId: sale.id });
  return { quote, sale };
};

describe('compra → estoque → obra', () => {
  it('recebe a compra no estoque com frete rateado, gera a conta a pagar e a saída vai para a obra', () => {
    const { sale } = obra();
    const cabo = saveProduct({ nome: 'Cabo 50mm²', unidade: 'm' });
    const p = savePurchase({ data: '2026-12-01', status: 'enviado', itens: [{ id: 'i1', productId: cabo.id, descricao: 'Cabo', unidade: 'm', quantidade: 100, custoUnitario: 3 }], frete: 30, desconto: 0, parcelas: 2, intervaloDias: 30 });
    expect(p.numero).toMatch(/^CMP-\d{4}-0001$/);
    receivePurchase(p, '2026-12-02');
    expect(productPosition(cabo)).toMatchObject({ saldo: 100, custoMedio: 3.3 });
    const pagar = active('entries').filter(e => e.purchaseId === p.id);
    expect(pagar.map(e => e.valor)).toEqual([165, 165]);
    expect(pagar.every(e => !e.saleId)).toBe(true); // estoque: não é custo da obra ainda

    saveStockMove({ productId: cabo.id, tipo: 'saida', quantidade: 40, data: '2026-12-03', saleId: sale.id });
    const r = obraResult(active('sales')[0]);
    expect(r.real.material).toBe(132);
    expect(r.orcado.material).toBe(400);
    expect(r.margemReal).toBe(1000 - 132);
    expect(() => saveStockMove({ productId: cabo.id, tipo: 'saida', quantidade: 61, data: '2026-12-04', saleId: sale.id })).toThrow(/Saldo insuficiente/);
  });

  it('compra direto para a obra vai para o custo dela sem passar pelo estoque; desfazer remove tudo', () => {
    const { sale } = obra();
    const p = savePurchase({ data: '2026-12-01', status: 'enviado', saleId: sale.id, itens: [{ id: 'i1', descricao: 'Conector', unidade: 'un', quantidade: 10, custoUnitario: 5 }], frete: 0, desconto: 0, parcelas: 1 });
    receivePurchase(p, '2026-12-02');
    expect(obraResult(active('sales')[0]).real.material).toBe(50);
    expect(active('stockMoves')).toHaveLength(0);
    undoReceivePurchase(active('purchases')[0]);
    expect(active('entries').filter(e => e.purchaseId === p.id)).toHaveLength(0);
    expect(active('purchases')[0].status).toBe('enviado');
  });
});

describe('contratos de manutenção', () => {
  it('gera a conta recorrente a receber e as visitas na agenda, sem duplicar', () => {
    const c = saveContract({ clientId: 'c1', titulo: 'Manutenção SPDA', inicio: '2026-12-01', valorMensal: 800, diaVencimento: 10, frequencia: 'mensal', indice: 'IPCA', reajustes: [], visitas: 'mensal', diaVisita: 28, status: 'ativo' });
    expect(c.numero).toMatch(/^CTR-/);
    const rule = active('recurring').find(r => r.id === c.recurringId)!;
    expect(rule).toMatchObject({ tipo: 'receber', valor: 800, clientId: 'c1', ativo: true });
    expect(active('entries').filter(e => e.recurringId === rule.id).length).toBeGreaterThan(0);
    const visitas = active('tasks').filter(t => t.contractId === c.id);
    expect(visitas.length).toBeGreaterThan(0);
    syncContractVisits(active('contracts')[0]);
    expect(active('tasks').filter(t => t.contractId === c.id)).toHaveLength(visitas.length);
  });

  it('encerrar o contrato desliga o faturamento e tira as visitas futuras', () => {
    const c = saveContract({ clientId: 'c1', titulo: 'X', inicio: '2026-12-01', valorMensal: 500, diaVencimento: 5, frequencia: 'mensal', indice: 'nenhum', reajustes: [], visitas: 'mensal', status: 'ativo' });
    saveContract({ ...active('contracts')[0], status: 'encerrado' });
    expect(active('recurring').find(r => r.id === c.recurringId)!.ativo).toBe(false);
    expect(active('tasks').filter(t => t.contractId === c.id && t.vencimento > '2027-01-01')).toHaveLength(0);
  });
});

describe('comissões', () => {
  it('sobre o recebido; fechar gera conta a pagar e desfazer volta para pendente', () => {
    const { sale } = obra();
    const e = upsertRecord('entries', { tipo: 'receber', descricao: 'Parcela', saleId: sale.id, valor: 1000, vencimento: '2026-12-10' } as Partial<FinanceEntry>) as FinanceEntry;
    expect(commissionLines({ pendentes: true })).toHaveLength(0); // ainda não recebida
    settleEntry(e, { pagoEm: '2026-12-10', valorPago: 1000, jurosMulta: 0, desconto: 0, formaPagamento: 'pix' });
    const lines = commissionLines({ pendentes: true });
    expect(lines).toHaveLength(1);
    expect(lines[0].valor).toBe(50);
    const p = closeCommissions('Ana');
    expect(p.total).toBe(50);
    expect(active('entries').find(x => x.id === p.entryId)).toMatchObject({ tipo: 'pagar', valor: 50 });
    expect(commissionLines({ pendentes: true })).toHaveLength(0);
    undoCommissionPayout(active('commissionPayouts')[0]);
    expect(commissionLines({ pendentes: true })).toHaveLength(1);
  });
});

describe('numeração e auditoria', () => {
  it('o próximo número considera os já usados (vindos de outro aparelho)', () => {
    upsertRecord('quotes', { numero: `ORC-${new Date().getFullYear()}-0007`, status: 'rascunho', lines: [] } as Partial<Quote>);
    expect(nextNumber('orcamento')).toBe(`ORC-${new Date().getFullYear()}-0008`);
  });

  it('renumera repetidos em rascunho e avisa os já enviados', () => {
    const y = new Date().getFullYear();
    saveSettings({ counters: { orcamento: 3, venda: 0, fechamento: 0, servico: 0 } });
    upsertRecord('quotes', { id: 'a', numero: `ORC-${y}-0003`, status: 'enviado', lines: [], createdAt: '2026-01-01' } as Partial<Quote>);
    upsertRecord('quotes', { id: 'b', numero: `ORC-${y}-0003`, status: 'rascunho', lines: [] } as Partial<Quote>);
    expect(duplicateNumbers()).toHaveLength(1);
    const r = fixDuplicateNumbers();
    expect(r.renumerados).toEqual([`ORC-${y}-0003 → ORC-${y}-0004`]);
    expect(duplicateNumbers()).toHaveLength(0);
  });

  it('registra quem alterou e o que mudou', () => {
    const p = saveProduct({ nome: 'Haste' });
    saveProduct({ ...p, estoqueMinimo: 10 });
    const a = active('audit').filter(x => x.recordId === p.id);
    expect(a.map(x => x.action)).toEqual(['criou', 'alterou']);
    expect(a[1]).toMatchObject({ userName: 'Teste', userId: 'u1', changes: [{ campo: 'estoqueMinimo', de: '0', para: '10' }] });
  });
});
