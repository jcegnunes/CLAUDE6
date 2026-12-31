/**
 * Página pública de aprovação do orçamento (/?aprovar=TOKEN), aberta pelo cliente SEM login.
 * Mostra a proposta congelada (resumo + PDF), pede nome, CPF/CNPJ e a assinatura na tela,
 * e grava a aprovação (ou a recusa) pelas funções jvm_gestao_link_* do Supabase.
 * Não carrega o resto do sistema nem usa a sessão de quem estiver logado no aparelho.
 */
import React, { useEffect, useRef, useState } from 'react';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { CheckCircle2, Download, FileText, Loader2, RotateCcw, XCircle } from 'lucide-react';
import { SupabaseService } from '../services/supabaseService';

interface Snapshot {
  empresa: { nome: string; razaoSocial?: string; cnpj?: string; telefone?: string; email?: string; cidade?: string; logo?: string };
  cliente: string; numero: string; titulo: string; emitidoEm: string; validoAte: string; total: number; pagamento: string; prazoExecucao?: string;
}
interface LinkInfo {
  numero: string; snapshot: Snapshot | null; temPdf: boolean;
  status: 'pendente' | 'aprovado' | 'recusado' | 'cancelado' | 'expirado';
  expiraEm: string; respondidoEm?: string; nome?: string; docHash: string;
}

let client: SupabaseClient | null = null;
const db = () => {
  if (!client) {
    const cfg = SupabaseService.getConfig();
    client = createClient(cfg.url, cfg.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  }
  return client;
};
const rpc = async <T,>(fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
};

const money = (v: number) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dateBr = (iso?: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
const fmtDoc = (d?: string) => {
  const s = (d || '').replace(/\D/g, '');
  if (s.length === 14) return s.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  if (s.length === 11) return s.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  return d || '';
};
/** Confere os dígitos do CPF/CNPJ (evita erro de digitação). */
export function docValido(d: string): boolean {
  const s = d.replace(/\D/g, '');
  if (s.length === 11) {
    if (/^(\d)\1+$/.test(s)) return false;
    const dv = (n: number) => { let t = 0; for (let i = 0; i < n; i++) t += Number(s[i]) * (n + 1 - i); const r = (t * 10) % 11; return r === 10 ? 0 : r; };
    return dv(9) === Number(s[9]) && dv(10) === Number(s[10]);
  }
  if (s.length === 14) {
    if (/^(\d)\1+$/.test(s)) return false;
    const dv = (n: number) => { const w = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]; const t = w.reduce((a, x, i) => a + x * Number(s[i]), 0); const r = t % 11; return r < 2 ? 0 : 11 - r; };
    return dv(12) === Number(s[12]) && dv(13) === Number(s[13]);
  }
  return false;
}
const b64ToBlob = (b64: string) => {
  const bin = atob(b64); const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: 'application/pdf' });
};

/** Quadro de assinatura (dedo, caneta ou mouse). */
const SignaturePad: React.FC<{ onChange: (png: string | null) => void }> = ({ onChange }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const strokes = useRef(0);
  useEffect(() => {
    const c = ref.current!;
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    c.width = c.offsetWidth * ratio; c.height = c.offsetHeight * ratio;
    const ctx = c.getContext('2d')!;
    ctx.scale(ratio, ratio); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0f172a';
  }, []);
  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const down = (e: React.PointerEvent) => {
    e.preventDefault(); ref.current!.setPointerCapture(e.pointerId); drawing.current = true;
    const ctx = ref.current!.getContext('2d')!; const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y);
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const ctx = ref.current!.getContext('2d')!; const p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); strokes.current++;
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    onChange(strokes.current > 8 ? ref.current!.toDataURL('image/png') : null);
  };
  const limpar = () => {
    const c = ref.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); strokes.current = 0; onChange(null);
  };
  return (
    <div>
      <div className="relative rounded-xl border-2 border-dashed border-slate-300 bg-white">
        <canvas ref={ref} className="w-full h-40 touch-none rounded-xl" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} aria-label="Quadro de assinatura" />
        <span className="pointer-events-none absolute left-3 bottom-2 text-[11px] text-slate-400">Assine aqui com o dedo ou o mouse</span>
      </div>
      <button type="button" onClick={limpar} className="mt-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"><RotateCcw className="w-3 h-3" /> Limpar assinatura</button>
    </div>
  );
};

