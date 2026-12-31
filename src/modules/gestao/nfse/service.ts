/**
 * NFS-e Nacional no app: configuração (servidor), certificado A1, emissão,
 * consulta e cancelamento pela Edge Function "nfse-nacional".
 * O certificado só passa por aqui no cadastro (conferido com a senha e
 * enviado criptografado); depois fica só no servidor.
 */
import { SupabaseService } from '../../../services/supabaseService';
import { bytesToBase64, inspectP12, isCertExpired } from '../../treinamentos/digitalSignature';
import {
  isCnpj, isCpf, onlyDigits, validateDps, type DpsDados, type NfseAmbiente
} from '../../../../supabase/functions/_shared/nfse/dps.ts';
import { gunzipB64 } from '../../../../supabase/functions/_shared/nfse/xmldsig.ts';
import { batch } from '../store';
import { active, applyQuoteNfse, getCollection, getSettings, host, quoteNfseCodes, removeRecord, upsertRecord } from '../repository';
import { docTotals, round2, todayIso } from '../rules';
import { findCategory } from '../serviceCategories';
import { invoiceLabel, saveInvoice } from '../conciliacao/repo';
import type { GClient, GestaoSettings, Invoice, NfseNote, NfseServico, NfseSettings, Quote } from '../types';
import { downloadBlob } from '../fileOut';

export { validateDps, isCnpj, isCpf, onlyDigits, gunzipB64 };
export type { DpsDados, NfseAmbiente };

export const NFSE_FUNCTION = 'nfse-nacional';
export const AMBIENTE_LABEL: Record<NfseAmbiente, string> = { 1: 'Produção', 2: 'Homologação' };

export function defaultNfseSettings(): NfseSettings {
  return { cLocEmi: '5300108', im: '', opSimpNac: 3, regApTribSN: 1, regEspTrib: 0, pTotTribSN: 6, issAliq: 2, servicos: [], infoPadrao: '' };
}

export function nfseSettings(s: GestaoSettings = getSettings()): NfseSettings {
  return { ...defaultNfseSettings(), ...(s.nfse || {}), servicos: s.nfse?.servicos || [] };
}

// ------------------------------------------------------------ servidor

export interface NfseServerConfig {
  companyId: string;
  ambiente: NfseAmbiente;
  serie: string;
  proxHom: number;
  proxProd: number;
  sigAlg: 'sha1' | 'sha256';
  temCertificado: boolean;
  holderName?: string;
  holderDoc?: string;
  validTo?: string;
  certUpdatedAt?: string;
  lastUsedAt?: string;
}

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;

function dbError(error: { message?: string } | null): Error {
  const msg = error?.message || 'Falha no servidor';
  if (/jvm_gestao_nfse|does not exist|schema cache/i.test(msg)) {
    return new Error('O banco ainda não tem a NFS-e: execute de novo supabase/modules/gestao.sql no Supabase.');
  }
  return new Error(msg);
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!online()) throw new Error('A NFS-e exige internet.');
  const { data, error } = await SupabaseService.getClient().rpc(name, args);
  if (error) throw dbError(error);
  return (typeof data === 'string' ? JSON.parse(data) : data) as T;
}

export const loadNfseConfig = () => rpc<NfseServerConfig>('jvm_gestao_nfse_config');

export const saveNfseConfig = (c: Pick<NfseServerConfig, 'ambiente' | 'serie' | 'proxHom' | 'proxProd' | 'sigAlg'>) =>
  rpc<NfseServerConfig>('jvm_gestao_nfse_salvar_config', {
    p_ambiente: c.ambiente, p_serie: onlyDigits(c.serie), p_prox_hom: Math.max(1, Math.floor(c.proxHom)), p_prox_prod: Math.max(1, Math.floor(c.proxProd)), p_sig_alg: c.sigAlg
  });

