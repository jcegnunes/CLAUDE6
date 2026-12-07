import { describe, expect, it } from 'vitest';
import { parseNfse } from '../conciliacao/nfse';
import { parseCsv, parseOfx, parseAmount } from '../conciliacao/extrato';
import { autoPick, clientHint, findClientForInvoice, isAccountYield, payerName, paymentStatus, suggestEntries } from '../conciliacao/match';
import type { FinanceEntry, GClient } from '../types';

// layout do DANFSe v2.0 (emissor nacional), dados fictícios
const DANFSE = `DANFSe v2.0 | Município: Brasília - DF
NÚMERO DA NFS-e | COMPETÊNCIA DA NFS-e | DATA E HORA DA EMISSÃO DA NFS-e
16 | 01/12/2026 | 01/12/2026 08:44:45
NÚMERO DA DPS | SÉRIE DA DPS | DATA E HORA DA EMISSÃO DA DPS
44 | 70000 | 01/12/2026 08:44:45
EMITENTE DA NFS-e | SITUAÇÃO DA NFS-e | FINALIDADE
Prestador | NFS-e Gerada | -
PRESTADOR / FORNECEDOR | CNPJ / CPF / NIF | Indicador Municipal (Inscrição) | Telefone
11.111.111/0001-11 | - | (61) 0000-0000
Nome / Nome Empresarial | Município / Sigla UF | Código IBGE / CEP
PRESTADORA EXEMPLO LTDA | Brasília / DF | 53.00108 / 72.000-000
TOMADOR / ADQUIRENTE | CNPJ / CPF / NIF | Indicador Municipal (Inscrição) | Telefone
22.222.222/0001-22 | - | -
Nome / Nome Empresarial | Município / Sigla UF | Código IBGE / CEP
ALFA ALIMENTOS INDUSTRIA LTDA | Brasília / DF | 53.00108 / 72.505-103
Descrição do Serviço
Laudo de adequação NR12 de seis equipamentos.
TRIBUTAÇÃO MUNICIPAL (ISSQN) | Tipo de Tributação do ISSQN
VALOR TOTAL DA NFS-e | VALOR DA OPERAÇÃO / SERVIÇO | Desconto Incondicionado | Desconto Condicionado
R$ 7.200,00 | - | -
Total das Retenções (ISSQN / Federais) | VALOR LÍQUIDO DA NFS-e | Total do IBS/CBS | VALOR LÍQUIDO DA NFS-e + IBS/CBS
R$ 360,00 | R$ 6.840,00 | R$ 0,00 | R$ 0,00`.split('\n');

// layout ISS.NET/DF antigo, dados fictícios
const ISSNET = `Número da Nota Fiscal
409
Data de Geração da NFS-e
17/03/2026 16:27:52
Inscrição Municipal 0000 - CPF/CNPJ 11.111.111/0001-11 | Responsável pela Retenção
Dados do Tomador de Serviços
CNPJ/CPF : 33.333.333/0001-33 IM : 0000
Razão Social : BETA GAS DISTRIBUIDORA LTDA
Descrição dos Serviços
Manutenção preventiva mensal
Vl. Total dos Serviços | Desconto Incondicionado | Deduções Base Cálculo
R$ 300,00 | R$ 0,00 | R$ 0,00
PIS | COFINS | INSS | IRRF | CSLL | Outras Retenções | Vl. ISSQN Retido | Vl. Líquido da Nota Fiscal
R$ 0,00 | R$ 0,00 | R$ 0,00 | R$ 0,00 | R$ 0,00 | R$ 0,00 | R$ 15,00 | R$ 285,00`.split('\n');

