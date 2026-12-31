/**
 * Envio da proposta por e-mail pela conta Google Workspace / Gmail da empresa (SMTP smtp.gmail.com:465).
 * Rota da Vercel: /api/email (gerada em api/email.mjs por build.mjs).
 *
 * O e-mail sai da caixa da empresa (aparece em "Enviados" do Gmail) com o PDF anexado e o
 * botão "Assinar e aprovar online". Não aceita conteúdo livre: a proposta vem do link de
 * aprovação PENDENTE guardado no banco (jvm_gestao_link_email confere empresa, permissão e limite).
 * A senha de app fica criptografada no banco e só é lida aqui, com a chave service_role.
 *
 * Variáveis na Vercel: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY e,
 * opcional, SITE_URL (padrão https://jvmlab.com.br).
 */
import nodemailer from 'nodemailer';
import { buildProposalEmail, EMAIL_RE, type Snapshot } from '../../supabase/functions/_shared/propostaEmail.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS, GET'
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (error: string, status = 200) => reply({ error }, status);

const env = (k: string) => process.env[k] || '';

/** Chama uma função do banco (rpc) com a sessão do usuário ou com a chave do servidor. */
async function rpc<T>(fn: string, args: Record<string, unknown>, auth: string | null): Promise<T> {
  const key = auth ? env('SUPABASE_ANON_KEY') : env('SUPABASE_SERVICE_ROLE_KEY');
  const r = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: auth || `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args)
  });
  const text = await r.text();
  let d: unknown = null;
  try { d = text ? JSON.parse(text) : null; } catch { /* resposta sem JSON */ }
  if (!r.ok) throw new Error((d as { message?: string } | null)?.message || `Banco respondeu ${r.status}.`);
  return d as T;
}

interface Material { email: string; nome?: string; senha: string }

function smtpError(e: unknown): string {
  const m = (e as { message?: string; responseCode?: number })?.message || String(e);
  const code = (e as { responseCode?: number })?.responseCode;
  if (code === 535 || /Username and Password not accepted|BadCredentials|Invalid login/i.test(m)) {
    return 'O Google recusou o login: confira o e-mail e a senha de app em Parâmetros da Gestão → E-mail de envio.';
  }
  if (code === 550 || code === 553) return `O Google recusou o destinatário: ${m}`;
  if (/Daily user sending limit|limit exceeded/i.test(m)) return 'A conta atingiu o limite diário de envios do Google. Tente amanhã.';
  return `Falha no envio pelo Google: ${m}`;
}

async function send(mat: Material, msg: { to: string; cc?: string; subject: string; html: string; text: string; attachments?: Array<{ filename: string; content: string }> }) {
  const transport = nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: mat.email, pass: mat.senha },
    connectionTimeout: 20_000, greetingTimeout: 15_000, socketTimeout: 40_000
  });
  try {
    return await transport.sendMail({
      from: { name: mat.nome || mat.email, address: mat.email },
      to: msg.to, cc: msg.cc, replyTo: mat.email,
      subject: msg.subject, html: msg.html, text: msg.text,
      attachments: msg.attachments?.map(a => ({ filename: a.filename, content: a.content, encoding: 'base64', contentType: 'application/pdf' }))
    });
  } finally {
    transport.close();
  }
}

export async function handleEmail(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method === 'GET') return reply({ ok: true, servico: 'email-proposta' });
  if (req.method !== 'POST') return fail('Use POST.', 405);
  if (!env('SUPABASE_URL') || !env('SUPABASE_ANON_KEY') || !env('SUPABASE_SERVICE_ROLE_KEY')) {
    return fail('Servidor sem SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY.');
  }
  const auth = req.headers.get('Authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth)) return fail('Faça login no JVM.', 401);
  const who = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { Authorization: auth, apikey: env('SUPABASE_ANON_KEY') } });
  if (!who.ok) return fail('Faça login no JVM.', 401);

  let body: { action?: string; token?: string; para?: string; mensagem?: string; copiaEmpresa?: boolean };
  try { body = await req.json(); } catch { return fail('Requisição inválida.', 400); }

  try {
    if (body.action === 'testar') {
      // confere a permissão e acha a empresa com a sessão do usuário
      const cfg = await rpc<{ email: string } | null>('jvm_gestao_email_config', {}, auth);
      if (!cfg?.email) return fail('Cadastre o e-mail de envio primeiro.');
      const company = await rpc<string>('jvm_my_company', {}, auth);
      const mat = await rpc<Material | null>('jvm_gestao_email_material', { p_company: company }, null);
      if (!mat?.senha) return fail('Informe a senha de app do Google.');
      await send(mat, {
        to: mat.email, subject: 'Teste do envio de propostas — JVM Gestão',
        text: 'Este é um teste do envio de propostas pelo JVM Gestão. Se você recebeu, o e-mail de envio está funcionando.',
        html: '<p style="font-family:Arial,sans-serif;font-size:14px">Este é um teste do envio de propostas pelo <b>JVM Gestão</b>.<br>Se você recebeu, o e-mail de envio está funcionando.</p>'
      });
      await rpc('jvm_gestao_email_testado', { p_company: company }, null);
      return reply({ ok: true, para: mat.email });
    }

    if (body.action !== 'enviar') return fail('Ação inválida.', 400);
    const token = String(body.token || '');
    const para = String(body.para || '').trim().toLowerCase();
    if (!/^[A-Za-z0-9_-]{32,80}$/.test(token)) return fail('Link de aprovação inválido.', 400);
    if (!EMAIL_RE.test(para)) return fail('E-mail do cliente inválido.', 400);
    const dados = await rpc<{ numero: string; snapshot: Snapshot; pdf: string | null; company: string }>('jvm_gestao_link_email', { p_token: token, p_para: para }, auth);
    const mat = await rpc<Material | null>('jvm_gestao_email_material', { p_company: dados.company }, null);
    if (!mat?.senha) return fail('Cadastre o e-mail de envio (Google) em Parâmetros da Gestão → E-mail de envio.');
    const site = (env('SITE_URL') || 'https://jvmlab.com.br').replace(/\/+$/, '');
    const link = `${site}/?aprovar=${encodeURIComponent(token)}#assinar`;
    const mail = buildProposalEmail({ numero: dados.numero, snapshot: dados.snapshot, mensagem: String(body.mensagem || '').trim().slice(0, 2000), link });
    const info = await send(mat, {
      to: para, cc: body.copiaEmpresa && mat.email !== para ? mat.email : undefined,
      subject: mail.subject, html: mail.html, text: mail.text,
      attachments: dados.pdf ? [{ filename: `Proposta-${dados.numero}.pdf`, content: dados.pdf }] : undefined
    });
    return reply({ ok: true, id: info.messageId, para, de: mat.email });
  } catch (e) {
    const m = (e as Error)?.message || String(e);
    if (/smtp|Google|EAUTH|ECONN|ETIMEDOUT|Greeting|535|550/i.test(m) || (e as { responseCode?: number })?.responseCode) return fail(smtpError(e));
    return fail(m);
  }
}

export const OPTIONS = (req: Request) => handleEmail(req);
export const POST = (req: Request) => handleEmail(req);
export const GET = (req: Request) => handleEmail(req);
