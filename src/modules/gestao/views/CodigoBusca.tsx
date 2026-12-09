/**
 * Campo de código com busca: digite o número ou uma palavra e escolha na
 * lista (base oficial da NFS-e). Também aceita o código digitado direto.
 */
import React, { useEffect, useRef, useState } from 'react';
import { carregarCodigos, codigosCarregados, type CodigoOpcao, type CodigosBase } from '../nfse/codigos';
import { inputCls } from './ui';

interface Props {
  value: string;
  onChange: (codigo: string, opcao?: CodigoOpcao) => void;
  buscar: (b: CodigosBase, q: string) => CodigoOpcao[];
  /** descrição do código atual (mostrada abaixo do campo) */
  descrever?: (b: CodigosBase, codigo: string) => string | undefined;
  formatar?: (codigo: string) => string;
  maxLength: number;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  /** abre a lista alinhada à direita do campo (campos no lado direito da tela) */
  alinharDireita?: boolean | 'sm';
}

export const CodigoBusca: React.FC<Props> = ({ value, onChange, buscar, descrever, formatar = c => c, maxLength, placeholder, disabled, className, ariaLabel, alinharDireita }) => {
  const [base, setBase] = useState<CodigosBase | null>(codigosCarregados());
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState(value);
  const [ativo, setAtivo] = useState(0);
  const listaRef = useRef<HTMLUListElement>(null);

  useEffect(() => { if (!aberto) setTexto(value); }, [value, aberto]);
  useEffect(() => { if (!base && value) carregarCodigos().then(setBase).catch(() => undefined); }, [base, value]);

  const opcoes = aberto && base ? buscar(base, texto === value ? '' : texto) : [];
  const desc = base && value ? descrever?.(base, value) : undefined;

  const escolher = (o: CodigoOpcao) => { onChange(o.codigo, o); setTexto(o.codigo); setAberto(false); };
  const abrir = () => { setAberto(true); setAtivo(0); if (!base) carregarCodigos().then(setBase).catch(() => undefined); };

  useEffect(() => { listaRef.current?.children[ativo]?.scrollIntoView({ block: 'nearest' }); }, [ativo]);

  return (
    <div className={`relative ${className || ''}`}>
      <input
        className={inputCls} value={texto} placeholder={placeholder} disabled={disabled} aria-label={ariaLabel} autoComplete="off"
        role="combobox" aria-expanded={aberto} title={desc}
        onFocus={e => { abrir(); e.currentTarget.select(); }}
        onBlur={() => { setAberto(false); setTexto(value); }}
        onChange={e => {
          const t = e.target.value;
          setTexto(t); setAtivo(0); if (!aberto) abrir();
          // código digitado direto (só números) já vale, mesmo sem escolher na lista
          if (/^\d*$/.test(t) && t.length <= maxLength) onChange(t);
        }}
        onKeyDown={e => {
          if (!aberto) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setAtivo(i => Math.min(i + 1, opcoes.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAtivo(i => Math.max(i - 1, 0)); }
          else if (e.key === 'Enter' && opcoes[ativo]) { e.preventDefault(); escolher(opcoes[ativo]); }
          else if (e.key === 'Escape') { setAberto(false); setTexto(value); }
        }}
      />
      {desc && !aberto && <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-2" title={desc}>{desc}</p>}
      {aberto && (
        <ul ref={listaRef} role="listbox" className={`absolute z-50 ${alinharDireita === 'sm' ? 'left-0 sm:left-auto sm:right-0' : alinharDireita ? 'right-0' : 'left-0'} mt-1 w-[min(24rem,75vw)] max-h-72 overflow-auto rounded-xl border border-slate-200 bg-white shadow-lg text-xs`}>
          {!base && <li className="px-3 py-2 text-slate-400">Carregando a tabela oficial…</li>}
          {base && opcoes.length === 0 && <li className="px-3 py-2 text-slate-400">Nada encontrado. Digite parte do número ou uma palavra.</li>}
          {opcoes.map((o, i) => (
            <li key={`${o.codigo}-${i}`} role="option" aria-selected={i === ativo}
              className={`px-3 py-1.5 cursor-pointer border-b border-slate-50 ${i === ativo ? 'bg-blue-50' : 'hover:bg-slate-50'}`}
              onMouseDown={e => { e.preventDefault(); escolher(o); }} onMouseEnter={() => setAtivo(i)}>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-800 whitespace-nowrap">{formatar(o.codigo)}</span>
                {o.detalhe && /^CST /.test(o.detalhe) && <span className="text-[10px] text-slate-500">{o.detalhe}</span>}
                {o.sugerido && <span className="ml-auto text-[10px] font-semibold text-emerald-700 bg-emerald-50 rounded px-1.5">indicado p/ o serviço</span>}
              </div>
              <div className="text-slate-600 line-clamp-2">{o.descricao}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
