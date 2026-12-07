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
import { active, getCollection, getSettings, host, upsertRecord } from '../repository';
import { round2, todayIso } from '../rules';
import { invoiceLabel, saveInvoice } from '../conciliacao/repo';
import type { GClient, GestaoSettings, Invoice, NfseNote, NfseSettings } from '../types';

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

async function callFunction<T>(body: Record<string, unknown>): Promise<T> {
  if (!online()) throw new Error('A NFS-e exige internet.');
  const { data, error } = await SupabaseService.getClient().functions.invoke(NFSE_FUNCTION, { body });
  if (error) {
    const msg = String(error.message || '');
    if (/not found|404|Failed to send|FunctionsFetchError|FunctionsRelayError/i.test(msg)) {
      throw new Error('O servidor ainda não tem a função "nfse-nacional" (veja MUDANCAS_V11.md, "NFS-e").');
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
}

export function draftToDados(d: EmissionDraft, s: GestaoSettings = getSettings()): DpsDados {
  const n = nfseSettings(s);
  return {
    dCompet: d.dCompet,
    prest: { doc: onlyDigits(s.empresa.documento), im: n.im, fone: s.empresa.telefone, email: s.empresa.email, opSimpNac: n.opSimpNac, regApTribSN: n.regApTribSN, regEspTrib: n.regEspTrib },
    toma: { doc: d.tomador.doc, nome: d.tomador.nome, email: d.tomador.email, fone: d.tomador.fone },
    serv: { cLocPrestacao: d.cLocPrestacao, cTribNac: d.cTribNac, cNBS: d.cNBS, xDescServ: d.descricao, xInfComp: d.infoCompl },
    valores: {
      vServ: round2(d.valorServico), vDescIncond: d.desconto > 0 ? round2(d.desconto) : undefined,
      tribISSQN: 1, tpRetISSQN: d.issRetido ? 2 : 1, pAliq: d.issRetido ? d.pAliq : undefined,
      pTotTribSN: n.opSimpNac === 1 ? undefined : n.pTotTribSN
    }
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
export function draftFor(opts: { client?: GClient; saleId?: string; entryId?: string; valor?: number; descricao?: string }, s: GestaoSettings = getSettings()): EmissionDraft {
  const n = nfseSettings(s);
  const serv = n.servicos[0];
  const c = opts.client;
  return {
    clientId: c?.id, saleId: opts.saleId, entryId: opts.entryId, dCompet: todayIso(),
    tomador: { doc: onlyDigits(c?.documento), nome: c?.razaoSocial || c?.nomeFantasia || '', email: c?.email, fone: c?.telefone },
    cLocPrestacao: n.cLocEmi, servicoId: serv?.id, cTribNac: serv?.cTribNac || '', cNBS: serv?.cNBS,
    descricao: [serv?.descricao, opts.descricao].filter(Boolean).join('\n'), infoCompl: n.infoPadrao || '',
    valorServico: round2(opts.valor || 0), desconto: 0, issRetido: false, pAliq: n.issAliq
  };
}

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
  return recordResult(r, d);
}

function recordResult(r: EmitResult, d: EmissionDraft, prev?: NfseNote): NfseNote {
  const net = draftNet(d);
  let note!: NfseNote;
  batch(() => {
    note = upsertRecord('nfse', {
      ...(prev || {}),
      ambiente: r.ambiente, status: r.status === 'nao_encontrada' ? 'rejeitada' : r.status,
      serie: r.serie ?? prev?.serie ?? '', nDPS: r.nDPS ?? prev?.nDPS ?? 0, idDps: r.idDps || prev?.idDps || '',
      chave: r.chave || prev?.chave, numero: r.numero || prev?.numero, codigoVerificacao: r.codigoVerificacao || prev?.codigoVerificacao,
      dataEmissao: r.dataEmissao || prev?.dataEmissao || todayIso(), dCompet: d.dCompet,
      clientId: d.clientId, saleId: d.saleId, entryId: d.entryId,
      tomadorDoc: onlyDigits(d.tomador.doc), tomadorNome: d.tomador.nome, cTribNac: onlyDigits(d.cTribNac), descricao: d.descricao,
      valorServico: round2(d.valorServico), desconto: round2(d.desconto || 0), issRetido: d.issRetido, pAliq: d.issRetido ? d.pAliq : undefined,
      valorLiquido: net.liquido, erros: r.erros?.length ? r.erros : undefined, alertas: r.alertas?.length ? r.alertas : undefined,
      nfseXmlGz: r.nfseXmlGz || prev?.nfseXmlGz
    } as Partial<NfseNote>);
    if (note.status === 'autorizada' && note.ambiente === 1 && !note.invoiceId) {
      const inv = saveInvoice({
        numero: note.numero || '', numeroDps: String(note.nDPS), dataEmissao: note.dataEmissao, tomadorDoc: note.tomadorDoc, tomadorNome: note.tomadorNome,
        descricao: note.descricao, valorServico: round2(note.valorServico - note.desconto), valorLiquido: note.valorLiquido, cancelada: false,
        clientId: note.clientId, saleId: note.saleId
      } as Parameters<typeof saveInvoice>[0]);
      const linked = upsertRecord('invoices', { ...inv, chaveAcesso: note.chave, nfseId: note.id } as Invoice);
      note = upsertRecord('nfse', { ...note, invoiceId: linked.id, entryId: note.entryId || linked.entryId });
    }
  });
  return note;
}

const draftOf = (n: NfseNote): EmissionDraft => ({
  clientId: n.clientId, saleId: n.saleId, entryId: n.entryId, dCompet: n.dCompet, tomador: { doc: n.tomadorDoc, nome: n.tomadorNome },
  cLocPrestacao: '', cTribNac: n.cTribNac, descricao: n.descricao, valorServico: n.valorServico, desconto: n.desconto, issRetido: n.issRetido, pAliq: n.pAliq || 0
});

/** Confere na Sefin uma emissão pendente (sem resposta) ou atualiza uma autorizada. */
export async function refreshNfse(n: NfseNote): Promise<NfseNote> {
  const r = await callFunction<EmitResult>({ action: 'consultar', ambiente: n.ambiente, chave: n.chave, idDps: n.chave ? undefined : n.idDps });
  if (r.status === 'nao_encontrada') {
    return upsertRecord('nfse', { ...n, status: 'rejeitada', erros: [{ codigo: '404', descricao: 'A Sefin não registrou esta DPS (nenhuma nota foi gerada). Emita de novo.' }] });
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

export const nfseNotes = () => active('nfse').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
export const nfseOfEntry = (entryId: string) => active('nfse').filter(n => n.entryId === entryId && n.status !== 'rejeitada');

export async function downloadNfseXml(n: NfseNote): Promise<void> {
  if (!n.nfseXmlGz) throw new Error('Esta nota não tem o XML.');
  const xml = await gunzipB64(n.nfseXmlGz);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
  a.download = `NFSe-${n.numero || n.nDPS}-${n.chave || n.idDps}.xml`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const clientById = (id?: string) => (id ? host.findClient(id) : undefined);
