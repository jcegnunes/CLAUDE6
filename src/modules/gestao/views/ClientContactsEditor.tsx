/** Cadastro do cliente (Gestão): representantes da empresa — nome, cargo, e-mail e telefone. */
import React from 'react';
import { Plus, Trash2, Users } from 'lucide-react';
import type { ClientContact } from '../../../types';

const novoId = () => `rep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
const inp = 'w-full p-2 border border-slate-300 rounded-xl bg-white text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden';

/** Tira linhas vazias e espaços antes de gravar. */
export function cleanContacts(list: ClientContact[] | undefined): ClientContact[] | undefined {
  const out = (list || [])
    .map(c => ({ ...c, nome: c.nome.trim(), email: c.email?.trim() || undefined, telefone: c.telefone?.trim() || undefined, cargo: c.cargo?.trim() || undefined }))
    .filter(c => c.nome || c.email || c.telefone);
  return out.length ? out : undefined;
}

export const ClientContactsEditor: React.FC<{ value: ClientContact[]; onChange: (v: ClientContact[]) => void }> = ({ value, onChange }) => {
  const set = (id: string, p: Partial<ClientContact>) => onChange(value.map(c => (c.id === id ? { ...c, ...p } : c)));
  return (
    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60">
      <div className="flex items-center justify-between mb-2">
        <span className="font-bold text-slate-700 text-xs flex items-center gap-1"><Users className="w-4 h-4" /> Representantes (para envio de orçamentos)</span>
        <button type="button" onClick={() => onChange([...value, { id: novoId(), nome: '' }])}
          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold rounded-lg bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer">
          <Plus className="w-3 h-3" /> Adicionar representante
        </button>
      </div>
      {value.length === 0 && <p className="text-[11px] text-slate-500">Nenhum representante. Ao enviar um orçamento, você escolhe para quem mandar entre os representantes cadastrados aqui.</p>}
      <div className="space-y-2">
        {value.map(c => (
          <div key={c.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
            <input className={`${inp} sm:col-span-3`} placeholder="Nome" value={c.nome} onChange={e => set(c.id, { nome: e.target.value })} aria-label="Nome do representante" />
            <input className={`${inp} sm:col-span-2`} placeholder="Cargo / setor" value={c.cargo || ''} onChange={e => set(c.id, { cargo: e.target.value })} aria-label="Cargo do representante" />
            <input className={`${inp} sm:col-span-3`} type="email" placeholder="E-mail" value={c.email || ''} onChange={e => set(c.id, { email: e.target.value })} aria-label="E-mail do representante" />
            <input className={`${inp} sm:col-span-3`} inputMode="tel" placeholder="Telefone / WhatsApp" value={c.telefone || ''} onChange={e => set(c.id, { telefone: e.target.value })} aria-label="Telefone do representante" />
            <button type="button" title="Remover representante" onClick={() => onChange(value.filter(x => x.id !== c.id))}
              className="sm:col-span-1 justify-self-end p-2 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
      </div>
    </div>
  );
};
