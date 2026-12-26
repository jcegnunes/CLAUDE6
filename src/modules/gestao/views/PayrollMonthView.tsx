/** Folha mensal (gerencial): lançamentos do mês, cálculo, custo da empresa, rateio por obra e fechamento. */
import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Lock, Plus, Trash2, Unlock, Wallet } from 'lucide-react';
import { saleLabel } from '../repository';
import { closePayroll, openPayroll, payrollRows, payrollTotalsOf, reopenPayroll, runOf, savePayrollLine, type PayrollRow } from '../rh';
import { addMonths, money, monthLabel, todayIso } from '../rules';
import type { PayrollRun, PayslipLine } from '../types';
import { SaleSelect } from './pickers';
import {
  Badge, btnPrimary, btnSecondary, btnSuccess, cardCls, confirmAsk, EmptyState, Field, Modal, MoneyInput, notify, notifyError, NumberInput,
  PageHeader, StatCard, Table, tdCls, thCls, useGestaoData, btnIcon
} from './ui';

export const PayrollMonthView: React.FC = () => {
  useGestaoData();
  const [comp, setComp] = useState(todayIso().slice(0, 7));
  const [edit, setEdit] = useState<PayrollRow | null>(null);
  const run = runOf(comp);
  const rows = run ? payrollRows(run) : [];
  const t = rows.length ? payrollTotalsOf(rows) : undefined;
  const fechada = run?.status === 'fechada';
  const move = (n: number) => setComp(addMonths(`${comp}-01`, n).slice(0, 7));

  const open = () => { try { openPayroll(comp); } catch (e) { notifyError(e); } };
  const close = async () => {
    if (!run || !t) return;
    if (!(await confirmAsk(`Fechar a folha de ${monthLabel(comp)}?`, { detail: `Lança em Contas a pagar: salários líquidos (${money(t.liquido)}), FGTS (${money(t.fgts)}) e INSS + IRRF${t.patronal ? ' + patronal' : ''} (${money(t.inss + t.irrf + t.patronal)}).\nConfira os valores com a folha da contabilidade antes.`, okLabel: 'Fechar folha' }))) return;
    try { closePayroll(run); notify('Folha fechada e lançada em Contas a pagar.'); } catch (e) { notifyError(e); }
  };
  const reopen = async () => {
    if (!run) return;
    if (!(await confirmAsk('Reabrir a folha?', { detail: 'Os lançamentos ainda não pagos desta folha saem de Contas a pagar.', danger: true, okLabel: 'Reabrir' }))) return;
    try { reopenPayroll(run); notify('Folha reaberta.'); } catch (e) { notifyError(e); }
  };

  return (
    <div>
      <PageHeader title="Folha mensal" subtitle="Cálculo gerencial (custo e caixa) com as tabelas de Parâmetros. O recibo oficial, o eSocial e as guias continuam com a contabilidade: substitua o INSS/IRRF pelos dela se diferirem."
        actions={<>
          <div className="inline-flex items-center rounded-xl border border-slate-300 bg-white">
            <button type="button" className={btnIcon} onClick={() => move(-1)} aria-label="Mês anterior"><ChevronLeft className="w-4 h-4" /></button>
            <span className="px-2 text-sm font-bold capitalize">{monthLabel(comp)}</span>
            <button type="button" className={btnIcon} onClick={() => move(1)} aria-label="Próximo mês"><ChevronRight className="w-4 h-4" /></button>
          </div>
          {run && !fechada && <button type="button" className={btnSecondary} onClick={open}><Plus className="w-4 h-4" /> Atualizar funcionários</button>}
          {run && !fechada && <button type="button" className={btnSuccess} onClick={close}><Lock className="w-4 h-4" /> Fechar folha</button>}
          {fechada && <button type="button" className={btnSecondary} onClick={reopen}><Unlock className="w-4 h-4" /> Reabrir</button>}
        </>} />
      {!run ? (
        <EmptyState icon={Wallet} title={`Folha de ${monthLabel(comp)} não aberta`} text="Abra a folha para lançar horas extras, faltas e o rateio por obra de cada funcionário ativo no mês."
          action={<button type="button" className={btnPrimary} onClick={open}>Abrir folha do mês</button>} />
      ) : (
        <>
          {t && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
              <StatCard label="Salários brutos" value={money(t.bruto)} hint={`${rows.length} funcionário(s)`} />
              <StatCard label="Líquido a pagar" value={money(t.liquido)} tone="blue" />
              <StatCard label="Encargos e provisões" value={money(t.fgts + t.patronal + t.provFerias + t.prov13 + t.fgtsProvisoes)} hint="FGTS, patronal, férias, 13º" tone="amber" />
              <StatCard label="Custo total da empresa" value={money(t.custoTotal)} tone="red" hint="com benefícios" />
            </div>
          )}
          {fechada && <p className="mb-3"><Badge color="green">Fechada em {run.fechadaEm?.split('-').reverse().join('/')}</Badge> <span className="text-xs text-slate-500">salários com vencimento em {run.vencimentoSalarios?.split('-').reverse().join('/')}</span></p>}
          {rows.length === 0 ? <p className="text-xs text-slate-400">Nenhum funcionário ativo neste mês.</p> : (
            <Table head={<><th className={thCls}>Funcionário</th><th className={`${thCls} text-right`}>Bruto</th><th className={`${thCls} text-right`}>INSS</th><th className={`${thCls} text-right`}>IRRF</th><th className={`${thCls} text-right`}>Outros desc.</th><th className={`${thCls} text-right`}>Líquido</th><th className={`${thCls} text-right`}>Custo empresa</th><th className={thCls}>Obras</th></>}>
              {rows.map(r => (
                <tr key={r.employee.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setEdit(r)}>
                  <td className={tdCls}><b>{r.employee.nome}</b><br /><span className="text-slate-400">{r.line.dias < 30 ? `${r.line.dias} dias` : 'mês cheio'}{r.line.he50 + r.line.he100 ? ` · ${r.line.he50 + r.line.he100}h extras` : ''}{r.line.faltas ? ` · ${r.line.faltas} falta(s)` : ''}</span></td>
                  <td className={`${tdCls} text-right`}>{money(r.calc.bruto)}</td>
                  <td className={`${tdCls} text-right`}>{money(r.calc.inss)}{r.line.inssManual !== undefined && <span className="block text-[9px] text-blue-600">contabilidade</span>}</td>
                  <td className={`${tdCls} text-right`}>{money(r.calc.irrf)}{r.line.irrfManual !== undefined && <span className="block text-[9px] text-blue-600">contabilidade</span>}</td>
                  <td className={`${tdCls} text-right`}>{money(r.calc.vt + r.calc.outrosDescontos + r.calc.adiantamento)}</td>
                  <td className={`${tdCls} text-right font-bold`}>{money(r.calc.liquido)}</td>
                  <td className={`${tdCls} text-right`}>{money(r.calc.custoTotal)}</td>
                  <td className={tdCls}>{r.line.rateio?.length ? r.line.rateio.map(x => `${x.pct}%`).join(' + ') : <span className="text-slate-400">—</span>}</td>
                </tr>
              ))}
            </Table>
          )}
        </>
      )}
      {edit && run && <LineForm run={run} row={edit} locked={fechada} onClose={() => setEdit(null)} />}
    </div>
  );
};

