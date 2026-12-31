/**
 * Aprovação do orçamento por link: o cliente abre a proposta sem login, assina na tela
 * e aprova (ou recusa). A proposta vai congelada para o servidor (resumo + PDF), com o
 * código SHA-256 calculado lá. A resposta volta sozinha: a cada sincronização o sistema
 * busca as respostas e aplica no orçamento (aprovar cria a obra, como na tela).
 * Banco: supabase/modules/gestao.sql (tabela gestao_quote_links e funções jvm_gestao_link_*).
 */
import { SupabaseService } from '../../services/supabaseService';
import { APP_BASE_URL } from '../../config/validationPortalConfig';
import { active, getSettings, host, setQuoteAndamento, setQuoteStatus, upsertRecord } from './repository';
import { platformCompany } from './host.platform';
import { quotePdf } from './pdf';
import { dateBr, docTotals, money, paymentTermText, quoteExpiry } from './rules';
import type { GClient, Quote, QuoteApprovalLink, QuoteClientApproval } from './types';

/** O que o cliente vê na página (sem custos nem dados internos). */
export interface QuoteLinkSnapshot {
  empresa: { nome: string; razaoSocial?: string; cnpj?: string; telefone?: string; email?: string; cidade?: string; logo?: string };
  cliente: string;
  numero: string;
  titulo: string;
  emitidoEm: string;
  validoAte: string;
  total: number;
  pagamento: string;
  prazoExecucao?: string;
}

const LOGO_MAX = 150_000;

/** Endereço público do link: no APP (Android) e fora do site usa o endereço do sistema. */
export function linkBaseUrl(loc: Pick<Location, 'protocol' | 'hostname' | 'origin'> = window.location): string {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(loc.hostname) || loc.hostname.endsWith('.localhost');
  if (/^https?:$/.test(loc.protocol) && (local || /jvmlab\.com\.br$/i.test(loc.hostname))) return loc.origin;
  return APP_BASE_URL;
}

export const approvalUrl = (token: string, base = linkBaseUrl()) => `${base.replace(/\/+$/, '')}/?aprovar=${encodeURIComponent(token)}`;

/** Token aleatório (192 bits) em base64url: 32 caracteres. */
export function newLinkToken(): string {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function quoteSnapshot(q: Quote): QuoteLinkSnapshot {
  const pc = platformCompany();
  const emp = getSettings().empresa;
  const c = host.findClient(q.clientId);
  const total = docTotals(q.lines || [], q.descontoValor || 0).total;
  const logo = pc.logoUrl && /^data:image/.test(pc.logoUrl) && pc.logoUrl.length < LOGO_MAX ? pc.logoUrl : undefined;
  return {
    empresa: {
      nome: pc.nome || emp?.nome || pc.razaoSocial || emp?.razaoSocial || 'Empresa',
      razaoSocial: pc.razaoSocial || emp?.razaoSocial || undefined,
      cnpj: pc.cnpj || emp?.documento || undefined,
      telefone: pc.phone || emp?.telefone || undefined,
      email: pc.email || emp?.email || undefined,
      cidade: pc.cidadeUf || emp?.cidade || undefined,
      logo
    },
    cliente: c ? (c.nomeFantasia || c.razaoSocial) : '',
    numero: q.numero,
    titulo: q.titulo || '',
    emitidoEm: q.dataEmissao,
    validoAte: quoteExpiry(q),
    total,
    pagamento: paymentTermText(q.pagamento, total) || q.condicoesPagamento || '',
    prazoExecucao: q.prazoExecucao || undefined
  };
}

const rpc = async <T>(fn: string, args: Record<string, unknown> = {}): Promise<T> => {
  const { data, error } = await SupabaseService.getClient().rpc(fn, args);
  if (error) {
    if (/jvm_gestao_link|function .* does not exist|schema cache/i.test(error.message)) {
      throw new Error('O banco ainda não tem a aprovação por link: execute supabase/modules/gestao.sql no Supabase.');
    }
    throw new Error(error.message);
  }
  return data as T;
};

const blobToBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(r.error || new Error('Falha ao ler o PDF.'));
  r.readAsDataURL(blob);
});

