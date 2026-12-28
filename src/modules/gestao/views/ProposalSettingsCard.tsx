/** Configurações da proposta completa: registros da empresa, responsável técnico, "Quem somos" e imagens. */
import React, { useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { active, removeRecord, upsertRecord } from '../repository';
import type { ProposalAsset, ProposalAssetKind, ProposalSettings } from '../types';
import { fotoReduzida } from './ServiceInstruments';
import { btnIcon, btnSecondary, cardCls, confirmAsk, Field, inputCls, notifyError } from './ui';

const KIND_SIZE: Record<ProposalAssetKind, [number, number]> = { timbrado: [1240, 0.85], portfolio: [900, 0.8], cliente: [400, 0.85], logo: [600, 0.92] };

const AssetGroup: React.FC<{ tipo: ProposalAssetKind; titulo: string; ajuda: string; unico?: boolean; legenda?: boolean }> = ({ tipo, titulo, ajuda, unico, legenda }) => {
  const [, force] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const items = active('proposalAssets').filter(a => a.tipo === tipo).sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    try {
      const [max, q] = KIND_SIZE[tipo];
      if (unico) items.forEach(a => removeRecord('proposalAssets', a.id));
      let ordem = unico ? 0 : items.length;
      for (const f of Array.from(unico ? [files[0]] : files)) {
        upsertRecord('proposalAssets', { tipo, imagem: await fotoReduzida(f, max, q), ordem: ordem++ } as Partial<ProposalAsset>);
      }
      force(n => n + 1);
    } catch (e) { notifyError(e); }
  };
  const del = async (a: ProposalAsset) => {
    if (!(await confirmAsk('Remover esta imagem da proposta?'))) return;
    removeRecord('proposalAssets', a.id); force(n => n + 1);
  };
  return (
    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div><h4 className="font-bold text-xs text-slate-800">{titulo}</h4><p className="text-[11px] text-slate-500">{ajuda}</p></div>
        <button type="button" className={btnSecondary} onClick={() => file.current?.click()}><ImagePlus className="w-4 h-4" /> {unico && items.length ? 'Trocar' : 'Inserir'}</button>
        <input ref={file} type="file" accept="image/*" multiple={!unico} className="hidden" onChange={e => { add(e.target.files); e.target.value = ''; }} />
      </div>
      {items.length === 0 ? <p className="text-[11px] text-slate-400">Nenhuma imagem.</p> : (
        <div className="flex flex-wrap gap-2">
          {items.map(a => (
            <div key={a.id} className="w-28 rounded-lg border border-slate-200 bg-white p-1">
              <img src={a.imagem} alt={a.legenda || titulo} className={`w-full ${unico ? 'h-36' : 'h-20'} object-contain`} />
              {legenda && <input className="w-full text-[10px] border-t border-slate-100 mt-1 px-1 py-0.5" placeholder="Legenda" defaultValue={a.legenda || ''}
                onBlur={e => { if ((a.legenda || '') !== e.target.value) upsertRecord('proposalAssets', { ...a, legenda: e.target.value }); }} />}
              <button type="button" className={`${btnIcon} w-full justify-center`} onClick={() => del(a)} aria-label="Remover imagem"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const ProposalSettingsCard: React.FC<{ value: ProposalSettings; onChange: (p: Partial<ProposalSettings>) => void }> = ({ value: v, onChange }) => {
  const inp = (k: keyof ProposalSettings, label: string, ph = '', cls = '') => (
    <Field label={label} className={cls}><input className={inputCls} value={v[k] || ''} placeholder={ph} onChange={e => onChange({ [k]: e.target.value })} /></Field>
  );
  return (
    <div className={`${cardCls} p-4 mb-4`}>
      <h3 className="font-bold text-sm mb-1">Propostas (simplificada e completa)</h3>
      <p className="text-xs text-slate-500 mb-3">A proposta simplificada usa logo, endereço, contatos e responsável técnico de Configurações e Backup (os mesmos dos laudos). Os campos abaixo são da proposta completa. As imagens são salvas na hora; os textos, ao clicar em Salvar.</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
        {inp('inscricaoEstadual', 'Inscrição estadual')}
        {inp('cep', 'CEP')}
        {inp('creaEmpresa', 'Registro da empresa no CREA', 'Ex.: 16020')}
        {inp('responsavelTecnico', 'Responsável técnico', 'Ex.: João Carlos E. G. Nunes')}
        {inp('responsavelTitulo', 'Título', 'Ex.: Eng. Eletricista')}
        {inp('creaResponsavel', 'CREA do responsável', 'Ex.: 24481/D-DF')}
        <Field label="Outros registros (um por linha)" className="sm:col-span-3">
          <textarea rows={2} className={`${inputCls} resize-y`} value={v.outrosRegistros || ''} placeholder="Cadastro Bombeiro-DF: CED EMP-S/421-23" onChange={e => onChange({ outrosRegistros: e.target.value })} />
        </Field>
        <Field label="Frase padrão ao fim do objetivo" className="sm:col-span-3">
          <textarea rows={2} className={`${inputCls} resize-y`} value={v.objetivoPadrao || ''} placeholder="Os serviços serão realizados em conformidade com as normas técnicas e boas práticas de engenharia, em atendimento às normas de segurança do trabalho." onChange={e => onChange({ objetivoPadrao: e.target.value })} />
        </Field>
        <Field label="Quem somos" className="sm:col-span-3">
          <textarea rows={6} className={`${inputCls} resize-y`} value={v.quemSomos || ''} placeholder="Apresentação da empresa (vai na última página). Separe os parágrafos com uma linha em branco." onChange={e => onChange({ quemSomos: e.target.value })} />
        </Field>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <AssetGroup tipo="timbrado" unico titulo="Papel timbrado" ajuda="Imagem A4 de fundo de todas as páginas (logo, faixas e contatos). Sem ela, usa o cabeçalho azul." />
        <AssetGroup tipo="portfolio" legenda titulo="Serviços executados" ajuda="Fotos de trabalhos já realizados." />
        <AssetGroup tipo="cliente" titulo="Clientes atendidos" ajuda="Logos dos clientes." />
      </div>
    </div>
  );
};