/** Confere o .pfx com a senha (e o CNPJ, se informado) e grava no servidor, criptografado. */
export async function saveNfseCertificate(file: File, password: string, cnpjEmpresa?: string): Promise<NfseServerConfig> {
  if (!/\.(pfx|p12)$/i.test(file.name)) throw new Error('Escolha o arquivo do certificado A1 (.pfx ou .p12).');
  if (file.size > 100_000) throw new Error('Arquivo grande demais para um certificado A1.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = inspectP12(bytes, password);
  if (isCertExpired(info)) throw new Error(`Este certificado venceu em ${new Date(info.validTo).toLocaleDateString('pt-BR')}.`);
  const doc = onlyDigits(info.holderDoc);
  const emp = onlyDigits(cnpjEmpresa);
  if (emp && doc && emp !== doc) throw new Error(`O certificado é do documento ${doc}, mas o CNPJ da empresa nos parâmetros é ${emp}.`);
  return rpc<NfseServerConfig>('jvm_gestao_nfse_salvar_certificado', {
    p_pfx_base64: bytesToBase64(bytes), p_password: password, p_holder_name: info.holderName, p_holder_doc: doc, p_valid_to: info.validTo
  });
}

export const removeNfseCertificate = () => rpc<NfseServerConfig>('jvm_gestao_nfse_remover_certificado');

/** Servidor Node.js da empresa na Vercel (NFS-e e e-mail das propostas), sem a rota. */
export const DEFAULT_GESTAO_SERVER = 'https://jvm-nfse.vercel.app';
export function gestaoServerBase(s: GestaoSettings = getSettings()): string {
  const u = (nfseSettings(s).servidorUrl || '').trim().replace(/\/+$/, '').replace(/\/api\/nfse$/, '');
  return u || DEFAULT_GESTAO_SERVER;
}

/** Endereço do servidor Node.js (Vercel); sem ele, tenta a Edge Function do Supabase. */
export function nfseServerUrl(s: GestaoSettings = getSettings()): string {
  const u = (nfseSettings(s).servidorUrl || '').trim().replace(/\/+$/, '');
  if (!u) return '';
  return /\/api\/nfse$/.test(u) ? u : `${u}/api/nfse`;
}

async function callServer<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const { data: sess } = await SupabaseService.getClient().auth.getSession();
  const token = sess.session?.access_token;
  if (!token) throw new Error('Sessão expirada: entre de novo no JVM.');
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  } catch {
    throw new Error(`Sem resposta do servidor da NFS-e (${url}). Confira o endereço em Parâmetros → NFS-e.`);
  }
  const text = await res.text();
  let d: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  try { d = JSON.parse(text); } catch { throw new Error(`Servidor da NFS-e respondeu ${res.status}: ${text.slice(0, 200)}`); }
  if (d?.error) throw new Error(d.error);
  return d as T;
}

async function callFunction<T>(body: Record<string, unknown>): Promise<T> {
  if (!online()) throw new Error('A NFS-e exige internet.');
  const server = nfseServerUrl();
  if (server) return callServer<T>(server, body);
  const { data, error } = await SupabaseService.getClient().functions.invoke(NFSE_FUNCTION, { body });
  if (error) {
    const msg = String(error.message || '');
    if (/not found|404|Failed to send|FunctionsFetchError|FunctionsRelayError/i.test(msg)) {
      throw new Error('Informe o endereço do servidor da NFS-e (Vercel) em Parâmetros → NFS-e (veja MUDANCAS_V11.md, "NFS-e").');
    }
    throw new Error(msg || 'Falha ao falar com o servidor da NFS-e.');
  }
  const d = typeof data === 'string' ? JSON.parse(data) : data;
  if (d?.error) throw new Error(d.error);
  return d as T;
}

export interface NfseTestResult { ok: boolean; ambiente: NfseAmbiente; httpStatus: number; holderName: string; holderDoc: string; validTo: string; mensagem: string }
export const testNfseConnection = (ambiente?: NfseAmbiente) => callFunction<NfseTestResult>({ action: 'testar', ambiente });

interface SefinMsg { codigo: string; descricao: string }
export interface EmitResult {
  status: 'autorizada' | 'rejeitada' | 'pendente' | 'nao_encontrada';
  ambiente: NfseAmbiente;
  serie?: string;
  nDPS?: number;
  idDps?: string;
  chave?: string;
  numero?: string;
  dataEmissao?: string;
  codigoVerificacao?: string;
  vLiq?: number;
  nfseXmlGz?: string;
  erros?: SefinMsg[];
  alertas?: SefinMsg[];
}

// ------------------------------------------------------------- emissão

