/**
 * Servidor Node.js da NFS-e Nacional (função da Vercel, região São Paulo).
 * Usa o mesmo núcleo da Edge Function (supabase/functions/_shared/nfse) e faz
 * o envio à Sefin com o https do Node (OpenSSL), que aceita a renegociação do
 * TLS com que a Sefin pede o certificado A1.
 *
 * Variáveis na Vercel: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
 * Gerado por "npm run build" (nfse-server/build.mjs) em api/nfse.mjs.
 */
import https from 'node:https';
import forge from 'node-forge';
import { configureNfse, handleNfse, type TransportRequest } from '../../supabase/functions/_shared/nfse/core.ts';

export function nodeTransport(r: TransportRequest): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = https.request(r.url, {
      method: r.method,
      headers: { ...r.headers, ...(r.body ? { 'Content-Length': String(Buffer.byteLength(r.body)) } : {}) },
      cert: r.certPem,
      key: r.keyPem,
      // a Sefin (IIS) pede o certificado por renegociação, que só existe até o TLS 1.2
      maxVersion: 'TLSv1.2',
      agent: false,
      timeout: 60_000
    }, res => {
      const chunks: Buffer[] = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode || 0, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('tempo esgotado (60 s)')));
    req.on('error', reject);
    if (r.body) req.write(r.body);
    req.end();
  });
}

configureNfse({ env: k => process.env[k], forge, transport: nodeTransport });

export const OPTIONS = (req: Request) => handleNfse(req);
export const POST = (req: Request) => handleNfse(req);
export const GET = () => new Response(JSON.stringify({ ok: true, servico: 'nfse-nacional', node: process.version }), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
