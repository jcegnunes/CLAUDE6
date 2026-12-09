/**
 * Núcleo da NFS-e Nacional (emissão, consulta, cancelamento e teste), comum
 * à Edge Function do Supabase e ao servidor Node.js (pasta nfse-server).
 * Quem usa informa o ambiente (variáveis), o node-forge e o transporte HTTPS
 * com o certificado A1 — a Sefin pede o certificado por renegociação do TLS,
 * o que exige Node.js (OpenSSL); o Deno do Supabase não suporta.
 *
 * Variáveis: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY e as
 * opcionais NFSE_LAYOUT_HOM/PROD ('20260209' | '20261124') e NFSE_URL_HOM/PROD.
 */
import {
  DEFAULT_LAYOUT, NFSE_URLS, buildCancelXml, buildDpsXml, dpsId, onlyDigits, readNfse, validateDps,
  type DpsDados, type NfseAmbiente, type NfseLayout
} from './dps.ts';
import { gunzipB64, gzipB64, signXml, type SigAlg } from './xmldsig.ts';
import { openPfx, type A1Material } from './pfx.ts';

export interface TransportRequest { url: string; method: 'GET' | 'POST'; headers: Record<string, string>; body?: string; certPem: string; keyPem: string }

export interface NfseDeps {
  env: (name: string) => string | undefined;
  // deno-lint-ignore no-explicit-any
  forge: any;
  /** HTTPS com certificado de cliente; devolve status e corpo */
  transport: (r: TransportRequest) => Promise<{ status: number; text: string }>;
}

let deps!: NfseDeps;
export function configureNfse(d: NfseDeps): void { deps = d; }

const VER_APLIC = 'JVM-Gestao-11.0';
// A Sefin exige a declaração (E1229); ela fica fora da assinatura
const XML_DECL = '<?xml version="1.0" encoding="UTF-8"?>';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
// Erros voltam com status 200 e { error } para a mensagem chegar ao app
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (message: string, extra: Record<string, unknown> = {}) => reply({ error: message, ...extra });

const env = (k: string) => deps.env(k) || '';
const SUPABASE_URL = () => env('SUPABASE_URL').replace(/\/+$/, '');
const ANON = () => env('SUPABASE_ANON_KEY');
const SERVICE = () => env('SUPABASE_SERVICE_ROLE_KEY');

// ------------------------------------------------------------------ banco

