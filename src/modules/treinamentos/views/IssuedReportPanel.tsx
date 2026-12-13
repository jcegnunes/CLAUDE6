/** Relatórios → certificados emitidos: filtros, totais por agrupamento, lista, PDF e CSV. */
import React, { useMemo, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet, Loader2, X } from 'lucide-react';
import { saveFileLocally } from '../../../utils/nativeFileSaver';
import { getCertificates } from '../repository';
import {
  filterIssuedCertificates, groupIssuedCertificates, issuedCsv, issuedReportFileName, issuedRow,
  ISSUED_COLUMNS, MONTH_NAMES, participantOptions, summarizeIssued, yearOptions,
  type IssuedGroupBy, type IssuedReportFilter
} from '../issuedReport';
import { certificateSituation, todayIso } from '../rules';
import { btnPrimary, btnSecondary, cardCls, EmptyState, Field, inputCls, SituationBadge } from './ui';
import { useTrainingCompanies } from './CompanySelect';
import { companyLabel, companyOptionText } from '../companies';

const GROUP_LABEL: Record<IssuedGroupBy, string> = { empresa: 'Empresa', curso: 'Treinamento', mes: 'Mês de emissão', colaborador: 'Colaborador' };
/** Linhas mostradas na tela (PDF e CSV levam todas). */
const SCREEN_LIMIT = 500;