export interface EmissionDraft {
  clientId?: string;
  saleId?: string;
  quoteId?: string;
  entryId?: string;
  dCompet: string;
  tomador: { doc: string; nome: string; email?: string; fone?: string };
  cLocPrestacao: string;
  servicoId?: string;
  cTribNac: string;
  cNBS?: string;
  descricao: string;
  infoCompl?: string;
  valorServico: number;
  desconto: number;
  issRetido: boolean;
  pAliq: number;
  /** IBS/CBS (vêm do serviço do catálogo; obrigatórios a partir de 2027) */
  cIndOp?: string;
  cstIbsCbs?: string;
  cClassTrib?: string;
  /** operação de uso ou consumo pessoal do tomador (art. 57 da LC 214) */
  indFinal?: boolean;
  /** informar o grupo IBS/CBS nesta nota (como o "Não informar" do Emissor Nacional, só até 2026) */
  informarIbsCbs?: boolean;
}

/** Copia os códigos do serviço do catálogo para o rascunho. */
export const servicoCodes = (s?: NfseServico) => ({
  cTribNac: s?.cTribNac || '', cNBS: s?.cNBS, cIndOp: s?.cIndOp || '', cstIbsCbs: s?.cstIbsCbs || '', cClassTrib: s?.cClassTrib || ''
});

export function draftToDados(d: EmissionDraft, s: GestaoSettings = getSettings()): DpsDados {
  const n = nfseSettings(s);
  return {
    dCompet: d.dCompet,
    prest: { doc: onlyDigits(s.empresa.documento), im: n.im, fone: s.empresa.telefone, email: s.empresa.email, opSimpNac: n.opSimpNac, regApTribSN: n.regApTribSN, regApIBSCBSSN: n.opSimpNac === 1 ? undefined : n.regApIBSCBSSN || 1, regEspTrib: n.regEspTrib },
    toma: { doc: d.tomador.doc, nome: d.tomador.nome, email: d.tomador.email, fone: d.tomador.fone },
    serv: { cLocPrestacao: d.cLocPrestacao, cTribNac: d.cTribNac, cNBS: d.cNBS, xDescServ: d.descricao, xInfComp: d.infoCompl },
    valores: {
      vServ: round2(d.valorServico), vDescIncond: d.desconto > 0 ? round2(d.desconto) : undefined,
      tribISSQN: 1, tpRetISSQN: d.issRetido ? 2 : 1, pAliq: d.issRetido ? d.pAliq : undefined,
      pTotTribSN: n.opSimpNac === 1 ? undefined : n.pTotTribSN,
      // igual ao Emissor Nacional para o Simples: PIS/COFINS CST 00, não retidos
      pisCofins: n.opSimpNac === 1 ? undefined : { cst: '00', tpRet: 0 }
    },
    ibsCbs: d.informarIbsCbs !== false && (d.cIndOp || d.cstIbsCbs || d.cClassTrib)
      ? { cIndOp: d.cIndOp || '', cst: d.cstIbsCbs || '', cClassTrib: d.cClassTrib || '', indFinal: d.indFinal ? 1 : 0 }
      : undefined
  };
}

/** ISS retido pelo tomador (sai do líquido); no Simples sem retenção o ISS vai no DAS. */
export function draftNet(d: Pick<EmissionDraft, 'valorServico' | 'desconto' | 'issRetido' | 'pAliq'>): { base: number; iss: number; liquido: number } {
  const base = round2(d.valorServico - (d.desconto || 0));
  const iss = d.issRetido ? round2(base * (d.pAliq || 0) / 100) : 0;
  return { base, iss, liquido: round2(base - iss) };
}

export function validateDraft(d: EmissionDraft, s: GestaoSettings = getSettings()): string[] {
  const n = nfseSettings(s);
  const e = validateDps({ ...draftToDados(d, s), cLocEmi: n.cLocEmi });
  if (!onlyDigits(s.empresa.documento)) e.unshift('Preencha o CNPJ da empresa em Parâmetros da Gestão.');
  return e;
}

/** Rascunho a partir de uma parcela a receber, de uma obra ou só do cliente. */
/** Categoria da obra (ou do orçamento que a gerou). */
export function saleCategoria(saleId?: string): string | undefined {
  if (!saleId) return undefined;
  return active('sales').find(x => x.id === saleId)?.categoria || active('quotes').find(q => q.saleId === saleId)?.categoria;
}

