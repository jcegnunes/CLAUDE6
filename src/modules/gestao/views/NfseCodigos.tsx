/**
 * Códigos fiscais do serviço com busca na base oficial: tributação nacional,
 * NBS e IBS/CBS (indicador da operação, CST e classificação tributária).
 * Ao escolher o serviço/NBS, preenche o que a tabela de correlação indica.
 */
import React from 'react';
import {
  buscarClassificacoes, buscarIndicadores, buscarNbs, buscarServicos, carregarCodigos, completar, cstDe, fmtNbs, fmtTribNac
} from '../nfse/codigos';
import { CodigoBusca } from './CodigoBusca';
import { Field, inputCls } from './ui';

export interface NfseCodigosValor { cTribNac: string; cNBS?: string; cIndOp?: string; cstIbsCbs?: string; cClassTrib?: string }

export const NfseCodigos: React.FC<{ value: NfseCodigosValor; onChange: (p: Partial<NfseCodigosValor>) => void; className?: string; disabled?: boolean; semIbsCbs?: boolean }> = ({ value: v, onChange, className, disabled, semIbsCbs }) => {
  const comCompletar = async (p: Partial<NfseCodigosValor>) => {
    const novo = { ...v, ...p };
    onChange(p);
    try {
      const b = await carregarCodigos();
      const extra = completar(b, novo);
      if (Object.keys(extra).length) onChange({ ...p, ...extra });
    } catch { /* sem base: segue só com o que foi digitado */ }
  };
  return (
    <div className={`grid grid-cols-2 sm:grid-cols-12 gap-2 ${className || ''}`}>
      <Field label="Cód. tributação nacional" className="col-span-1 sm:col-span-3">
        <CodigoBusca value={v.cTribNac} maxLength={6} placeholder="Número ou palavra" ariaLabel="Código de tributação nacional" disabled={disabled}
          buscar={buscarServicos} formatar={fmtTribNac} descrever={(b, c) => b.servicos.find(s => s.codigo === c)?.descricao}
          onChange={(c, o) => (o ? comCompletar({ cTribNac: c, cNBS: '', cIndOp: '', cClassTrib: '', cstIbsCbs: '' }) : onChange({ cTribNac: c }))} />
      </Field>
      <Field label="NBS" className="col-span-1 sm:col-span-3">
        <CodigoBusca value={v.cNBS || ''} maxLength={9} placeholder="Número ou palavra" ariaLabel="Código NBS" disabled={disabled}
          buscar={(b, q) => buscarNbs(b, q, v.cTribNac)} formatar={fmtNbs} descrever={(b, c) => b.nbs.find(s => s.codigo === c)?.descricao}
          onChange={(c, o) => (o ? comCompletar({ cNBS: c, cIndOp: '', cClassTrib: '', cstIbsCbs: '' }) : onChange({ cNBS: c }))} />
      </Field>
      {!semIbsCbs && <>
      <Field label="IBS/CBS cIndOp" className="col-span-1 sm:col-span-2">
        <CodigoBusca value={v.cIndOp || ''} maxLength={6} placeholder="Ex. 050101" ariaLabel="Indicador da operação" disabled={disabled} alinharDireita="sm"
          buscar={(b, q) => buscarIndicadores(b, q, v.cTribNac, v.cNBS)} descrever={(b, c) => b.indicadores.get(c)}
          onChange={c => onChange({ cIndOp: c })} />
      </Field>
      <Field label="cClassTrib" className="col-span-1 sm:col-span-3">
        <CodigoBusca value={v.cClassTrib || ''} maxLength={6} placeholder="Ex. 000001" ariaLabel="Classificação tributária" disabled={disabled} alinharDireita
          buscar={(b, q) => buscarClassificacoes(b, q, v.cTribNac, v.cNBS)} descrever={(b, c) => b.classificacoes.get(c)}
          onChange={c => onChange(/^\d{6}$/.test(c) ? { cClassTrib: c, cstIbsCbs: cstDe(c) } : { cClassTrib: c })} />
      </Field>
      <Field label="CST" className="col-span-2 sm:col-span-1">
        <input className={inputCls} inputMode="numeric" maxLength={3} placeholder="000" aria-label="CST do IBS/CBS" disabled={disabled}
          value={v.cstIbsCbs || ''} onChange={e => onChange({ cstIbsCbs: e.target.value.replace(/\D/g, '') })} />
      </Field>
      </>}
    </div>
  );
};
