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

// servidor simulado: respostas pendentes e tokens marcados como aplicados
const server = { respostas: [] as unknown[], aplicados: [] as string[], emails: [] as Array<Record<string, unknown>> };
vi.mock('../../../services/supabaseService', () => ({
  SupabaseService: {
    getSession: async () => ({}),
    getClient: () => ({
      auth: { getSession: async () => ({ data: { session: { access_token: 'jwt' } } }) },
      functions: { invoke: async (fn: string, o: { body: { para: string } }) => { server.emails.push({ fn, ...o.body }); return o.body.para.includes('falha') ? { data: { error: 'O servidor de e-mail recusou o envio: teste' }, error: null } : { data: { ok: true }, error: null }; } },
      rpc: async (fn: string, args: { p_token?: string }) => {
        if (fn === 'jvm_gestao_link_respostas') return { data: server.respostas.filter((r: any) => !server.aplicados.includes(r.token)), error: null };
        if (fn === 'jvm_gestao_link_aplicado') { server.aplicados.push(args.p_token!); return { data: true, error: null }; }
        return { data: null, error: { message: `função ${fn} não simulada` } };
      }
    })
  }
}));

import { __resetCache, configureStore } from '../store';
import { __resetLocalStoreForTests } from '../../../services/localStore';
import { active, saveQuote } from '../repository';
import { applyLinkResponses, approvalUrl, linkBaseUrl, newLinkToken, quoteChangedForClient } from '../quoteLink';
import { docValido } from '../../../views/QuoteApprovalPage';
import type { Quote } from '../types';

const novo = (p: Partial<Quote> = {}) => saveQuote({
  clientId: 'c1', titulo: 'SPDA', dataEmissao: '2026-12-20', validadeDias: 30, status: 'enviado', descontoValor: 0,
  lines: [{ id: 'l1', tipo: 'servico', descricao: 'Instalação', quantidade: 1, precoUnitario: 1000, custoUnitario: 400 }] as Quote['lines'],
  linkAprovacao: { token: 'tok-1', url: 'x', criadoEm: '2026-12-20T10:00:00Z', expiraEm: '2027-01-19', docHash: 'h', status: 'pendente' },
  ...p
} as Partial<Quote>);

const resposta = (quoteId: string, status: 'aprovado' | 'recusado', token = 'tok-1') => ({
  token, quoteId, numero: 'ORC', status, nome: 'Maria Cliente', documento: '52998224725', email: 'm@x.com',
  assinatura: 'data:image/png;base64,AAAA', motivo: status === 'recusado' ? 'Preço' : '', ip: '1.2.3.4',
  navegador: 'teste', respondidoEm: '2026-12-21T12:00:00Z', docHash: 'h'
});

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
  server.respostas = []; server.aplicados = []; server.emails = [];
});

describe('endereço e token do link', () => {
  it('no APP (Android) e em outros endereços usa o site; no site e em localhost usa o próprio endereço', () => {
    expect(linkBaseUrl({ protocol: 'https:', hostname: 'appassets.androidplatform.net', origin: 'https://appassets.androidplatform.net' })).toBe('https://jvmlab.com.br');
    expect(linkBaseUrl({ protocol: 'https:', hostname: 'www.jvmlab.com.br', origin: 'https://www.jvmlab.com.br' })).toBe('https://www.jvmlab.com.br');
    expect(linkBaseUrl({ protocol: 'http:', hostname: 'localhost', origin: 'http://localhost:3040' })).toBe('http://localhost:3040');
    expect(approvalUrl('abc', 'https://jvmlab.com.br/')).toBe('https://jvmlab.com.br/?aprovar=abc');
  });
  it('token aleatório no formato aceito pelo banco', () => {
    const t = newLinkToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{32,80}$/);
    expect(newLinkToken()).not.toBe(t);
  });
});

describe('mudança da proposta depois do envio', () => {
  it('itens, valores e condições contam; status e anotações internas não', () => {
    const q = novo();
    expect(quoteChangedForClient(q, { descontoValor: 50 })).toBe(true);
    expect(quoteChangedForClient(q, { prazoExecucao: '10 dias' })).toBe(true);
    expect(quoteChangedForClient(q, { status: 'enviado' })).toBe(false);
    expect(quoteChangedForClient(q, { ...q })).toBe(false);
  });
});

describe('CPF/CNPJ na página do cliente', () => {
  it('confere os dígitos', () => {
    expect(docValido('529.982.247-25')).toBe(true);
    expect(docValido('529.982.247-24')).toBe(false);
    expect(docValido('11.222.333/0001-81')).toBe(true);
    expect(docValido('11.111.111/1111-11')).toBe(false);
    expect(docValido('123')).toBe(false);
  });
});

