/** Precificação: catálogo de serviços com composição de custos e markup. */
import React, { useState } from 'react';
import { Calculator, Pencil, Plus, Trash2, Wand2 } from 'lucide-react';
import { PricingSheetList } from './PricingSheetView';
import { ServiceCategoriesView } from './ServiceCategoriesView';
import { categoryNames } from '../serviceCategories';
import { NfseCodigos } from './NfseCodigos';
import { CapaPicker, ServiceInstruments } from './ServiceInstruments';
import { active, getSettings, removeRecord, saveService } from '../repository';
import {
  breakdown, costByKind, costItemTotal, directCost, EXPENSE_KIND_LABEL, markupFactor, money, newId, linhasDeTexto, normasDeTexto, pct, suggestedPrice, totalPct
} from '../rules';
import type { CostItem, ExpenseKind, PricingParams, ServiceItem } from '../types';
import {
  Badge, btnIcon, btnPrimary, btnSecondary, cardCls, confirmAsk, EmptyState, Field, inputCls, inputSm, matches, Modal, MoneyInput, notify,
  NumberInput, PageHeader, SearchBox, Table, tdCls, thCls, useGestaoData
} from './ui';

const newService = (): Partial<ServiceItem> => ({
  nome: '', descricao: '', unidade: 'serviço', costItems: [], params: { ...getSettings().defaultParams }, precoVenda: 0, ativo: true
});

export const CatalogView: React.FC = () => {
  useGestaoData();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Partial<ServiceItem> | null>(null);
  const [cat, setCat] = useState('');
  const services = active('services').slice().sort((a, b) => a.codigo.localeCompare(b.codigo));
  const list = services.filter(s => matches(q, s.codigo, s.nome, s.descricao, s.categoria, ...(s.normas || []), ...(s.instrumentos || []).map(i => i.nome)) && (!cat || (s.categoria || '') === cat));
  const cats = [...new Set(services.map(s => s.categoria).filter(Boolean))] as string[];

  return (
    <div>
      <div className="flex flex-wrap justify-between gap-2 mb-3">
        <div className="flex flex-wrap gap-2">
          <SearchBox value={q} onChange={setQ} placeholder="Buscar serviço, norma ou instrumento..." />
          {cats.length > 0 && <select className={`${inputSm} w-56`} value={cat} onChange={e => setCat(e.target.value)}>
            <option value="">Todas as categorias</option>
            {cats.sort().map(c => <option key={c} value={c}>{c}</option>)}
          </select>}
        </div>
        <button type="button" className={btnPrimary} onClick={() => setEditing(newService())}><Plus className="w-4 h-4" /> Novo serviço</button>
      </div>
      <p className="text-[11px] text-slate-500 mb-3">Serviços padronizados (vendidos por unidade) com composição de custos e markup — aparecem prontos para usar nos itens do orçamento.</p>
      {services.length === 0 ? (
        <EmptyState icon={Calculator} title="Catálogo vazio" text="Cadastre os serviços que você vende com a composição de custos. Eles aparecem prontos para usar nos orçamentos."
          action={<button type="button" className={btnPrimary} onClick={() => setEditing(newService())}><Plus className="w-4 h-4" /> Novo serviço</button>} />
      ) : (
        <Table head={<>
          <th className={thCls}>Código</th><th className={thCls}>Serviço</th><th className={thCls}>Un.</th>
          <th className={`${thCls} text-right`}>Custo direto</th><th className={`${thCls} text-right`}>Preço sugerido</th>
          <th className={`${thCls} text-right`}>Preço praticado</th><th className={`${thCls} text-right`}>Lucro real</th><th className={`${thCls} text-right`}>Ações</th>
        </>}>
          {list.map(s => {
            const cost = directCost(s.costItems);
            const b = breakdown(s.precoVenda, cost, s.params);
            return (
              <tr key={s.id} className={`hover:bg-slate-50 ${s.ativo === false ? 'opacity-50' : ''}`}>
                <td className={`${tdCls} font-bold`}>{s.codigo}</td>
                <td className={tdCls}><div className="font-semibold text-slate-900">{s.nome}</div>{s.descricao && <div className="text-slate-500 line-clamp-1">{s.descricao}</div>}
                  {(s.categoria || s.normas?.length || s.instrumentos?.length) ? <div className="mt-1 flex flex-wrap gap-1 items-center">
                    {s.categoria && <Badge color="blue">{s.categoria}</Badge>}
                    {s.normas?.length ? <span className="text-[10px] text-slate-500">{s.normas.join(' · ')}</span> : null}
                    {s.instrumentos?.length ? <span className="text-[10px] text-slate-500">· {s.instrumentos.length} instrumento(s)</span> : null}
                  </div> : null}</td>
                <td className={tdCls}>{s.unidade}</td>
                <td className={`${tdCls} text-right`}>{money(cost)}</td>
                <td className={`${tdCls} text-right text-slate-500`}>{money(suggestedPrice(cost, s.params))}</td>
                <td className={`${tdCls} text-right font-bold`}>{money(s.precoVenda)}</td>
                <td className={`${tdCls} text-right`}><Badge color={b.lucroPctReal < 0 ? 'red' : b.lucroPctReal < s.params.lucroPct - 0.5 ? 'amber' : 'green'}>{pct(b.lucroPctReal)}</Badge></td>
                <td className={`${tdCls} text-right whitespace-nowrap`}>
                  <button type="button" className={btnIcon} title="Editar" onClick={() => setEditing(s)}><Pencil className="w-4 h-4" /></button>
                  <button type="button" className={btnIcon} title="Excluir" onClick={async () => { if (await confirmAsk(`Excluir o serviço ${s.nome}?`, { danger: true, okLabel: 'Excluir' })) removeRecord('services', s.id); }}><Trash2 className="w-4 h-4" /></button>
                </td>
              </tr>
            );
          })}
        </Table>
      )}
      {editing && <ServiceEditor initial={editing} onClose={() => setEditing(null)} />}
    </div>
  );
};

