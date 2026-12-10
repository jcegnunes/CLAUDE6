import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gzipB64 } from '../../../../supabase/functions/_shared/nfse/xmldsig.ts';

// localStorage em memória (o teste roda no Node)
const mem: Record<string, string> = {};
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (k in mem ? mem[k] : null),
  setItem: (k: string, v: string) => { mem[k] = String(v); },
  removeItem: (k: string) => { delete mem[k]; },
  clear: () => { Object.keys(mem).forEach(k => delete mem[k]); },
  key: (i: number) => Object.keys(mem)[i] ?? null,
  get length() { return Object.keys(mem).length; }
} as Storage);

// servidor falso: a Edge Function responde conforme o cenário
let reply: (body: any) => Promise<any> = async () => ({});
const calls: any[] = [];
vi.mock('../../../services/supabaseService', () => ({
  SupabaseService: {
    getClient: () => ({
      functions: { invoke: async (_name: string, opts: { body: any }) => { calls.push(opts.body); return { data: await reply(opts.body), error: null }; } },
      rpc: async () => ({ data: null, error: null }),
      auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) }
    })
  }
}));

import { __resetCache, configureStore, getCollection, getSettings as getSettingsForTest, saveSettings, upsertRecord } from '../store';
import { __resetLocalStoreForTests } from '../../../services/localStore';
import { cancelNfse, nfseServerUrl, purgeRejectedNfse, draftFor, draftForQuote, nfseOfQuote, draftNet, draftToDados, emitNfse, refreshNfse, validateDraft } from '../nfse/service';
import type { FinanceEntry, GClient } from '../types';

const CNPJ = '11222333000181';
const client = { id: 'c1', tipo: 'PJ', razaoSocial: 'Cliente Alfa Ltda', nomeFantasia: 'Alfa', documento: '11.444.777/0001-61', email: 'fin@alfa.com.br', telefone: '' } as GClient;

const nfseXml = (n: string, chave: string, vLiq: string) =>
  `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS${chave}"><nNFSe>${n}</nNFSe><dhProc>2026-12-07T10:05:03-03:00</dhProc><valores><vLiq>${vLiq}</vLiq></valores></infNFSe></NFSe>`;
const CHAVE = '53001082211222333000181000000000000126120000000157';

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
  saveSettings({
    empresa: { nome: 'Empresa', razaoSocial: 'Empresa Teste Ltda', documento: '11.222.333/0001-81', endereco: '', cidade: '', telefone: '61999990000', email: 'a@b.com' },
    nfse: { cLocEmi: '5300108', opSimpNac: 3, regApTribSN: 1, regEspTrib: 0, pTotTribSN: 6, issAliq: 2, servicos: [{ id: 's1', nome: 'Inspeção SPDA', cTribNac: '070201', descricao: 'Inspeção de SPDA' }] }
  });
  calls.length = 0;
});