describe('resposta do cliente volta sozinha', () => {
  it('aprovado: orçamento aprovado com a obra e a assinatura registrada', async () => {
    const q = novo();
    server.respostas = [resposta(q.id, 'aprovado')];
    const avisos: string[] = [];
    expect(await applyLinkResponses(x => avisos.push(x.numero))).toBe(1);
    const atual = active('quotes').find(x => x.id === q.id)!;
    expect(atual.status).toBe('aprovado');
    expect(atual.saleId).toBeTruthy();
    expect(active('sales').some(s => s.id === atual.saleId)).toBe(true);
    expect(atual.aprovacaoCliente).toMatchObject({ decisao: 'aprovado', nome: 'Maria Cliente', ip: '1.2.3.4', assinatura: 'data:image/png;base64,AAAA' });
    expect(atual.linkAprovacao?.status).toBe('aprovado');
    expect(server.aplicados).toEqual(['tok-1']);
    expect(avisos).toEqual([q.numero]);
    // já aplicada: não aplica de novo
    expect(await applyLinkResponses()).toBe(0);
  });

  it('recusado: orçamento reprovado com o motivo do cliente', async () => {
    const q = novo();
    server.respostas = [resposta(q.id, 'recusado')];
    await applyLinkResponses();
    const atual = active('quotes').find(x => x.id === q.id)!;
    expect(atual.status).toBe('recusado');
    expect(atual.motivoPerdaObs).toContain('Preço');
    expect(atual.aprovacaoCliente?.decisao).toBe('recusado');
  });

  it('orçamento que ainda não está no aparelho fica para a próxima vez', async () => {
    server.respostas = [resposta('nao-existe', 'aprovado')];
    expect(await applyLinkResponses()).toBe(0);
    expect(server.aplicados).toEqual([]);
  });

  it('salvar a tela aberta (versão antiga) não apaga a aprovação que chegou', async () => {
    const q = novo();
    const naTela = { ...q };
    server.respostas = [resposta(q.id, 'aprovado')];
    await applyLinkResponses();
    const salvo = saveQuote({ ...naTela, observacoes: 'nota interna' });
    expect(salvo.status).toBe('aprovado');
    expect(salvo.aprovacaoCliente?.nome).toBe('Maria Cliente');
    expect(salvo.saleId).toBeTruthy();
  });
});

describe('botão de assinatura no PDF', () => {
  it('link pendente: os dois modelos levam o botão clicável para assinar; aprovado: não', async () => {
    const { quotePdf } = await import('../pdf');
    for (const modelo of ['simplificada', 'completa'] as const) {
      const q = novo({ modeloProposta: modelo } as Partial<Quote>);
      const comLink = { ...q, linkAprovacao: { ...q.linkAprovacao!, url: 'https://jvmlab.com.br/?aprovar=tok-1' } };
      const txt = quotePdf(comLink).output();
      expect(txt).toContain('/URI (https://jvmlab.com.br/?aprovar=tok-1#assinar)');
      expect(txt).toContain('ASSINAR E APROVAR ONLINE');
      if (process.env.PDF_OUT) (await import('node:fs')).writeFileSync(`${process.env.PDF_OUT}/${modelo}.pdf`, Buffer.from(quotePdf(comLink).output('arraybuffer')));
      expect(quotePdf({ ...comLink, linkAprovacao: { ...comLink.linkAprovacao, status: 'cancelado' } }).output()).not.toContain('#assinar');
    }
  });
});

describe('PDF gera o link sozinho', () => {
  it('reaproveita o link pendente; sem internet segue sem o botão e avisa', async () => {
    const { quoteForPdf } = await import('../quoteLink');
    const q = novo();
    expect((await quoteForPdf(q)).quote).toBe(q);
    const semLink = saveQuote({ ...q, linkAprovacao: undefined });
    const nav = globalThis.navigator;
    vi.stubGlobal('navigator', { onLine: false });
    const r = await quoteForPdf(semLink);
    expect(r.quote.linkAprovacao).toBeUndefined();
    expect(r.aviso).toMatch(/sem o botão.*internet/i);
    vi.stubGlobal('navigator', nav);
  });
  it('aprovado ou cancelado: não gera link', async () => {
    const { quoteForPdf } = await import('../quoteLink');
    const q = saveQuote({ ...novo(), linkAprovacao: undefined, status: 'cancelado' });
    expect(await quoteForPdf(q)).toEqual({ quote: q });
  });
});

