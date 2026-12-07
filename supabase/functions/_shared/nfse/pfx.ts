/**
 * Abre o certificado A1 (.pfx) com o node-forge (recebido por parâmetro, para
 * o mesmo código rodar no Deno com "npm:node-forge" e nos testes com Node).
 */
// deno-lint-ignore no-explicit-any
type Forge = any;

export interface A1Material {
  /** chave privada PKCS#8 (DER) para a assinatura com WebCrypto */
  pkcs8: Uint8Array;
  /** certificado do titular, DER em base64 */
  certB64: string;
  /** PEMs para o TLS mútuo (certificado + cadeia, e chave) */
  certPem: string;
  keyPem: string;
  holderName: string;
  /** CNPJ/CPF do titular (OID ICP-Brasil), só dígitos */
  holderDoc: string;
  validTo: string;
}

function bytesOf(der: string): Uint8Array {
  const out = new Uint8Array(der.length);
  for (let i = 0; i < der.length; i++) out[i] = der.charCodeAt(i) & 0xff;
  return out;
}

/** CNPJ (OID 2.16.76.1.3.3) ou CPF (2.16.76.1.3.1, posições 9-19) do subjectAltName ICP-Brasil, ou o CN "NOME:DOC". */
function docOf(forge: Forge, cert: Forge): string {
  const A = forge.asn1;
  let cpf = '';
  for (const ext of cert.extensions || []) {
    if (ext.id !== '2.5.29.17' || typeof ext.value !== 'string') continue;
    try {
      for (const gn of A.fromDer(ext.value).value) {
        if (gn.tagClass !== A.Class.CONTEXT_SPECIFIC || gn.type !== 0 || !Array.isArray(gn.value)) continue;
        const oid = A.derToOid(gn.value[0].value);
        const wrapped = gn.value[1]?.value;
        const raw = String((wrapped && wrapped[0] && wrapped[0].value) || '');
        if (oid === '2.16.76.1.3.3') return raw.replace(/\D/g, '').slice(0, 14);
        if (oid === '2.16.76.1.3.1') cpf = raw.slice(8, 19).replace(/\D/g, '');
      }
    } catch { /* outro formato */ }
  }
  if (cpf) return cpf;
  const cn = String(cert.subject.getField('CN')?.value || '');
  const m = /:(\d{11}|\d{14})$/.exec(cn);
  return m ? m[1] : '';
}

export function openPfx(forge: Forge, pfx: Uint8Array, password: string): A1Material {
  let bin = '';
  for (let i = 0; i < pfx.length; i++) bin += String.fromCharCode(pfx[i]);
  let p12: Forge;
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(bin), false, password);
  } catch {
    throw new Error('Não foi possível abrir o certificado: senha errada ou arquivo inválido.');
  }
  const keyBag = (p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || [])[0]
    || (p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [])[0];
  if (!keyBag?.key) throw new Error('O arquivo não tem a chave privada do certificado.');
  const certs: Forge[] = (p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []).map((b: Forge) => b.cert).filter(Boolean);
  const key = keyBag.key;
  // o certificado do titular é o que tem o mesmo módulo da chave
  const own = certs.find(c => c.publicKey?.n && key.n && c.publicKey.n.equals(key.n)) || certs[0];
  if (!own) throw new Error('O arquivo não tem o certificado.');
  const chain = certs.filter(c => c !== own);
  const certDer = forge.asn1.toDer(forge.pki.certificateToAsn1(own)).getBytes();
  const pkcs8Der = forge.asn1.toDer(forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(key))).getBytes();
  return {
    pkcs8: bytesOf(pkcs8Der),
    certB64: forge.util.encode64(certDer),
    certPem: [own, ...chain].map(c => forge.pki.certificateToPem(c)).join(''),
    keyPem: forge.pki.privateKeyInfoToPem(forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(key))),
    holderName: String(own.subject.getField('CN')?.value || '').replace(/:\d{11,14}$/, ''),
    holderDoc: docOf(forge, own),
    validTo: own.validity.notAfter.toISOString()
  };
}
