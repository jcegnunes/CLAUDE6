/** NFS-e: notas emitidas pelo sistema (homologação e produção), emissão, consulta e cancelamento. */
import React, { useEffect, useMemo, useState } from 'react';
import { Ban, FileCode2, FileText, Plus, ReceiptText, RefreshCw, Send, TriangleAlert } from 'lucide-react';
import { getSettings, host } from '../repository';
import { dateBr, formatDoc, money } from '../rules';
import type { NfseNote, NfseStatus } from '../types';
import {
  AMBIENTE_LABEL, CANCEL_MOTIVOS, cancelNfse, clientById, downloadNfseXml, draftFor, draftNet, emitNfse, loadNfseConfig, nfseNotes, nfseSettings,
  purgeRejectedNfse, refreshNfse, servicoCodes, validateDraft, type EmissionDraft, type NfseServerConfig
} from '../nfse/service';
import { MunicipioSelect } from './MunicipioSelect';
import { NfseCodigos } from './NfseCodigos';
import { danfsePdf } from '../nfse/danfse';
import { openPdf } from '../pdf';
import { ClientSelect } from './pickers';
import {
  Badge, btnIcon, btnPrimary, btnSecondary, confirmAsk, EmptyState, Field, inputCls, matches, Modal, MoneyInput, notify, notifyError, NumberInput,
  PageHeader, SearchBox, Table, tdCls, thCls, useGestaoData
} from './ui';

const STATUS: Record<NfseStatus, { label: string; color: string }> = {
  autorizada: { label: 'Autorizada', color: 'green' },
  rejeitada: { label: 'Rejeitada', color: 'red' },
  pendente: { label: 'Sem resposta', color: 'amber' },
  cancelada: { label: 'Cancelada', color: 'slate' }
};

/** E0715 com "OfflineRevocation"/"RevocationStatusUnknown": a Sefin não alcançou a lista de revogação da ICP-Brasil (falha do lado dela). */
const REVOGACAO_OFFLINE = 'O certificado está certo: a própria Sefin não conseguiu consultar a lista de revogação da cadeia ICP-Brasil (servidor de revogação fora do ar, do lado dela). Nada foi emitido; tente de novo mais tarde.';
const errText = (n: Pick<NfseNote, 'erros'>) => (n.erros || []).map(e => {
  const base = [e.codigo, e.descricao].filter(Boolean).join(' - ');
  return e.codigo === 'E0715' && /OfflineRevocation|RevocationStatusUnknown/i.test(e.descricao || '') ? `${REVOGACAO_OFFLINE}\n\n${base}` : base;
}).join('\n');

