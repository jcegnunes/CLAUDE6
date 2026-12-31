/**
 * E-mail de envio das propostas: a conta Google Workspace / Gmail da empresa.
 * O cadastro (e-mail + senha de app criptografada) fica no banco (gestao_email_config);
 * o envio é feito pelo servidor Node da Vercel (nfse-server, rota /api/email) pelo SMTP do Google.
 */
import { SupabaseService } from '../../services/supabaseService';
import { gestaoServerBase } from './nfse/service';

export interface EmailSenderConfig { email: string; nome?: string; temSenha: boolean; testadoEm?: string; atualizadoEm?: string }

const rpc = async <T>(fn: string, args: Record<string, unknown> = {}): Promise<T> => {
  const { data, error } = await SupabaseService.getClient().rpc(fn, args);
  if (error) {
    if (/jvm_gestao_email|function .* does not exist|schema cache/i.test(error.message)) {
      throw new Error('O banco ainda não tem o e-mail de envio: execute supabase/modules/gestao.sql no Supabase.');
    }
    throw new Error(error.message);
  }
  return data as T;
};

export const loadEmailSender = () => rpc<EmailSenderConfig | null>('jvm_gestao_email_config');
export const saveEmailSender = (email: string, nome: string, senha: string) =>
  rpc<EmailSenderConfig>('jvm_gestao_email_salvar', { p_email: email, p_nome: nome, p_senha: senha });
export const removeEmailSender = () => rpc<void>('jvm_gestao_email_remover');

/** Chama a rota de e-mail do servidor com a sessão do usuário. */
export async function callEmailServer<T>(body: Record<string, unknown>): Promise<T> {
  if (navigator.onLine === false) throw new Error('Sem internet: o e-mail é enviado pelo servidor.');
  const { data: sess } = await SupabaseService.getClient().auth.getSession();
  const token = sess.session?.access_token;
  if (!token) throw new Error('Sessão expirada: entre de novo no JVM.');
  const url = `${gestaoServerBase()}/api/email`;
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  } catch {
    throw new Error(`Sem resposta do servidor de envio (${url}).`);
  }
  if (res.status === 404) throw new Error('O envio de e-mail ainda não está publicado no servidor (rode nfse-server\\publicar.bat).');
  const text = await res.text();
  let d: { error?: string } & Record<string, unknown>;
  try { d = JSON.parse(text); } catch { throw new Error(`Servidor de envio respondeu ${res.status}: ${text.slice(0, 200)}`); }
  if (d?.error) throw new Error(d.error);
  return d as T;
}

/** Manda um e-mail de teste para a própria conta. */
export const testEmailSender = () => callEmailServer<{ ok: boolean; para: string }>({ action: 'testar' });
