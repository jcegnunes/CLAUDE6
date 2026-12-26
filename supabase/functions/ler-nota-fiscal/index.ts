// Supabase Edge Function "ler-nota-fiscal": lê a foto ou o PDF (digitalizado) de uma nota fiscal
// de compra (DANFE, NFC-e ou cupom) com o Claude e devolve fornecedor, número, data, valor total e
// vencimentos para o módulo Gestão montar a Compra (o usuário confere tudo antes de salvar).
//
// Segredo da função (Edge Functions → Secrets): ANTHROPIC_API_KEY (o mesmo da "analisar-norma").
// Só aceita usuários logados. A imagem/PDF é enviada à API da Anthropic para a leitura; nada é gravado aqui.

import Anthropic from 'npm:@anthropic-ai/sdk@1.6.0';
import { zodOutputFormat } from 'npm:@anthropic-ai/sdk@1.6.0/helpers/zod';
import { z } from 'npm:zod@4.6.7';

const MODEL = 'claude-sonnet-5-5';
const MAX_BYTES = 8 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (message: string) => reply({ error: message });

const Nota = z.object({
  fornecedor: z.object({ nome: z.string().describe('Razão social do emitente'), cnpj: z.string().describe('CNPJ ou CPF do emitente, só dígitos; vazio se ilegível') }),
  numero: z.string().describe('Número da nota, sem zeros à esquerda'),
  serie: z.string(),
  chave: z.string().describe('Chave de acesso com 44 dígitos, só dígitos; vazio se ilegível'),
  dataEmissao: z.string().describe('Data de emissão no formato AAAA-MM-DD'),
  valorTotal: z.number().describe('Valor total da nota'),
  vencimentos: z.array(z.object({ data: z.string().describe('AAAA-MM-DD'), valor: z.number() })).describe('Duplicatas/parcelas; vazio se à vista ou não aparecer'),
  avisos: z.array(z.string()).describe('O que estava ilegível, cortado ou incerto e precisa ser conferido')
});

const SYSTEM = `Você lê notas fiscais brasileiras de compra (DANFE da NF-e, NFC-e, cupom fiscal) a partir de foto ou PDF
para lançar a compra no sistema de gestão de uma empresa.
- Transcreva exatamente o que está na nota. Não invente valores: se algo estiver ilegível, deixe vazio/0 e diga em avisos.
- Números: use ponto como separador decimal no JSON (na nota, "1.234,56" = 1234.56).
- Não transcreva os itens: só o cabeçalho, o valor total da nota e as duplicatas (parcelas).
- Se a imagem não for uma nota fiscal, devolva valorTotal 0 e explique em avisos.
- Escreva os avisos em português do Brasil.`;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Método não permitido' }, 405);

  const auth = req.headers.get('Authorization') || '';
  let loggedIn = false;
  try {
    const who = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`, { headers: { Authorization: auth, apikey: Deno.env.get('SUPABASE_ANON_KEY') || '' } });
    loggedIn = who.ok && !!(await who.json())?.id;
  } catch { loggedIn = false; }
  if (!loggedIn) return reply({ error: 'Faça login no JVM Lab.' }, 401);
  if (!Deno.env.get('ANTHROPIC_API_KEY')) return fail('A leitura por IA não está configurada no servidor (segredo ANTHROPIC_API_KEY).');

  let body: { data?: unknown; mediaType?: unknown; fileName?: unknown };
  try { body = await req.json(); } catch { return fail('Requisição inválida.'); }
  const data = String(body?.data || '');
  const mediaType = String(body?.mediaType || '');
  if (!data || !TYPES.includes(mediaType)) return fail('Envie uma foto (JPG/PNG) ou um PDF da nota.');
  if (data.length * 0.75 > MAX_BYTES) return fail('Arquivo grande demais (máx. 8 MB). Tire a foto com menos zoom ou envie o PDF.');

  const file = mediaType === 'application/pdf'
    ? { type: 'document' as const, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data } }
    : { type: 'image' as const, source: { type: 'base64' as const, media_type: mediaType as 'image/jpeg', data } };

  const client = new Anthropic();
  try {
    const response = await client.messages.parse({
      model: MODEL,
      max_tokens: 4000,
      output_config: { effort: 'low', format: zodOutputFormat(Nota) },
      system: SYSTEM,
      messages: [{ role: 'user', content: [file, { type: 'text', text: `Arquivo: ${String(body?.fileName || 'nota')}. Leia a nota fiscal.` }] }]
    });
    if (response.stop_reason === 'refusal') return fail('A IA não leu este arquivo. Confira se é uma nota fiscal.');
    if (response.stop_reason === 'max_tokens') return fail('A leitura ficou longa demais. Tente de novo ou envie o XML da nota.');
    if (!response.parsed_output) return fail('A IA não devolveu a nota no formato esperado. Tente de novo.');
    return reply({ nota: response.parsed_output, model: response.model, usage: response.usage });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return fail('Chave da Anthropic inválida (segredo ANTHROPIC_API_KEY).');
    if (err instanceof Anthropic.RateLimitError) return fail('Limite de uso da IA atingido. Tente de novo em alguns minutos.');
    if (err instanceof Anthropic.BadRequestError) return fail(`A IA recusou a requisição: ${err.message}`);
    if (err instanceof Anthropic.APIError) return fail(`Erro da IA (${err.status ?? 'sem status'}): ${err.message}`);
    return fail(err instanceof Error ? err.message : String(err));
  }
});
