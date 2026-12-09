// Supabase Edge Function "nfse-nacional" (reserva): o mesmo núcleo do servidor
// Node.js (nfse-server), mas aqui o envio à Sefin NÃO funciona: a Sefin pede o
// certificado por renegociação do TLS e o Deno não suporta. O app usa o
// servidor Node.js (Vercel) quando o endereço está em Parâmetros → NFS-e.
//
// Implantação: npx.cmd supabase functions deploy nfse-nacional --project-ref <ref> --use-api

import forge from 'npm:node-forge@1.3.1';
import { configureNfse, handleNfse } from '../_shared/nfse/core.ts';

configureNfse({
  env: k => Deno.env.get(k),
  forge,
  transport: async r => {
    // deno-lint-ignore no-explicit-any
    const D = Deno as any;
    const client = D.createHttpClient({ cert: r.certPem, key: r.keyPem, http1: true, http2: false });
    try {
      const res = await fetch(r.url, { method: r.method, headers: r.headers, body: r.body, signal: AbortSignal.timeout(60_000), client } as RequestInit);
      return { status: res.status, text: await res.text() };
    } finally {
      try { client.close(); } catch { /* já fechado */ }
    }
  }
});

Deno.serve(handleNfse);