/** Gera o link de aprovação (cancela o anterior). Não muda o status: "enviado" só com o envio confirmado. */
export async function createQuoteLink(q: Quote): Promise<{ quote: Quote; url: string }> {
  if (!q.id) throw new Error('Salve o orçamento antes de enviar o link.');
  if (q.status === 'aprovado') throw new Error(`O ${q.numero} já está aprovado.`);
  if (q.status === 'cancelado') throw new Error(`O ${q.numero} está cancelado.`);
  if (!(docTotals(q.lines || [], q.descontoValor || 0).total > 0)) throw new Error('O orçamento está sem valor.');
  if (!navigator.onLine) throw new Error('Sem internet: o link precisa ser gerado no servidor.');
  if (!(await SupabaseService.getSession())) throw new Error('Entre no sistema com internet para gerar o link.');
  const validade = quoteExpiry(q);
  if (validade < new Date().toISOString().slice(0, 10)) throw new Error(`A validade da proposta terminou em ${dateBr(validade)}: ajuste a validade antes de enviar.`);
  const token = newLinkToken();
  const url = approvalUrl(token);
  // o PDF enviado já leva o botão "Assinar e aprovar online" acima da assinatura do cliente
  const comLink: Quote = { ...q, linkAprovacao: { token, url, criadoEm: '', expiraEm: validade, docHash: '', status: 'pendente' } };
  const pdf = await blobToBase64(quotePdf(comLink).output('blob') as Blob);
  const r = await rpc<{ docHash: string }>('jvm_gestao_link_criar', {
    p_token: token, p_quote_id: q.id, p_numero: q.numero, p_snapshot: quoteSnapshot(q), p_pdf: pdf,
    p_expires_at: `${validade}T23:59:59-03:00`
  });
  const link: QuoteApprovalLink = {
    token, url, criadoEm: new Date().toISOString(), expiraEm: validade, docHash: r.docHash, status: 'pendente'
  };
  const quote = upsertRecord('quotes', { ...q, linkAprovacao: link });
  return { quote, url: link.url };
}

/** Cancela o link pendente (ex.: o orçamento mudou depois do envio). */
export async function cancelQuoteLink(q: Quote): Promise<Quote> {
  if (q.linkAprovacao?.status !== 'pendente') return q;
  await rpc<number>('jvm_gestao_link_cancelar', { p_quote_id: q.id });
  return upsertRecord('quotes', { ...q, linkAprovacao: { ...q.linkAprovacao, status: 'cancelado' } });
}

/** Mudanças que alteram o que o cliente aprovaria (o link pendente deixa de valer). */
export function quoteChangedForClient(before: Quote, after: Partial<Quote>): boolean {
  const pick = (x: Partial<Quote>) => JSON.stringify([x.lines, x.descontoValor, x.pagamento, x.condicoesPagamento, x.prazoExecucao,
    x.validadeDias, x.dataEmissao, x.titulo, x.clientId, x.observacoes, x.modeloProposta]);
  return pick(before) !== pick({ ...before, ...after });
}

interface LinkResposta {
  token: string; quoteId: string; numero: string; status: 'aprovado' | 'recusado';
  nome: string; documento?: string; email?: string; assinatura?: string; motivo?: string; ip?: string; navegador?: string;
  respondidoEm: string; docHash: string;
}

let applying: Promise<number> | null = null;

/**
 * Aplica nos orçamentos as respostas dos clientes. Devolve quantas aplicou.
 * Orçamento que ainda não está neste aparelho fica para a próxima vez.
 */
export function applyLinkResponses(onApplied?: (q: Quote, r: LinkResposta) => void): Promise<number> {
  if (applying) return applying;
  applying = (async () => {
    const lista = await rpc<LinkResposta[]>('jvm_gestao_link_respostas');
    let n = 0;
    for (const r of lista || []) {
      const q = active('quotes').find(x => x.id === r.quoteId);
      if (!q) continue;
      const resposta: QuoteClientApproval = {
        decisao: r.status, nome: r.nome, documento: r.documento || undefined, email: r.email || undefined,
        assinatura: r.assinatura || undefined, motivo: r.motivo || undefined, ip: r.ip || undefined,
        navegador: r.navegador || undefined, em: r.respondidoEm, docHash: r.docHash, token: r.token
      };
      const base: Quote = {
        ...q, aprovacaoCliente: resposta,
        linkAprovacao: q.linkAprovacao?.token === r.token ? { ...q.linkAprovacao, status: r.status } : q.linkAprovacao
      };
      let out = base;
      try {
        if (r.status === 'aprovado') {
          out = q.status === 'aprovado' ? upsertRecord('quotes', base) : setQuoteAndamento(base, 'aprovado').quote;
        } else if (q.status === 'aprovado') {
          out = upsertRecord('quotes', base);
        } else {
          out = setQuoteAndamento({ ...base, motivoPerda: base.motivoPerda || 'Outro', motivoPerdaObs: r.motivo ? `Recusado pelo link: ${r.motivo}` : 'Recusado pelo cliente no link de aprovação' }, 'reprovado').quote;
        }
      } catch {
        out = upsertRecord('quotes', base);
      }
      await rpc<boolean>('jvm_gestao_link_aplicado', { p_token: r.token });
      n++;
      onApplied?.(out, r);
    }
    return n;
  })().finally(() => { applying = null; });
  return applying;
}

/**
 * Orçamento pronto para o PDF: se ainda pode ser aprovado e não tem link válido, gera o link
 * (o PDF sai com o botão "Assinar e aprovar online"). Sem internet ou sem permissão, segue sem o
 * botão e devolve o motivo em `aviso`.
 */
