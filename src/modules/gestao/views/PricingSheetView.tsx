/**
 * Fichas de precificação — mesmo modelo da planilha "Precificação Serviços JVM 2026 V3.2":
 * Locação de Homem Hora, Valores de Referência, Custos por despesas, Custo dos Materiais,
 * Previsão de Despesas, imposto/margem/desconto, Valor da Proposta e Despesas Realizadas.
 */
import React, { useState } from 'react';
import { Copy, FileSpreadsheet, FileText, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  active, clientName, duplicateSheet, getCollection, getSettings, host, newSheetDraft, quoteFromSheet, realizedFromSale, removeRecord, saveSheet, saveSettings
  , quoteLaborTotal
} from '../repository';
import { clientConditionText, sheetConditionFromClient } from '../clientPayment';
import { paymentTermText, calcSheet, dateBr, docTotals, money, sheetProfit, type SheetCalc, type SheetProfitScenario, pct, realizedTotal, round2, SHEET_STATUS_LABEL } from '../rules';
import { go } from '../nav';
import type { PricingSheet, PricingSheetStatus, Quote, SheetPercents, SheetRealized, SheetRefValues } from '../types';
import { ClientSelect, ServiceCategorySelect } from './pickers';
import {
  Badge, btnIcon, btnPrimary, btnSecondary, btnSuccess, confirmAsk, EmptyState, inputCls, matches, Modal, MoneyInput, notify, notifyError,
  NumberInput, SearchBox, Table, tdCls, thCls, useGestaoData
} from './ui';

const STATUS_COLOR: Record<PricingSheetStatus, string> = { em_elaboracao: 'slate', enviado: 'blue', aprovado: 'green', recusado: 'red', cancelado: 'slate' };

export const PricingSheetList: React.FC = () => {
  useGestaoData();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Partial<PricingSheet> | null>(null);
  const sheets = active('pricingSheets').slice().sort((a, b) => b.numero.localeCompare(a.numero));
  const list = sheets.filter(s => matches(q, s.numero, s.descricao, clientName(s.clientId)));
  const quoteNo = (id?: string) => getCollection('quotes').find(x => x.id === id)?.numero;

  return (
    <div>
      <div className="flex flex-wrap justify-between gap-2 mb-3">
        <SearchBox value={q} onChange={setQ} placeholder="Buscar nº, cliente ou descrição..." />
        <button type="button" className={btnPrimary} onClick={() => setEditing(newSheetDraft())}><Plus className="w-4 h-4" /> Nova precificação</button>
      </div>
      {sheets.length === 0 ? (
        <EmptyState icon={FileSpreadsheet} title="Nenhuma precificação" text="Monte o preço como na planilha: dias, ajudantes, engenheiros, km, materiais — o sistema calcula custos, imposto, margem e o valor da proposta."
          action={<button type="button" className={btnPrimary} onClick={() => setEditing(newSheetDraft())}><Plus className="w-4 h-4" /> Nova precificação</button>} />
      ) : (
        <Table head={<>
          <th className={thCls}>Nº</th><th className={thCls}>Cliente / descrição</th><th className={thCls}>Data</th>
          <th className={`${thCls} text-right`}>Subtotal oper.</th><th className={`${thCls} text-right`}>Total da nota</th><th className={`${thCls} text-right`}>Valor da proposta</th>
          <th className={`${thCls} text-right`}>Realizado</th><th className={thCls}>Status</th><th className={`${thCls} text-right`}>Ações</th>
        </>}>
          {list.map(s => {
            const c = calcSheet(s);
            const real = realizedTotal(s.realizado);
            return (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className={`${tdCls} font-bold`}>{s.numero}{s.quoteId && <div className="text-[10px] font-normal text-blue-600">{quoteNo(s.quoteId)}</div>}</td>
                <td className={tdCls}><div className="font-semibold text-slate-900">{clientName(s.clientId)}</div><div className="text-slate-500 line-clamp-1">{s.descricao}</div>{s.categoria && <div className="text-[11px] text-sky-700 font-semibold">{s.categoria}</div>}</td>
                <td className={tdCls}>{dateBr(s.data)}</td>
                <td className={`${tdCls} text-right`}>{money(c.subtotal)}</td>
                <td className={`${tdCls} text-right`}>{money(c.totalNota)}</td>
                <td className={`${tdCls} text-right font-bold text-slate-900`}>{money(c.valorProposta)}</td>
                <td className={`${tdCls} text-right`}>{real > 0 ? <span className={real > c.subtotal ? 'text-red-600 font-semibold' : 'text-emerald-700 font-semibold'}>{money(real)}</span> : '—'}</td>
                <td className={tdCls}><Badge color={STATUS_COLOR[s.status]}>{SHEET_STATUS_LABEL[s.status]}</Badge></td>
                <td className={`${tdCls} text-right whitespace-nowrap`}>
                  <button type="button" className={btnIcon} title="Abrir" onClick={() => setEditing(s)}><Pencil className="w-4 h-4" /></button>
                  <button type="button" className={btnIcon} title="Duplicar" onClick={() => { duplicateSheet(s); notify('Precificação duplicada.'); }}><Copy className="w-4 h-4" /></button>
                  <button type="button" className={btnIcon} title="Excluir" onClick={async () => { if (await confirmAsk(`Excluir a precificação ${s.numero}?`, { danger: true, okLabel: 'Excluir' })) removeRecord('pricingSheets', s.id); }}><Trash2 className="w-4 h-4" /></button>
                </td>
              </tr>
            );
          })}
        </Table>
      )}
      {editing && <SheetEditor initial={editing} onClose={() => setEditing(null)} />}
    </div>
  );
};