export const ServiceEditor: React.FC<{ initial: Partial<ServiceItem>; onClose: () => void; onSaved?: (s: ServiceItem) => void }> = ({ initial, onClose, onSaved }) => {
  const [s, setS] = useState<Partial<ServiceItem>>(initial);
  const set = (p: Partial<ServiceItem>) => setS(prev => ({ ...prev, ...p }));
  const items = s.costItems || [];
  const params = s.params as PricingParams;
  const setItem = (id: string, p: Partial<CostItem>) => set({ costItems: items.map(i => (i.id === id ? { ...i, ...p } : i)) });
  const setParam = (p: Partial<PricingParams>) => set({ params: { ...params, ...p } });
  const workers = active('workers').filter(w => w.ativo !== false);

  const cost = directCost(items);
  const sugg = suggestedPrice(cost, params);
  const b = breakdown(s.precoVenda || 0, cost, params);
  const byKind = costByKind(items);
  const invalid = totalPct(params) >= 100;

  const add = (kind: ExpenseKind, extra?: Partial<CostItem>) => set({ costItems: [...items, { id: newId(), kind, descricao: '', unidade: kind === 'mao_obra' ? 'diária' : kind === 'deslocamento' ? 'km' : 'un', quantidade: 1, custoUnitario: 0, ...extra }] });

  // normas: texto livre, uma por linha (vira lista ao salvar)
  const [normasTxt, setNormasTxt] = useState((initial.normas || []).join('\n'));
  const [inspecoesTxt, setInspecoesTxt] = useState((initial.inspecoes || []).join('\n'));
  const save = () => {
    if (!s.nome?.trim()) { notify('Informe o nome do serviço.', 'error'); return; }
    if (invalid) { notify('A soma dos percentuais precisa ser menor que 100%.', 'error'); return; }
    const saved = saveService({ ...s, escopo: (s.escopo || '').trim() || undefined, normas: normasDeTexto(normasTxt), inspecoes: linhasDeTexto(inspecoesTxt), instrumentos: (s.instrumentos || []).filter(i => i.nome.trim() || i.imagem || i.descricao?.trim() || i.ensaio?.trim()) });
    notify(`Serviço ${saved.codigo} salvo no catálogo.`);
    onSaved?.(saved);
    onClose();
  };

  return (
    <Modal size="xl" title={s.codigo ? `Serviço ${s.codigo}` : 'Novo serviço'} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Salvar</button></>}>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
        <Field label="Nome do serviço" className="md:col-span-2"><input className={inputCls} value={s.nome} onChange={e => set({ nome: e.target.value })} placeholder="Ex.: Inspeção de SPDA com medição de aterramento" /></Field>
        <Field label="Unidade de venda"><input className={inputCls} value={s.unidade} onChange={e => set({ unidade: e.target.value })} placeholder="serviço, m², ponto, dia..." /></Field>
        <Field label="Situação">
          <select className={inputCls} value={s.ativo === false ? '0' : '1'} onChange={e => set({ ativo: e.target.value === '1' })}><option value="1">Ativo</option><option value="0">Inativo</option></select>
        </Field>
        <Field label="Categoria">
          <select className={inputCls} value={s.categoria || ''} onChange={e => set({ categoria: e.target.value || undefined })}>
            <option value="">Sem categoria</option>
            {[...categoryNames(), ...(s.categoria && !categoryNames().includes(s.categoria) ? [s.categoria] : [])].map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Descrição (vai para o orçamento)" className="md:col-span-3"><input className={inputCls} value={s.descricao} onChange={e => set({ descricao: e.target.value })} /></Field>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-3">
        <div className="lg:col-span-2 p-3 rounded-xl border border-slate-200 bg-slate-50">
          <h4 className="font-bold text-xs text-slate-800">Objetivo / escopo (proposta completa)</h4>
          <p className="text-[11px] text-slate-500 mb-2">Texto do "Objetivo" da proposta: o que o serviço visa e o que será entregue (laudo, ART, relatório...). Pode ser ajustado em cada orçamento.</p>
          <textarea rows={6} className={`${inputCls} resize-y`} value={s.escopo || ''} onChange={e => set({ escopo: e.target.value })}
            placeholder="Ex.: Este orçamento visa realizar a manutenção preventiva, limpeza, lubrificação e reaperto dos componentes de alta e baixa tensão da subestação, bem como os ensaios elétricos dos equipamentos, com elaboração de laudo técnico e ART." />
        </div>
        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
          <h4 className="font-bold text-xs text-slate-800">Foto de capa</h4>
          <p className="text-[11px] text-slate-500 mb-2">Aparece na capa da proposta completa.</p>
          <CapaPicker value={s.capa} onChange={capa => set({ capa })} />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-3">
        <div className="lg:col-span-2 p-3 rounded-xl border border-slate-200 bg-slate-50">
          <h4 className="font-bold text-xs text-slate-800">Descritivo dos serviços que serão executados</h4>
          <p className="text-[11px] text-slate-500 mb-2">Uma linha por item. Linha sem traço = equipamento/grupo; linha começando com "-" = etapa desse grupo.</p>
          <textarea rows={10} className={`${inputCls} resize-y font-mono text-xs`} value={inspecoesTxt} onChange={e => setInspecoesTxt(e.target.value)}
            placeholder={'Disjuntor de média tensão (13,8 kV)\n- Ensaio de isolação dos polos\n- Ensaio de resistência de contatos\n- Reaperto e lubrificação das molas\nTransformador\n- Limpeza do transformador e das buchas\n- Ensaio de relação de transformação (TTR)'} />
        </div>
        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
          <h4 className="font-bold text-xs text-slate-800">Normas de referência</h4>
          <p className="text-[11px] text-slate-500 mb-2">Uma por linha.</p>
          <textarea rows={10} className={`${inputCls} resize-y`} value={normasTxt} onChange={e => setNormasTxt(e.target.value)} placeholder={'ABNT NBR 14039\nABNT NBR 5410\nNR-10'} />
        </div>
      </div>

      <div className="mb-4 p-3 rounded-xl border border-slate-200 bg-slate-50">
        <h4 className="font-bold text-xs text-slate-800">Ensaios e equipamentos utilizados</h4>
        <p className="text-[11px] text-slate-500 mb-2">Para cada ensaio: o nome, o que ele verifica e o equipamento usado (nome, modelo, marca e foto). Clique em "Foto" para inserir a imagem (é reduzida para sincronizar).</p>
        <ServiceInstruments value={s.instrumentos || []} onChange={v => set({ instrumentos: v })} />
      </div>

      <div className="mb-4 p-3 rounded-xl border border-slate-200 bg-slate-50">
        <h4 className="font-bold text-xs text-slate-800">Nota fiscal (NFS-e)</h4>
        <p className="text-[11px] text-slate-500 mb-2">Códigos usados ao emitir a NFS-e de um orçamento com este serviço. Digite um número ou uma palavra (ex.: laudo, SPDA, instalação) para buscar. Confirme com o contador.</p>
        <NfseCodigos value={s.nfse || { cTribNac: '' }} onChange={c => setS(prev => ({ ...prev, nfse: { ...(prev.nfse || { cTribNac: '' }), ...c } }))} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <h4 className="font-bold text-xs text-slate-800 mb-2">1. Custos diretos (por unidade de venda)</h4>
          {/* celular: cada custo vira um cartão (sem rolar para o lado) */}
          <div className="md:hidden border border-slate-200 rounded-xl divide-y divide-slate-200">
            {items.map(i => (
              <div key={i.id} className="p-2 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <label className="block col-span-2"><span className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Tipo</span>
                    <select className={inputCls} value={i.kind} onChange={e => setItem(i.id, { kind: e.target.value as ExpenseKind })}>
                      {(Object.keys(EXPENSE_KIND_LABEL) as ExpenseKind[]).map(k => <option key={k} value={k}>{EXPENSE_KIND_LABEL[k]}</option>)}
                    </select></label>
                  <label className="block col-span-2"><span className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Descrição</span><input className={inputCls} value={i.descricao} onChange={e => setItem(i.id, { descricao: e.target.value })} /></label>
                  <label className="block"><span className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Un.</span><input className={inputCls} value={i.unidade} onChange={e => setItem(i.id, { unidade: e.target.value })} /></label>
                  <label className="block"><span className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Qtd.</span><NumberInput value={i.quantidade} step={0.5} min={0} onChange={n => setItem(i.id, { quantidade: n })} /></label>
                  <label className="block col-span-2"><span className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Custo unit.</span><MoneyInput value={i.custoUnitario} onChange={n => setItem(i.id, { custoUnitario: n })} /></label>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs">Total: <b>{money(costItemTotal(i))}</b></span>
                  <button type="button" className={btnIcon} onClick={() => set({ costItems: items.filter(x => x.id !== i.id) })} aria-label="Remover"><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
            ))}
            {items.length === 0 && <p className="text-xs text-center text-slate-400 py-5">Adicione os custos do serviço.</p>}
          </div>
          <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full min-w-[620px]">
              <thead><tr>
                <th className={`${thCls} w-32`}>Tipo</th><th className={`${thCls} min-w-[180px]`}>Descrição</th><th className={`${thCls} w-20`}>Un.</th>
                <th className={`${thCls} w-20 text-right`}>Qtd.</th><th className={`${thCls} w-28 text-right`}>Custo unit.</th><th className={`${thCls} w-24 text-right`}>Total</th><th className={`${thCls} w-8`} />
              </tr></thead>
              <tbody>
                {items.map(i => (
                  <tr key={i.id}>
                    <td className={tdCls}>
                      <select className={inputCls} value={i.kind} onChange={e => setItem(i.id, { kind: e.target.value as ExpenseKind })}>
                        {(Object.keys(EXPENSE_KIND_LABEL) as ExpenseKind[]).map(k => <option key={k} value={k}>{EXPENSE_KIND_LABEL[k]}</option>)}
                      </select>
                    </td>
                    <td className={tdCls}><input className={inputCls} value={i.descricao} onChange={e => setItem(i.id, { descricao: e.target.value })} /></td>
                    <td className={tdCls}><input className={inputCls} value={i.unidade} onChange={e => setItem(i.id, { unidade: e.target.value })} /></td>
                    <td className={tdCls}><NumberInput value={i.quantidade} step={0.5} min={0} onChange={n => setItem(i.id, { quantidade: n })} /></td>
                    <td className={tdCls}><MoneyInput value={i.custoUnitario} onChange={n => setItem(i.id, { custoUnitario: n })} /></td>
                    <td className={`${tdCls} text-right font-semibold`}>{money(costItemTotal(i))}</td>
                    <td className={tdCls}><button type="button" className={btnIcon} onClick={() => set({ costItems: items.filter(x => x.id !== i.id) })} aria-label="Remover"><Trash2 className="w-4 h-4" /></button></td>
                  </tr>
                ))}
                {items.length === 0 && <tr><td colSpan={7} className={`${tdCls} text-center text-slate-400 py-5`}>Adicione os custos do serviço.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2 mt-2">
            <select className={`${inputSm} w-full sm:w-60`} value="" onChange={e => {
              const w = workers.find(x => x.id === e.target.value);
              if (w) add('mao_obra', { descricao: `${w.funcao} (${w.nome})`, custoUnitario: w.valorDiaria });
            }}>
              <option value="">+ Mão de obra de um profissional...</option>
              {workers.map(w => <option key={w.id} value={w.id}>{w.funcao} — {w.nome} ({money(w.valorDiaria)}/dia)</option>)}
            </select>
            {(['mao_obra', 'material', 'deslocamento', 'equipamento', 'terceiro', 'outro'] as ExpenseKind[]).map(k => (
              <button key={k} type="button" className={btnSecondary} onClick={() => add(k)}><Plus className="w-3.5 h-3.5" /> {EXPENSE_KIND_LABEL[k]}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-[11px] text-slate-500">
            {(Object.keys(byKind) as ExpenseKind[]).filter(k => byKind[k] > 0).map(k => <span key={k}>{EXPENSE_KIND_LABEL[k]}: <b className="text-slate-700">{money(byKind[k])}</b></span>)}
          </div>
        </div>

        <div className="space-y-3">
          <div className={`${cardCls} p-3`}>
            <h4 className="font-bold text-xs text-slate-800 mb-2">2. Percentuais sobre o preço</h4>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Impostos %"><NumberInput value={params.impostosPct} step={0.5} min={0} onChange={n => setParam({ impostosPct: n })} /></Field>
              <Field label="Desp. indiretas %"><NumberInput value={params.despesasIndiretasPct} step={0.5} min={0} onChange={n => setParam({ despesasIndiretasPct: n })} /></Field>
              <Field label="Comissão %"><NumberInput value={params.comissaoPct} step={0.5} min={0} onChange={n => setParam({ comissaoPct: n })} /></Field>
              <Field label="Lucro desejado %"><NumberInput value={params.lucroPct} step={0.5} min={0} onChange={n => setParam({ lucroPct: n })} /></Field>
            </div>
            <p className={`text-[11px] mt-2 ${invalid ? 'text-red-600 font-bold' : 'text-slate-500'}`}>
              Soma {pct(totalPct(params))} · markup {invalid ? '—' : `× ${markupFactor(params).toLocaleString('pt-BR', { maximumFractionDigits: 4 })}`}
            </p>
          </div>
          <div className={`${cardCls} p-3 text-xs space-y-1`}>
            <h4 className="font-bold text-xs text-slate-800 mb-2">3. Preço de venda</h4>
            <div className="flex justify-between"><span>Custo direto</span><b>{money(cost)}</b></div>
            <div className="flex justify-between items-center"><span>Preço sugerido</span>
              <span className="flex items-center gap-1"><b className="text-blue-700">{invalid ? '—' : money(sugg)}</b>
                {!invalid && <button type="button" className={btnIcon} title="Usar o sugerido" onClick={() => set({ precoVenda: sugg })}><Wand2 className="w-3.5 h-3.5" /></button>}
              </span>
            </div>
            <Field label="Preço praticado (por unidade)" className="pt-1"><MoneyInput value={s.precoVenda || 0} onChange={n => set({ precoVenda: n })} /></Field>
            <div className="border-t border-slate-200 pt-2 mt-2 space-y-0.5 text-slate-600">
              <div className="flex justify-between"><span>Impostos</span><span>{money(b.impostos)}</span></div>
              <div className="flex justify-between"><span>Despesas indiretas</span><span>{money(b.despesasIndiretas)}</span></div>
              {b.comissao > 0 && <div className="flex justify-between"><span>Comissão</span><span>{money(b.comissao)}</span></div>}
              <div className="flex justify-between"><span>Margem de contribuição</span><span>{money(b.margemContribuicao)}</span></div>
              <div className={`flex justify-between font-bold ${b.lucro < 0 ? 'text-red-600' : 'text-emerald-700'}`}><span>Lucro líquido</span><span>{money(b.lucro)} ({pct(b.lucroPctReal)})</span></div>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
};

/** Precificação: fichas no modelo da planilha JVM. Catálogo de serviços e categorias ficam em Parâmetros da Gestão. */
export const PricingView: React.FC = () => (
  <div>
    <PageHeader title="Precificação de serviços" subtitle="Mesmo modelo da planilha de precificação JVM: homem-hora, valores de referência, custos, materiais, imposto, margem e valor da proposta. O catálogo de serviços e as categorias com os dados da NFS-e ficam em Parâmetros da Gestão." />
    <PricingSheetList />
  </div>
);