export function draftFor(opts: { client?: GClient; saleId?: string; entryId?: string; valor?: number; descricao?: string; categoria?: string }, s: GestaoSettings = getSettings()): EmissionDraft {
  const n = nfseSettings(s);
  // categoria com dados fiscais (da obra/orçamento) manda nos códigos, no texto e no ISS
  const cat = findCategory(opts.categoria ?? saleCategoria(opts.saleId), s);
  const catNfse = cat?.nfse?.cTribNac ? cat.nfse : undefined;
  const serv = catNfse ? undefined : n.servicos[0];
  const c = opts.client;
  return {
    clientId: c?.id, saleId: opts.saleId, entryId: opts.entryId, dCompet: todayIso(),
    tomador: { doc: onlyDigits(c?.documento), nome: c?.razaoSocial || c?.nomeFantasia || '', email: c?.email, fone: c?.telefone },
    cLocPrestacao: n.cLocEmi, servicoId: serv?.id, ...(catNfse ? servicoCodes({ id: '', nome: '', descricao: '', ...catNfse }) : servicoCodes(serv)),
    descricao: [cat?.descricaoNota || serv?.descricao, opts.descricao].filter(Boolean).join('\n'), infoCompl: n.infoPadrao || '',
    valorServico: round2(opts.valor || 0), desconto: 0, issRetido: !!cat?.issRetido, pAliq: cat?.issAliq || n.issAliq,
    informarIbsCbs: n.ibsCbsInformar !== false
  };
}

const semAcento = (t: string) => (t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Serviço do catálogo da NFS-e que mais combina com o texto do orçamento (nome do serviço citado); senão o primeiro. */
export function servicoParaTexto(texto: string, servicos: NfseServico[]): NfseServico | undefined {
  const t = semAcento(texto);
  const pontos = (s: NfseServico) => semAcento(s.nome).split(/[^a-z0-9]+/).filter(w => w.length >= 4 && t.includes(w)).length;
  let melhor = servicos[0];
  let max = 0;
  for (const s of servicos) { const p = pontos(s); if (p > max) { max = p; melhor = s; } }
  return melhor;
}

const qtdBr = (n: number) => (Number(n) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });

/**
 * Rascunho da NFS-e a partir de um orçamento: tomador = cliente, valor = total
 * (com o desconto), descrição = serviço do catálogo + título + itens, e o nº do
 * orçamento / pedido de compra nas informações complementares. Só falta conferir.
 */
export function draftForQuote(q: Quote, client: GClient | undefined = host.findClient(q.clientId), s: GestaoSettings = getSettings()): EmissionDraft {
  const n = nfseSettings(s);
  const t = docTotals(q.lines, q.descontoValor);
  // 1º: códigos informados no orçamento; 2º: os da categoria; 3º: os do serviço (Precificação) de maior valor; senão o catálogo da NFS-e
  const cad = quoteNfseCodes(q);
  const cat = findCategory(q.categoria, s);
  const texto = [q.titulo, ...q.lines.map(l => l.descricao)].join(' ');
  const serv = cad ? undefined : servicoParaTexto(texto, n.servicos);
  // texto do catálogo só entra se o serviço foi citado no orçamento (senão descreveria outro serviço)
  const palavras = semAcento(serv?.nome || '').split(/[^a-z0-9]+/).filter(w => w.length >= 4);
  const citado = palavras.length > 0 && palavras.every(w => semAcento(texto).includes(w));
  const codes = cad ? servicoCodes({ id: '', nome: '', descricao: '', ...cad }) : servicoCodes(serv);
  const itens = q.lines.map(l => `- ${qtdBr(l.quantidade)} ${l.unidade || 'un'} ${l.descricao}`);
  const base = draftFor({ client, saleId: q.saleId, categoria: q.categoria || '' }, s);
  const refs = [`Orçamento ${q.numero}`, q.pedido?.numero && `Pedido de compra ${q.pedido.numero}`, q.pedido?.referencias].filter(Boolean).join(' · ');
  return {
    ...base,
    quoteId: q.id,
    servicoId: serv?.id, ...codes,
    descricao: [cat?.descricaoNota || (citado ? serv?.descricao : ''), q.titulo, ...itens].filter(Boolean).join('\n'),
    infoCompl: [refs, n.infoPadrao].filter(Boolean).join('\n'),
    // valor bruto dos itens; o desconto do orçamento vai como desconto incondicionado
    valorServico: t.subtotal, desconto: t.desconto
  };
}