// ---------------------------------------------------------------- peças visuais
/** Faixa de título colorida como na planilha. */
const Band: React.FC<{ color: string; title: string; right?: React.ReactNode }> = ({ color, title, right }) => (
  <div className="flex items-center justify-between px-3 py-1.5 rounded-t-xl text-xs font-extrabold text-slate-800 uppercase tracking-wide" style={{ background: color }}>
    <span>{title}</span>{right}
  </div>
);
const Section: React.FC<{ color: string; title: string; right?: React.ReactNode; children: React.ReactNode }> = ({ color, title, right, children }) => (
  <div className="border border-slate-300 rounded-xl mb-3 bg-white">
    <Band color={color} title={title} right={right} />
    <div className="p-3">{children}</div>
  </div>
);
const Row: React.FC<{ label: string; children: React.ReactNode; hint?: string; bold?: boolean }> = ({ label, children, hint, bold }) => (
  <div className="flex items-center justify-between gap-3 py-1 border-b border-slate-100 last:border-b-0">
    <span className={`text-xs ${bold ? 'font-bold text-slate-900' : 'text-slate-700'}`}>{label}{hint && <span className="block text-[10px] text-slate-400">{hint}</span>}</span>
    <div className="w-36 shrink-0 text-right text-xs">{children}</div>
  </div>
);
const Money: React.FC<{ v: number; strong?: boolean }> = ({ v, strong }) => <span className={strong ? 'font-extrabold text-slate-900' : 'font-semibold text-slate-800'}>{money(round2(v))}</span>;
const Lbl: React.FC<{ children: React.ReactNode }> = ({ children }) => <span className="block text-[11px] font-bold text-slate-600 mb-1">{children}</span>;
const Box: React.FC<{ label: string; value: number; color?: string; big?: boolean }> = ({ label, value, color, big }) => (
  <div className="rounded-xl border border-slate-300 overflow-hidden text-center">
    <div className="px-2 py-1 text-[10px] font-bold uppercase text-slate-700" style={{ background: color || '#C5E0B3' }}>{label}</div>
    <div className={`px-2 py-2 ${big ? 'text-base' : 'text-sm'} font-extrabold text-slate-900`}>{money(round2(value))}</div>
  </div>
);

const REF_FIELDS: Array<[keyof SheetRefValues, string, string?]> = [
  ['diariaAjudante', 'Valor da diária ajudante'],
  ['diariaEngenharia', 'Valor da diária engenharia'],
  ['refeicao', 'Valor da refeição'],
  ['passagem', 'Valor de passagem ida e volta'],
  ['gasolina', 'Valor da gasolina (litro)'],
  ['visita', 'Valor da visita técnica / orçamento'],
  ['custosFixos', 'Custos fixos', 'Contador, água, luz, uniforme, EPI'],
  ['manutencaoKm', 'Manutenção por km', 'Seguro + manutenção + IPVA']
];