describe('leitura de NFS-e', () => {
  it('DANFSe (modelo atual): número da NFS-e e da DPS, tomador e valores', () => {
    const r = parseNfse(DANFSE);
    expect(r).toMatchObject({ numero: '16', numeroDps: '44', dataEmissao: '2026-12-01', tomadorDoc: '22222222000122', tomadorNome: 'ALFA ALIMENTOS INDUSTRIA LTDA', valorServico: 7200, valorLiquido: 6840, retencoes: 360, cancelada: false });
    expect(r.avisos).toEqual([]);
  });
  it('ISS.NET/DF antigo: valor líquido após ISS retido', () => {
    const r = parseNfse(ISSNET);
    expect(r).toMatchObject({ numero: '409', dataEmissao: '2026-03-17', tomadorDoc: '33333333000133', tomadorNome: 'BETA GAS DISTRIBUIDORA LTDA', valorServico: 300, valorLiquido: 285, retencoes: 15 });
  });
  it('nota cancelada pela situação ou pelo nome do arquivo', () => {
    const canc = DANFSE.map(l => l.replace('NFS-e Gerada', 'NFS-e Cancelada'));
    expect(parseNfse(canc).cancelada).toBe(true);
    expect(parseNfse(ISSNET, 'JVM CANCELADA SUB. 414.pdf').cancelada).toBe(true);
  });
  it('PDF sem texto avisa para digitar', () => {
    expect(parseNfse([]).avisos[0]).toMatch(/sem texto/);
  });
});