/** Páginas do PDF como imagens (o celular nem sempre mostra PDF dentro da página). */
const PdfPages: React.FC<{ data: Blob }> = ({ data }) => {
  const box = useRef<HTMLDivElement>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let cancel = false;
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await data.arrayBuffer()), verbosity: 0 }).promise;
        const width = Math.min(box.current?.clientWidth || 800, 900);
        for (let i = 1; i <= doc.numPages && !cancel; i++) {
          const page = await doc.getPage(i);
          const base = page.getViewport({ scale: 1 });
          const vp = page.getViewport({ scale: (width / base.width) * Math.min(window.devicePixelRatio || 1, 2) });
          const canvas = document.createElement('canvas');
          canvas.width = vp.width; canvas.height = vp.height;
          canvas.className = 'w-full h-auto bg-white shadow rounded mb-3';
          await page.render({ canvasContext: canvas.getContext('2d')!, viewport: vp, canvas } as never).promise;
          if (!cancel) box.current?.appendChild(canvas);
        }
      } catch { if (!cancel) setErro('Não foi possível mostrar o PDF aqui. Use o botão Baixar PDF.'); }
    })();
    return () => { cancel = true; };
  }, [data]);
  return <div ref={box}>{erro && <p className="text-xs text-red-600">{erro}</p>}</div>;
};

const Wrap: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-screen bg-slate-100 py-6 px-3">
    <div className="max-w-2xl mx-auto space-y-4">{children}</div>
    <p className="text-center text-[11px] text-slate-400 mt-6">Aprovação eletrônica da proposta · os dados de quem assina, a data, a hora e o IP ficam registrados</p>
  </div>
);
const Aviso: React.FC<{ titulo: string; texto: string; ok?: boolean }> = ({ titulo, texto, ok }) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center">
    {ok ? <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto mb-2" /> : <XCircle className="w-12 h-12 text-slate-400 mx-auto mb-2" />}
    <h1 className="text-lg font-black text-slate-900">{titulo}</h1>
    <p className="text-sm text-slate-600 mt-1">{texto}</p>
  </div>
);