describe('NFS-e: rascunho e valores', () => {
  it('rascunho da parcela usa o cliente, o 1º serviço do catálogo e o município', () => {
    const d = draftFor({ client, entryId: 'e1', valor: 1500, descricao: 'Obra 12' });
    expect(d).toMatchObject({ clientId: 'c1', entryId: 'e1', cTribNac: '070201', cLocPrestacao: '5300108', valorServico: 1500, issRetido: false, pAliq: 2 });
    expect(d.tomador).toMatchObject({ doc: '11444777000161', nome: 'Cliente Alfa Ltda' });
    expect(d.descricao).toBe('Inspeção de SPDA\nObra 12');
    expect(validateDraft({ ...d, dCompet: '2026-12-07' })).toEqual([]);
    const dados = draftToDados(d);
    expect(dados.prest).toMatchObject({ doc: CNPJ, opSimpNac: 3, regApTribSN: 1 });
    expect(dados.valores).toMatchObject({ vServ: 1500, tpRetISSQN: 1, pTotTribSN: 6, pisCofins: { cst: '00', tpRet: 0 } });
    expect(dados.valores.pAliq).toBeUndefined();
    expect(dados.ibsCbs).toBeUndefined();
  });

  it('IBS/CBS vem do serviço do catálogo e é exigido a partir de 2027', () => {
    const settings = getSettingsForTest();
    saveSettings({ ...settings, nfse: { ...settings.nfse!, servicos: [{ id: 's1', nome: 'Inspeção SPDA', cTribNac: '070201', descricao: 'x', cIndOp: '100301', cstIbsCbs: '000', cClassTrib: '000001' }] } });
    const d = { ...draftFor({ client, valor: 500 }), dCompet: '2027-01-05' };
    expect(d).toMatchObject({ cIndOp: '100301', cstIbsCbs: '000', cClassTrib: '000001' });
    expect(validateDraft(d)).toEqual([]);
    expect(draftToDados({ ...d, indFinal: true }).ibsCbs).toEqual({ cIndOp: '100301', cst: '000', cClassTrib: '000001', indFinal: 1 });
    expect(validateDraft({ ...d, cIndOp: '', cstIbsCbs: '', cClassTrib: '' }).join(' ')).toMatch(/2027/);
    // "Não informar" (como no Emissor Nacional): sem o grupo; vale em 2026, barrado em 2027
    expect(draftToDados({ ...d, informarIbsCbs: false }).ibsCbs).toBeUndefined();
    expect(validateDraft({ ...d, informarIbsCbs: false, dCompet: '2026-12-10' })).toEqual([]);
    expect(validateDraft({ ...d, informarIbsCbs: false }).join(' ')).toMatch(/Informar IBS\/CBS/);
    expect(draftToDados(d).prest.regApIBSCBSSN).toBe(1);
  });

  it('rascunho do orçamento: cliente, serviço que combina, itens, desconto e referências', async () => {
    const settings = getSettingsForTest();
    saveSettings({ ...settings, nfse: { ...settings.nfse!, infoPadrao: 'Dispensa de retenção', servicos: [
      { id: 's1', nome: 'Obras elétricas', cTribNac: '070201', descricao: 'Execução de obra' },
      { id: 's2', nome: 'Laudo SPDA', cTribNac: '170901', cNBS: '114044300', descricao: 'Inspeção e ensaios em SPDA' }
    ] } });
    const q = {
      id: 'q1', numero: 'ORC-0007', clientId: 'c1', titulo: 'Inspeção do SPDA com laudo — Galpão 2', dataEmissao: '2026-12-01', validadeDias: 15,
      lines: [
        { id: 'l1', descricao: 'Inspeção de SPDA', unidade: 'vb', quantidade: 1, precoUnitario: 2000, custoUnitario: 0 },
        { id: 'l2', descricao: 'Medição de continuidade', unidade: 'pt', quantidade: 12, precoUnitario: 50, custoUnitario: 0 }
      ],
      descontoValor: 100, condicoesPagamento: '', prazoExecucao: '', observacoes: '', status: 'aprovado', saleId: 'v1',
      pedido: { numero: 'PC-555', anexos: [] }, statusHistory: []
    } as any;
    const d = draftForQuote(q, client);
    expect(d).toMatchObject({ quoteId: 'q1', saleId: 'v1', clientId: 'c1', servicoId: 's2', cTribNac: '170901', cNBS: '114044300', valorServico: 2600, desconto: 100 });
    expect(d.tomador.nome).toBe('Cliente Alfa Ltda');
    expect(d.descricao).toBe('Inspeção e ensaios em SPDA\nInspeção do SPDA com laudo — Galpão 2\n- 1 vb Inspeção de SPDA\n- 12 pt Medição de continuidade');
    expect(d.infoCompl).toBe('Orçamento ORC-0007 · Pedido de compra PC-555\nDispensa de retenção');
    expect(draftNet(d).base).toBe(2500);
    // a nota emitida fica ligada ao orçamento
    reply = async () => ({ status: 'autorizada', ambiente: 2, serie: '1', nDPS: 4, idDps: 'DPSq', chave: CHAVE, numero: '8', dataEmissao: '2026-12-07' });
    await emitNfse({ ...d, dCompet: '2026-12-07' });
    expect(nfseOfQuote('q1').map(n => n.numero)).toEqual(['8']);

    // códigos cadastrados no serviço da Precificação têm prioridade (item de maior valor)
    const sv = upsertRecord('services', { codigo: 'S1', nome: 'Laudo', descricao: '', unidade: 'vb', costItems: [], params: {} as any, precoVenda: 0, ativo: true,
      nfse: { cTribNac: '170901', cNBS: '114044300', cIndOp: '050101', cstIbsCbs: '000', cClassTrib: '000001' } } as any);
    const q2 = { ...q, id: 'q2', lines: [{ ...q.lines[0], serviceId: sv.id }, q.lines[1]] };
    const d2 = draftForQuote(q2, client);
    expect(d2).toMatchObject({ servicoId: undefined, cTribNac: '170901', cNBS: '114044300', cIndOp: '050101', cstIbsCbs: '000', cClassTrib: '000001' });
    expect(d2.descricao.split('\n')[0]).toBe('Inspeção do SPDA com laudo — Galpão 2');
    // códigos informados no próprio orçamento vencem os do serviço
    expect(draftForQuote({ ...q2, nfse: { cTribNac: '070201', cNBS: '' } }, client)).toMatchObject({ cTribNac: '070201', cIndOp: '' });
  });

  it('ISS retido sai do líquido', () => {
    expect(draftNet({ valorServico: 1000, desconto: 100, issRetido: true, pAliq: 5 })).toEqual({ base: 900, iss: 45, liquido: 855 });
    expect(draftNet({ valorServico: 1000, desconto: 0, issRetido: false, pAliq: 5 })).toEqual({ base: 1000, iss: 0, liquido: 1000 });
  });
});