export const NfseView: React.FC = () => {
  useGestaoData();
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<EmissionDraft | null>(null);
  const [cancel, setCancel] = useState<NfseNote | null>(null);
  const [busy, setBusy] = useState('');
  const [cfg, setCfg] = useState<NfseServerConfig | null>(null);
  const [cfgErr, setCfgErr] = useState('');
  useEffect(() => { loadNfseConfig().then(setCfg).catch(e => setCfgErr((e as Error).message)); }, []);
  useEffect(() => { purgeRejectedNfse(); }, []);

  const list = nfseNotes().filter(n => matches(q, n.numero, String(n.nDPS), n.tomadorNome, n.tomadorDoc, n.descricao, n.chave));

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try { await fn(); } catch (e) { notifyError(e, 'NFS-e'); } finally { setBusy(''); }
  };

  return (
    <div>
      <PageHeader title="Emissor NFS-e" subtitle="Notas fiscais de serviço emitidas pelo sistema no Padrão Nacional (Sefin Nacional)."
        actions={<button type="button" className={btnPrimary} onClick={() => setDraft(draftFor({}))}><Plus className="w-4 h-4" /> Emitir NFS-e</button>} />

      <div className="flex flex-wrap items-center gap-2 mb-3">
        {cfg && <Badge color={cfg.ambiente === 1 ? 'red' : 'amber'}>{cfg.ambiente === 1 ? 'Emitindo em PRODUÇÃO' : 'Emitindo em HOMOLOGAÇÃO (sem valor fiscal)'}</Badge>}
        {cfg && !cfg.temCertificado && <span className="text-xs text-red-600">Cadastre o certificado A1 em Parâmetros da Gestão → NFS-e.</span>}
        {cfgErr && <span className="text-xs text-red-600">{cfgErr}</span>}
        <div className="ml-auto"><SearchBox value={q} onChange={setQ} placeholder="Buscar nº, tomador, chave..." /></div>
      </div>

      {nfseNotes().length === 0 ? (
        <EmptyState icon={ReceiptText} title="Nenhuma NFS-e emitida pelo sistema" text="Emita aqui ou pelo botão de nota na parcela a receber. Em produção, a nota autorizada também entra em Conciliação → Notas fiscais, ligada à parcela." />
      ) : (
        <Table head={<>
          <th className={thCls}>Emissão</th><th className={thCls}>Nº / DPS</th><th className={thCls}>Tomador</th><th className={`${thCls} text-right`}>Valor</th>
          <th className={thCls}>Situação</th><th className={`${thCls} text-right`}>Ações</th>
        </>}>
          {list.map(n => (
            <tr key={n.id} className="hover:bg-slate-50 align-top">
              <td className={`${tdCls} whitespace-nowrap`}>{dateBr(n.dataEmissao)}<div className="text-[10px] text-slate-400">comp. {dateBr(n.dCompet)}</div></td>
              <td className={tdCls}><div className="font-semibold text-slate-900">{n.numero ? `NFS-e ${n.numero}` : '—'}</div><div className="text-[10px] text-slate-500">DPS {n.serie}/{n.nDPS}</div></td>
              <td className={tdCls}><div className="font-semibold text-slate-900">{n.tomadorNome}</div><div className="text-[10px] text-slate-500">{formatDoc(n.tomadorDoc)}</div>
                {n.status === 'rejeitada' && n.erros && <div className="text-[10px] text-red-600 whitespace-pre-line mt-1">{errText(n)}</div>}
                {n.status === 'pendente' && <div className="text-[10px] text-amber-700 mt-1">Clique em “Consultar” para saber se a nota foi gerada.</div>}
                {n.status === 'cancelada' && n.motivoCancelamento && <div className="text-[10px] text-slate-500 mt-1">Cancelada: {n.motivoCancelamento}</div>}</td>
              <td className={`${tdCls} text-right font-bold whitespace-nowrap`}>{money(n.valorServico - n.desconto)}{n.issRetido && <div className="text-[10px] text-slate-500 font-normal">líquido {money(n.valorLiquido)}</div>}</td>
              <td className={tdCls}><div className="flex flex-col items-start gap-1"><Badge color={STATUS[n.status].color}>{STATUS[n.status].label}</Badge><Badge color={n.ambiente === 1 ? 'blue' : 'amber'}>{AMBIENTE_LABEL[n.ambiente]}</Badge></div></td>
              <td className={`${tdCls} text-right whitespace-nowrap`}>
                {(n.status === 'pendente' || n.status === 'autorizada') && <button type="button" className={btnIcon} title="Consultar na Sefin" disabled={!!busy} onClick={() => act(n.id, async () => { const r = await refreshNfse(n); notify(r.status === 'rejeitada' ? `DPS ${r.nDPS}: a Sefin não gerou a nota; o registro saiu da lista. Emita de novo.` : `DPS ${r.nDPS}: ${STATUS[r.status].label.toLowerCase()}.`, r.status === 'rejeitada' ? 'error' : 'ok'); })}><RefreshCw className={`w-4 h-4 ${busy === n.id ? 'animate-spin' : ''}`} /></button>}
                {n.nfseXmlGz && <button type="button" className={btnIcon} title="DANFSe (PDF)" onClick={() => act(n.id, async () => openPdf(await danfsePdf(n), `DANFSe-${n.numero || n.nDPS}.pdf`))}><FileText className="w-4 h-4" /></button>}
                {n.nfseXmlGz && <button type="button" className={btnIcon} title="Baixar XML" onClick={() => act(n.id, () => downloadNfseXml(n))}><FileCode2 className="w-4 h-4" /></button>}
                {n.status === 'autorizada' && <button type="button" className={`${btnIcon} text-red-600`} title="Cancelar NFS-e" onClick={() => setCancel(n)}><Ban className="w-4 h-4" /></button>}
              </td>
            </tr>
          ))}
          {list.length === 0 && <tr><td colSpan={6} className={`${tdCls} text-center text-slate-400 py-6`}>Nada encontrado.</td></tr>}
        </Table>
      )}

      {draft && <NfseEmitDialog initial={draft} onClose={() => setDraft(null)} />}
      {cancel && <CancelDialog note={cancel} onClose={() => setCancel(null)} />}
    </div>
  );
};

