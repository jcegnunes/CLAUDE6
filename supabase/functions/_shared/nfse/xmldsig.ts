/**
 * Assinatura XMLDSig "enveloped" da DPS e do pedido de evento da NFS-e
 * Nacional, só com WebCrypto (funciona no Deno, no Node e no navegador).
 *
 * O XML de entrada precisa estar na forma canônica (é como dps.ts gera):
 * sem espaços entre tags, sem comentários, sem tags vazias abreviadas.
 * O elemento assinado (infDPS / infPedReg) herda o namespace padrão da raiz,
 * que a C14N inclusiva leva para dentro dele na hora do resumo (digest).
 */

export type SigAlg = 'sha1' | 'sha256';

const DSIG = 'http://www.w3.org/2000/09/xmldsig#';
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const ALG: Record<SigAlg, { sig: string; digest: string; hash: 'SHA-1' | 'SHA-256' }> = {
  sha1: { sig: `${DSIG}rsa-sha1`, digest: `${DSIG}sha1`, hash: 'SHA-1' },
  sha256: { sig: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', digest: 'http://www.w3.org/2001/04/xmlenc#sha256', hash: 'SHA-256' }
};

export interface XmlSigner {
  /** chave privada RSA em PKCS#8 (DER) */
  pkcs8: Uint8Array;
  /** certificado do titular (DER em base64, sem quebras) */
  certB64: string;
  alg: SigAlg;
}

const enc = new TextEncoder();

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Trecho canônico do elemento com o Id, com o namespace da raiz declarado nele. */
export function canonicalSubset(xml: string, id: string): { start: number; end: number; c14n: string } {
  const open = new RegExp(`<([A-Za-z][\\w]*)\\s+Id="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).exec(xml);
  if (!open) throw new Error(`Elemento com Id ${id} não encontrado.`);
  const name = open[1];
  const close = `</${name}>`;
  const end = xml.indexOf(close, open.index) + close.length;
  if (end < close.length) throw new Error(`Elemento ${name} sem fechamento.`);
  const ns = /^<[A-Za-z][\w]*\s+xmlns="([^"]+)"/.exec(xml);
  let frag = xml.slice(open.index, end);
  if (ns && !/^<[A-Za-z][\w]*\s+xmlns=/.test(frag)) frag = frag.replace(/^<([A-Za-z][\w]*)\s/, `<$1 xmlns="${ns[1]}" `);
  return { start: open.index, end, c14n: frag };
}

function signedInfo(id: string, digestB64: string, alg: SigAlg, withNs: boolean): string {
  const a = ALG[alg];
  return `<SignedInfo${withNs ? ` xmlns="${DSIG}"` : ''}><CanonicalizationMethod Algorithm="${C14N}"></CanonicalizationMethod>`
    + `<SignatureMethod Algorithm="${a.sig}"></SignatureMethod><Reference URI="#${id}"><Transforms>`
    + `<Transform Algorithm="${DSIG}enveloped-signature"></Transform><Transform Algorithm="${C14N}"></Transform></Transforms>`
    + `<DigestMethod Algorithm="${a.digest}"></DigestMethod><DigestValue>${digestB64}</DigestValue></Reference></SignedInfo>`;
}

/** Assina o elemento com o Id e põe <Signature> como último filho da raiz. */
export async function signXml(xml: string, id: string, s: XmlSigner): Promise<string> {
  const subtle = globalThis.crypto.subtle;
  const a = ALG[s.alg];
  const { c14n } = canonicalSubset(xml, id);
  const digest = toBase64(new Uint8Array(await subtle.digest(a.hash, enc.encode(c14n))));
  const key = await subtle.importKey('pkcs8', s.pkcs8, { name: 'RSASSA-PKCS1-v1_5', hash: a.hash }, false, ['sign']);
  const sig = toBase64(new Uint8Array(await subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(signedInfo(id, digest, s.alg, true)))));
  const signature = `<Signature xmlns="${DSIG}">${signedInfo(id, digest, s.alg, false)}<SignatureValue>${sig}</SignatureValue>`
    + `<KeyInfo><X509Data><X509Certificate>${s.certB64.replace(/\s+/g, '')}</X509Certificate></X509Data></KeyInfo></Signature>`;
  const rootClose = xml.lastIndexOf('</');
  return xml.slice(0, rootClose) + signature + xml.slice(rootClose);
}

// --------------------------------------------------------------- gzip

async function pipe(bytes: Uint8Array, stream: { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>));
  return new Uint8Array(await out.arrayBuffer());
}

/** gzip + base64 do texto (formato dos campos *XmlGZipB64 da API). */
export async function gzipB64(text: string): Promise<string> {
  return toBase64(await pipe(enc.encode(text), new CompressionStream('gzip')));
}

export async function gunzipB64(b64: string): Promise<string> {
  return new TextDecoder().decode(await pipe(fromBase64(b64), new DecompressionStream('gzip')));
}
