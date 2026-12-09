/** Parâmetros da NFS-e: dados fiscais (sincronizados) + ambiente, numeração e certificado (servidor). */
import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, Plug, Plus, RefreshCw, Save, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { newId } from '../rules';
import { host } from '../repository';
import type { GestaoSettings, NfseServico, NfseSettings } from '../types';
import {
  AMBIENTE_LABEL, loadNfseConfig, nfseSettings, removeNfseCertificate, saveNfseCertificate, saveNfseConfig, testNfseConnection, type NfseServerConfig
} from '../nfse/service';
import { MunicipioSelect } from './MunicipioSelect';
import { NfseCodigos } from './NfseCodigos';
import { Badge, btnDanger, btnIcon, btnPrimary, btnSecondary, cardCls, confirmAsk, Field, inputCls, notify, notifyError, NumberInput } from './ui';

const ibsCbsOk = (x: NfseServico) => /^\d{6}$/.test(x.cIndOp || '') && /^\d{3}$/.test(x.cstIbsCbs || '') && /^\d{6}$/.test(x.cClassTrib || '');

const fmtDate =(iso?: string) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '—');

export const NfseSettingsCard: React.FC<{ s: GestaoSettings; setS: (fn: (prev: GestaoSettings) => GestaoSettings) => void }> = ({ s, setS }) => {
  const n = nfseSettings(s);
  const setN = (p: Partial<NfseSettings>) => setS(prev => ({ ...prev, nfse: { ...nfseSettings(prev), ...p } }));
  const setServ = (id: string, p: Partial<NfseServico>) => setS(prev => {
    const cur = nfseSettings(prev);
    return { ...prev, nfse: { ...cur, servicos: cur.servicos.map(x => (x.id === id ? { ...x, ...p } : x)) } };
  });
  const isAdmin = host.currentUser()?.role === 'admin';

  return (
    <div className={`${cardCls} p-4 mb-4`}>
      <h3 className="font-bold text-sm mb-1">NFS-e — Nota Fiscal de Serviço (Padrão Nacional)</h3>
      <p className="text-xs text-slate-500 mb-3">Emissão direta na Sefin Nacional (a mesma base do Emissor Nacional), assinada com o certificado A1 da empresa. O CNPJ, telefone e e-mail do prestador vêm do bloco “Empresa”.</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Field label="Município emissor" className="col-span-2" hint={`IBGE ${n.cLocEmi || '—'}`}><MunicipioSelect value={n.cLocEmi} onChange={v => setN({ cLocEmi: v })} /></Field>
        <Field label="Inscrição municipal" hint="Opcional"><input className={inputCls} value={n.im || ''} onChange={e => setN({ im: e.target.value })} /></Field>
        <Field label="Simples Nacional">
          <select className={inputCls} value={n.opSimpNac} onChange={e => setN({ opSimpNac: Number(e.target.value) as 1 | 2 | 3 })}>
            <option value={3}>Optante — ME/EPP</option><option value={2}>Optante — MEI</option><option value={1}>Não optante</option>
          </select>
        </Field>
        {n.opSimpNac === 3 && (
          <Field label="Apuração no Simples">
            <select className={inputCls} value={n.regApTribSN} onChange={e => setN({ regApTribSN: Number(e.target.value) as 1 | 2 | 3 })}>
              <option value={1}>Federais e ISS pelo SN</option><option value={2}>ISS fora do SN</option><option value={3}>Federais e ISS fora do SN</option>
            </select>
          </Field>
        )}
        <Field label="IBS/CBS na NFS-e" className="col-span-2" hint={n.ibsCbsInformar === false ? 'Até 31/12/2026 é opcional; a partir de 2027 a nota será barrada sem IBS/CBS.' : 'Usa os códigos de IBS/CBS de cada serviço do catálogo.'}>
          <select className={inputCls} value={n.ibsCbsInformar === false ? 'nao' : 'sim'} onChange={e => setN({ ibsCbsInformar: e.target.value === 'sim' })}>
            <option value="sim">Informar IBS/CBS</option>
            <option value="nao">Não informar (opcional até 31/12/2026)</option>
          </select>
        </Field>
        {n.opSimpNac !== 1 && (
          <Field label="Apuração do IBS/CBS (Simples)" className="col-span-2" hint="Regime da NT 009; vai no XML quando a Sefin liberar o campo (Release 4).">
            <select className={inputCls} value={n.regApIBSCBSSN || 1} onChange={e => setN({ regApIBSCBSSN: Number(e.target.value) as 1 | 2 | 3 })}>
              <option value={1}>IBS e CBS apurados pelo Simples Nacional</option>
              <option value={2}>CBS pelo Simples e IBS pelo regime regular</option>
              <option value={3}>IBS e CBS pelo regime regular</option>
            </select>
          </Field>
        )}
        {n.opSimpNac !== 1 && <Field label="% tributos (SN)" hint="Alíquota efetiva do Simples"><NumberInput step={0.01} min={0} value={n.pTotTribSN} onChange={v => setN({ pTotTribSN: v })} /></Field>}
        <Field label="Alíquota ISS % (retido)" hint="Usada quando o tomador retém"><NumberInput step={0.01} min={0} value={n.issAliq} onChange={v => setN({ issAliq: v })} /></Field>
        <Field label="Servidor da NFS-e (Vercel)" className="col-span-2" hint="Endereço que a Vercel mostra ao publicar, ex.: https://jvm-nfse.vercel.app"><input className={inputCls} placeholder="https://....vercel.app" value={n.servidorUrl || ''} onChange={e => setN({ servidorUrl: e.target.value.trim() })} /></Field>
        <Field label="Informações complementares padrão" className="col-span-2"><input className={inputCls} value={n.infoPadrao || ''} onChange={e => setN({ infoPadrao: e.target.value })} /></Field>
      </div>

      <div className="mt-4">
        <div className="flex items-center justify-between mb-2">
          <h4 className="font-bold text-xs text-slate-700">Serviços da nota (código de tributação nacional)</h4>
          <button type="button" className={btnSecondary} onClick={() => setN({ servicos: [...n.servicos, { id: newId(), nome: '', cTribNac: '', cNBS: '', descricao: '' }] })}><Plus className="w-4 h-4" /> Serviço</button>
        </div>
        {n.servicos.length === 0 && <p className="text-xs text-slate-400">Cadastre os serviços com o código de 6 dígitos que você usa no Emissor Nacional (ex.: 070201) e o NBS, se usar.</p>}
        <div className="space-y-2">
          {n.servicos.map(x => (
            <div key={x.id} className="grid grid-cols-12 gap-2 items-start border border-slate-100 rounded-xl p-2">
              <input className={`${inputCls} col-span-10 sm:col-span-4`} placeholder="Nome (ex.: Inspeção SPDA)" value={x.nome} onChange={e => setServ(x.id, { nome: e.target.value })} />
              <span className="col-span-2 sm:col-span-1 self-center text-[11px] font-semibold text-slate-500" title="IBS/CBS (obrigatório a partir de 2027)">{ibsCbsOk(x) ? <Badge color="green">IBS ok</Badge> : <Badge color="amber">IBS 2027</Badge>}</span>
              <textarea rows={1} className={`${inputCls} col-span-10 sm:col-span-6`} placeholder="Descrição padrão do serviço na nota" value={x.descricao} onChange={e => setServ(x.id, { descricao: e.target.value })} />
              <button type="button" className={`${btnIcon} col-span-2 sm:col-span-1 justify-self-end`} title="Remover serviço" onClick={() => setN({ servicos: n.servicos.filter(y => y.id !== x.id) })}><Trash2 className="w-4 h-4" /></button>
              <NfseCodigos className="col-span-12" value={x} onChange={p => setServ(x.id, p)} />
            </div>
          ))}
        </div>
        <p className="text-[11px] text-slate-500 mt-2">
          Digite o número ou uma palavra (ex.: “laudo”, “manutenção”, “1709”) para buscar na tabela oficial da NFS-e. Ao escolher o serviço e o NBS, o sistema preenche o indicador da operação e a classificação tributária
          que a tabela de correlação oficial (Anexo VIII) indica; quando há mais de uma opção, elas aparecem marcadas como “indicado p/ o serviço”.
          IBS/CBS: opcional em 2026 e <b>obrigatório a partir de 01/01/2027</b>, também no Simples. Vale confirmar com o contador —
          {' '}<a className="text-blue-600 hover:underline" href="https://dfe-portal.svrs.rs.gov.br/DFE/ClassificacaoTributaria" target="_blank" rel="noreferrer">tabela CST/cClassTrib</a>.
        </p>
        <p className="text-[11px] text-slate-400 mt-2">Estes dados são salvos com o botão “Salvar” no topo da página.</p>
      </div>

      <ServerSection isAdmin={isAdmin} cnpj={s.empresa.documento} />
    </div>
  );
};

