/** Peças visuais do módulo Gestão (mesmo padrão do módulo Treinamentos). */
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { subscribe } from '../repository';
import { dataVersion } from '../store';
import { round2 } from '../rules';

export const inputCls = 'w-full p-2 border border-slate-300 rounded-xl bg-white text-xs text-slate-900 focus:ring-2 focus:ring-blue-500 focus:outline-none disabled:bg-slate-100';
/** Campo sem largura total (para usar com w-40, w-64...). */
export const inputSm = inputCls.replace('w-full ', '');
export const labelCls = 'block font-bold text-slate-700 mb-1 text-xs';
export const btnPrimary = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-colors';
export const btnSecondary = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-semibold rounded-xl transition-colors';
export const btnDanger = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white border border-red-200 hover:bg-red-50 text-red-700 text-xs font-semibold rounded-xl transition-colors';
export const btnSuccess = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-colors';
export const btnIcon = 'p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-800';
export const cardCls = 'bg-white rounded-2xl border border-slate-200 shadow-sm';
export const thCls = 'text-left px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-slate-500 bg-slate-50 border-b border-slate-200';
export const tdCls = 'px-3 py-2 text-xs text-slate-700 border-b border-slate-100 align-middle';

/** Re-renderiza a tela quando qualquer dado do módulo muda. */
export function useGestaoData(): number {
  return useSyncExternalStore(subscribe, dataVersion, dataVersion);
}

export const Field: React.FC<{ label: string; children: React.ReactNode; className?: string; hint?: string }> = ({ label, children, className, hint }) => (
  <label className={`block ${className || ''}`}>
    <span className={labelCls}>{label}</span>
    {children}
    {hint && <span className="block text-[10px] text-slate-400 mt-0.5">{hint}</span>}
  </label>
);

/** Janelas abertas, na ordem (a última é a de cima). */
const openModals: object[] = [];

