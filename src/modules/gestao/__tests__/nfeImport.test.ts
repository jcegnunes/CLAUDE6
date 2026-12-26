import { describe, expect, it } from 'vitest';
import { brNumber, chaveValida, findProduct, notaToEntries, installmentsOf, itemUnitCost, normalizeNota, parseChave, parseDanfeLines, parseNfeXml } from '../nfeImport';
import type { Product } from '../types';

/** monta uma chave com DV correto */
function chave(base43: string) {
  let soma = 0, peso = 2;
  for (let i = 42; i >= 0; i--) { soma += Number(base43[i]) * peso; peso = peso === 9 ? 2 : peso + 1; }
  return base43 + (soma % 11 < 2 ? 0 : 11 - (soma % 11));
}
// UF 35, 2612, CNPJ 12345678000195, mod 55, série 001, nNF 000004567, tpEmis 1, cNF 12345678
const CH = chave('3526121234567800019555001000004567112345678');

const XML = `<?xml version="1.0"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe${CH}" versao="4.00">
<ide><serie>1</serie><nNF>4567</nNF><dhEmi>2026-12-10T09:30:00-03:00</dhEmi></ide>
<emit><CNPJ>12345678000195</CNPJ><xNome>Elétrica Central Ltda</xNome></emit>
<det nItem="1"><prod><cProd>CB25</cProd><xProd>CABO FLEX 2,5MM AZUL</xProd><NCM>85444900</NCM><uCom>M</uCom><qCom>100.0000</qCom><vUnCom>2.5000</vUnCom><vProd>250.00</vProd><vDesc>10.00</vDesc></prod></det>
<det nItem="2"><prod><cProd>DJ20</cProd><xProd>DISJUNTOR DIN 20A</xProd><NCM>85362000</NCM><uCom>UN</uCom><qCom>4</qCom><vUnCom>25.00</vUnCom><vProd>100.00</vProd></prod></det>
<total><ICMSTot><vProd>350.00</vProd><vFrete>20.00</vFrete><vSeg>0</vSeg><vDesc>10.00</vDesc><vIPI>5.00</vIPI><vST>0</vST><vOutro>0</vOutro><vNF>365.00</vNF></ICMSTot></total>
<cobr><dup><nDup>001</nDup><dVenc>2027-01-09</dVenc><vDup>182.50</vDup></dup><dup><nDup>002</nDup><dVenc>2027-02-08</dVenc><vDup>182.50</vDup></dup></cobr>
</infNFe></NFe></nfeProc>`;

describe('chave de acesso', () => {
  it('extrai CNPJ, série e número e confere o DV', () => {
    expect(parseChave(CH)).toEqual({ cnpj: '12345678000195', modelo: '55', serie: '1', numero: '4567' });
    expect(chaveValida(CH)).toBe(true);
    expect(chaveValida(CH.slice(0, 43) + ((Number(CH[43]) + 1) % 10))).toBe(false);
  });
  it('números no formato brasileiro', () => {
    expect([brNumber('1.234,56'), brNumber('10,0000'), brNumber('2.5'), brNumber('R$ 3,9')]).toEqual([1234.56, 10, 2.5, 3.9]);
  });
});

describe('XML da NF-e', () => {
  it('lê emitente, itens, totais e duplicatas', () => {
    const n = parseNfeXml(XML);
    expect(n.fornecedor).toEqual({ nome: 'Elétrica Central Ltda', cnpj: '12345678000195' });
    expect([n.numero, n.serie, n.chave, n.dataEmissao]).toEqual(['4567', '1', CH, '2026-12-10']);
    expect(n.itens.map(i => [i.codigo, i.unidade, i.quantidade, i.valorTotal])).toEqual([['CB25', 'm', 100, 250], ['DJ20', 'un', 4, 100]]);
    expect([n.frete, n.outrasDespesas, n.desconto, n.valorTotal]).toEqual([20, 5, 10, 365]);
    expect(n.avisos).toEqual([]);
    expect(itemUnitCost(n.itens[0])).toBe(2.4); // desconto do item no custo
    expect(installmentsOf(n)).toEqual({ parcelas: 2, primeiroVencimento: '2027-01-09', intervaloDias: 30 });
  });
  it('recusa XML que não é NF-e', () => {
    expect(() => parseNfeXml('<a><b/></a>')).toThrow(/NF-e/);
  });
});

