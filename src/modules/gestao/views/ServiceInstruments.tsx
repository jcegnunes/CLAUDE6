/** Catálogo de serviços: instrumentos utilizados (foto, nome e descrição). */
import React, { useRef } from 'react';
import { ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { newId } from '../rules';
import type { ServiceInstrument } from '../types';
import { btnIcon, btnSecondary, inputCls, notifyError } from './ui';

/** Reduz a foto (lado maior até 480 px, JPEG) para caber no registro e sincronizar. */
export function fotoReduzida(file: File, max = 480, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) { reject(new Error('Escolha um arquivo de imagem (JPG, PNG...).')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      const ctx = c.getContext('2d');
      if (!ctx) { URL.revokeObjectURL(url); reject(new Error('Não foi possível ler a imagem.')); return; }
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não foi possível ler a imagem.')); };
    img.src = url;
  });
}

const InstrumentCard: React.FC<{ i: ServiceInstrument; onChange: (p: Partial<ServiceInstrument>) => void; onRemove: () => void }> = ({ i, onChange, onRemove }) => {
  const file = useRef<HTMLInputElement>(null);
  const pick = async (f?: File) => {
    if (!f) return;
    try { onChange({ imagem: await fotoReduzida(f) }); } catch (e) { notifyError(e); }
  };
  return (
    <div className="flex gap-3 p-2 rounded-xl border border-slate-200 bg-white">
      <div className="relative shrink-0">
        <button type="button" onClick={() => file.current?.click()} title={i.imagem ? 'Trocar a foto' : 'Inserir foto do equipamento'}
          className="w-24 h-24 rounded-lg border border-dashed border-slate-300 bg-slate-50 flex flex-col items-center justify-center text-[10px] text-slate-500 overflow-hidden hover:border-blue-400">
          {i.imagem ? <img src={i.imagem} alt={i.nome || 'Instrumento'} className="w-full h-full object-contain" /> : <><ImagePlus className="w-6 h-6 mb-1" />Foto</>}
        </button>
        {i.imagem && <button type="button" className="absolute -top-1.5 -right-1.5 bg-white border border-slate-300 rounded-full p-0.5" title="Remover a foto" onClick={() => onChange({ imagem: undefined })}><X className="w-3 h-3" /></button>}
        <input ref={file} type="file" accept="image/*" className="hidden" onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      <div className="flex-1 min-w-0 space-y-1.5">
        <input className={`${inputCls} font-semibold`} value={i.ensaio || ''} onChange={e => onChange({ ensaio: e.target.value })} placeholder="Ensaio (ex.: Ensaio da Resistência de Isolação dos componentes)" />
        <textarea rows={2} className={`${inputCls} resize-y`} value={i.ensaioDescricao || ''} onChange={e => onChange({ ensaioDescricao: e.target.value })} placeholder="O que o ensaio verifica (ex.: aplica 5 kV nos equipamentos para verificar falhas de isolação...)" />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-1.5">
          <input className={`${inputCls} sm:col-span-2`} value={i.nome} onChange={e => onChange({ nome: e.target.value })} placeholder="Equipamento (ex.: Megômetro de 5 kV)" />
          <input className={inputCls} value={i.modelo || ''} onChange={e => onChange({ modelo: e.target.value })} placeholder="Modelo" />
          <input className={inputCls} value={i.marca || ''} onChange={e => onChange({ marca: e.target.value })} placeholder="Marca" />
        </div>
        <input className={inputCls} value={i.descricao || ''} onChange={e => onChange({ descricao: e.target.value })} placeholder="Observação do equipamento (faixa, nº de série, calibração...) — opcional" />
      </div>
      <button type="button" className={`${btnIcon} self-start`} onClick={onRemove} aria-label="Remover instrumento"><Trash2 className="w-4 h-4" /></button>
    </div>
  );
};

/** Foto de capa do serviço (reduzida para 1000 px). */
export const CapaPicker: React.FC<{ value?: string; onChange: (v?: string) => void }> = ({ value, onChange }) => {
  const file = useRef<HTMLInputElement>(null);
  const pick = async (f?: File) => {
    if (!f) return;
    try { onChange(await fotoReduzida(f, 1000, 0.8)); } catch (e) { notifyError(e); }
  };
  return (
    <div className="relative">
      <button type="button" onClick={() => file.current?.click()} title={value ? 'Trocar a foto de capa' : 'Inserir foto de capa'}
        className="w-full h-36 rounded-lg border border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-[11px] text-slate-500 overflow-hidden hover:border-blue-400">
        {value ? <img src={value} alt="Capa" className="w-full h-full object-cover" /> : <><ImagePlus className="w-7 h-7 mb-1" />Inserir foto</>}
      </button>
      {value && <button type="button" className="absolute -top-1.5 -right-1.5 bg-white border border-slate-300 rounded-full p-0.5" title="Remover a foto" onClick={() => onChange(undefined)}><X className="w-3 h-3" /></button>}
      <input ref={file} type="file" accept="image/*" className="hidden" onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
};

export const ServiceInstruments: React.FC<{ value: ServiceInstrument[]; onChange: (v: ServiceInstrument[]) => void }> = ({ value, onChange }) => (
  <div className="space-y-2">
    {value.map(i => (
      <InstrumentCard key={i.id} i={i}
        onChange={p => onChange(value.map(x => (x.id === i.id ? { ...x, ...p } : x)))}
        onRemove={() => onChange(value.filter(x => x.id !== i.id))} />
    ))}
    {value.length === 0 && <p className="text-[11px] text-slate-400">Nenhum instrumento.</p>}
    <button type="button" className={btnSecondary} onClick={() => onChange([...value, { id: newId(), nome: '' }])}><Plus className="w-4 h-4" /> Instrumento</button>
  </div>
);
