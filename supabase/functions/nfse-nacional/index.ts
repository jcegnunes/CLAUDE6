// Supabase Edge Function "nfse-nacional": emissão, consulta e cancelamento de
// NFS-e no Padrão Nacional (Sefin Nacional / Emissor Nacional) para o módulo
// Gestão do JVM.
//
// - O certificado A1 da empresa fica criptografado no banco
//   (supabase/modules/gestao.sql) e só é lido aqui, com a chave service_role.
// - A DPS é montada e assinada aqui (XMLDSig) e enviada com TLS mútuo
//   (o próprio certificado A1 autentica a empresa na Receita).
// - O ambiente (homologação/produção), a série e a numeração vêm do banco.
//
// Segredos opcionais da função:
//   NFSE_LAYOUT_HOM / NFSE_LAYOUT_PROD  ('20260209' ou '20261124')
//   NFSE_URL_HOM / NFSE_URL_PROD        (endereços da Sefin, se mudarem)
//
// Implantação (no terminal, na pasta do projeto):
//   npx supabase functions deploy nfse-nacional
// (a pasta _shared/nfse vai junto, por import relativo)

import forge from 'npm:node-forge@1.3.1';
import {
  DEFAULT_LAYOUT, NFSE_URLS, buildCancelXml, buildDpsXml, dpsId, onlyDigits, readNfse, validateDps,
  type DpsDados, type NfseAmbiente, type NfseLayout
} from '../_shared/nfse/dps.ts';
import { gunzipB64, gzipB64, signXml, type SigAlg } from '../_shared/nfse/xmldsig.ts';
import { openPfx, type A1Material } from '../_shared/nfse/pfx.ts';

const VER_APLIC = 'JVM-Gestao-11.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
// Erros voltam com status 200 e { error } para a mensagem chegar ao app
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (message: string, extra: Record<string, unknown> = {}) => reply({ error: message, ...extra });

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') || '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

// ------------------------------------------------------------------ banco

async function rpc(name: string, args: Record<string, unknown>, auth: string, service = false) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: service ? SERVICE : ANON,
      Authorization: service ? `Bearer ${SERVICE}` : auth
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
  return { ...openPfx(forge, bytes, String(m.password || '')), sigAlg: m.sigAlg === 'sha256' ? 'sha256' : 'sha1' };
}

// ------------------------------------------------------------- Sefin (mTLS)

const baseUrl = (amb: NfseAmbiente) =>
  (Deno.env.get(amb === 1 ? 'NFSE_URL_PROD' : 'NFSE_URL_HOM') || NFSE_URLS[amb]).replace(/\/+$/, '');

const layoutOf = (amb: NfseAmbiente): NfseLayout => {
  const v = Deno.env.get(amb === 1 ? 'NFSE_LAYOUT_PROD' : 'NFSE_LAYOUT_HOM');
  return v === '20260209' || v === '20261124' ? v : DEFAULT_LAYOUT[amb];
};

interface SefinReply { status: number; data: any; text: string }

async function sefin(m: A1Material, amb: NfseAmbiente, method: 'GET' | 'POST', path: string, body?: unknown): Promise<SefinReply> {
  const url = `${baseUrl(amb)}${path}`;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  // deno-lint-ignore no-explicit-any
  const D = Deno as any;
  if (typeof D.createHttpClient !== 'function') {
    throw new Error('Este servidor não permite conexão com certificado (TLS mútuo). Veja MUDANCAS_V11.md, "NFS-e".');
  }
  const client = D.createHttpClient({ cert: m.certPem, key: m.keyPem, certChain: m.certPem, privateKey: m.keyPem });
  try {
    const res = await fetch(url, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
      // deno-lint-ignore no-explicit-any
      client
    } as any);
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    return { status: res.status, data, text };
  } finally {
    try { client.close(); } catch { /* já fechado */ }
  }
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
  const { xml, id } = buildDpsXml({
    ...dados, layout: layoutOf(amb), tpAmb: amb, cLocEmi, serie: cfg.serie, nDPS: cfg.nDPS, dhEmi: new Date(), verAplic: VER_APLIC
  });
  const signed = await signXml(xml, id, { pkcs8: m.pkcs8, certB64: m.certB64, alg: m.sigAlg });
  const base = { ambiente: amb, serie: cfg.serie, nDPS: cfg.nDPS, idDps: id };
  let r: SefinReply;
  try {
    r = await sefin(m, amb, 'POST', '/nfse', { dpsXmlGZipB64: await gzipB64(signed) });
  } catch (e) {
    // sem resposta: o número fica reservado e a situação é conferida depois pelo idDps
    return reply({ status: 'pendente', ...base, erros: [{ codigo: 'REDE', descricao: `Sem resposta da Sefin: ${(e as Error).message}` }] });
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
  if (!/^\d{50}$/.test(chave)) return fail('Chave de acesso inválida.');
  if (!cMotivo) return fail('Escolha o motivo do cancelamento.');
  if (xMotivo.length < 15) return fail('Descreva o motivo com pelo menos 15 caracteres.');
  const m = await material(cfg.companyId);
  const { xml, id } = buildCancelXml({ tpAmb: amb, verAplic: VER_APLIC, dhEvento: new Date(), autorDoc: m.holderDoc || cfg.holderDoc || '', chNFSe: chave, cMotivo, xMotivo });
  const signed = await signXml(xml, id, { pkcs8: m.pkcs8, certB64: m.certB64, alg: m.sigAlg });
  const r = await sefin(m, amb, 'POST', `/nfse/${chave}/eventos`, { pedidoRegistroEventoXmlGZipB64: await gzipB64(signed) });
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

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return fail('Use POST.');
  const auth = req.headers.get('Authorization') || '';
  try {
    const who = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: auth, apikey: ANON } });
    if (!who.ok) return fail('Faça login no JVM para usar a NFS-e.');
    if (!SERVICE) return fail('A função nfse-nacional está sem a chave service_role.');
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
});