describe('DANFE em PDF (texto)', () => {
  const lines = [
    'RECEBEMOS DE ELETRICA CENTRAL LTDA OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL INDICADA ABAIXO',
    'NF-e | Nº 000.004.567 | SÉRIE 001',
    'ELETRICA CENTRAL LTDA | DANFE | CHAVE DE ACESSO',
    CH.replace(/(\d{4})/g, '$1 ').trim(),
    'CNPJ | 12.345.678/0001-95',
    'NOME/RAZÃO SOCIAL | CNPJ/CPF | DATA DA EMISSÃO',
    'JVM ENGENHARIA | 29.894.500/0001-04 | 10/12/2026',
    'FATURA / DUPLICATA',
    '001 | 09/01/2027 | 182,50 | 002 | 08/02/2027 | 182,50',
    'CÁLCULO DO IMPOSTO',
    'BASE DE CÁLC. DO ICMS | VALOR DO ICMS | VALOR TOTAL DOS PRODUTOS',
    '0,00 | 0,00 | 350,00',
    'VALOR DO FRETE | VALOR DO SEGURO | DESCONTO | OUTRAS DESPESAS | VALOR DO IPI | VALOR TOTAL DA NOTA',
    '20,00 | 0,00 | 10,00 | 0,00 | 5,00 | 365,00',
    'DADOS DOS PRODUTOS / SERVIÇOS',
    'CÓDIGO | DESCRIÇÃO DO PRODUTO / SERVIÇO | NCM/SH | CST | CFOP | UN | QUANT | VALOR UNIT | VALOR TOTAL',
    'CB25 | CABO FLEX 2,5MM | 85444900 | 0102 | 5102 | M | 100,0000 | 2,5000 | 250,00 | 0,00',
    'AZUL',
    'DJ20 | DISJUNTOR DIN 20A | 85362000 | 0102 | 5102 | UN | 4,0000 | 25,0000 | 100,00 | 0,00',
    'DADOS ADICIONAIS'
  ];
  it('lê cabeçalho pela chave, quadro de totais, itens e duplicatas', () => {
    const n = parseDanfeLines(lines);
    expect(n.fornecedor).toEqual({ nome: 'ELETRICA CENTRAL LTDA', cnpj: '12345678000195' });
    expect([n.numero, n.serie, n.chave, n.dataEmissao]).toEqual(['4567', '1', CH, '2026-12-10']);
    expect(n.itens.map(i => [i.codigo, i.descricao, i.unidade, i.quantidade, i.valorUnitario, i.valorTotal])).toEqual([
      ['CB25', 'CABO FLEX 2,5MM AZUL', 'm', 100, 2.5, 250], ['DJ20', 'DISJUNTOR DIN 20A', 'un', 4, 25, 100]
    ]);
    expect([n.valorProdutos, n.frete, n.desconto, n.outrasDespesas, n.valorTotal]).toEqual([350, 20, 10, 5, 365]);
    expect(n.vencimentos).toEqual([{ data: '2027-01-09', valor: 182.5 }, { data: '2027-02-08', valor: 182.5 }]);
    expect(n.avisos).toEqual([]);
  });
  it('avisa quando faltam itens', () => {
    const n = parseDanfeLines(lines.filter(l => !l.startsWith('DJ20')));
    expect(n.avisos.join(' ')).toMatch(/não bate/);
  });
});

describe('retorno da IA e materiais', () => {
  it('normaliza números em texto e ignora itens vazios', () => {
    const n = normalizeNota({ fornecedor: { nome: 'X', cnpj: '12.345.678/0001-95' }, itens: [{ descricao: 'Fio', quantidade: '2', valorUnitario: '1,5' }, { descricao: '' }], valorTotal: 3 });
    expect(n.fornecedor.cnpj).toBe('12345678000195');
    expect(n.itens).toHaveLength(1);
    expect(n.itens[0].valorTotal).toBe(3);
  });
  it('reconhece o material pelo código do fornecedor ou pelo nome', () => {
    const prods = [{ id: 'p1', codigo: 'MAT-001', nome: 'Cabo flex 2,5mm azul', codigosFornecedor: [] }, { id: 'p2', codigo: 'MAT-002', nome: 'Disjuntor', codigosFornecedor: ['DJ20'] }] as unknown as Product[];
    expect(findProduct({ descricao: 'CABO FLEX 2,5MM AZUL', unidade: 'm', quantidade: 1, valorUnitario: 1, valorTotal: 1 }, prods)?.id).toBe('p1');
    expect(findProduct({ codigo: 'DJ20', descricao: 'DISJ DIN 20A', unidade: 'un', quantidade: 1, valorUnitario: 1, valorTotal: 1 }, prods)?.id).toBe('p2');
  });
});

describe('nota → contas a pagar', () => {
  const base = parseNfeXml(XML);
  const o = { supplierId: 's1', categoriaId: 'c1', contaId: 'a1', descricao: 'NF 4567-1 — Elétrica', vencimento: '2027-01-20' };
  it('uma conta por duplicata quando fecham o total', () => {
    const ents = notaToEntries({ ...base, vencimentos: [{ data: '2027-02-08', valor: 182.5 }, { data: '2027-01-09', valor: 182.5 }] }, o);
    expect(ents.map(e => [e.vencimento, e.valor, e.parcela])).toEqual([['2027-01-09', 182.5, '1/2'], ['2027-02-08', 182.5, '2/2']]);
    expect(ents[0]).toMatchObject({ tipo: 'pagar', supplierId: 's1', documento: 'NF 4567-1', observacoes: `Chave da NF-e: ${CH}` });
  });
  it('uma conta só pelo total quando não há duplicatas ou não fecham', () => {
    expect(notaToEntries({ ...base, vencimentos: [] }, o).map(e => [e.vencimento, e.valor])).toEqual([['2027-01-20', 365]]);
    expect(notaToEntries({ ...base, vencimentos: [{ data: '2027-01-09', valor: 100 }] }, o)).toHaveLength(1);
  });
});