describe('enviar a proposta (WhatsApp / e-mail)', () => {
  it('telefone no formato do WhatsApp', async () => {
    const { whatsappPhone } = await import('../quoteLink');
    expect(whatsappPhone('(61) 98530-0679')).toBe('5561985300679');
    expect(whatsappPhone('+55 61 98530-0679')).toBe('5561985300679');
    expect(whatsappPhone('')).toBe('');
  });
  it('mensagem com valor e link', async () => {
    const { proposalMessage } = await import('../quoteLink');
    const q = novo();
    const m = proposalMessage(q, 'https://jvmlab.com.br/?aprovar=tok-1');
    expect(m).toContain(q.numero);
    expect(m).toMatch(/R\$\s?1\.000,00/);
    expect(m).toContain('https://jvmlab.com.br/?aprovar=tok-1');
  });
  it('e-mail pelo servidor: registra o envio; erro do servidor aparece para o usuário', async () => {
    vi.stubGlobal('fetch', async (url: string, o: { body: string; headers: Record<string, string> }) => {
      const body = JSON.parse(o.body);
      server.emails.push({ fn: url, auth: o.headers.Authorization, ...body });
      return new Response(JSON.stringify(body.para.includes('falha') ? { error: 'Falha no envio pelo Google: teste' } : { ok: true }));
    });
    const { sendQuoteEmail } = await import('../quoteLink');
    const q = saveQuote({ ...novo(), status: 'rascunho' });
    const n = await sendQuoteEmail(q, { para: ' cliente@x.com ', mensagem: 'Olá', copiaEmpresa: true });
    expect(server.emails[0]).toMatchObject({ fn: 'https://jvm-nfse.vercel.app/api/email', auth: 'Bearer jwt', action: 'enviar', token: 'tok-1', para: 'cliente@x.com', copiaEmpresa: true });
    expect(n.enviosProposta?.[0]).toMatchObject({ canal: 'email', para: 'cliente@x.com' });
    expect(n.status).toBe('enviado');
    await expect(sendQuoteEmail(n, { para: 'falha@x.com', mensagem: '', copiaEmpresa: false })).rejects.toThrow(/Google/);
    await expect(sendQuoteEmail({ ...n, linkAprovacao: undefined }, { para: 'a@x.com', mensagem: '', copiaEmpresa: false })).rejects.toThrow(/link/);
  });
});

describe('representantes do cliente', () => {
  it('lista o responsável do cadastro e os representantes, sem linhas vazias', async () => {
    const { clientContacts, proposalMessage } = await import('../quoteLink');
    const c = {
      id: 'c1', responsavel: 'Maria Araujo', email: 'maria@cli.com', telefone: '61 9999-0000',
      representantes: [
        { id: 'r1', nome: 'Pedro Souza', cargo: 'Compras', email: 'pedro@cli.com', telefone: '61 98888-1111' },
        { id: 'r2', nome: '  ', email: '', telefone: '' }
      ]
    } as never;
    const l = clientContacts(c);
    expect(l.map(x => x.id)).toEqual(['principal', 'r1']);
    expect(l[1]).toMatchObject({ nome: 'Pedro Souza', cargo: 'Compras', email: 'pedro@cli.com' });
    expect(clientContacts(undefined)).toEqual([]);
    expect(proposalMessage(novo(), 'https://x/?aprovar=1', true, 'Pedro Souza')).toMatch(/^Olá, Pedro!/);
  });
  it('cadastro do cliente: guarda os representantes e o caminho de volta', async () => {
    const { toGClient, toPlatformClient } = await import('../host.platform');
    const reps = [{ id: 'r1', nome: 'Pedro', email: 'p@x.com' }];
    const plat = toPlatformClient({ razaoSocial: 'Cli', representantes: reps });
    expect(plat.representantes).toEqual(reps);
    expect(toGClient(plat).representantes).toEqual(reps);
    expect(toPlatformClient({ razaoSocial: 'Cli' }, plat).representantes).toEqual(reps);
  });
});

describe('telefones para o WhatsApp', () => {
  it('empresa primeiro, depois os representantes, sem repetir o mesmo número', async () => {
    const { clientContacts, clientPhones } = await import('../quoteLink');
    const c = { id: 'c1', razaoSocial: 'Cliente SA', nomeFantasia: 'Cliente', responsavel: 'Maria', telefone: '(61) 3333-4444',
      representantes: [{ id: 'r1', nome: 'Pedro', telefone: '61 98888-1111' }, { id: 'r2', nome: 'Ana', telefone: '' }] } as never;
    const l = clientPhones(c, clientContacts(c));
    expect(l).toEqual([{ rotulo: 'Empresa (Cliente)', telefone: '(61) 3333-4444' }, { rotulo: 'Pedro', telefone: '61 98888-1111' }]);
  });
});
