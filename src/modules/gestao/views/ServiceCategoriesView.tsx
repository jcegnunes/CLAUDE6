/**
 * Cadastro das categorias de serviço com os dados da NFS-e de cada uma
 * (código de tributação, NBS, IBS/CBS, texto da nota e ISS retido).
 */
import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { active } from '../repository';
import { saveServiceCategories, serviceCategories } from '../serviceCategories';
import { newId } from '../rules';
import type { ServiceCategory } from '../types';
import { NfseCodigos } from './NfseCodigos';
import { btnIcon, btnPrimary, btnSecondary, confirmAsk, Field, inputCls, notify, NumberInput } from './ui';

const emUso = (nome: string) => {
  const n = nome.trim().toLowerCase();
  return (['quotes', 'pricingSheets', 'services', 'opportunities', 'sales'] as const)
    .reduce((a, col) => a + (active(col) as Array<{ categoria?: string }>).filter(r => (r.categoria || '').trim().toLowerCase() === n).length, 0);
};

export const ServiceCategoriesView: React.FC = () => {
  const [list, setList] = useState<ServiceCategory[]>(() => serviceCategories().map(c => ({ ...c, nfse: c.nfse ? { ...c.nfse } : undefined })));
  const [open, setOpen] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const set = (id: string, p: Partial<ServiceCategory>) => { setList(l => l.map(c => (c.id === id ? { ...c, ...p } : c))); setDirty(true); };

  const add = () => {
    const c: ServiceCategory = { id: newId(), nome: '', ativo: true };
    setList(l => [...l, c]); setOpen(c.id); setDirty(true);
  };
  const remove = async (c: ServiceCategory) => {
    const n = c.nome.trim() ? emUso(c.nome) : 0;
    const ok = await confirmAsk(n
      ? `"${c.nome}" está em ${n} registro(s) (orçamentos, planilhas, serviços...). Eles mantêm o nome, mas a categoria sai da lista. Para só esconder, desmarque "Ativa". Remover mesmo assim?`
      : `Remover a categoria "${c.nome || 'sem nome'}"?`);
    if (!ok) return;
    setList(l => l.filter(x => x.id !== c.id)); setDirty(true);
  };
  const save = () => {
    const nomes = list.map(c => c.nome.trim().toLowerCase()).filter(Boolean);
    if (list.some(c => !c.nome.trim())) { notify('Dê um nome a todas as categorias (ou remova a vazia).', 'error'); return; }
    if (new Set(nomes).size !== nomes.length) { notify('Há categorias com o mesmo nome.', 'error'); return; }
    const bad = list.find(c => c.nfse?.cTribNac && !/^\d{6}$/.test(c.nfse.cTribNac));
    if (bad) { notify(`"${bad.nome}": o código de tributação nacional tem 6 dígitos.`, 'error'); return; }
    const { renomeados } = saveServiceCategories(list.map(c => ({ ...c, nfse: c.nfse?.cTribNac ? c.nfse : undefined, descricaoNota: c.descricaoNota?.trim() || undefined })));
    setDirty(false);
    notify(renomeados ? `Categorias salvas. ${renomeados} registro(s) passaram a usar o novo nome.` : 'Categorias salvas.');
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <p className="text-xs text-slate-500 flex-1 min-w-[260px]">
          Categorias usadas no catálogo, na planilha de precificação, no orçamento e no funil. Os dados fiscais de cada uma entram na NFS-e do orçamento
          (e da parcela a receber da obra) quando o próprio orçamento não tiver códigos. Confirme os códigos com o contador.
        </p>
        <button type="button" className={btnSecondary} onClick={add}><Plus className="w-4 h-4" /> Nova categoria</button>
        <button type="button" className={btnPrimary} onClick={save} disabled={!dirty}>Salvar</button>
      </div>
      <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white">
        {list.map(c => {
          const aberto = open === c.id;
          return (
            <div key={c.id} className={c.ativo === false ? 'opacity-60' : ''}>
              <div className="flex items-center gap-2 px-3 py-2">
                <button type="button" className={btnIcon} title={aberto ? 'Fechar' : 'Dados da NFS-e'} onClick={() => setOpen(aberto ? null : c.id)}>
                  {aberto ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>
                <input className={`${inputCls} flex-1 min-w-0`} value={c.nome} placeholder="Nome da categoria" aria-label="Nome da categoria" onChange={e => set(c.id, { nome: e.target.value })} />
                <span className={`hidden sm:inline text-[11px] font-semibold whitespace-nowrap ${c.nfse?.cTribNac ? 'text-emerald-700' : 'text-slate-400'}`}>
                  {c.nfse?.cTribNac ? `NFS-e ${c.nfse.cTribNac}` : 'sem dados da NFS-e'}
                </span>
                <label className="flex items-center gap-1 text-xs text-slate-600 whitespace-nowrap">
                  <input type="checkbox" checked={c.ativo !== false} onChange={e => set(c.id, { ativo: e.target.checked })} /> Ativa
                </label>
                <button type="button" className={`${btnIcon} text-red-600`} title="Remover" onClick={() => remove(c)}><Trash2 className="w-4 h-4" /></button>
              </div>
              {aberto && (
                <div className="px-3 pb-3 pt-1 bg-slate-50 border-t border-slate-100">
                  <div className="text-[11px] font-bold text-slate-600 uppercase mb-1">Dados para emissão da NFS-e</div>
                  <NfseCodigos value={c.nfse || { cTribNac: '' }} onChange={p => set(c.id, { nfse: { ...(c.nfse || { cTribNac: '' }), ...p } })} />
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 mt-2">
                    <Field label="Discriminação padrão na nota" className="sm:col-span-4" hint="Primeira linha da descrição da NFS-e; depois vêm o título e os itens do orçamento.">
                      <textarea rows={2} className={inputCls} value={c.descricaoNota || ''} onChange={e => set(c.id, { descricaoNota: e.target.value })} placeholder="Ex.: Serviço de manutenção preventiva em subestação de energia elétrica" />
                    </Field>
                    <label className="flex items-center gap-2 text-xs text-slate-700 sm:col-span-2 mt-5">
                      <input type="checkbox" checked={!!c.issRetido} onChange={e => set(c.id, { issRetido: e.target.checked })} /> O tomador retém o ISS nesta categoria
                    </label>
                    <Field label="Alíquota do ISS retido (%)" hint="0: usa a de Parâmetros → NFS-e">
                      <NumberInput step={0.01} min={0} value={c.issAliq ?? 0} onChange={v => set(c.id, { issAliq: v || undefined })} />
                    </Field>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {list.length === 0 && <div className="p-4 text-center text-sm text-slate-400">Nenhuma categoria. Clique em “Nova categoria”.</div>}
      </div>
    </div>
  );
};