export const nfseOfQuote = (quoteId: string) => active('nfse').filter(n => n.quoteId === quoteId && n.status !== 'rejeitada');

/**
 * Emite e registra o resultado. Autorizada em PRODUÇÃO também vira nota na
 * conciliação (ligada à parcela a receber); em homologação fica só no
 * histórico da NFS-e, sem mexer no financeiro.
 */
export async function emitNfse(d: EmissionDraft): Promise<NfseNote> {
  const s = getSettings();
  const errs = validateDraft(d, s);
  if (errs.length) throw new Error(errs.join('\n'));
  const r = await callFunction<EmitResult>({ action: 'emitir', dados: draftToDados(d, s), cLocEmi: nfseSettings(s).cLocEmi });
  // rejeitada não vira registro: o erro aparece só na janela de emissão
  if (r.status === 'rejeitada' || r.status === 'nao_encontrada') return transientNote(r, d);
  return recordResult(r, d);
}

function noteFields(r: EmitResult, d: EmissionDraft, prev?: NfseNote): Partial<NfseNote> {
  const net = draftNet(d);
  return {
      ...(prev || {}),
      ambiente: r.ambiente, status: r.status === 'nao_encontrada' ? 'rejeitada' : r.status,
      serie: r.serie ?? prev?.serie ?? '', nDPS: r.nDPS ?? prev?.nDPS ?? 0, idDps: r.idDps || prev?.idDps || '',
      chave: r.chave || prev?.chave, numero: r.numero || prev?.numero, codigoVerificacao: r.codigoVerificacao || prev?.codigoVerificacao,
      dataEmissao: r.dataEmissao || prev?.dataEmissao || todayIso(), dCompet: d.dCompet,
      clientId: d.clientId, saleId: d.saleId, quoteId: d.quoteId, entryId: d.entryId,
      tomadorDoc: onlyDigits(d.tomador.doc), tomadorNome: d.tomador.nome, cTribNac: onlyDigits(d.cTribNac), descricao: d.descricao,
      valorServico: round2(d.valorServico), desconto: round2(d.desconto || 0), issRetido: d.issRetido, pAliq: d.issRetido ? d.pAliq : undefined,
      valorLiquido: net.liquido, erros: r.erros?.length ? r.erros : undefined, alertas: r.alertas?.length ? r.alertas : undefined,
      nfseXmlGz: r.nfseXmlGz || prev?.nfseXmlGz
  } as Partial<NfseNote>;
}

/** Resultado sem gravar (rejeição): só para mostrar na tela. */
function transientNote(r: EmitResult, d: EmissionDraft, prev?: NfseNote): NfseNote {
  const now = new Date().toISOString();
  return { id: '', companyId: '', createdAt: now, updatedAt: now, ...noteFields(r, d, prev), status: 'rejeitada' } as NfseNote;
}

function recordResult(r: EmitResult, d: EmissionDraft, prev?: NfseNote): NfseNote {
  let note!: NfseNote;
  batch(() => {
    note = upsertRecord('nfse', noteFields(r, d, prev));
    if (note.status === 'autorizada' && note.ambiente === 1 && !note.invoiceId) {
      const inv = saveInvoice({
        numero: note.numero || '', numeroDps: String(note.nDPS), dataEmissao: note.dataEmissao, tomadorDoc: note.tomadorDoc, tomadorNome: note.tomadorNome,
        descricao: note.descricao, valorServico: round2(note.valorServico - note.desconto), valorLiquido: note.valorLiquido, cancelada: false,
        clientId: note.clientId, saleId: note.saleId
      } as Parameters<typeof saveInvoice>[0]);
      const linked = upsertRecord('invoices', { ...inv, chaveAcesso: note.chave, nfseId: note.id } as Invoice);
      note = upsertRecord('nfse', { ...note, invoiceId: linked.id, entryId: note.entryId || linked.entryId });
    }
    // nota de orçamento: status Aguardando pagamento e contas a receber pelo prazo do orçamento
    if (note.status === 'autorizada' && note.quoteId) { applyQuoteNfse(note); note = active('nfse').find(x => x.id === note.id) || note; }
  });
  return note;
}