/** headerActions: botões no topo, ao lado do título (ex.: "Cadastrar cliente" no orçamento) */
export const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; size?: 'md' | 'lg' | 'xl'; headerActions?: React.ReactNode }> = ({ title, onClose, children, footer, size = 'md', headerActions }) => {
  // Esc fecha só a janela de cima (ex.: cadastro de cliente aberto sobre o orçamento)
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const me = {};
    openModals.push(me);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && openModals[openModals.length - 1] === me) closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); const i = openModals.indexOf(me); if (i >= 0) openModals.splice(i, 1); };
  }, []);
  const w = size === 'xl' ? 'sm:max-w-6xl' : size === 'lg' ? 'sm:max-w-4xl' : 'sm:max-w-xl';
  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/50 flex items-end sm:items-center justify-center sm:p-4">
      <div className={`bg-white w-full ${w} max-h-[94vh] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-2xl`} role="dialog" aria-label={title}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
          <h3 className="font-bold text-sm text-slate-900">{title}</h3>
          <div className="flex items-center gap-2">
            {headerActions}
            <button type="button" onClick={onClose} className={btnIcon} aria-label="Fechar"><X className="w-4 h-4" /></button>
          </div>
        </div>
        <div className="p-4 overflow-y-auto flex-1">{children}</div>
        {footer && <div className="px-4 py-3 border-t border-slate-200 flex flex-wrap justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{ icon: React.ElementType; title: string; text?: string; action?: React.ReactNode }> = ({ icon: Icon, title, text, action }) => (
  <div className={`${cardCls} p-8 text-center`}>
    <Icon className="w-10 h-10 text-slate-300 mx-auto mb-2" />
    <p className="font-bold text-sm text-slate-700">{title}</p>
    {text && <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">{text}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const PageHeader: React.FC<{ title: string; subtitle?: string; actions?: React.ReactNode }> = ({ title, subtitle, actions }) => (
  <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
    <div>
      <h1 className="text-lg font-extrabold text-slate-900">{title}</h1>
      {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </div>
);

const BADGE: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  red: 'bg-red-50 text-red-700 border-red-200',
  blue: 'bg-blue-50 text-blue-700 border-blue-200',
  slate: 'bg-slate-100 text-slate-600 border-slate-300',
  violet: 'bg-violet-50 text-violet-700 border-violet-200',
  orange: 'bg-orange-50 text-orange-700 border-orange-200'
};
export const Badge: React.FC<{ color: keyof typeof BADGE | string; children: React.ReactNode }> = ({ color, children }) => (
  <span className={`inline-block whitespace-nowrap px-2 py-0.5 rounded-full border text-[10px] font-bold ${BADGE[color] || BADGE.slate}`}>{children}</span>
);

export const StatCard: React.FC<{ label: string; value: string; hint?: string; tone?: 'green' | 'red' | 'blue' | 'amber' | 'slate'; icon?: React.ElementType; onClick?: () => void }> = ({ label, value, hint, tone = 'slate', icon: Icon, onClick }) => {
  const tones = { green: 'text-emerald-700', red: 'text-red-700', blue: 'text-blue-700', amber: 'text-amber-700', slate: 'text-slate-900' };
  return (
    <button type="button" onClick={onClick} disabled={!onClick} className={`${cardCls} p-4 text-left w-full ${onClick ? 'hover:border-blue-300 cursor-pointer' : 'cursor-default'}`}>
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</span>
        {Icon && <Icon className="w-4 h-4 text-slate-400" />}
      </div>
      <div className={`text-xl font-extrabold mt-1 ${tones[tone]}`}>{value}</div>
      {hint && <div className="text-[10px] text-slate-500 mt-0.5">{hint}</div>}
    </button>
  );
};

/** Campo de valor em reais: aceita "1.234,56"; mostra formatado ao sair. */
export const MoneyInput: React.FC<{ value: number; onChange: (n: number) => void; className?: string; disabled?: boolean; placeholder?: string; autoFocus?: boolean }> = ({ value, onChange, className, disabled, placeholder, autoFocus }) => {
  const fmt = (n: number) => (Number.isFinite(n) ? n : 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const [text, setText] = useState(fmt(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(fmt(value)); }, [value, focused]);
  return (
    <input
      type="text" inputMode="decimal" disabled={disabled} placeholder={placeholder} autoFocus={autoFocus}
      className={`${inputCls} text-right ${className || ''}`}
      value={text}
      onFocus={e => { setFocused(true); setTimeout(() => e.target.select(), 0); }}
      onBlur={() => { setFocused(false); setText(fmt(value)); }}
      onChange={e => {
        setText(e.target.value);
        const t = e.target.value.replace(/[R$\s]/g, '');
        const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
        onChange(Number.isFinite(n) ? round2(n) : 0);
      }}
    />
  );
};

export const NumberInput: React.FC<{ value: number; onChange: (n: number) => void; className?: string; step?: number; min?: number }> = ({ value, onChange, className, step = 1, min }) => (
  <input type="number" step={step} min={min} className={`${inputCls} text-right ${className || ''}`} value={Number.isFinite(value) ? value : 0}
    onChange={e => onChange(e.target.value === '' ? 0 : Number(e.target.value))} />
);

// ------------------------------------------------------- avisos e confirmação
type Toast = { id: number; kind: 'ok' | 'error'; text: string };
type Ask = { text: string; detail?: string; okLabel: string; cancelLabel?: string; danger?: boolean; resolve: (v: boolean) => void };
let pushToast: (t: Omit<Toast, 'id'>) => void = () => {};
let pushAsk: (a: Ask) => void = () => {};
type LossAsk = { text: string; options: string[]; resolve: (v: { motivo: string; obs?: string } | null) => void };
let pushLoss: (a: LossAsk) => void = () => {};

/** Pede o motivo da perda (lista + observação). null = cancelou. */
export function askLossReason(text: string, options: string[]): Promise<{ motivo: string; obs?: string } | null> {
  return new Promise(resolve => pushLoss({ text, options, resolve }));
}

export function notify(text: string, kind: 'ok' | 'error' = 'ok'): void { pushToast({ text, kind }); }
export function notifyError(err: unknown, prefix = 'Não foi possível concluir'): void {
  notify(`${prefix}: ${err instanceof Error ? err.message : String(err)}`, 'error');
}
/** Confirmação dentro da página (sem window.confirm). */
export function confirmAsk(text: string, opts?: { detail?: string; okLabel?: string; cancelLabel?: string; danger?: boolean }): Promise<boolean> {
  return new Promise(resolve => pushAsk({ text, detail: opts?.detail, okLabel: opts?.okLabel || 'Confirmar', cancelLabel: opts?.cancelLabel, danger: opts?.danger, resolve }));
}

export const FeedbackHost: React.FC = () => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [loss, setLoss] = useState<LossAsk | null>(null);
  const [motivo, setMotivo] = useState('');
  const [obs, setObs] = useState('');
  useEffect(() => {
    let seq = 0;
    pushToast = t => {
      const id = ++seq;
      setToasts(list => [...list, { ...t, id }]);
      setTimeout(() => setToasts(list => list.filter(x => x.id !== id)), t.kind === 'error' ? 7000 : 3500);
    };
    pushAsk = a => setAsk(a);
    pushLoss = a => { setMotivo(''); setObs(''); setLoss(a); };
    return () => { pushToast = () => {}; pushAsk = () => {}; pushLoss = () => {}; };
  }, []);
  const close = (v: boolean) => { ask?.resolve(v); setAsk(null); };
  const closeLoss = (ok: boolean) => { loss?.resolve(ok && motivo ? { motivo, obs: obs.trim() || undefined } : null); setLoss(null); };
  return (
    <>
      <div className="fixed bottom-4 right-4 z-[80] flex flex-col gap-2 max-w-sm no-print">
        {toasts.map(t => (
          <div key={t.id} className={`flex items-start gap-2 px-3 py-2 rounded-xl shadow-lg text-xs font-semibold border ${t.kind === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
            {t.kind === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
      {ask && (
        <div className="fixed inset-0 z-[90] bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-5" role="alertdialog">
            <p className="font-bold text-sm text-slate-900">{ask.text}</p>
            {ask.detail && <p className="text-xs text-slate-500 mt-2 whitespace-pre-line">{ask.detail}</p>}
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className={btnSecondary} onClick={() => close(false)}>{ask.cancelLabel || 'Cancelar'}</button>
              <button type="button" autoFocus className={ask.danger ? 'inline-flex items-center px-3 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl' : btnPrimary} onClick={() => close(true)}>{ask.okLabel}</button>
            </div>
          </div>
        </div>
      )}
      {loss && (
        <div className="fixed inset-0 z-[90] bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-5" role="alertdialog">
            <p className="font-bold text-sm text-slate-900 mb-3">{loss.text}</p>
            <span className={labelCls}>Motivo da perda</span>
            <select autoFocus className={inputCls} value={motivo} onChange={e => setMotivo(e.target.value)}>
              <option value="">Escolha…</option>
              {loss.options.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
            <span className={`${labelCls} mt-3`}>Detalhes (opcional)</span>
            <textarea rows={2} className={inputCls} value={obs} onChange={e => setObs(e.target.value)} placeholder="Ex.: concorrente fechou por R$ 12 mil; pediu prazo de 5 dias" />
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className={btnSecondary} onClick={() => closeLoss(false)}>Cancelar</button>
              <button type="button" disabled={!motivo} className="inline-flex items-center px-3 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl" onClick={() => closeLoss(true)}>Marcar como perdido</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

/** Filtro de texto simples (ignora acentos e maiúsculas). */
export function matches(q: string, ...fields: Array<string | undefined>): boolean {
  if (!q.trim()) return true;
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const nq = norm(q.trim());
  return fields.some(f => f && norm(f).includes(nq));
}

export const SearchBox: React.FC<{ value: string; onChange: (s: string) => void; placeholder?: string }> = ({ value, onChange, placeholder }) => (
  <input className={`${inputCls} max-w-xs`} placeholder={placeholder || 'Buscar...'} value={value} onChange={e => onChange(e.target.value)} />
);

export const Table: React.FC<{ head: React.ReactNode; children: React.ReactNode; foot?: React.ReactNode }> = ({ head, children, foot }) => (
  <div className={`${cardCls} overflow-x-auto`}>
    <table className="w-full min-w-[640px]">
      <thead><tr>{head}</tr></thead>
      <tbody>{children}</tbody>
      {foot && <tfoot>{foot}</tfoot>}
    </table>
  </div>
);