export const QuoteApprovalPage: React.FC<{ token: string }> = ({ token }) => {
  const [info, setInfo] = useState<LinkInfo | null | undefined>(undefined);
  const [loadErr, setLoadErr] = useState('');
  const [pdf, setPdf] = useState<Blob | null>(null);
  const [verPdf, setVerPdf] = useState(false);
  const [nome, setNome] = useState('');
  const [doc, setDoc] = useState('');
  const [email, setEmail] = useState('');
  const [assinatura, setAssinatura] = useState<string | null>(null);
  const [aceite, setAceite] = useState(false);
  const [recusar, setRecusar] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState('');
  const [feito, setFeito] = useState<null | { status: 'aprovado' | 'recusado'; em: string; docHash: string }>(null);

  useEffect(() => {
    document.title = 'Aprovação da proposta';
    rpc<LinkInfo | null>('jvm_gestao_link_ver', { p_token: token })
      .then(setInfo)
      .catch(e => { console.warn('[aprovação]', e); setLoadErr(String(e?.message || e)); setInfo(null); });
  }, [token]);

  // aberto pelo botão do PDF (#assinar): vai direto para o formulário de assinatura
  useEffect(() => {
    if (info?.status !== 'pendente' || window.location.hash !== '#assinar') return;
    const t = setTimeout(() => document.getElementById('assinar')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    return () => clearTimeout(t);
  }, [info]);

  const carregarPdf = async () => {
    if (pdf) return pdf;
    const b64 = await rpc<string | null>('jvm_gestao_link_pdf', { p_token: token });
    if (!b64) throw new Error('PDF indisponível.');
    const blob = b64ToBlob(b64); setPdf(blob); return blob;
  };
  const abrirPdf = async () => { try { await carregarPdf(); setVerPdf(true); } catch (e) { setErro(String((e as Error).message)); } };
  const baixarPdf = async () => {
    try {
      const blob = await carregarPdf();
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `Proposta-${info?.numero || ''}.pdf`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { setErro(String((e as Error).message)); }
  };

  const responder = async (aprovar: boolean) => {
    setErro('');
    if (nome.trim().length < 3) { setErro('Informe o seu nome completo.'); return; }
    if (aprovar) {
      if (!docValido(doc)) { setErro('Informe um CPF ou CNPJ válido.'); return; }
      if (!assinatura) { setErro('Faça a sua assinatura no quadro.'); return; }
      if (!aceite) { setErro('Marque que leu e concorda com a proposta.'); return; }
    }
    setBusy(true);
    try {
      const r = await rpc<{ status: 'aprovado' | 'recusado'; respondidoEm: string; docHash: string }>('jvm_gestao_link_responder', {
        p_token: token, p_aprovar: aprovar, p_nome: nome.trim(), p_documento: doc, p_email: email.trim(),
        p_assinatura: aprovar ? assinatura : null, p_motivo: aprovar ? '' : motivo.trim(), p_navegador: navigator.userAgent.slice(0, 400)
      });
      setFeito({ status: r.status, em: r.respondidoEm, docHash: r.docHash });
    } catch (e) { setErro(String((e as Error).message)); } finally { setBusy(false); }
  };

  const s = info?.snapshot;
  const inp = 'w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500';

  if (info === undefined) return <Wrap><div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-slate-400" /></div></Wrap>;
  if (!info) return <Wrap><Aviso titulo="Link não encontrado" texto={loadErr ? 'Não foi possível abrir a proposta agora. Confira a internet e tente de novo em instantes; se continuar, fale com a empresa.' : 'Confira se o endereço está completo ou peça um novo link à empresa.'} /></Wrap>;

  const cabecalho = s && (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3">
      {s.empresa.logo && <img src={s.empresa.logo} alt="" className="h-12 max-w-[120px] object-contain" />}
      <div className="min-w-0">
        <div className="font-black text-slate-900 truncate">{s.empresa.nome}</div>
        <div className="text-[11px] text-slate-500">{[s.empresa.cnpj && `CNPJ ${fmtDoc(s.empresa.cnpj)}`, s.empresa.cidade].filter(Boolean).join(' · ')}</div>
        <div className="text-[11px] text-slate-500">{[s.empresa.telefone, s.empresa.email].filter(Boolean).join(' · ')}</div>
      </div>
    </div>
  );

  if (feito) {
    return (
      <Wrap>
        {cabecalho}
        <Aviso ok={feito.status === 'aprovado'} titulo={feito.status === 'aprovado' ? 'Proposta aprovada. Obrigado!' : 'Resposta enviada'}
          texto={feito.status === 'aprovado'
            ? `A proposta ${info.numero} foi aprovada e assinada por ${nome.trim()} em ${new Date(feito.em).toLocaleString('pt-BR')}. A empresa já recebe a aprovação.`
            : `A empresa foi avisada de que a proposta ${info.numero} não foi aprovada.`} />
        {info.temPdf && <div className="text-center"><button type="button" onClick={baixarPdf} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold"><Download className="w-4 h-4" /> Baixar a proposta</button></div>}
        <p className="text-center text-[10px] text-slate-400 break-all">Código da proposta: {feito.docHash}</p>
      </Wrap>
    );
  }
  if (info.status === 'cancelado') return <Wrap><Aviso titulo="Link cancelado" texto="Esta proposta foi atualizada ou cancelada pela empresa. Peça o link novo." /></Wrap>;
  if (info.status === 'aprovado') return <Wrap>{cabecalho}<Aviso ok titulo="Proposta já aprovada" texto={`A proposta ${info.numero} foi aprovada por ${info.nome || 'o cliente'}${info.respondidoEm ? ` em ${new Date(info.respondidoEm).toLocaleString('pt-BR')}` : ''}.`} /></Wrap>;
  if (info.status === 'recusado') return <Wrap>{cabecalho}<Aviso titulo="Proposta recusada" texto={`A proposta ${info.numero} já foi respondida. Fale com a empresa se quiser rever.`} /></Wrap>;
  if (info.status === 'expirado') return <Wrap>{cabecalho}<Aviso titulo="Proposta vencida" texto={`A validade da proposta ${info.numero} terminou em ${dateBr(info.expiraEm)}. Peça uma proposta atualizada à empresa.`} /></Wrap>;
  if (!s) return <Wrap><Aviso titulo="Proposta indisponível" texto="Peça um novo link à empresa." /></Wrap>;

  return (
    <Wrap>
      {cabecalho}
      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Proposta {s.numero}</div>
        {s.titulo && <h1 className="text-lg font-black text-slate-900 mt-0.5">{s.titulo}</h1>}
        {s.cliente && <div className="text-sm text-slate-600">Para: <b>{s.cliente}</b></div>}
        <div className="mt-3 rounded-xl bg-emerald-50 border border-emerald-200 p-3">
          <div className="text-[11px] text-emerald-800">Valor total</div>
          <div className="text-2xl font-black text-emerald-900">{money(s.total)}</div>
        </div>
        <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
          {s.pagamento && <div className="sm:col-span-2"><dt className="text-[11px] text-slate-500">Pagamento</dt><dd className="text-slate-800">{s.pagamento}</dd></div>}
          {s.prazoExecucao && <div><dt className="text-[11px] text-slate-500">Prazo de execução</dt><dd className="text-slate-800">{s.prazoExecucao}</dd></div>}
          <div><dt className="text-[11px] text-slate-500">Emitida em / válida até</dt><dd className="text-slate-800">{dateBr(s.emitidoEm)} · {dateBr(s.validoAte)}</dd></div>
        </dl>
        {info.temPdf && (
          <div className="mt-4 flex flex-wrap gap-2">
            {!verPdf && <button type="button" onClick={abrirPdf} className="inline-flex items-center gap-2 rounded-xl bg-[#0A2540] text-white px-4 py-2 text-sm font-semibold"><FileText className="w-4 h-4" /> Ver a proposta completa</button>}
            <button type="button" onClick={baixarPdf} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold"><Download className="w-4 h-4" /> Baixar PDF</button>
          </div>
        )}
      </div>
      {verPdf && pdf && <div className="bg-slate-200 rounded-2xl p-2 sm:p-3"><PdfPages data={pdf} /></div>}

      <div id="assinar" className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 scroll-mt-3">
        <h2 className="font-black text-slate-900">{recusar ? 'Recusar a proposta' : 'Aprovar e assinar'}</h2>
        <label className="block"><span className="text-xs font-semibold text-slate-600">Nome completo</span>
          <input className={inp} value={nome} onChange={e => setNome(e.target.value)} autoComplete="name" /></label>
        {!recusar && <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block"><span className="text-xs font-semibold text-slate-600">CPF ou CNPJ</span>
              <input className={inp} value={doc} onChange={e => setDoc(e.target.value)} onBlur={() => setDoc(fmtDoc(doc))} inputMode="numeric" /></label>
            <label className="block"><span className="text-xs font-semibold text-slate-600">E-mail (opcional)</span>
              <input className={inp} type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" /></label>
          </div>
          <div><span className="text-xs font-semibold text-slate-600">Assinatura</span><SignaturePad onChange={setAssinatura} /></div>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-1 w-4 h-4" checked={aceite} onChange={e => setAceite(e.target.checked)} />
            <span>Li a proposta {s.numero}, no valor de {money(s.total)}, e concordo com o serviço, o valor e as condições.</span>
          </label>
        </>}
        {recusar && <label className="block"><span className="text-xs font-semibold text-slate-600">Motivo (opcional)</span>
          <textarea className={inp} rows={3} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ex.: preço, prazo, escolhemos outra empresa..." /></label>}
        {erro && <p className="text-sm text-red-600">{erro}</p>}
        {!recusar ? (
          <div className="flex flex-col sm:flex-row gap-2">
            <button type="button" disabled={busy} onClick={() => responder(true)} className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-3 font-bold disabled:opacity-60">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />} Aprovar a proposta
            </button>
            <button type="button" disabled={busy} onClick={() => { setRecusar(true); setErro(''); }} className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-600">Não aprovar</button>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row gap-2">
            <button type="button" disabled={busy} onClick={() => responder(false)} className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 hover:bg-red-700 text-white py-3 font-bold disabled:opacity-60">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-5 h-5" />} Confirmar que não aprovo
            </button>
            <button type="button" disabled={busy} onClick={() => { setRecusar(false); setErro(''); }} className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-600">Voltar</button>
          </div>
        )}
      </div>
    </Wrap>
  );
};

export default QuoteApprovalPage;