// ------------------------------------------------------------------- editor
export const SheetEditor: React.FC<{ initial: Partial<PricingSheet>; onClose: () => void; onOpenQuote?: (q: Quote) => void }> = ({ initial, onClose, onOpenQuote }) => {
  useGestaoData();
  const [s, setS] = useState<Partial<PricingSheet>>(initial);
  const set = (p: Partial<PricingSheet>) => setS(prev => ({ ...prev, ...p }));
  const setRef = (p: Partial<SheetRefValues>) => setS(prev => ({ ...prev, ref: { ...(prev.ref as SheetRefValues), ...p } }));
  const setPct = (p: Partial<SheetPercents>) => setS(prev => ({ ...prev, pct: { ...(prev.pct as SheetPercents), ...p } }));
  const setReal = (p: Partial<SheetRealized>) => setS(prev => ({ ...prev, realizado: { ...(prev.realizado as SheetRealized), ...p } }));
  const ref = s.ref as SheetRefValues;
  const p = s.pct as SheetPercents;
  const r = s.realizado as SheetRealized;
  const c = calcSheet(s as PricingSheet);
  const quote = s.quoteId ? getCollection('quotes').find(x => x.id === s.quoteId && !x.deletedAt) : undefined;
  const saleId = s.saleId || quote?.saleId;
  // diárias lançadas pela agenda (atividades com colaboradores ligadas a este orçamento)
  const maoAgenda = s.quoteId ? quoteLaborTotal(s.quoteId) : 0;
  const diariasAgenda = s.quoteId ? active('dailyLogs').filter(l => l.quoteId === s.quoteId && l.taskId).length : 0;
  const client = s.clientId ? host.findClient(s.clientId) : undefined;
  const realTotal = realizedTotal(r);
  const realReceita = c.totalNota - c.imposto; // valor da nota sem o imposto
  const lucroReal = realReceita - realTotal;

  const save = (): PricingSheet | null => {
    if (!s.clientId) { notify('Selecione o cliente.', 'error'); return null; }
    try {
      let saved = saveSheet({ ...s, saleId });
      if (saved.quoteId && quote) {
        // orçamento gerado por esta planilha: acompanha os valores
        const qq = quoteFromSheet(saved);
        saved = { ...saved, quoteId: qq.id };
        notify(`Precificação ${saved.numero} salva e orçamento ${qq.numero} atualizado (${money(docTotals(qq.lines, qq.descontoValor).total)}).`);
      } else notify(`Precificação ${saved.numero} salva.`);
      setS(saved);
      return saved;
    } catch (e) { notifyError(e); return null; }
  };

  const toQuote = () => {
    const saved = save();
    if (!saved) return;
    try {
      const qq = quoteFromSheet(saved);
      setS({ ...saved, quoteId: qq.id });
      notify(`Orçamento ${qq.numero} criado com ${money(docTotals(qq.lines, qq.descontoValor).total)}.`);
    } catch (e) { notifyError(e); }
  };

  return (
    <Modal size="xl" title={`Precificação de serviços${s.numero ? ` — ${s.numero}` : ''}`} onClose={onClose}
      footer={<>
        <button type="button" className={btnSecondary} onClick={onClose}>Fechar</button>
        <button type="button" className={btnSecondary} onClick={async () => {
          if (await confirmAsk('Usar os valores de referência e percentuais desta ficha como padrão?', { detail: 'As próximas precificações começam com estes valores.', okLabel: 'Salvar como padrão' })) {
            saveSettings({ sheetRef: { ...ref }, sheetPct: { ...p } }); notify('Valores padrão atualizados.');
          }
        }}>Salvar valores como padrão</button>
        {quote && <button type="button" className={btnSecondary} onClick={() => { if (onOpenQuote) onOpenQuote(quote); else { onClose(); go('gestao_orcamentos'); } }}><FileText className="w-4 h-4" /> {quote.status === 'aprovado' ? `Orçamento ${quote.numero} (parcelas e obra)` : `Abrir orçamento ${quote.numero}`}</button>}
        <button type="button" className={btnPrimary} onClick={save}>{quote ? `Salvar e atualizar ${quote.numero}` : 'Salvar'}</button>
        {!quote && <button type="button" className={btnSuccess} onClick={toQuote}><FileText className="w-4 h-4" /> Gerar orçamento</button>}
      </>}>

      {/* Cabeçalho */}
      <div className="border border-slate-300 rounded-xl p-3 mb-3 grid grid-cols-1 md:grid-cols-6 gap-3 bg-white">
        <label className="md:col-span-2"><Lbl>Nº Orçamento</Lbl><input className={inputCls} disabled value={quote?.numero || s.numero || '(gerado ao salvar)'} /></label>
        <label className="md:col-span-2"><Lbl>Data</Lbl><input type="date" className={inputCls} value={s.data} onChange={e => set({ data: e.target.value })} /></label>
        <label className="md:col-span-2"><Lbl>Status</Lbl>
          <select className={inputCls} value={s.status} onChange={e => set({ status: e.target.value as PricingSheetStatus })}>
            {(Object.keys(SHEET_STATUS_LABEL) as PricingSheetStatus[]).map(k => <option key={k} value={k}>{SHEET_STATUS_LABEL[k]}</option>)}
          </select>
        </label>
        <div className="md:col-span-4"><Lbl>Cliente / Empresa</Lbl><ClientSelect value={s.clientId || ''} onChange={id => {
          const cl = host.findClient(id);
          const prev = s.clientId ? host.findClient(s.clientId) : undefined;
          const txt = (c?: typeof cl) => clientConditionText(c, c?.pagamento ? paymentTermText(c.pagamento, 0) : undefined);
          const cond = sheetConditionFromClient(s.condPagamento, txt(cl), txt(prev), getSettings().quoteCondicoes);
          set({ clientId: id, responsavel: s.responsavel || cl?.responsavel || '', email: s.email || cl?.email || '', ...(cond ? { condPagamento: cond } : {}) });
        }} /></div>
        <label className="md:col-span-2"><Lbl>Cond. PG</Lbl><input className={inputCls} value={s.condPagamento} onChange={e => set({ condPagamento: e.target.value })} /></label>
        <label className="md:col-span-3"><Lbl>Responsável</Lbl><input className={inputCls} value={s.responsavel} placeholder={client?.responsavel} onChange={e => set({ responsavel: e.target.value })} /></label>
        <label className="md:col-span-3"><Lbl>E-mail</Lbl><input className={inputCls} value={s.email} placeholder={client?.email} onChange={e => set({ email: e.target.value })} /></label>
        <label className="md:col-span-3"><Lbl>Categoria do serviço</Lbl><ServiceCategorySelect value={s.categoria} onChange={v => set({ categoria: v })} /></label>
        <label className="md:col-span-9"><Lbl>Descrição</Lbl><textarea rows={2} className={inputCls} value={s.descricao} onChange={e => set({ descricao: e.target.value })} placeholder="Serviço a executar (vai para o orçamento)" /></label>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-4">
        <div>
          <Section color="#BFBFBF" title="Locação de Homem Hora - HH">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
              <label><Lbl>Qt de dias trabalhados</Lbl><NumberInput value={s.dias || 0} min={0} step={0.5} onChange={v => set({ dias: v })} /></label>
              <label><Lbl>Qtd de ajudantes</Lbl><NumberInput value={s.ajudantes || 0} min={0} onChange={v => set({ ajudantes: v })} /></label>
              <label><Lbl>Qtd de engenheiros</Lbl><NumberInput value={s.engenheiros || 0} min={0} onChange={v => set({ engenheiros: v })} /></label>
              <label><Lbl>Dist. km/dia</Lbl><NumberInput value={s.kmDia || 0} min={0} onChange={v => set({ kmDia: v })} /></label>
              <label><Lbl>Visitas p/ orçamento</Lbl><NumberInput value={s.visitas || 0} min={0} onChange={v => set({ visitas: v })} /></label>
            </div>
          </Section>

          <Section color="#ADB9CA" title="Valores de referência">
            {REF_FIELDS.map(([k, label, hint]) => (
              <Row key={k} label={label} hint={hint}><MoneyInput value={ref[k]} onChange={v => setRef({ [k]: v } as Partial<SheetRefValues>)} /></Row>
            ))}
            <Row label="Consumo do veículo (km por litro)"><NumberInput value={ref.kmPorLitro} min={1} step={0.5} onChange={v => setRef({ kmPorLitro: v })} /></Row>
          </Section>
        </div>

        <div>
          <Section color="#9CC2E5" title="Custos por despesas">
            <Row label="Custo de mão de obra colaborador"><Money v={c.moColaborador} /></Row>
            <Row label="Custo de mão de obra engenharia"><Money v={c.moEngenharia} /></Row>
            <Row label="Custo de refeição engenharia"><Money v={c.refeicaoEngenharia} /></Row>
            <Row label="Custo de refeição colaborador"><Money v={c.refeicaoColaborador} /></Row>
            <Row label="Custo de passagem ida e volta colaborador"><Money v={c.passagemColaborador} /></Row>
            <Row label="Custo de combustível" hint="km/dia ÷ km por litro × gasolina × (dias + visitas)"><Money v={c.combustivel} /></Row>
            <Row label="Custo visita técnica / orçamento"><Money v={c.visitaTecnica} /></Row>
            <Row label="Custo da manutenção veículo"><Money v={c.manutencaoVeiculo} /></Row>
          </Section>

          <Section color="#F7CAAC" title="Custo dos materiais">
            <Row label="Valor dos materiais"><MoneyInput value={s.materiais || 0} onChange={v => set({ materiais: v })} /></Row>
            <Row label={`Impostos materiais (${pct(p.impostoMateriais)})`}><Money v={c.impostoMateriais} /></Row>
            <Row label={`Outras despesas (${pct(p.outrasDespesas)})`}><Money v={c.outrasDespesas} /></Row>
            <Row label="Locações"><MoneyInput value={s.locacoes || 0} onChange={v => set({ locacoes: v })} /></Row>
            <label className="block mt-2"><Lbl>Observação</Lbl><textarea rows={2} className={inputCls} value={s.observacao} onChange={e => set({ observacao: e.target.value })} /></label>
          </Section>
        </div>
      </div>

      <Section color="#C5E0B3" title="Previsão de despesas">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
          <Box label="Total dos materiais" value={c.totalMateriais} />
          <Box label="Mão de obra colaborador" value={c.totalMoColaborador} />
          <Box label="Mão de obra engenharia" value={c.totalMoEngenharia} />
          <Box label="Despesas operacionais" value={c.despesasOperacionais} />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
          <Box label="Subtotal operacional" value={c.subtotal} />
          <Box label={`Imposto ${pct(p.impostoNota)}`} value={c.imposto} />
          <Box label={`Margem JVM ${pct(p.margem)}`} value={c.margem} />
          <Box label="Total da nota" value={c.totalNota} color="#D8D8D8" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-stretch">
          <div className="md:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <label><Lbl>Imposto %</Lbl><NumberInput value={p.impostoNota} step={0.5} min={0} onChange={v => setPct({ impostoNota: v })} /></label>
            <label><Lbl>Margem JVM %</Lbl><NumberInput value={p.margem} step={0.5} min={0} onChange={v => setPct({ margem: v })} /></label>
            <label><Lbl>Imposto materiais %</Lbl><NumberInput value={p.impostoMateriais} step={0.5} min={0} onChange={v => setPct({ impostoMateriais: v })} /></label>
            <label><Lbl>Outras despesas %</Lbl><NumberInput value={p.outrasDespesas} step={0.5} min={0} onChange={v => setPct({ outrasDespesas: v })} /></label>
          </div>
          <div className="rounded-xl border border-slate-300 overflow-hidden text-center">
            <div className="px-2 py-1 text-[10px] font-bold uppercase text-slate-700 bg-slate-100">Percentual de desconto</div>
            <div className="flex items-center gap-2 px-2 py-1.5">
              <NumberInput value={p.desconto} step={0.5} min={0} onChange={v => setPct({ desconto: v })} className="w-20" />
              <span className="text-xs text-slate-500">%</span>
              <span className="ml-auto text-sm font-extrabold">{money(round2(c.desconto))}</span>
            </div>
          </div>
          <div className="rounded-xl border-2 border-yellow-400 overflow-hidden text-center">
            <div className="px-2 py-1 text-[10px] font-bold uppercase text-slate-800" style={{ background: '#FFFF00' }}>Valor da proposta</div>
            <div className="px-2 py-2 text-xl font-extrabold text-slate-900">{money(round2(c.valorProposta))}</div>
          </div>
        </div>
        <p className="text-[10px] text-slate-400 mt-2">O percentual de desconto é somado ao total da nota: é a folga para negociar sem perder a margem.</p>
      </Section>

      <ProfitSection c={c} p={p} onLucroMinimo={v => setPct({ lucroMinimo: v })} />

      <Section color="#FEF2CB" title="Despesas realizadas"
        right={saleId ? <button type="button" className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 normal-case" onClick={() => { setReal(realizedFromSale(saleId, r, s.quoteId)); notify('Valores trazidos da obra (diárias e contas a pagar vinculadas ao orçamento).'); }}><RefreshCw className="w-3.5 h-3.5" /> Trazer da obra</button>
          : s.quoteId && maoAgenda !== r.maoObraTerceira ? <button type="button" className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 normal-case" onClick={() => setReal({ maoObraTerceira: maoAgenda })}><RefreshCw className="w-3.5 h-3.5" /> Atualizar mão de obra da agenda</button> : undefined}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
          <label><Lbl>Total dos materiais</Lbl><MoneyInput value={r.materiais} onChange={v => setReal({ materiais: v })} /></label>
          <label><Lbl>Mão de obra terceira</Lbl><MoneyInput value={r.maoObraTerceira} onChange={v => setReal({ maoObraTerceira: v })} />
            {diariasAgenda > 0 && <span className="block text-[10px] text-slate-500 mt-0.5">{diariasAgenda} diária(s) da agenda: {money(maoAgenda)}</span>}</label>
          <label><Lbl>Mão de obra engenharia</Lbl><MoneyInput value={r.maoObraEngenharia} onChange={v => setReal({ maoObraEngenharia: v })} /></label>
          <label><Lbl>Despesas operacionais</Lbl><MoneyInput value={r.despesasOperacionais} onChange={v => setReal({ despesasOperacionais: v })} /></label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-xs">
            <thead><tr><th className={thCls} /><th className={`${thCls} text-right`}>Previsto</th><th className={`${thCls} text-right`}>Realizado</th><th className={`${thCls} text-right`}>Diferença</th></tr></thead>
            <tbody>
              {([
                ['Materiais', c.totalMateriais, r.materiais],
                ['Mão de obra colaborador / terceira', c.totalMoColaborador, r.maoObraTerceira],
                ['Mão de obra engenharia', c.totalMoEngenharia, r.maoObraEngenharia],
                ['Despesas operacionais', c.despesasOperacionais, r.despesasOperacionais],
                ['Total', c.subtotal, realTotal]
              ] as Array<[string, number, number]>).map(([l, prev, real]) => (
                <tr key={l} className={l === 'Total' ? 'font-bold' : ''}>
                  <td className={tdCls}>{l}</td><td className={`${tdCls} text-right`}>{money(round2(prev))}</td><td className={`${tdCls} text-right`}>{money(real)}</td>
                  <td className={`${tdCls} text-right ${real > prev ? 'text-red-600' : 'text-emerald-700'}`}>{real ? money(round2(prev - real)) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {realTotal > 0 && (
          <p className={`text-xs font-bold mt-2 ${lucroReal < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
            Resultado real: {money(round2(lucroReal))} ({pct(realReceita ? round2((lucroReal / realReceita) * 100) : 0)}) — total da nota sem imposto ({money(round2(realReceita))}) menos o realizado.
          </p>
        )}
        {!saleId && <p className="text-[10px] text-slate-400 mt-1">Depois que o orçamento for aprovado, use “Trazer da obra” para preencher com as diárias e contas a pagar vinculadas a ele.</p>}
      </Section>
    </Modal>
  );
};


/**
 * Lucro de verdade: imposto sobre o valor que vai na nota e lucro como % do preço,
 * sem desconto e com todo o desconto; até quanto dá para descontar.
 */
const ProfitSection: React.FC<{ c: SheetCalc; p: SheetPercents; onLucroMinimo: (v: number) => void }> = ({ c, p, onLucroMinimo }) => {
  const r = sheetProfit(c, p);
  if (c.subtotal <= 0) return null;
  const tone = (s: SheetProfitScenario) => (s.lucro < 0 ? 'text-red-600' : s.lucroPct < r.lucroMinimoPct ? 'text-amber-700' : 'text-emerald-700');
  const Row2: React.FC<{ title: string; s: SheetProfitScenario }> = ({ title, s }) => (
    <tr>
      <td className={tdCls}>{title}</td>
      <td className={`${tdCls} text-right`}>{money(s.preco)}</td>
      <td className={`${tdCls} text-right`}>{money(s.imposto)}</td>
      <td className={`${tdCls} text-right font-bold ${tone(s)}`}>{money(s.lucro)}</td>
      <td className={`${tdCls} text-right font-bold ${tone(s)}`}>{pct(s.lucroPct)}</td>
    </tr>
  );
  const faltaImposto = round2(r.semDesconto.imposto - r.impostoReservado);
  return (
    <Section color="#E2EFDA" title="Lucro real sobre o preço">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-xs">
          <thead><tr>
            <th className={thCls}>Cenário</th><th className={`${thCls} text-right`}>Preço na nota</th>
            <th className={`${thCls} text-right`}>Imposto ({pct(p.impostoNota)} do preço)</th><th className={`${thCls} text-right`}>Lucro</th><th className={`${thCls} text-right`}>% do preço</th>
          </tr></thead>
          <tbody>
            <Row2 title="Vendendo pelo valor da proposta" s={r.semDesconto} />
            <Row2 title={`Dando todo o desconto (${pct(p.desconto)})`} s={r.comDesconto} />
          </tbody>
        </table>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3 text-xs">
        <label className="flex items-center gap-2">
          <span className="font-bold text-slate-600">Lucro mínimo aceitável</span>
          <NumberInput className="w-20" value={p.lucroMinimo ?? 15} step={1} min={0} onChange={onLucroMinimo} />
          <span className="text-slate-500">% do preço</span>
        </label>
        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2">
          Desconto máximo mantendo {pct(r.lucroMinimoPct)}: <b className={r.descontoMaxPct < 0 ? 'text-red-600' : 'text-slate-900'}>{r.descontoMaxPct < 0 ? 'nenhum' : pct(r.descontoMaxPct)}</b>
          {Number.isFinite(r.precoMinimo) && <span className="text-slate-500"> (preço mínimo {money(r.precoMinimo)})</span>}
        </div>
        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2">
          Desconto que zera o lucro: <b>{pct(r.descontoEquilibrioPct)}</b> <span className="text-slate-500">(preço {money(r.precoEquilibrio)})</span>
        </div>
      </div>
      {r.comDesconto.lucroPct < r.lucroMinimoPct && (
        <p className={`text-xs font-semibold mt-2 ${r.comDesconto.lucro < 0 ? 'text-red-600' : 'text-amber-700'}`}>
          Atenção: se o cliente levar os {pct(p.desconto)} de desconto, o lucro fica em {pct(r.comDesconto.lucroPct)} do preço, abaixo do mínimo de {pct(r.lucroMinimoPct)}.
        </p>
      )}
      {faltaImposto > 0.5 && (
        <p className="text-[11px] text-slate-500 mt-1">
          A planilha reserva {money(r.impostoReservado)} de imposto (calculado antes do desconto), mas o imposto sobre o valor da proposta é {money(r.semDesconto.imposto)}: {money(faltaImposto)} a mais, já descontados do lucro acima.
        </p>
      )}
    </Section>
  );
};
