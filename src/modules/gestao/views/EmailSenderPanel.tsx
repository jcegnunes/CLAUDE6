/** Parâmetros da Gestão → E-mail de envio: conta Google Workspace / Gmail que envia as propostas. */
import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, Mail, Save, Send, Trash2 } from 'lucide-react';
import { loadEmailSender, removeEmailSender, saveEmailSender, testEmailSender, type EmailSenderConfig } from '../emailSender';
import { host } from '../repository';
import { btnDanger, btnPrimary, btnSecondary, cardCls, confirmAsk, Field, inputCls, notify, notifyError } from './ui';

const dataHora = (iso?: string) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');

export const EmailSenderPanel: React.FC = () => {
  const isAdmin = ['admin', 'master'].includes(String(host.currentUser()?.role || ''));
  const [cfg, setCfg] = useState<EmailSenderConfig | null | undefined>(undefined);
  const [erro, setErro] = useState('');
  const [email, setEmail] = useState('');
  const [nome, setNome] = useState('');
  const [senha, setSenha] = useState('');
  const [busy, setBusy] = useState('');

  const aplicar = (c: EmailSenderConfig | null) => { setCfg(c); setEmail(c?.email || ''); setNome(c?.nome || ''); setSenha(''); };
  useEffect(() => { loadEmailSender().then(aplicar).catch(e => { setErro((e as Error).message); setCfg(null); }); }, []);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try { await fn(); } catch (e) { notifyError(e, 'E-mail de envio'); } finally { setBusy(''); }
  };
  const salvar = () => run('salvar', async () => {
    if (!cfg?.temSenha && !senha.trim()) { notify('Informe a senha de app do Google.', 'error'); return; }
    aplicar(await saveEmailSender(email, nome, senha));
    notify('E-mail de envio salvo. Use "Enviar teste" para conferir.');
  });
  const testar = () => run('testar', async () => {
    const r = await testEmailSender();
    notify(`Teste enviado para ${r.para}. Confira a caixa de entrada.`);
    aplicar(await loadEmailSender());
  });
  const remover = () => run('remover', async () => {
    if (!(await confirmAsk('Remover o e-mail de envio?', { detail: 'As propostas deixam de ser enviadas por e-mail pelo sistema até cadastrar de novo.', okLabel: 'Remover', danger: true }))) return;
    await removeEmailSender();
    aplicar(null);
    notify('E-mail de envio removido.');
  });

  return (
    <div className={`${cardCls} p-4 max-w-3xl`}>
      <h3 className="font-bold text-sm mb-1 flex items-center gap-1"><Mail className="w-4 h-4 text-blue-600" /> E-mail de envio das propostas (Google Workspace / Gmail)</h3>
      <p className="text-xs text-slate-500 mb-3">
        As propostas saem da sua caixa do Google, como se você enviasse pelo navegador: aparecem em <b>Enviados</b> e a resposta do cliente chega na sua caixa de entrada.
        A senha de app fica criptografada no servidor e não volta para a tela.
      </p>
      {cfg === undefined ? <div className="py-6 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div> : <>
        {erro && <div className="mb-3 p-2 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">{erro}</div>}
        {cfg?.temSenha && (
          <div className="mb-3 p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-1">
            <CheckCircle2 className="w-4 h-4" /> Cadastrado: <b>{cfg.email}</b>{cfg.testadoEm ? ` · teste OK em ${dataHora(cfg.testadoEm)}` : ' · ainda não testado'}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="E-mail (conta Google)"><input className={inputCls} type="email" value={email} disabled={!isAdmin} onChange={e => setEmail(e.target.value)} placeholder="voce@suaempresa.com.br" autoComplete="off" /></Field>
          <Field label="Nome do remetente" hint="Como aparece para o cliente"><input className={inputCls} value={nome} disabled={!isAdmin} onChange={e => setNome(e.target.value)} placeholder="JVM Engenharia — João Carlos" /></Field>
          <Field label="Senha de app do Google" className="sm:col-span-2" hint={cfg?.temSenha ? 'Deixe em branco para manter a senha gravada.' : '16 letras, gerada no Google (não é a senha normal do e-mail).'}>
            <input className={inputCls} type="password" value={senha} disabled={!isAdmin} onChange={e => setSenha(e.target.value)} placeholder={cfg?.temSenha ? '•••• •••• •••• ••••' : 'abcd efgh ijkl mnop'} autoComplete="new-password" />
          </Field>
        </div>
        {isAdmin ? (
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" className={btnPrimary} disabled={!!busy || !email.trim()} onClick={salvar}>{busy === 'salvar' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Salvar</button>
            {cfg?.temSenha && <button type="button" className={btnSecondary} disabled={!!busy} onClick={testar}>{busy === 'testar' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Enviar teste</button>}
            {cfg && <button type="button" className={btnDanger} disabled={!!busy} onClick={remover}><Trash2 className="w-4 h-4" /> Remover</button>}
          </div>
        ) : <p className="text-xs text-slate-500 mt-3">Somente o administrador cadastra o e-mail de envio.</p>}

        <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
          <div className="font-semibold text-slate-700 mb-1 flex items-center gap-1"><KeyRound className="w-4 h-4" /> Como gerar a senha de app no Google</div>
          <ol className="list-decimal ml-4 space-y-0.5">
            <li>Entre em <b>myaccount.google.com</b> com o e-mail acima → <b>Segurança</b>.</li>
            <li>Ative a <b>Verificação em duas etapas</b> (se ainda não estiver ativa).</li>
            <li>Procure por <b>Senhas de app</b> (ou acesse myaccount.google.com/apppasswords), dê o nome "JVM Gestão" e clique em <b>Criar</b>.</li>
            <li>Copie as 16 letras e cole no campo acima. Para cancelar depois, é só apagar essa senha de app no Google.</li>
          </ol>
          <p className="mt-1">No Google Workspace, se "Senhas de app" não aparecer, o administrador do Workspace precisa permitir a verificação em duas etapas para a conta.</p>
        </div>
      </>}
    </div>
  );
};
