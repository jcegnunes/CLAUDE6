/** Resultado (DRE simplificado) do ano, mês a mês, por regime de caixa ou competência. */
import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronRight as Arrow, Download, Info } from 'lucide-react';
import { active } from '../repository';
import { buildDre, DRE_GROUP_LABEL, money, monthLabel, pct, round2, todayIso, type DreRow } from '../rules';
import type { DreGroup } from '../types';
import { btnIcon, btnSecondary, cardCls, PageHeader, StatCard, useGestaoData } from './ui';
import { go } from '../nav';
import { openParametros } from './SettingsView';
import { SimplesCard } from './SimplesCard';

type Regime = 'caixa' | 'competencia';

const fmt = (n: number) => (Math.abs(n) < 0.005 ? '—' : n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

export const DreView: React.FC = () => {
  useGestaoData();
  const today = todayIso();
  const [ano, setAno] = useState(Number(today.slice(0, 4)));
  const [regime, setRegime] = useState<Regime>('caixa');
  const [aberto, setAberto] = useState<Record<string, boolean>>({});
  const entries = active('entries');
  const dre = useMemo(() => buildDre(entries, active('categories'), ano, regime), [entries, ano, regime]);
  const retencoes = useMemo(() => dre.meses.map(m => round2(active('invoices').filter(i => !i.cancelada && i.dataEmissao.startsWith(m)).reduce((a, i) => a + i.retencoes, 0))), [dre, entries]); // eslint-disable-line react-hooks/exhaustive-deps
  const semCategoria = entries.filter(e => !e.deletedAt && !e.cancelado && !e.categoriaId && (regime === 'caixa' ? e.pagoEm?.startsWith(String(ano)) : (e.competencia || e.vencimento).startsWith(String(ano)))).length;

  const G = dre.grupos;
  const receita = G.receita.total;
  const gastos = round2(G.imposto.total + G.custo.total + G.despesa.total);
  const margem = receita ? round2((dre.resultado.total / receita) * 100) : 0;
  const mesAtual = today.slice(0, 7);

  const exportCsv = () => {
    const lines: string[][] = [['Linha', ...dre.meses.map(monthLabel), 'Total']];
    const add = (r: DreRow, prefix = '') => lines.push([prefix + r.label, ...r.meses.map(v => v.toFixed(2).replace('.', ',')), r.total.toFixed(2).replace('.', ',')]);
    const grp = (g: DreGroup, sinal: string) => { add({ ...G[g], label: `${sinal} ${G[g].label}` }); G[g].categorias.forEach(c => add(c, '    ')); };
    grp('receita', '(+)'); grp('imposto', '(−)'); add(dre.receitaLiquida, '= ');
    grp('custo', '(−)'); add(dre.lucroBruto, '= '); grp('despesa', '(−)'); add(dre.resultadoOperacional, '= ');
    grp('receita_financeira', '(+)'); add(dre.resultado, '= ');
    const csv = '﻿' + lines.map(l => l.map(c => `"${c.replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `DRE-${ano}-${regime}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const cell = (v: number, i: number, strong?: boolean, neg?: boolean) => (
    <td key={i} className={`px-2 py-1.5 text-right text-[11px] whitespace-nowrap border-b border-slate-100 ${dre.meses[i] === mesAtual ? 'bg-blue-50/60' : ''} ${strong ? 'font-bold' : ''} ${neg && v < -0.005 ? 'text-red-600' : ''}`}>{fmt(v)}</td>
  );
  const totalCell = (v: number, strong?: boolean, neg?: boolean) => (
    <td className={`px-2 py-1.5 text-right text-[11px] whitespace-nowrap border-b border-slate-100 bg-slate-50 ${strong ? 'font-extrabold' : 'font-semibold'} ${neg && v < -0.005 ? 'text-red-600' : ''}`}>{fmt(v)}</td>
  );
  const pctCell = (v: number) => <td className="px-2 py-1.5 text-right text-[10px] text-slate-500 border-b border-slate-100 bg-slate-50">{receita ? pct(round2((v / receita) * 100)) : ''}</td>;

  const GroupRows: React.FC<{ g: DreGroup; sinal: '+' | '−' }> = ({ g, sinal }) => {
    const row = G[g];
    const open = aberto[g] ?? (g !== 'receita_financeira');
    if (!row.categorias.length && (g === 'receita_financeira')) return null;
    return (
      <>
        <tr className="cursor-pointer hover:bg-slate-50" onClick={() => setAberto({ ...aberto, [g]: !open })}>
          <td className="px-2 py-1.5 text-[11px] font-bold text-slate-800 border-b border-slate-100 whitespace-nowrap sticky left-0 bg-white">
            {row.categorias.length ? (open ? <ChevronDown className="w-3 h-3 inline mr-1" /> : <Arrow className="w-3 h-3 inline mr-1" />) : <span className="inline-block w-4" />}
            ({sinal}) {DRE_GROUP_LABEL[g]}
          </td>
          {row.meses.map((v, i) => cell(v, i, true))}
          {totalCell(row.total)}{pctCell(row.total)}
        </tr>
        {open && row.categorias.map(c => (
          <tr key={c.key}>
            <td className="pl-8 pr-2 py-1 text-[11px] text-slate-600 border-b border-slate-100 whitespace-nowrap sticky left-0 bg-white">{c.label}</td>
            {c.meses.map((v, i) => cell(v, i))}
            {totalCell(c.total)}{pctCell(c.total)}
          </tr>
        ))}
      </>
    );
  };

  const TotalRow: React.FC<{ r: DreRow; big?: boolean }> = ({ r, big }) => (
    <tr className={big ? 'bg-emerald-50' : 'bg-slate-50'}>
      <td className={`px-2 py-2 text-[11px] font-extrabold border-b border-slate-200 whitespace-nowrap sticky left-0 ${big ? 'bg-emerald-50' : 'bg-slate-50'}`}>= {r.label}</td>
      {r.meses.map((v, i) => cell(v, i, true, true))}
      {totalCell(r.total, true, true)}{pctCell(r.total)}
    </tr>
  );

  return (
    <div>
      <PageHeader title="Resultado (DRE)" subtitle="Quanto a empresa ganhou ou perdeu em cada mês: receitas menos impostos, custos das obras e despesas."
        actions={<>
          <div className="inline-flex items-center rounded-xl border border-slate-300 bg-white">
            <button type="button" className={btnIcon} onClick={() => setAno(ano - 1)} aria-label="Ano anterior"><ChevronLeft className="w-4 h-4" /></button>
            <span className="px-2 text-sm font-bold">{ano}</span>
            <button type="button" className={btnIcon} onClick={() => setAno(ano + 1)} aria-label="Próximo ano"><ChevronRight className="w-4 h-4" /></button>
          </div>
          <div className="inline-flex rounded-xl border border-slate-300 bg-white overflow-hidden text-xs">
            {([['caixa', 'Caixa (realizado)'], ['competencia', 'Competência (lançado)']] as Array<[Regime, string]>).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setRegime(k)} className={`px-3 py-2 font-semibold ${regime === k ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{l}</button>
            ))}
          </div>
          <button type="button" className={btnSecondary} onClick={exportCsv}><Download className="w-4 h-4" /> Exportar (Excel)</button>
        </>} />
      <SimplesCard />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <StatCard label={`Receita ${ano}`} value={money(receita)} tone="blue" />
        <StatCard label="Impostos, custos e despesas" value={money(gastos)} tone="red" />
        <StatCard label="Resultado" value={money(dre.resultado.total)} tone={dre.resultado.total < 0 ? 'red' : 'green'} />
        <StatCard label="Margem líquida" value={pct(margem)} hint="resultado ÷ receita" tone={margem < 0 ? 'red' : 'slate'} />
      </div>

      <div className={`${cardCls} overflow-x-auto`}>
        <table className="w-full min-w-[1100px] border-collapse">
          <thead>
            <tr>
              <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-slate-500 bg-slate-50 border-b border-slate-200 sticky left-0">{regime === 'caixa' ? 'Pela data do pagamento' : 'Pelo mês de referência'}</th>
              {dre.meses.map(m => <th key={m} className={`px-2 py-2 text-right text-[10px] font-bold uppercase border-b border-slate-200 ${m === mesAtual ? 'bg-blue-100 text-blue-800' : 'bg-slate-50 text-slate-500'}`}>{monthLabel(m)}</th>)}
              <th className="px-2 py-2 text-right text-[10px] font-bold uppercase text-slate-700 bg-slate-100 border-b border-slate-200">Total</th>
              <th className="px-2 py-2 text-right text-[10px] font-bold uppercase text-slate-500 bg-slate-100 border-b border-slate-200">% rec.</th>
            </tr>
          </thead>
          <tbody>
            <GroupRows g="receita" sinal="+" />
            <GroupRows g="imposto" sinal="−" />
            <TotalRow r={dre.receitaLiquida} />
            <GroupRows g="custo" sinal="−" />
            <TotalRow r={dre.lucroBruto} />
            <GroupRows g="despesa" sinal="−" />
            <TotalRow r={dre.resultadoOperacional} />
            <GroupRows g="receita_financeira" sinal="+" />
            <TotalRow r={dre.resultado} big />
            {retencoes.some(v => v > 0) && (
              <tr>
                <td className="px-2 py-1.5 text-[10px] text-slate-500 italic sticky left-0 bg-white whitespace-nowrap">Retenções nas notas emitidas (ISS etc.)*</td>
                {retencoes.map((v, i) => <td key={i} className="px-2 py-1.5 text-right text-[10px] text-slate-500 italic">{fmt(v)}</td>)}
                <td className="px-2 py-1.5 text-right text-[10px] text-slate-500 italic bg-slate-50">{fmt(retencoes.reduce((a, b) => a + b, 0))}</td><td className="bg-slate-50" />
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-3 space-y-1 text-[11px] text-slate-500">
        <p className="flex items-start gap-1.5"><Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span><b>Caixa</b>: só o que foi pago/recebido, na data da baixa. <b>Competência</b>: tudo o que foi lançado para o mês (pago ou não), bom para ver o mês "fechado" antes de receber.
          Cada categoria entra numa linha do DRE; para mudar, edite a categoria em <button type="button" className="text-blue-600 font-semibold" onClick={() => openParametros('categorias')}>Parâmetros da Gestão → Categorias financeiras</button>.</span></p>
        {retencoes.some(v => v > 0) && <p>* As retenções ficam fora do resultado porque a receita é lançada pelo valor líquido da nota. Use o número para conferir com o contador.</p>}
        {semCategoria > 0 && <p className="text-amber-700 font-semibold">{semCategoria} lançamento(s) sem categoria neste ano entram como "Sem categoria". Categorize em Contas a pagar/receber para o DRE ficar certo.</p>}
      </div>
    </div>
  );
};