describe('NFS-e: emissão e registro', () => {
  it('homologação: guarda a nota, sem mexer na conciliação nem no financeiro', async () => {
    const gz = await gzipB64(nfseXml('7', CHAVE, '1500.00'));
    reply = async () => ({ status: 'autorizada', ambiente: 2, serie: '1', nDPS: 3, idDps: 'DPSx', chave: CHAVE, numero: '7', dataEmissao: '2026-12-07', nfseXmlGz: gz });
    const n = await emitNfse(draftFor({ client, valor: 1500 }));
    expect(calls[0]).toMatchObject({ action: 'emitir', cLocEmi: '5300108' });
    expect(n).toMatchObject({ status: 'autorizada', ambiente: 2, numero: '7', chave: CHAVE, valorLiquido: 1500 });
    expect(n.invoiceId).toBeUndefined();
    expect(getCollection('invoices')).toHaveLength(0);
  });

  it('produção: a nota autorizada entra na conciliação e na parcela a receber', async () => {
    const e = upsertRecord('entries', { tipo: 'receber', descricao: 'Obra 12', clientId: 'c1', valor: 1000, vencimento: '2026-12-20' } as Partial<FinanceEntry>);
    reply = async () => ({ status: 'autorizada', ambiente: 1, serie: '1', nDPS: 10, idDps: 'DPSy', chave: CHAVE, numero: '12', dataEmissao: '2026-12-07' });
    const n = await emitNfse({ ...draftFor({ client, entryId: e.id, valor: 1000 }), issRetido: true, pAliq: 5 });
    expect(calls[0].dados.valores).toMatchObject({ tpRetISSQN: 2, pAliq: 5 });
    const inv = getCollection('invoices')[0];
    expect(inv).toMatchObject({ numero: '12', numeroDps: '10', valorServico: 1000, valorLiquido: 950, retencoes: 50, chaveAcesso: CHAVE, nfseId: n.id });
    expect(n.invoiceId).toBe(inv.id);
    const entry = getCollection('entries').find(x => x.id === e.id)!;
    expect(entry.valor).toBe(950);
    expect(entry.documento).toBe('NF 12 (DPS 10)');
  });

  it('rejeitada: mostra os erros da Sefin, mas não grava na lista', async () => {
    reply = async () => ({ status: 'rejeitada', ambiente: 2, serie: '1', nDPS: 4, idDps: 'DPSz', erros: [{ codigo: 'E0312', descricao: 'Código de tributação inválido' }] });
    const n = await emitNfse(draftFor({ client, valor: 100 }));
    expect(n).toMatchObject({ status: 'rejeitada', nDPS: 4, erros: [{ codigo: 'E0312' }] });
    expect(getCollection('nfse').filter(x => !x.deletedAt)).toHaveLength(0);
  });

  it('limpa as rejeitadas gravadas antes', () => {
    upsertRecord('nfse', { status: 'rejeitada', ambiente: 2, nDPS: 1 } as any);
    upsertRecord('nfse', { status: 'autorizada', ambiente: 2, nDPS: 2 } as any);
    expect(purgeRejectedNfse()).toBe(1);
    expect(getCollection('nfse').filter(x => !x.deletedAt).map(x => x.status)).toEqual(['autorizada']);
  });

  it('dados inválidos não chegam ao servidor', async () => {
    await expect(emitNfse({ ...draftFor({ client, valor: 0 }), cTribNac: '12' })).rejects.toThrow(/6 dígitos/);
    expect(calls).toHaveLength(0);
  });

  it('sem resposta → consultar pelo idDps recupera a nota', async () => {
    reply = async () => ({ status: 'pendente', ambiente: 2, serie: '1', nDPS: 5, idDps: 'DPSw', erros: [{ codigo: 'REDE', descricao: 'timeout' }] });
    const n = await emitNfse(draftFor({ client, valor: 200 }));
    expect(n.status).toBe('pendente');
    reply = async body => ({ status: 'autorizada', ambiente: 2, idDps: body.idDps, chave: CHAVE, numero: '8', dataEmissao: '2026-12-07' });
    const r = await refreshNfse(n);
    expect(calls[1]).toMatchObject({ action: 'consultar', idDps: 'DPSw' });
    expect(r).toMatchObject({ id: n.id, status: 'autorizada', numero: '8', nDPS: 5, valorServico: 200 });
  });

  it('cancelamento em produção cancela a nota da conciliação e a parcela criada por ela', async () => {
    reply = async () => ({ status: 'autorizada', ambiente: 1, serie: '1', nDPS: 11, idDps: 'DPSc', chave: CHAVE, numero: '13', dataEmissao: '2026-12-07' });
    const n = await emitNfse(draftFor({ client, valor: 300 }));
    const inv = getCollection('invoices')[0];
    reply = async () => ({ status: 'cancelada', ambiente: 1, chave: CHAVE, eventoXmlGz: 'x' });
    const c = await cancelNfse(n, 1, 'Erro no valor do serviço prestado');
    expect(c.status).toBe('cancelada');
    expect(getCollection('invoices').find(i => i.id === inv.id)!.cancelada).toBe(true);
    expect(getCollection('entries').find(e => e.id === inv.entryId)!.cancelado).toBe(true);
  });
});