const LineForm: React.FC<{ run: PayrollRun; row: PayrollRow; locked: boolean; onClose: () => void }> = ({ run, row, locked, onClose }) => {
  const [l, setL] = useState<PayslipLine>({ ...row.line, rateio: (row.line.rateio || []).map(x => ({ ...x })) });
  const set = (x: Partial<PayslipLine>) => setL(prev => ({ ...prev, ...x }));
  const c = payrollRows({ ...run, linhas: [l] })[0]?.calc || row.calc;
  const save = () => { try { savePayrollLine(run, l); notify('Lançamentos salvos.'); onClose(); } catch (e) { notifyError(e); } };
  const somaRateio = l.rateio.reduce((s, r) => s + (r.pct || 0), 0);
  const line = (label: string, v: number, neg = false, strong = false) => v ? (
    <div className={`flex justify-between ${strong ? 'font-bold border-t border-slate-200 pt-1' : ''}`}><span>{label}</span><span>{neg ? '− ' : ''}{money(v)}</span></div>
  ) : null;

  return (
    <Modal size="lg" title={`${row.employee.nome} — ${monthLabel(run.competencia)}`} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>{locked ? 'Fechar' : 'Cancelar'}</button>{!locked && <button type="button" className={btnPrimary} onClick={save}>Salvar</button>}</>}>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Dias trabalhados"><NumberInput value={l.dias} min={0} onChange={n => set({ dias: Math.min(30, Math.max(0, n)) })} /></Field>
            <Field label="Faltas (dias)"><NumberInput value={l.faltas} min={0} onChange={n => set({ faltas: n })} /></Field>
            <Field label="Horas extras 50%"><NumberInput value={l.he50} min={0} step={0.5} onChange={n => set({ he50: n })} /></Field>
            <Field label="Horas extras 100%"><NumberInput value={l.he100} min={0} step={0.5} onChange={n => set({ he100: n })} /></Field>
            <Field label="Outros proventos" hint="Bônus, adicional noturno, DSR..."><MoneyInput value={l.outrosProventos} onChange={n => set({ outrosProventos: n })} /></Field>
            <Field label="Outros descontos"><MoneyInput value={l.outrosDescontos} onChange={n => set({ outrosDescontos: n })} /></Field>
            <Field label="Adiantamento (vale)"><MoneyInput value={l.adiantamento} onChange={n => set({ adiantamento: n })} /></Field>
            <div />
            <Field label="INSS da contabilidade" hint="Vazio: calculado"><input type="number" step={0.01} className="w-full p-2 border border-slate-300 rounded-xl text-xs text-right" value={l.inssManual ?? ''} onChange={e => set({ inssManual: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field>
            <Field label="IRRF da contabilidade" hint="Vazio: calculado"><input type="number" step={0.01} className="w-full p-2 border border-slate-300 rounded-xl text-xs text-right" value={l.irrfManual ?? ''} onChange={e => set({ irrfManual: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field>
          </div>
          <h4 className="font-bold text-xs mt-4 mb-1">Rateio por obra</h4>
          <p className="text-[11px] text-slate-500 mb-2">% do custo deste mês que vai para cada obra (o resto fica como despesa geral).</p>
          {l.rateio.map((r, i) => (
            <div key={i} className="flex items-center gap-2 mb-2">
              <div className="flex-1"><SaleSelect value={r.saleId} onChange={v => set({ rateio: l.rateio.map((x, j) => (j === i ? { ...x, saleId: v } : x)) })} placeholder="Escolha a obra..." /></div>
              <div className="w-20"><NumberInput value={r.pct} min={0} onChange={n => set({ rateio: l.rateio.map((x, j) => (j === i ? { ...x, pct: n } : x)) })} /></div>
              <span className="text-xs">%</span>
              <button type="button" className={btnIcon} onClick={() => set({ rateio: l.rateio.filter((_, j) => j !== i) })}><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
          {!locked && <button type="button" className={btnSecondary} onClick={() => set({ rateio: [...l.rateio, { saleId: '', pct: Math.max(0, 100 - somaRateio) }] })}><Plus className="w-4 h-4" /> Obra</button>}
          {somaRateio > 100 && <p className="text-xs text-red-600 mt-1">O rateio passa de 100%.</p>}
          {l.rateio.filter(r => r.saleId).length > 0 && <p className="text-[11px] text-slate-500 mt-2">{l.rateio.filter(r => r.saleId).map(r => `${saleLabel(r.saleId)}: ${money((c.custoTotal * r.pct) / 100)}`).join(' · ')}</p>}
        </div>
        <div className={`${cardCls} p-3 text-xs space-y-1 h-fit`}>
          <h4 className="font-bold mb-1">Recibo (estimativa)</h4>
          {line('Salário', c.salario)}{line('Periculosidade', c.periculosidade)}{line('Horas extras', c.horasExtras)}{line('Outros proventos', c.outrosProventos)}{line('Faltas', c.faltas, true)}
          {line('Bruto', c.bruto, false, true)}
          {line('INSS', c.inss, true)}{line('IRRF', c.irrf, true)}{line('Vale-transporte (6%)', c.vt, true)}{line('Outros descontos', c.outrosDescontos, true)}{line('Adiantamento', c.adiantamento, true)}
          {line('Líquido', c.liquido, false, true)}
          <h4 className="font-bold pt-3 mb-1">Custo da empresa</h4>
          {line('FGTS', c.fgts)}{line('INSS patronal / RAT / terceiros', c.patronal)}{line('Provisão de férias + 1/3', c.provFerias)}{line('Provisão de 13º', c.prov13)}{line('FGTS sobre provisões', c.fgtsProvisoes)}{line('Benefícios', c.beneficios)}
          {line('Custo total', c.custoTotal, false, true)}
        </div>
      </div>
    </Modal>
  );
};