describe('extrato', () => {
  it('OFX', () => {
    const ofx = `OFXHEADER:100
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>0290<ACCTID>123<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261205100000[-3:BRT]<TRNAMT>6840.00<FITID>abc1<MEMO>PIX RECEBIDO ALFA ALIMENTOS 22222222000122</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261206<TRNAMT>-640.00<FITID>abc2<NAME>DAS SIMPLES</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    const p = parseOfx(ofx);
    expect(p.conta).toBe('123');
    expect(p.linhas).toEqual([
      { data: '2026-12-05', valor: 6840, descricao: 'PIX RECEBIDO ALFA ALIMENTOS 22222222000122', fitid: 'abc1' },
      { data: '2026-12-06', valor: -640, descricao: 'DAS SIMPLES', fitid: 'abc2' }
    ]);
  });
  it('CSV no formato do Inter (cabeçalho depois do resumo, ;, 1.234,56)', () => {
    const csv = `Extrato Conta Corrente
Conta ;1234567-0
Período ;01/12/2026 a 31/12/2026

Data Lançamento;Histórico;Descrição;Valor;Saldo
05/12/2026;Pix recebido;"Cp :22222222-ALFA ALIMENTOS";6.840,00;10.000,00
06/12/2026;Pagamento efetuado;DAS;-640,00;9.360,00
06/12/2026;Pagamento efetuado;DAS;-640,00;8.720,00`;
    const p = parseCsv(csv);
    expect(p.linhas.map(l => [l.data, l.valor])).toEqual([['2026-12-05', 6840], ['2026-12-06', -640], ['2026-12-06', -640]]);
    expect(p.linhas[0].descricao).toContain('ALFA ALIMENTOS');
    expect(new Set(p.linhas.map(l => l.fitid)).size).toBe(3); // repetidos no mesmo dia não se juntam
  });
  it('CSV com colunas de crédito e débito separadas', () => {
    const p = parseCsv('Data,Descrição,Crédito,Débito\n2026-12-01,PIX BETA,"285,00",\n2026-12-02,Tarifa,,"12,50"');
    expect(p.linhas.map(l => l.valor)).toEqual([285, -12.5]);
  });
  it('valores', () => {
    expect(parseAmount('R$ 1.234,56 D')).toBe(-1234.56);
    expect(parseAmount('(10,00)')).toBe(-10);
  });
});

describe('pareamento', () => {
  const base = { companyId: 'c', createdAt: '', updatedAt: '' };
  const alfa: GClient = { ...base, id: 'c1', tipo: 'PJ', razaoSocial: 'ALFA ALIMENTOS INDUSTRIA LTDA', nomeFantasia: 'Alfa', documento: '22.222.222/0001-22', endereco: '', cidade: '', estado: '', telefone: '', email: '', responsavel: '' };
  const beta: GClient = { ...alfa, id: 'c2', razaoSocial: 'BETA GAS DISTRIBUIDORA LTDA', nomeFantasia: 'Beta Gás', documento: '33333333000133' };
  const e = (id: string, clientId: string, valor: number, vencimento = '2026-12-01'): FinanceEntry => ({ ...base, id, tipo: 'receber', descricao: id, clientId, valor, vencimento });
  const clients: Record<string, GClient> = { c1: alfa, c2: beta };
  const clientOf = (x: FinanceEntry) => clients[x.clientId!];

  it('identifica o cliente pelo CNPJ, pela raiz ou pelo nome', () => {
    expect(clientHint('PIX 22222222000122', alfa)).toBe(3);
    expect(clientHint('Cp :22222222-XYZ', alfa)).toBe(2);
    expect(clientHint('PIX RECEBIDO ALFA ALIMENTOS', alfa)).toBe(1); // "ALIMENTOS" é palavra comum
    expect(clientHint('PIX RECEBIDO BETA GAS', beta)).toBe(2);
  });

  it('mesmo valor de dois clientes: escolhe pelo nome no extrato', () => {
    const open = [e('a', 'c1', 285), e('b', 'c2', 285)];
    const s = suggestEntries({ data: '2026-12-05', valor: 285, descricao: 'PIX RECEBIDO BETA GAS' }, open, clientOf);
    expect(s[0].entry.id).toBe('b');
    expect(autoPick(s)?.entry.id).toBe('b');
  });

  it('não concilia sozinho quando há dúvida', () => {
    const open = [e('a', 'c1', 285), e('b', 'c2', 285)];
    const s = suggestEntries({ data: '2026-12-05', valor: 285, descricao: 'PIX RECEBIDO FULANO' }, open, clientOf);
    expect(s.length).toBe(2);
    expect(autoPick(s)).toBeUndefined();
  });

  it('um único candidato com o valor exato é aceito', () => {
    const s = suggestEntries({ data: '2026-12-05', valor: 6840, descricao: 'PIX' }, [e('a', 'c1', 6840), e('b', 'c2', 285)], clientOf);
    expect(autoPick(s)?.entry.id).toBe('a');
  });

  it('débito procura contas a pagar', () => {
    const pagar: FinanceEntry = { ...e('p', 'c1', 640), tipo: 'pagar' };
    const s = suggestEntries({ data: '2026-12-06', valor: -640, descricao: 'DAS' }, [e('a', 'c1', 640), pagar], clientOf);
    expect(s.map(x => x.entry.id)).toEqual(['p']);
  });

  it('cliente da nota pelo CNPJ ou nome', () => {
    expect(findClientForInvoice({ tomadorDoc: '33333333000133', tomadorNome: '' }, [alfa, beta])?.id).toBe('c2');
    expect(findClientForInvoice({ tomadorDoc: '', tomadorNome: 'BETA GAS DISTRIBUIDORA LTDA' }, [alfa, beta])?.id).toBe('c2');
    expect(findClientForInvoice({ tomadorDoc: '99999999000199', tomadorNome: 'GAMA LTDA' }, [alfa, beta])).toBeUndefined();
  });

  it('situação de pagamento considera as retenções da nota', () => {
    const pago = { ...e('a', 'c1', 285), pagoEm: '2026-12-05', valorPago: 285 };
    expect(paymentStatus(300, [pago], '2026-12-10', 15).status).toBe('quitado');
    expect(paymentStatus(600, [pago, e('b', 'c1', 285, '2026-12-01')], '2026-12-10', 30).status).toBe('vencido');
    expect(paymentStatus(600, [pago], '2026-12-10', 15).semCobranca).toBe(300);
  });
});

describe('extrato PagBank', () => {
  const OFX = `OFXHEADER:100
<OFX><SIGNONMSGSRSV1><SONRS><FI><ORG>PagSeguro Internet S/A</ORG><FID>290</FID></FI></SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>290</BANKID><ACCTID>1234567-8</ACCTID></BANKACCTFROM><BANKTRANLIST>
          <STMTTRN>
            <TRNTYPE>IN</TRNTYPE>
            <DTPOSTED>20261103063342[-3:BRT]</DTPOSTED>
            <TRNAMT>11000.00</TRNAMT>
            <FITID>a-1</FITID>
            <MEMO>Pix recebido - Delta Alimentos S/a</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>IN</TRNTYPE>
            <DTPOSTED>20261123112457[-3:BRT]</DTPOSTED>
            <TRNAMT>0.09</TRNAMT>
            <FITID>a-2</FITID>
            <MEMO>Rendimento da conta - Rendimento líquido sobre dinheiro em conta</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>OUT</TRNTYPE>
            <DTPOSTED>20261201164616[-3:BRT]</DTPOSTED>
            <TRNAMT>-544.00</TRNAMT>
            <FITID>a-3</FITID>
            <MEMO>QR Code Pix enviado - Omega Atacadista</MEMO>
          </STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  it('lê o OFX com tags de fechamento', () => {
    const p = parseOfx(OFX);
    expect([p.banco, p.conta]).toEqual(['PagSeguro Internet S/A', '1234567-8']);
    expect(p.linhas.map(l => [l.data, l.valor, l.fitid])).toEqual([['2026-11-03', 11000, 'a-1'], ['2026-11-23', 0.09, 'a-2'], ['2026-12-01', -544, 'a-3']]);
    expect(p.linhas[0].descricao).toBe('Pix recebido - Delta Alimentos S/a');
  });
  it('reconhece o pagador escrito depois do " - "', () => {
    const delta = { documento: '', razaoSocial: 'DELTA ALIMENTOS S.A.', nomeFantasia: '' };
    expect(payerName('Pix recebido - Delta Alimentos S/a')).toBe('Delta Alimentos S/a');
    expect(clientHint('Pix recebido - Delta Alimentos S/a', delta)).toBe(2);
    expect(clientHint('Pix recebido - Epsilon Alimentos Ltda', delta)).toBe(0);
  });
  it('rendimento da conta', () => {
    expect(isAccountYield('Rendimento da conta - Rendimento líquido sobre dinheiro em conta')).toBe(true);
    expect(isAccountYield('Pix recebido - Delta')).toBe(false);
  });
});

import { findGroupPayment } from '../conciliacao/match';

describe('mesma empresa e pagamentos agrupados', () => {
  const base = { companyId: 'c', createdAt: '', updatedAt: '' };
  const ngb: GClient = { ...base, id: 'n', tipo: 'PJ', razaoSocial: 'ZETA GAS BUTANO DISTRIBUIDORA LTDA', nomeFantasia: '', documento: '44.444.444/0100-44', endereco: '', cidade: '', estado: '', telefone: '', email: '', responsavel: '' };
  const outro: GClient = { ...ngb, id: 'o', razaoSocial: 'OUTRO CLIENTE LTDA', documento: '55555555000155' };
  const cl: Record<string, GClient> = { n: ngb, o: outro };
  const e = (id: string, clientId: string, valor: number, vencimento: string): FinanceEntry => ({ ...base, id, tipo: 'receber', descricao: id, clientId, valor, vencimento });
  const of = (x: FinanceEntry) => cl[x.clientId!];

  it('várias parcelas iguais da mesma empresa: baixa a mais antiga sozinho', () => {
    const open = [e('n3', 'n', 285, '2026-04-07'), e('n1', 'n', 285, '2026-03-17'), e('n2', 'n', 285, '2026-03-18'), e('o1', 'o', 285, '2026-03-01')];
    const s = suggestEntries({ data: '2026-04-20', valor: 285, descricao: 'TED RECEBIDA ZETA GAS BUTANO' }, open, of);
    expect(autoPick(s)?.entry.id).toBe('n1');
  });

  it('um TED que quita várias notas do mesmo cliente (as mais antigas)', () => {
    const open = [
      ...Array.from({ length: 10 }, (_, i) => e(`n${i}`, 'n', 285, `2026-04-${String(i + 1).padStart(2, '0')}`)),
      e('big', 'n', 1596, '2026-03-17'), e('o1', 'o', 855, '2026-03-01')
    ];
    const g = findGroupPayment({ data: '2026-04-20', valor: 855, descricao: 'Transferência Recebida - Zeta Gas Butano Distribuidora Ltda' }, open, of);
    expect(g?.map(x => x.id)).toEqual(['n0', 'n1', 'n2']);
    const g2 = findGroupPayment({ data: '2026-04-20', valor: 1881, descricao: 'TED 44444444010044' }, open, of);
    expect(g2?.reduce((a, x) => a + x.valor, 0)).toBe(1881); // 1596 + 285
  });

  it('não agrupa quando o pagador não é identificado', () => {
    const open = [e('n1', 'n', 285, '2026-04-01'), e('n2', 'n', 285, '2026-04-02')];
    expect(findGroupPayment({ data: '2026-04-20', valor: 570, descricao: 'PIX RECEBIDO FULANO' }, open, of)).toBeUndefined();
  });
});