describe('NFS-e: servidor Node.js (Vercel)', () => {
  it('com o endereço configurado, chama o servidor com o login do usuário', async () => {
    saveSettings({ nfse: { cLocEmi: '5300108', opSimpNac: 3, regApTribSN: 1, regEspTrib: 0, pTotTribSN: 6, issAliq: 2, servicos: [{ id: 's1', nome: 'X', cTribNac: '070201', descricao: 'Inspeção' }], servidorUrl: 'https://jvm-nfse.vercel.app/' } });
    expect(nfseServerUrl()).toBe('https://jvm-nfse.vercel.app/api/nfse');
    const seen: any[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => { seen.push({ url, init }); return new Response(JSON.stringify({ status: 'rejeitada', ambiente: 2, serie: '1', nDPS: 1, idDps: 'D', erros: [{ codigo: 'E1', descricao: 'x' }] })); }) as typeof fetch;
    const n = await emitNfse(draftFor({ client, valor: 10 })).finally(() => { globalThis.fetch = realFetch; });
    expect(seen[0].url).toBe('https://jvm-nfse.vercel.app/api/nfse');
    expect((seen[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(JSON.parse(seen[0].init.body as string).action).toBe('emitir');
    expect(calls).toHaveLength(0);
    expect(n.status).toBe('rejeitada');
  });
});