/** Janela de emissão (usada aqui e na parcela a receber). */
export const NfseEmitDialog: React.FC<{ initial: EmissionDraft; onClose: () => void; onEmitted?: (n: NfseNote) => void }> = ({ initial, onClose, onEmitted }) => {
  const settings = getSettings();
  const ns = nfseSettings(settings);
  const [d, setD] = useState<EmissionDraft>(initial);
  const [cfg, setCfg] = useState<NfseServerConfig | null>(null);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<NfseNote | null>(null);
  const [tried, setTried] = useState(false);
  useEffect(() => { loadNfseConfig().then(setCfg).catch(() => setCfg(null)); }, []);
  const set = (p: Partial<EmissionDraft>) => setD(prev => ({ ...prev, ...p }));
  const setToma = (p: Partial<EmissionDraft['tomador']>) => setD(prev => ({ ...prev, tomador: { ...prev.tomador, ...p } }));
  const errors = useMemo(() => validateDraft(d, settings), [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const net = draftNet(d);
  const prod = cfg?.ambiente === 1;

  const pickClient = (id: string) => {
    const c = id ? host.findClient(id) : undefined;
    set({ clientId: id || undefined, tomador: { doc: (c?.documento || '').replace(/\D/g, ''), nome: c?.razaoSocial || c?.nomeFantasia || '', email: c?.email, fone: c?.telefone } });
  };
  const pickService = (id: string) => {
    const s = ns.servicos.find(x => x.id === id);
    if (!s) { set({ servicoId: undefined }); return; }
    set({ servicoId: s.id, ...servicoCodes(s), descricao: s.descricao + (d.descricao && !ns.servicos.some(x => x.descricao === d.descricao) ? `\n${d.descricao}` : '') });
  };

  const emit = async () => {
    setTried(true);
    if (errors.length) return;
    const ok = await confirmAsk(prod ? 'Emitir a NFS-e em PRODUÇÃO?' : 'Emitir a NFS-e em homologação (teste)?', {
      detail: `${d.tomador.nome} · ${money(net.base)}${d.issRetido ? ` (ISS retido ${money(net.iss)})` : ''}.${prod ? ' A nota terá valor fiscal; para desfazer é preciso cancelar.' : ' Sem valor fiscal.'}`,
      okLabel: 'Emitir', danger: prod
    });
    if (!ok) return;
    setSending(true);
    try {
      const n = await emitNfse(d);
      setResult(n);
      if (n.status === 'autorizada') { notify(`NFS-e ${n.numero} autorizada${n.ambiente === 2 ? ' (homologação)' : ''}.`); onEmitted?.(n); }
      else if (n.status === 'pendente') notify('A Sefin não respondeu. Consulte a nota na lista de NFS-e antes de emitir de novo.', 'error');
    } catch (e) { notifyError(e, 'Não foi possível emitir'); } finally { setSending(false); }
  };

  if (result && result.status !== 'rejeitada') {
    return (
      <Modal title={result.status === 'autorizada' ? 'NFS-e autorizada' : 'Emissão sem resposta'} onClose={onClose}
        footer={<>
          {result.nfseXmlGz && <button type="button" className={btnSecondary} onClick={async () => { try { openPdf(await danfsePdf(result), `DANFSe-${result.numero}.pdf`); } catch (e) { notifyError(e); } }}><FileText className="w-4 h-4" /> DANFSe</button>}
          <button type="button" className={btnPrimary} onClick={onClose}>Fechar</button>
        </>}>
        <div className="text-sm space-y-1">
          {result.status === 'autorizada' ? <>
            <p><b>NFS-e nº {result.numero}</b> — DPS {result.serie}/{result.nDPS} · {AMBIENTE_LABEL[result.ambiente]}</p>
            <p className="text-xs text-slate-500 break-all">Chave: {result.chave}</p>
            {result.ambiente === 1 ? <p className="text-xs text-slate-600">A nota foi lançada em Conciliação → Notas fiscais e ligada à parcela a receber.</p> : <p className="text-xs text-amber-700">Homologação: sem valor fiscal e sem lançamento no financeiro.</p>}
            {result.alertas?.length ? <p className="text-xs text-amber-700 whitespace-pre-line">{result.alertas.map(a => `${a.codigo} ${a.descricao}`).join('\n')}</p> : null}
          </> : <p className="text-xs text-amber-700">{errText(result) || 'A Sefin não respondeu.'} O número {result.nDPS} ficou reservado: use “Consultar” na lista de NFS-e para saber se a nota foi gerada.</p>}
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Emitir NFS-e" size="lg" onClose={onClose}
      headerActions={cfg ? <Badge color={prod ? 'red' : 'amber'}>{prod ? 'PRODUÇÃO' : 'HOMOLOGAÇÃO'}</Badge> : undefined}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button>
        <button type="button" className={btnPrimary} disabled={sending || !cfg?.temCertificado} onClick={emit}><Send className="w-4 h-4" /> {sending ? 'Emitindo…' : 'Emitir NFS-e'}</button></>}>
      {result?.status === 'rejeitada' && (
        <div className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          <div className="flex items-center gap-1 font-bold mb-1"><TriangleAlert className="w-4 h-4" /> A Sefin rejeitou a DPS {result.nDPS}</div>
          <div className="whitespace-pre-line">{errText(result)}</div>
        </div>
      )}
      {cfg && !cfg.temCertificado && <p className="mb-3 text-xs text-red-600">Cadastre o certificado A1 em Parâmetros da Gestão → NFS-e.</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Cliente (tomador)" className="sm:col-span-2"><ClientSelect value={d.clientId || ''} onChange={pickClient} /></Field>
        <Field label="CNPJ/CPF do tomador"><input className={inputCls} value={d.tomador.doc} onChange={e => setToma({ doc: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Nome / razão social"><input className={inputCls} value={d.tomador.nome} onChange={e => setToma({ nome: e.target.value })} /></Field>
        <Field label="E-mail do tomador" hint="Opcional"><input className={inputCls} value={d.tomador.email || ''} onChange={e => setToma({ email: e.target.value })} /></Field>
        <Field label="Competência"><input type="date" className={inputCls} value={d.dCompet} onChange={e => set({ dCompet: e.target.value })} /></Field>
        <Field label="Serviço">
          <select className={inputCls} value={d.servicoId || ''} onChange={e => pickService(e.target.value)}>
            <option value="">{ns.servicos.length ? 'Escolha do catálogo...' : 'Cadastre serviços em Parâmetros → NFS-e'}</option>
            {ns.servicos.map(s => <option key={s.id} value={s.id}>{s.nome || s.cTribNac} ({s.cTribNac})</option>)}
          </select>
        </Field>
        <Field label="Local da prestação" hint={`Onde o serviço foi feito · IBGE ${d.cLocPrestacao || '—'}`}><MunicipioSelect value={d.cLocPrestacao} onChange={v => set({ cLocPrestacao: v })} /></Field>
        <NfseCodigos className="sm:col-span-2" value={d} onChange={set} semIbsCbs={d.informarIbsCbs === false} />
        <div className="sm:col-span-2 flex flex-wrap items-center gap-x-5 gap-y-1 -mt-1 text-xs font-semibold text-slate-700">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={d.informarIbsCbs !== false} onChange={e => set({ informarIbsCbs: e.target.checked })} /> Informar IBS/CBS nesta nota
          </label>
          {d.informarIbsCbs !== false && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={!!d.indFinal} onChange={e => set({ indFinal: e.target.checked })} /> Uso ou consumo pessoal do tomador (art. 57)
            </label>
          )}
          <span className="basis-full text-[11px] font-normal text-slate-500">
            {d.informarIbsCbs === false
              ? 'Sem IBS/CBS, como o "Não informar" do Emissor Nacional: permitido até 31/12/2026; a partir de 2027 é obrigatório.'
              : !(d.cIndOp || d.cstIbsCbs || d.cClassTrib) ? 'Códigos de IBS/CBS em branco: a nota sai sem o grupo (opcional até 31/12/2026).' : `Apuração do IBS/CBS: ${['', 'pelo Simples Nacional', 'CBS pelo Simples e IBS regular', 'regime regular'][ns.regApIBSCBSSN || 1]} (Parâmetros → NFS-e).`}
          </span>
        </div>
        <Field label="Descrição do serviço" className="sm:col-span-2"><textarea rows={4} className={inputCls} value={d.descricao} onChange={e => set({ descricao: e.target.value })} /></Field>
        <Field label="Informações complementares" className="sm:col-span-2" hint="Ex.: nº do pedido de compra, contrato, obra"><input className={inputCls} value={d.infoCompl || ''} onChange={e => set({ infoCompl: e.target.value })} /></Field>
        <Field label="Valor do serviço"><MoneyInput value={d.valorServico} onChange={v => set({ valorServico: v })} /></Field>
        <Field label="Desconto incondicional"><MoneyInput value={d.desconto} onChange={v => set({ desconto: v })} /></Field>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 sm:col-span-1 mt-1">
          <input type="checkbox" checked={d.issRetido} onChange={e => set({ issRetido: e.target.checked })} /> ISS retido pelo tomador
        </label>
        {d.issRetido && <Field label="Alíquota ISS %"><NumberInput step={0.01} min={0} value={d.pAliq} onChange={v => set({ pAliq: v })} /></Field>}
      </div>
      <div className="mt-3 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs grid grid-cols-3 gap-2">
        <div><span className="text-slate-500">Base</span><div className="font-bold">{money(net.base)}</div></div>
        <div><span className="text-slate-500">ISS retido</span><div className="font-bold">{d.issRetido ? money(net.iss) : '—'}</div></div>
        <div><span className="text-slate-500">Líquido a receber</span><div className="font-bold text-emerald-700">{money(net.liquido)}</div></div>
      </div>
      {tried && errors.length > 0 && <ul className="mt-3 text-xs text-red-600 list-disc pl-5">{errors.map(e => <li key={e}>{e}</li>)}</ul>}
    </Modal>
  );
};

const CancelDialog: React.FC<{ note: NfseNote; onClose: () => void }> = ({ note, onClose }) => {
  const [motivo, setMotivo] = useState<1 | 2 | 9>(1);
  const [texto, setTexto] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (texto.trim().length < 15) { notify('Descreva o motivo com pelo menos 15 caracteres.', 'error'); return; }
    if (!(await confirmAsk(`Cancelar a NFS-e ${note.numero}?`, { danger: true, okLabel: 'Cancelar nota', detail: note.ambiente === 1 ? 'O cancelamento é registrado na Receita e não pode ser desfeito.' : 'Homologação (teste).' }))) return;
    setBusy(true);
    try { await cancelNfse(note, motivo, texto.trim()); notify('NFS-e cancelada.'); onClose(); } catch (e) { notifyError(e, 'Cancelamento não aceito'); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Cancelar NFS-e ${note.numero}`} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Voltar</button><button type="button" className={btnPrimary} disabled={busy} onClick={go}><Ban className="w-4 h-4" /> {busy ? 'Enviando…' : 'Cancelar NFS-e'}</button></>}>
      <div className="grid gap-3">
        <p className="text-xs text-slate-600">{note.tomadorNome} · {money(note.valorServico - note.desconto)} · {AMBIENTE_LABEL[note.ambiente]}</p>
        <Field label="Motivo"><select className={inputCls} value={motivo} onChange={e => setMotivo(Number(e.target.value) as 1 | 2 | 9)}>{CANCEL_MOTIVOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Descrição do motivo" hint="Mínimo de 15 caracteres"><textarea rows={3} className={inputCls} value={texto} onChange={e => setTexto(e.target.value)} /></Field>
        <p className="text-[11px] text-slate-400">O município pode limitar o prazo do cancelamento; fora do prazo a Sefin recusa e é preciso pedir a análise fiscal no Emissor Nacional.</p>
      </div>
    </Modal>
  );
};