export const IssuedReportPanel: React.FC = () => {
  const [filter, setFilter] = useState<IssuedReportFilter>({ participant: '', company: '', year: '', month: '', includeCancelled: false });
  const [groupBy, setGroupBy] = useState<IssuedGroupBy>('empresa');
  const [busy, setBusy] = useState<'pdf' | 'csv' | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const all = getCertificates();
  // só as empresas cadastradas em Clientes do módulo Treinamentos
  const companies = useTrainingCompanies();
  const years = useMemo(() => yearOptions(all), [all]);
  const people = useMemo(() => participantOptions(all), [all]);
  const list = useMemo(() => filterIssuedCertificates(all, filter, companies), [all, filter, companies]);
  const summary = summarizeIssued(list);
  const groups = useMemo(() => groupIssuedCertificates(list, groupBy), [list, groupBy]);
  const today = todayIso();
  const set = (patch: Partial<IssuedReportFilter>) => { setFilter(f => ({ ...f, ...patch })); setMessage(null); };
  const hasFilter = !!(filter.participant || filter.company || filter.year || filter.includeCancelled);

  const exportPdf = async () => {
    setBusy('pdf'); setMessage(null);
    try {
      const { exportIssuedReport } = await import('../issuedReportPdf');
      await exportIssuedReport(list, filter);
      setMessage({ text: `PDF gerado: ${issuedReportFileName(filter, 'pdf')}` });
    } catch (err) {
      setMessage({ text: `Falha ao gerar o PDF: ${err instanceof Error ? err.message : String(err)}`, error: true });
    } finally { setBusy(null); }
  };

  const exportCsv = async () => {
    setBusy('csv'); setMessage(null);
    try {
      const filename = issuedReportFileName(filter, 'csv');
      await saveFileLocally({ filename, data: issuedCsv(list, today), mimeType: 'text/csv;charset=utf-8', title: 'Certificados emitidos', category: 'csv' });
      setMessage({ text: `Planilha gerada: ${filename}` });
    } catch (err) {
      setMessage({ text: `Falha ao gerar a planilha: ${err instanceof Error ? err.message : String(err)}`, error: true });
    } finally { setBusy(null); }
  };

  const cards = [
    { label: 'Certificados', value: summary.total },
    { label: 'Colaboradores', value: summary.participants },
    { label: 'Empresas', value: summary.companies },
    { label: 'Treinamentos', value: summary.courses },
    ...(filter.includeCancelled ? [{ label: 'Cancelados', value: summary.cancelled }] : [])
  ];
  const maxGroup = Math.max(1, ...groups.map(g => g.total));

  return (
    <div className="space-y-4">
      <div className={`${cardCls} p-4 space-y-3`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Field label="Colaborador" hint="Nome ou CPF">
            <input className={inputCls} list="issued-report-people" value={filter.participant} placeholder="Todos" onChange={e => set({ participant: e.target.value })} />
            <datalist id="issued-report-people">{people.map(p => <option key={p} value={p} />)}</datalist>
          </Field>
          <Field label="Empresa">
            <select className={inputCls} value={filter.company} onChange={e => set({ company: e.target.value })}>
              <option value="">Todas</option>
              {companies.map(c => <option key={c.id} value={companyLabel(c)}>{companyOptionText(c)}</option>)}
            </select>
          </Field>
          <Field label="Ano de emissão">
            <select className={inputCls} value={filter.year} onChange={e => set({ year: e.target.value, month: e.target.value ? filter.month : '' })}>
              <option value="">Todos</option>
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </Field>
          <Field label="Mês de emissão" hint={filter.year ? undefined : 'Escolha o ano primeiro'}>
            <select className={inputCls} value={filter.month} disabled={!filter.year} onChange={e => set({ month: e.target.value })}>
              <option value="">Ano inteiro</option>
              {MONTH_NAMES.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
            </select>
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
              <input type="checkbox" checked={!!filter.includeCancelled} onChange={e => set({ includeCancelled: e.target.checked })} />
              Incluir certificados cancelados
            </label>
            {hasFilter && (
              <button type="button" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
                onClick={() => set({ participant: '', company: '', year: '', month: '', includeCancelled: false })}>
                <X className="w-3.5 h-3.5" /> Limpar filtros
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnSecondary} disabled={!!busy || !list.length} onClick={exportCsv}>
              {busy === 'csv' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />} Planilha (CSV)
            </button>
            <button type="button" className={btnPrimary} disabled={!!busy || !list.length} onClick={exportPdf}>
              {busy === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Emitir PDF
            </button>
          </div>
        </div>
        {message && (
          <p className={`text-[11px] rounded-xl px-3 py-2 border ${message.error ? 'text-red-700 bg-red-50 border-red-200' : 'text-emerald-800 bg-emerald-50 border-emerald-200'}`}>{message.text}</p>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {cards.map(c => (
          <div key={c.label} className={`${cardCls} p-3`}>
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{c.label}</p>
            <p className="text-2xl font-black text-slate-900">{c.value}</p>
          </div>
        ))}
      </div>

      {!list.length ? (
        <EmptyState icon={BarChart3} title="Nenhum certificado emitido com estes filtros" text={all.length ? 'Altere ou limpe os filtros.' : 'Os certificados emitidos em Turmas ou Certificados aparecem aqui.'} />
      ) : (
        <>
          <div className={`${cardCls} p-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="font-bold text-sm text-slate-900">Totais por {GROUP_LABEL[groupBy].toLowerCase()}</h3>
              <div className="inline-flex rounded-xl border border-slate-200 overflow-hidden" role="group" aria-label="Agrupar por">
                {(Object.keys(GROUP_LABEL) as IssuedGroupBy[]).map(g => (
                  <button key={g} type="button" onClick={() => setGroupBy(g)}
                    className={`px-3 py-1.5 text-xs font-semibold ${groupBy === g ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
                    {GROUP_LABEL[g]}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 border-b border-slate-200">
                    <th className="py-1.5 pr-3 font-semibold">{GROUP_LABEL[groupBy]}</th>
                    <th className="py-1.5 pr-3 font-semibold w-1/3"></th>
                    <th className="py-1.5 pr-3 font-semibold text-right">Certificados</th>
                    <th className="py-1.5 pr-3 font-semibold text-right">Colaboradores</th>
                    {filter.includeCancelled && <th className="py-1.5 font-semibold text-right">Cancelados</th>}
                  </tr>
                </thead>
                <tbody>
                  {groups.map(g => (
                    <tr key={g.key} className="border-b border-slate-100">
                      <td className="py-1.5 pr-3 font-semibold text-slate-800">{g.label}</td>
                      <td className="py-1.5 pr-3"><div className="h-2 rounded-full bg-blue-500" style={{ width: `${Math.max(2, (g.total / maxGroup) * 100)}%` }} /></td>
                      <td className="py-1.5 pr-3 text-right font-bold text-slate-900">{g.total}</td>
                      <td className="py-1.5 pr-3 text-right text-slate-700">{g.participants}</td>
                      {filter.includeCancelled && <td className="py-1.5 text-right text-slate-700">{g.cancelled}</td>}
                    </tr>
                  ))}
                  <tr className="font-bold text-slate-900">
                    <td className="py-1.5 pr-3">Total</td>
                    <td />
                    <td className="py-1.5 pr-3 text-right">{summary.total}</td>
                    <td className="py-1.5 pr-3 text-right">{summary.participants}</td>
                    {filter.includeCancelled && <td className="py-1.5 text-right">{summary.cancelled}</td>}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className={`${cardCls} overflow-hidden`}>
            <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-sm text-slate-900">Certificados emitidos</h3>
              {list.length > SCREEN_LIMIT && <span className="text-[11px] text-slate-500">Mostrando {SCREEN_LIMIT} de {list.length}; o PDF e a planilha levam todos.</span>}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50">
                  <tr className="text-left text-slate-600">
                    {ISSUED_COLUMNS.map(h => <th key={h} className="px-3 py-2 font-semibold whitespace-nowrap">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {list.slice(0, SCREEN_LIMIT).map(c => {
                    const row = issuedRow(c, today);
                    return (
                      <tr key={c.id} className="border-t border-slate-100 hover:bg-slate-50">
                        <td className="px-3 py-2 font-semibold text-slate-800">{row[0]}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-600">{row[1]}</td>
                        <td className="px-3 py-2 text-slate-700">{row[2]}</td>
                        <td className="px-3 py-2 text-slate-700 min-w-[16rem]">{row[3]}</td>
                        <td className="px-3 py-2 whitespace-nowrap font-mono text-[11px] text-slate-700">{row[4] || '—'}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-700">{row[5]}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-700">{row[6]}</td>
                        <td className="px-3 py-2"><SituationBadge situation={certificateSituation(c, today)} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