export async function quoteForPdf(q: Quote): Promise<{ quote: Quote; aviso?: string }> {
  if (!q.id || q.aprovacaoCliente || q.status === 'aprovado' || q.status === 'cancelado' || q.status === 'recusado') return { quote: q };
  const hoje = new Date().toISOString().slice(0, 10);
  const l = q.linkAprovacao;
  if (l?.status === 'pendente' && l.expiraEm >= hoje) return { quote: q };
  try {
    return { quote: (await createQuoteLink(q)).quote };
  } catch (e) {
    return { quote: q, aviso: `PDF sem o botão de assinatura: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Mensagem padrão para o cliente (WhatsApp / e-mail). */
export function proposalMessage(q: Quote, url?: string, comLink = true, contato?: string): string {
  const c = host.findClient(q.clientId);
  const total = docTotals(q.lines || [], q.descontoValor || 0).total;
  const nome = (contato ?? c?.responsavel ?? '').trim().split(/\s+/)[0];
  const base = `Olá${nome ? `, ${nome}` : ''}! Segue a proposta ${q.numero}${q.titulo ? ` (${q.titulo})` : ''}, no valor de ${money(total)}.`;
  return comLink && url ? `${base} Para conferir, assinar e aprovar online, acesse: ${url}` : `${base} Para assinar e aprovar online, use o botão na proposta.`;
}

/** Para quem enviar: o responsável do cadastro + os representantes da empresa. */
export interface SendContact { id: string; nome: string; cargo?: string; email?: string; telefone?: string }
export function clientContacts(c?: GClient): SendContact[] {
  if (!c) return [];
  const out: SendContact[] = [];
  if (c.responsavel?.trim() || c.email?.trim() || c.telefone?.trim()) {
    out.push({ id: 'principal', nome: c.responsavel?.trim() || 'Contato principal', cargo: 'Responsável do cadastro', email: c.email?.trim() || undefined, telefone: c.telefone?.trim() || undefined });
  }
  for (const r of c.representantes || []) {
    if (!r.nome?.trim() && !r.email?.trim() && !r.telefone?.trim()) continue;
    out.push({ id: r.id, nome: r.nome?.trim() || r.email || r.telefone || 'Representante', cargo: r.cargo, email: r.email?.trim() || undefined, telefone: r.telefone?.trim() || undefined });
  }
  return out;
}

/** Telefones do cliente para o WhatsApp: o da empresa e os dos representantes, sem repetir. */
export function clientPhones(c: GClient | undefined, contatos: SendContact[]): Array<{ rotulo: string; telefone: string }> {
  const out: Array<{ rotulo: string; telefone: string }> = [];
  const visto = new Set<string>();
  const add = (rotulo: string, tel?: string) => {
    const d = (tel || '').replace(/\D/g, '');
    if (d.length < 8 || visto.has(d.slice(-8))) return;
    visto.add(d.slice(-8));
    out.push({ rotulo, telefone: (tel || '').trim() });
  };
  add(c ? `Empresa (${c.nomeFantasia || c.razaoSocial})` : 'Empresa', c?.telefone);
  for (const ct of contatos) add(ct.nome, ct.telefone);
  return out;
}

/** Telefone do cliente no formato do WhatsApp (55 + DDD + número). */
export function whatsappPhone(raw?: string): string {
  const d = (raw || '').replace(/\D/g, '');
  if (!d) return '';
  return d.length <= 11 ? `55${d.replace(/^0+/, '')}` : d;
}

/** Registra o envio CONFIRMADO (e-mail aceito pelo Google ou WhatsApp confirmado pelo usuário): rascunho passa a "enviado". */
export function recordSend(q: Quote, canal: 'whatsapp' | 'email', para: string): Quote {
  const envio = { canal, para, em: new Date().toISOString(), por: host.currentUser()?.name };
  let out = upsertRecord('quotes', { ...q, enviosProposta: [...(q.enviosProposta || []), envio].slice(-30) });
  if (out.status === 'rascunho') out = setQuoteStatus(out, 'enviado');
  return out;
}

/** Envia a proposta pelo e-mail Google da empresa (servidor /api/email), com o PDF anexado. */
export async function sendQuoteEmail(q: Quote, opts: { para: string; mensagem: string; copiaEmpresa: boolean; rotulo?: string }): Promise<Quote> {
  const token = q.linkAprovacao?.status === 'pendente' ? q.linkAprovacao.token : '';
  if (!token) throw new Error('Gere o link de aprovação antes de enviar o e-mail.');
  const { callEmailServer } = await import('./emailSender');
  await callEmailServer({ action: 'enviar', token, para: opts.para.trim(), mensagem: opts.mensagem, copiaEmpresa: opts.copiaEmpresa });
  return recordSend(q, 'email', opts.rotulo || opts.para.trim());
}