const ServerSection: React.FC<{ isAdmin: boolean; cnpj: string }> = ({ isAdmin, cnpj }) => {
  const [cfg, setCfg] = useState<NfseServerConfig | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [pass, setPass] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () => { setErr(''); loadNfseConfig().then(setCfg).catch(e => setErr((e as Error).message)); };
  useEffect(load, []);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try { await fn(); } catch (e) { notifyError(e, 'NFS-e'); } finally { setBusy(''); }
  };

  const saveCfg = () => run('cfg', async () => {
    if (!cfg) return;
    const prev = await loadNfseConfig();
    if (cfg.ambiente === 1 && prev.ambiente !== 1) {
      const ok = await confirmAsk('Passar a emitir em PRODUÇÃO?', { detail: 'As notas passam a ter valor fiscal (ISS e tributos devidos). Faça antes os testes em homologação. Confira a série e o próximo número para não repetir os do Emissor Nacional.', okLabel: 'Emitir em produção', danger: true });
      if (!ok) return;
    }
    setCfg(await saveNfseConfig(cfg));
    notify('Configuração da NFS-e salva no servidor.');
  });

  const sendCert = () => run('cert', async () => {
    if (!file || !pass) { notify('Escolha o arquivo .pfx e digite a senha.', 'error'); return; }
    setCfg(await saveNfseCertificate(file, pass, cnpj));
    setPass(''); setFile(null);
    notify('Certificado A1 guardado no servidor (criptografado).');
  });

  const test = () => run('test', async () => {
    const r = await testNfseConnection(cfg?.ambiente);
    notify(`${AMBIENTE_LABEL[r.ambiente]}: ${r.mensagem}`, r.ok ? 'ok' : 'error');
  });

  return (
    <div className="mt-4 pt-4 border-t border-slate-100">
      <div className="flex items-center justify-between mb-2">
        <h4 className="font-bold text-xs text-slate-700">Ambiente, numeração e certificado (guardados no servidor)</h4>
        <button type="button" className={btnIcon} title="Recarregar" onClick={load}><RefreshCw className="w-4 h-4" /></button>
      </div>
      {err && <p className="text-xs text-red-600 mb-2">{err}</p>}
      {!cfg && !err && <p className="text-xs text-slate-400">Carregando…</p>}
      {cfg && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <Field label="Ambiente">
              <select className={inputCls} disabled={!isAdmin} value={cfg.ambiente} onChange={e => setCfg({ ...cfg, ambiente: Number(e.target.value) as 1 | 2 })}>
                <option value={2}>Homologação (testes)</option><option value={1}>Produção (valor fiscal)</option>
              </select>
            </Field>
            <Field label="Série da DPS" hint="Diferente da do Emissor Nacional"><input className={inputCls} disabled={!isAdmin} inputMode="numeric" maxLength={5} value={cfg.serie} onChange={e => setCfg({ ...cfg, serie: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="Próx. nº (homolog.)"><NumberInput min={1} value={cfg.proxHom} onChange={v => setCfg({ ...cfg, proxHom: v })} /></Field>
            <Field label="Próx. nº (produção)"><NumberInput min={1} value={cfg.proxProd} onChange={v => setCfg({ ...cfg, proxProd: v })} /></Field>
            <Field label="Assinatura">
              <select className={inputCls} disabled={!isAdmin} value={cfg.sigAlg} onChange={e => setCfg({ ...cfg, sigAlg: e.target.value as 'sha1' | 'sha256' })}>
                <option value="sha1">RSA-SHA1</option><option value="sha256">RSA-SHA256</option>
              </select>
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <Badge color={cfg.ambiente === 1 ? 'red' : 'amber'}>{cfg.ambiente === 1 ? 'Emitindo em PRODUÇÃO' : 'Emitindo em HOMOLOGAÇÃO (sem valor fiscal)'}</Badge>
            {isAdmin && <button type="button" className={btnPrimary} disabled={!!busy} onClick={saveCfg}><Save className="w-4 h-4" /> {busy === 'cfg' ? 'Salvando…' : 'Salvar no servidor'}</button>}
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700 mb-1"><ShieldCheck className="w-4 h-4 text-emerald-600" /> Certificado A1</div>
              {cfg.temCertificado ? (
                <div className="text-xs text-slate-600 space-y-0.5">
                  <div><b>{cfg.holderName}</b></div>
                  <div>Documento: {cfg.holderDoc || '—'} · Validade: {fmtDate(cfg.validTo)}</div>
                  <div className="text-slate-400">Enviado em {fmtDate(cfg.certUpdatedAt)}{cfg.lastUsedAt ? ` · último uso ${fmtDate(cfg.lastUsedAt)}` : ''}</div>
                </div>
              ) : <p className="text-xs text-slate-500">Nenhum certificado cadastrado.</p>}
              <div className="flex flex-wrap gap-2 mt-2">
                <button type="button" className={btnSecondary} disabled={!!busy || !cfg.temCertificado} onClick={test}><Plug className="w-4 h-4" /> {busy === 'test' ? 'Testando…' : 'Testar conexão'}</button>
                {isAdmin && cfg.temCertificado && (
                  <button type="button" className={btnDanger} disabled={!!busy} onClick={async () => {
                    if (await confirmAsk('Remover o certificado da NFS-e do servidor?', { danger: true, okLabel: 'Remover', detail: 'Sem o certificado não dá para emitir nem cancelar notas.' })) run('rm', async () => { setCfg(await removeNfseCertificate()); notify('Certificado removido.'); });
                  }}><Trash2 className="w-4 h-4" /> Remover</button>
                )}
              </div>
            </div>
            {isAdmin && (
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700 mb-2"><KeyRound className="w-4 h-4" /> {cfg.temCertificado ? 'Trocar certificado' : 'Enviar certificado'}</div>
                <div className="flex flex-col gap-2">
                  <button type="button" className={btnSecondary} onClick={() => fileRef.current?.click()}><Upload className="w-4 h-4" /> {file ? file.name : 'Escolher arquivo .pfx/.p12'}</button>
                  <input ref={fileRef} type="file" accept=".pfx,.p12,application/x-pkcs12" className="hidden" onChange={e => { setFile(e.target.files?.[0] || null); e.target.value = ''; }} />
                  <input className={inputCls} type="password" autoComplete="new-password" placeholder="Senha do certificado" value={pass} onChange={e => setPass(e.target.value)} />
                  <button type="button" className={btnPrimary} disabled={!!busy || !file || !pass} onClick={sendCert}><ShieldCheck className="w-4 h-4" /> {busy === 'cert' ? 'Conferindo…' : 'Conferir e guardar'}</button>
                </div>
                <p className="text-[11px] text-slate-400 mt-2">O arquivo é conferido com a senha neste aparelho e guardado criptografado no servidor; não fica salvo no navegador.</p>
              </div>
            )}
          </div>
          {!isAdmin && <p className="text-[11px] text-slate-400 mt-2">Só o administrador altera o ambiente, a numeração e o certificado.</p>}
        </>
      )}
    </div>
  );
};
