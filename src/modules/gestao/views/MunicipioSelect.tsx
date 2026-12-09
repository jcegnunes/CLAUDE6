/** Escolha de município por UF e nome (guarda o código IBGE de 7 dígitos). */
import React, { useEffect, useState } from 'react';
import { municipiosDaUf, ufDoCodigo, UFS, type Municipio } from '../nfse/municipios';
import { inputCls } from './ui';

export const MunicipioSelect: React.FC<{ value: string; onChange: (codigo: string) => void; disabled?: boolean }> = ({ value, onChange, disabled }) => {
  const [uf, setUf] = useState(ufDoCodigo(value) || 'DF');
  const [lista, setLista] = useState<Municipio[] | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => { const u = ufDoCodigo(value); if (u && u !== uf) setUf(u); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let vivo = true;
    setLista(null); setErro(false);
    municipiosDaUf(uf).then(l => { if (vivo) setLista(l); }).catch(() => { if (vivo) setErro(true); });
    return () => { vivo = false; };
  }, [uf]);

  if (erro) {
    return (
      <div>
        <input className={inputCls} inputMode="numeric" maxLength={7} placeholder="Código IBGE (7 dígitos)" value={value} disabled={disabled} onChange={e => onChange(e.target.value.replace(/\D/g, ''))} />
        <p className="text-[10px] text-amber-600 mt-0.5">Sem acesso à lista do IBGE: digite o código do município.</p>
      </div>
    );
  }
  const naLista = !!lista?.some(m => m.codigo === value);
  return (
    <div className="flex gap-1.5">
      <div className="w-[4.75rem] shrink-0">
        <select className={inputCls} aria-label="UF" value={uf} disabled={disabled} onChange={e => setUf(e.target.value)}>
          {UFS.map(u => <option key={u} value={u}>{u}</option>)}
        </select>
      </div>
      <div className="min-w-0 flex-1">
        <select className={inputCls} aria-label="Município" value={naLista ? value : ''} disabled={disabled || !lista}
        onChange={e => onChange(e.target.value)} title={value ? `IBGE ${value}` : undefined}>
        <option value="">{lista ? 'Escolha o município...' : 'Carregando...'}</option>
          {lista?.map(m => <option key={m.codigo} value={m.codigo}>{m.nome}</option>)}
        </select>
      </div>
    </div>
  );
};