const draftOf = (n: NfseNote): EmissionDraft => ({
  clientId: n.clientId, saleId: n.saleId, quoteId: n.quoteId, entryId: n.entryId, dCompet: n.dCompet, tomador: { doc: n.tomadorDoc, nome: n.tomadorNome },
  cLocPrestacao: '', cTribNac: n.cTribNac, descricao: n.descricao, valorServico: n.valorServico, desconto: n.desconto, issRetido: n.issRetido, pAliq: n.pAliq || 0
});

/** Confere na Sefin uma emissão pendente (sem resposta) ou atualiza uma autorizada. */
export async function refreshNfse(n: NfseNote): Promise<NfseNote> {
  const r = await callFunction<EmitResult>({ action: 'consultar', ambiente: n.ambiente, chave: n.chave, idDps: n.chave ? undefined : n.idDps });
  if (r.status === 'nao_encontrada' || r.status === 'rejeitada') {
    // a Sefin não registrou a DPS: o registro "sem resposta" sai da lista
    removeRecord('nfse', n.id);
    return transientNote({ ...r, erros: [{ codigo: '404', descricao: 'A Sefin não registrou esta DPS (nenhuma nota foi gerada). Emita de novo.' }] }, draftOf(n), n);
  }
  if (n.status === 'cancelada') return n;
  return recordResult({ ...r, serie: n.serie, nDPS: n.nDPS, idDps: n.idDps }, draftOf(n), n);
}

export const CANCEL_MOTIVOS: Array<[1 | 2 | 9, string]> = [[1, 'Erro na emissão'], [2, 'Serviço não prestado'], [9, 'Outros']];

export async function cancelNfse(n: NfseNote, cMotivo: 1 | 2 | 9, xMotivo: string): Promise<NfseNote> {
  if (!n.chave) throw new Error('Nota sem chave de acesso.');
  const r = await callFunction<{ status: string; eventoXmlGz?: string; erros?: SefinMsg[] }>({ action: 'cancelar', ambiente: n.ambiente, chave: n.chave, cMotivo, xMotivo });
  if (r.status !== 'cancelada') throw new Error((r.erros || []).map(e => [e.codigo, e.descricao].filter(Boolean).join(' - ')).join('\n') || 'A Sefin não aceitou o cancelamento.');
  let out!: NfseNote;
  batch(() => {
    out = upsertRecord('nfse', { ...n, status: 'cancelada', canceladaEm: new Date().toISOString(), motivoCancelamento: xMotivo, eventoXmlGz: r.eventoXmlGz });
    const inv = n.invoiceId ? getCollection('invoices').find(i => i.id === n.invoiceId) : undefined;
    if (inv && !inv.cancelada) {
      upsertRecord('invoices', { ...inv, cancelada: true });
      const e = inv.entryId ? getCollection('entries').find(x => x.id === inv.entryId) : undefined;
      // parcela criada pela nota e ainda aberta: cancela junto
      if (e && !e.pagoEm && e.descricao.startsWith(invoiceLabel(inv))) upsertRecord('entries', { ...e, cancelado: true });
    }
  });
  return out;
}

/** Remove tentativas rejeitadas gravadas por versões anteriores. */
export function purgeRejectedNfse(): number {
  const rej = active('nfse').filter(n => n.status === 'rejeitada');
  if (rej.length) batch(() => rej.forEach(n => removeRecord('nfse', n.id)));
  return rej.length;
}

export const nfseNotes = () => active('nfse').filter(n => n.status !== 'rejeitada').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
export const nfseOfEntry = (entryId: string) => active('nfse').filter(n => n.entryId === entryId && n.status !== 'rejeitada');

export async function downloadNfseXml(n: NfseNote): Promise<void> {
  if (!n.nfseXmlGz) throw new Error('Esta nota não tem o XML.');
  const xml = await gunzipB64(n.nfseXmlGz);
  await downloadBlob(new Blob([xml], { type: 'application/xml' }), `NFSe-${n.numero || n.nDPS}-${n.chave || n.idDps}.xml`);
}

export const clientById = (id?: string) => (id ? host.findClient(id) : undefined);