async function rpc(name: string, args: Record<string, unknown>, auth: string, service = false) {
  const res = await fetch(`${SUPABASE_URL()}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: service ? SERVICE() : ANON(),
      Authorization: service ? `Bearer ${SERVICE()}` : auth
    },
    body: JSON.stringify(args)
  });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = data?.message || data?.hint || text.slice(0, 300) || res.statusText;
    if (/jvm_gestao_nfse|does not exist|schema cache/i.test(msg) && res.status === 404) {
      throw new Error('O banco ainda não tem a NFS-e: execute de novo supabase/modules/gestao.sql no Supabase.');
    }
    throw new Error(msg);
  }
  return data;
}

interface Config { companyId: string; ambiente: NfseAmbiente; serie: string; holderDoc?: string; sigAlg: SigAlg }

async function material(companyId: string): Promise<A1Material & { sigAlg: SigAlg }> {
  const m = await rpc('jvm_gestao_nfse_material', { p_company: companyId }, '', true);
  if (!m?.pfx) throw new Error('Cadastre o certificado A1 da empresa em Parâmetros da Gestão → NFS-e.');
  const bin = atob(String(m.pfx));
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return { ...openPfx(deps.forge, bytes, String(m.password || '')), sigAlg: m.sigAlg === 'sha256' ? 'sha256' : 'sha1' };
}

// ------------------------------------------------------------- Sefin (mTLS)

const baseUrl = (amb: NfseAmbiente) =>
  (deps.env(amb === 1 ? 'NFSE_URL_PROD' : 'NFSE_URL_HOM') || NFSE_URLS[amb]).replace(/\/+$/, '');

const layoutOf = (amb: NfseAmbiente): NfseLayout => {
  const v = deps.env(amb === 1 ? 'NFSE_LAYOUT_PROD' : 'NFSE_LAYOUT_HOM');
  return v === '20260209' || v === '20261124' ? v : DEFAULT_LAYOUT[amb];
};

interface SefinReply { status: number; data: any; text: string }

async function sefin(m: A1Material, amb: NfseAmbiente, method: 'GET' | 'POST', path: string, body?: unknown): Promise<SefinReply> {
  const url = `${baseUrl(amb)}${path}`;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let r: { status: number; text: string };
  try {
    r = await deps.transport({ url, method, headers, body: body === undefined ? undefined : JSON.stringify(body), certPem: m.certPem, keyPem: m.keyPem });
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (/certificate|handshake|tls|alert|ssl/i.test(msg)) throw new Error(`A Sefin recusou a conexão com o certificado A1: ${msg}`);
    throw new Error(`Sem conexão com a Sefin (${baseUrl(amb)}): ${msg}`);
  }
  let data: any = null;
  try { data = r.text ? JSON.parse(r.text) : null; } catch { data = null; }
  return { status: r.status, data, text: r.text };
}

/** Erros da Sefin em texto ("E0014 - DPS já existe (complemento)"). */
function sefinErrors(r: SefinReply): Array<{ codigo: string; descricao: string }> {
  const list = r.data?.erros || r.data?.Erros || r.data?.erro || (r.data?.codigo || r.data?.Codigo ? [r.data] : []);
  const out = (Array.isArray(list) ? list : [list]).map((e: any) => ({
    codigo: String(e?.codigo ?? e?.Codigo ?? ''),
    descricao: [e?.descricao ?? e?.Descricao ?? e?.mensagem ?? '', e?.complemento ?? e?.Complemento ?? ''].filter(Boolean).join(' — ')
  })).filter(e => e.codigo || e.descricao);
  if (!out.length) out.push({ codigo: String(r.status), descricao: r.data?.message || r.data?.title || r.text.slice(0, 400) || 'Resposta inesperada da Sefin.' });
  return out;
}

const alertsOf = (r: SefinReply) => (Array.isArray(r.data?.alertas) ? r.data.alertas : []).map((a: any) => ({
  codigo: String(a?.codigo ?? a?.Codigo ?? ''), descricao: String(a?.descricao ?? a?.Descricao ?? '')
}));

async function noteResult(m: A1Material, amb: NfseAmbiente, chave: string, extra: Record<string, unknown> = {}) {
  const r = await sefin(m, amb, 'GET', `/nfse/${encodeURIComponent(chave)}`);
  if (r.status !== 200 || !r.data?.nfseXmlGZipB64) {
    return { status: 'pendente', ambiente: amb, chave, erros: sefinErrors(r), ...extra };
  }
  const xml = await gunzipB64(r.data.nfseXmlGZipB64);
  return { status: 'autorizada', ambiente: amb, ...readNfse(xml), chave, nfseXmlGz: r.data.nfseXmlGZipB64, ...extra };
}

// ---------------------------------------------------------------- ações

async function emitir(auth: string, body: any) {
  const dados = body?.dados as DpsDados;
  const cLocEmi = onlyDigits(body?.cLocEmi);
  const erros = validateDps({ ...dados, cLocEmi });
  if (erros.length) return fail(erros.join('\n'));
  const cfg = await rpc('jvm_gestao_nfse_reservar', {}, auth) as Config & { nDPS: number };
  const amb = (Number(cfg.ambiente) === 1 ? 1 : 2) as NfseAmbiente;
  const m = await material(cfg.companyId);
  const doc = m.holderDoc || onlyDigits(cfg.holderDoc);
  if (doc && onlyDigits(dados.prest.doc) !== doc) {
    await rpc('jvm_gestao_nfse_liberar', { p_ambiente: amb, p_ndps: cfg.nDPS }, auth).catch(() => {});
    return fail(`O CNPJ do emitente (${onlyDigits(dados.prest.doc)}) não é o do certificado (${doc}).`);
  }
  // Produção restrita: desde 07/12/2026 (Release 3 da NT 009) só aceita versao="1.02"; produção: 1.01.
  // Se a Sefin recusar a versão (E1235), tenta as outras com o mesmo número.
  const first = deps.env(amb === 1 ? 'NFSE_VERSAO_PROD' : 'NFSE_VERSAO_HOM') || (amb === 1 ? '1.01' : '1.02');
  const versoes = [first, ...['1.02', '1.01', '1.00'].filter(v => v !== first)];
  let id = '';
  let r!: SefinReply;
  const base = { ambiente: amb, serie: cfg.serie, nDPS: cfg.nDPS, idDps: '' };
  for (let k = 0; k < versoes.length; k++) {
    const built = buildDpsXml({
      ...dados, layout: layoutOf(amb), tpAmb: amb, cLocEmi, serie: cfg.serie, nDPS: cfg.nDPS, dhEmi: new Date(), verAplic: VER_APLIC, versao: versoes[k],
      camposSnNt009: deps.env(amb === 1 ? 'NFSE_SN_NT009_PROD' : 'NFSE_SN_NT009_HOM') === '1'
    });
    id = built.id;
    base.idDps = id;
    const signed = await signXml(built.xml, id, { pkcs8: m.pkcs8, certB64: m.certB64, alg: m.sigAlg });
    try {
      r = await sefin(m, amb, 'POST', '/nfse', { dpsXmlGZipB64: await gzipB64(XML_DECL + signed) });
    } catch (e) {
      // sem resposta: o número fica reservado e a situação é conferida depois pelo idDps
      return reply({ status: 'pendente', ...base, erros: [{ codigo: 'REDE', descricao: `Sem resposta da Sefin: ${(e as Error).message}` }] });
    }
    const versaoRecusada = r.status >= 400 && r.status < 500 && r.status !== 409 && /'versao'|TVerNFSe/i.test(r.text);
    if (!versaoRecusada || k === versoes.length - 1) break;
  }
  if ((r.status === 200 || r.status === 201) && r.data?.nfseXmlGZipB64) {
    const nfse = await gunzipB64(r.data.nfseXmlGZipB64);
    return reply({ status: 'autorizada', ...base, ...readNfse(nfse), chave: r.data.chaveAcesso || readNfse(nfse).chave, nfseXmlGz: r.data.nfseXmlGZipB64, alertas: alertsOf(r) });
  }
  if (r.status === 409) {
    // DPS já registrada (tentativa anterior sem resposta): recupera a nota
    const d = await sefin(m, amb, 'GET', `/dps/${id}`);
    const chave = d.data?.chaveAcesso;
    if (chave) return reply(await noteResult(m, amb, chave, base));
  }
  if (r.status >= 400 && r.status < 500) {
    await rpc('jvm_gestao_nfse_liberar', { p_ambiente: amb, p_ndps: cfg.nDPS }, auth).catch(() => {});
    return reply({ status: 'rejeitada', ...base, erros: sefinErrors(r) });
  }
  return reply({ status: 'pendente', ...base, erros: sefinErrors(r) });
}

async function consultar(auth: string, body: any) {
  const cfg = await rpc('jvm_gestao_nfse_config', {}, auth) as Config;
  const amb = (Number(body?.ambiente) === 1 ? 1 : 2) as NfseAmbiente;
  const m = await material(cfg.companyId);
  let chave = String(body?.chave || '').trim();
  if (!chave && body?.idDps) {
    const d = await sefin(m, amb, 'GET', `/dps/${encodeURIComponent(String(body.idDps))}`);
    if (d.status === 404) return reply({ status: 'nao_encontrada', ambiente: amb, idDps: body.idDps });
    chave = d.data?.chaveAcesso || '';
    if (!chave) return reply({ status: 'pendente', ambiente: amb, idDps: body.idDps, erros: sefinErrors(d) });
  }
  if (!chave) return fail('Informe a chave de acesso.');
  return reply(await noteResult(m, amb, chave, body?.idDps ? { idDps: body.idDps } : {}));
}

async function cancelar(auth: string, body: any) {
  const cfg = await rpc('jvm_gestao_nfse_config', {}, auth) as Config;
  const amb = (Number(body?.ambiente) === 1 ? 1 : 2) as NfseAmbiente;
  const chave = String(body?.chave || '').trim();
  const cMotivo = [1, 2, 9].includes(Number(body?.cMotivo)) ? Number(body.cMotivo) as 1 | 2 | 9 : 0;
  const xMotivo = String(body?.xMotivo || '').trim();
  if (!/^[0-9A-Za-z]{44,60}$/.test(chave)) return fail('Chave de acesso inválida.');
  if (!cMotivo) return fail('Escolha o motivo do cancelamento.');
  if (xMotivo.length < 15) return fail('Descreva o motivo com pelo menos 15 caracteres.');
  const m = await material(cfg.companyId);
  const { xml, id } = buildCancelXml({ tpAmb: amb, verAplic: VER_APLIC, dhEvento: new Date(), autorDoc: m.holderDoc || cfg.holderDoc || '', chNFSe: chave, cMotivo, xMotivo, versao: deps.env(amb === 1 ? 'NFSE_VERSAO_PROD' : 'NFSE_VERSAO_HOM') || (amb === 1 ? '1.01' : '1.02') });
  const signed = await signXml(xml, id, { pkcs8: m.pkcs8, certB64: m.certB64, alg: m.sigAlg });
  const r = await sefin(m, amb, 'POST', `/nfse/${chave}/eventos`, { pedidoRegistroEventoXmlGZipB64: await gzipB64(XML_DECL + signed) });
  if ((r.status === 200 || r.status === 201) && r.data?.eventoXmlGZipB64) {
    return reply({ status: 'cancelada', ambiente: amb, chave, eventoXmlGz: r.data.eventoXmlGZipB64, alertas: alertsOf(r) });
  }
  return reply({ status: 'erro', ambiente: amb, chave, erros: sefinErrors(r) });
}

/** Confere certificado + conexão com a Sefin sem emitir nada (DPS inexistente → 404). */
async function testar(auth: string, body: any) {
  const cfg = await rpc('jvm_gestao_nfse_config', {}, auth) as Config;
  const amb = (Number(body?.ambiente ?? cfg.ambiente) === 1 ? 1 : 2) as NfseAmbiente;
  const m = await material(cfg.companyId);
  const fake = dpsId('5300108', m.holderDoc || '0', '9999', '999999999999999');
  const r = await sefin(m, amb, 'GET', `/dps/${fake}`);
  const ok = r.status === 404 || r.status === 200 || r.status === 400;
  return reply({
    ok, ambiente: amb, httpStatus: r.status, holderName: m.holderName, holderDoc: m.holderDoc, validTo: m.validTo,
    mensagem: ok ? 'Certificado aceito e Sefin Nacional respondendo.' : `A Sefin respondeu ${r.status}: ${sefinErrors(r).map(e => e.descricao).join('; ')}`
  });
}

/** Trata uma requisição (POST com { action, ... } e o login do usuário no Authorization). */
export async function handleNfse(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return fail('Use POST.');
  const auth = req.headers.get('Authorization') || '';
  try {
    if (!SUPABASE_URL() || !ANON()) return fail('Servidor da NFS-e sem SUPABASE_URL/SUPABASE_ANON_KEY.');
    if (!SERVICE()) return fail('Servidor da NFS-e sem a chave SUPABASE_SERVICE_ROLE_KEY.');
    const who = await fetch(`${SUPABASE_URL()}/auth/v1/user`, { headers: { Authorization: auth, apikey: ANON() } });
    if (!who.ok) return fail('Faça login no JVM para usar a NFS-e.');
    const body = await req.json().catch(() => ({}));
    switch (body?.action) {
      case 'emitir': return await emitir(auth, body);
      case 'consultar': return await consultar(auth, body);
      case 'cancelar': return await cancelar(auth, body);
      case 'testar': return await testar(auth, body);
      default: return fail('Ação inválida.');
    }
  } catch (e) {
    return fail((e as Error).message || 'Falha na NFS-e.');
  }
}
