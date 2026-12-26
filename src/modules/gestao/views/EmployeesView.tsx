/** RH: funcionários (CLT, pró-labore, estágio, PJ), documentos com validade e férias. */
import React, { useState } from 'react';
import { Plus, Trash2, UserRound, Users } from 'lucide-react';
import { active, removeRecord } from '../repository';
import { currentRh, employeeVacations, rhAlerts, saveEmployee, saveVacation } from '../rh';
import { DOC_TYPES, docSituation, EMPLOYMENT_LABEL, vacationPeriods, VACATION_LABEL } from '../rhRules';
import { dateBr, money, newId, todayIso } from '../rules';
import type { Employee, EmployeeDoc, EmploymentType, Vacation } from '../types';
import {
  Badge, btnIcon, btnPrimary, btnSecondary, confirmAsk, EmptyState, Field, inputCls, matches, Modal, MoneyInput, notify, notifyError,
  NumberInput, PageHeader, SearchBox, StatCard, Table, tdCls, thCls, useGestaoData
} from './ui';

const emptyEmployee = (): Partial<Employee> => ({ vinculo: 'clt', admissao: todayIso(), salarioBase: 0, periculosidade: false, dependentesIR: 0, documentos: [], ativo: true, diasVT: 22, descontaVT: true });

export const EmployeesView: React.FC = () => {
  useGestaoData();
  const [q, setQ] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [edit, setEdit] = useState<Partial<Employee> | null>(null);
  const today = todayIso();
  const all = active('employees');
  const rows = all.filter(e => (showInactive || e.ativo) && matches(q, e.nome, e.cargo, e.cpf)).sort((a, b) => a.nome.localeCompare(b.nome));
  const ativos = all.filter(e => e.ativo);
  const alerts = rhAlerts(today);
  const folhaBase = ativos.reduce((s, e) => s + e.salarioBase, 0);

  return (
    <div>
      <PageHeader title="Funcionários" subtitle="Cadastro, documentos com validade (ASO, CNH...) e férias. Salários e encargos ficam na Folha mensal."
        actions={<button type="button" className={btnPrimary} onClick={() => setEdit(emptyEmployee())}><Plus className="w-4 h-4" /> Novo funcionário</button>} />
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
        <StatCard label="Ativos" value={String(ativos.length)} icon={Users} hint={`${ativos.filter(e => e.vinculo === 'clt').length} CLT`} />
        <StatCard label="Salários base" value={money(folhaBase)} hint="soma mensal, sem encargos" />
        <StatCard label="Atenção" value={String(alerts.length)} tone={alerts.some(a => a.nivel === 'vencido') ? 'red' : alerts.length ? 'amber' : 'slate'} hint="documentos e férias" />
      </div>
      {alerts.length > 0 && (
        <div className="mb-4 p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs space-y-1">
          {alerts.map((a, i) => (
            <div key={i} className={a.nivel === 'vencido' ? 'text-red-700' : 'text-amber-800'}>
              <button type="button" className="font-bold hover:underline" onClick={() => setEdit(a.employee)}>{a.employee.nome}</button>: {a.texto}
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <SearchBox value={q} onChange={setQ} placeholder="Buscar funcionário..." />
        <label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} /> Mostrar desligados</label>
      </div>
      {rows.length === 0 ? <EmptyState icon={UserRound} title="Nenhum funcionário" text="Cadastre os funcionários registrados (CLT), sócios com pró-labore e estagiários. Diaristas continuam em Diárias de mão de obra." /> : (
        <Table head={<><th className={thCls}>Funcionário</th><th className={thCls}>Vínculo</th><th className={thCls}>Admissão</th><th className={`${thCls} text-right`}>Salário</th><th className={thCls}>Férias</th><th className={thCls}>Documentos</th></>}>
          {rows.map(e => {
            const per = vacationPeriods(e, employeeVacations(e.id), today);
            const pend = per.filter(p => p.situacao === 'vencido' || p.situacao === 'vencendo' || p.situacao === 'a_vencer');
            const docs = (e.documentos || []).map(d => docSituation(d, today));
            return (
              <tr key={e.id} className={`cursor-pointer hover:bg-slate-50 ${e.ativo ? '' : 'opacity-50'}`} onClick={() => setEdit(e)}>
                <td className={tdCls}><b>{e.nome}</b><br /><span className="text-slate-400">{e.cargo}</span></td>
                <td className={tdCls}>{EMPLOYMENT_LABEL[e.vinculo]}{e.periculosidade && <span className="block text-[10px] text-orange-600">periculosidade</span>}</td>
                <td className={tdCls}>{dateBr(e.admissao)}{e.demissao && <span className="block text-[10px] text-red-600">saída {dateBr(e.demissao)}</span>}</td>
                <td className={`${tdCls} text-right font-semibold`}>{money(e.salarioBase)}</td>
                <td className={tdCls}>
                  {e.vinculo !== 'clt' ? '—' : pend.length === 0 ? <Badge color="slate">em dia</Badge>
                    : pend.some(p => p.situacao === 'vencido') ? <Badge color="red">vencidas</Badge>
                      : <Badge color={pend.some(p => p.situacao === 'vencendo') ? 'amber' : 'blue'}>{pend.reduce((s, p) => s + p.saldo, 0)} dias a tirar</Badge>}
                </td>
                <td className={tdCls}>
                  {docs.includes('vencido') ? <Badge color="red">vencido</Badge> : docs.includes('vencendo') ? <Badge color="amber">vencendo</Badge> : docs.length ? <Badge color="green">{docs.length} ok</Badge> : '—'}
                </td>
              </tr>
            );
          })}
        </Table>
      )}
      {edit && <EmployeeForm initial={edit} onClose={() => setEdit(null)} />}
    </div>
  );
};

const EmployeeForm: React.FC<{ initial: Partial<Employee>; onClose: () => void }> = ({ initial, onClose }) => {
  useGestaoData();
  const [e, setE] = useState<Partial<Employee>>({ ...initial, documentos: initial.documentos || [] });
  const [tab, setTab] = useState<'dados' | 'docs' | 'ferias'>('dados');
  const set = (x: Partial<Employee>) => setE(prev => ({ ...prev, ...x }));
  const setDoc = (id: string, x: Partial<EmployeeDoc>) => set({ documentos: (e.documentos || []).map(d => (d.id === id ? { ...d, ...x } : d)) });
  const save = () => { try { const s = saveEmployee(e); setE(s); notify('Funcionário salvo.'); onClose(); } catch (err) { notifyError(err); } };
  const del = async () => {
    if (!e.id) return;
    const naFolha = active('payrollRuns').some(r => r.linhas.some(l => l.employeeId === e.id));
    if (naFolha) { notify('Este funcionário já está em folha: informe a data de demissão em vez de excluir.', 'error'); return; }
    if (await confirmAsk('Excluir este funcionário?', { danger: true, okLabel: 'Excluir' })) { removeRecord('employees', e.id); onClose(); }
  };
  const cfg = currentRh();
  const clt = e.vinculo === 'clt';
  const today = todayIso();

  return (
    <Modal size="lg" title={e.id ? e.nome || 'Funcionário' : 'Novo funcionário'} onClose={onClose}
      footer={<>{e.id && <button type="button" className={`${btnSecondary} mr-auto text-red-700`} onClick={del}><Trash2 className="w-4 h-4" /> Excluir</button>}<button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Salvar</button></>}>
      <div className="flex gap-1 mb-4 border-b border-slate-200">
        {([['dados', 'Dados e salário'], ['docs', `Documentos (${(e.documentos || []).length})`], ['ferias', 'Férias']] as const).map(([k, l]) => (
          <button key={k} type="button" disabled={k === 'ferias' && !e.id} onClick={() => setTab(k)}
            className={`px-3 py-2 text-xs font-bold border-b-2 -mb-px disabled:opacity-40 ${tab === k ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500'}`}>{l}</button>
        ))}
      </div>

      {tab === 'dados' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Nome" className="col-span-2"><input autoFocus className={inputCls} value={e.nome || ''} onChange={x => set({ nome: x.target.value })} /></Field>
          <Field label="CPF"><input className={inputCls} value={e.cpf || ''} onChange={x => set({ cpf: x.target.value })} /></Field>
          <Field label="Cargo / função"><input className={inputCls} value={e.cargo || ''} onChange={x => set({ cargo: x.target.value })} placeholder="Eletricista, técnico..." /></Field>
          <Field label="Vínculo">
            <select className={inputCls} value={e.vinculo} onChange={x => set({ vinculo: x.target.value as EmploymentType })}>
              {(Object.keys(EMPLOYMENT_LABEL) as EmploymentType[]).map(k => <option key={k} value={k}>{EMPLOYMENT_LABEL[k]}</option>)}
            </select>
          </Field>
          <Field label="Admissão"><input type="date" className={inputCls} value={e.admissao || ''} onChange={x => set({ admissao: x.target.value })} /></Field>
          <Field label="Demissão / saída"><input type="date" className={inputCls} value={e.demissao || ''} onChange={x => set({ demissao: x.target.value || undefined })} /></Field>
          <Field label={e.vinculo === 'pro_labore' ? 'Pró-labore' : e.vinculo === 'estagio' ? 'Bolsa' : e.vinculo === 'pj' ? 'Valor mensal' : 'Salário base'}><MoneyInput value={e.salarioBase || 0} onChange={n => set({ salarioBase: n })} /></Field>
          <Field label="Telefone"><input className={inputCls} value={e.telefone || ''} onChange={x => set({ telefone: x.target.value || undefined })} /></Field>
          <Field label="E-mail" className="col-span-2"><input className={inputCls} value={e.email || ''} onChange={x => set({ email: x.target.value || undefined })} /></Field>
          <Field label="PIX"><input className={inputCls} value={e.pix || ''} onChange={x => set({ pix: x.target.value || undefined })} /></Field>
          <Field label="Banco / conta"><input className={inputCls} value={e.banco || ''} onChange={x => set({ banco: x.target.value || undefined })} /></Field>
          {clt && <>
            <label className="flex items-center gap-2 text-xs col-span-2 sm:col-span-4 mt-1"><input type="checkbox" checked={!!e.periculosidade} onChange={x => set({ periculosidade: x.target.checked })} /> Adicional de periculosidade ({cfg.periculosidadePct}% — trabalho com eletricidade, NR-16)</label>
            <Field label="Dependentes (IR)"><NumberInput value={e.dependentesIR || 0} min={0} onChange={n => set({ dependentesIR: Math.max(0, Math.floor(n)) })} /></Field>
            <Field label="VT por dia (custo)"><MoneyInput value={e.valeTransporteDia || 0} onChange={n => set({ valeTransporteDia: n || undefined })} /></Field>
            <Field label="Dias de VT no mês"><NumberInput value={e.diasVT ?? 22} min={0} onChange={n => set({ diasVT: n })} /></Field>
            <label className="flex items-center gap-2 text-xs self-end pb-2"><input type="checkbox" checked={e.descontaVT !== false} onChange={x => set({ descontaVT: x.target.checked })} /> Descontar 6% de VT</label>
            <Field label="Vale-refeição/alimentação (mês)"><MoneyInput value={e.valeRefeicaoMes || 0} onChange={n => set({ valeRefeicaoMes: n || undefined })} /></Field>
            <Field label="Plano de saúde (mês)"><MoneyInput value={e.planoSaudeMes || 0} onChange={n => set({ planoSaudeMes: n || undefined })} /></Field>
            <Field label="Outros benefícios (mês)"><MoneyInput value={e.outrosBeneficiosMes || 0} onChange={n => set({ outrosBeneficiosMes: n || undefined })} /></Field>
          </>}
          <Field label="Observações" className="col-span-2 sm:col-span-4"><textarea rows={2} className={inputCls} value={e.observacoes || ''} onChange={x => set({ observacoes: x.target.value || undefined })} /></Field>
        </div>
      )}

      {tab === 'docs' && (
        <div>
          <p className="text-[11px] text-slate-500 mb-3">Documentos com validade aparecem em "Atenção" 30 dias antes de vencer.</p>
          {(e.documentos || []).map(d => {
            const s = docSituation(d, today);
            return (
              <div key={d.id} className="grid grid-cols-12 gap-2 mb-2 items-end">
                <Field label="Tipo" className="col-span-4">
                  <select className={inputCls} value={d.tipo} onChange={x => setDoc(d.id, { tipo: x.target.value })}>{DOC_TYPES.map(t => <option key={t}>{t}</option>)}</select>
                </Field>
                <Field label="Descrição" className="col-span-4"><input className={inputCls} value={d.descricao || ''} onChange={x => setDoc(d.id, { descricao: x.target.value || undefined })} placeholder="Ex.: periódico, categoria B" /></Field>
                <Field label="Validade" className="col-span-3"><input type="date" className={inputCls} value={d.validade || ''} onChange={x => setDoc(d.id, { validade: x.target.value || undefined })} /></Field>
                <div className="col-span-1 flex flex-col items-center gap-1 pb-1">
                  {s === 'vencido' && <Badge color="red">vencido</Badge>}{s === 'vencendo' && <Badge color="amber">vence</Badge>}
                  <button type="button" className={btnIcon} onClick={() => set({ documentos: (e.documentos || []).filter(x => x.id !== d.id) })}><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
            );
          })}
          <button type="button" className={btnSecondary} onClick={() => set({ documentos: [...(e.documentos || []), { id: newId(), tipo: 'ASO' }] })}><Plus className="w-4 h-4" /> Documento</button>
          <p className="text-[10px] text-slate-400 mt-3">Clique em Salvar para gravar os documentos.</p>
        </div>
      )}

      {tab === 'ferias' && e.id && <VacationsTab employee={{ ...(e as Employee) }} />}
    </Modal>
  );
};

const VacationsTab: React.FC<{ employee: Employee }> = ({ employee }) => {
  useGestaoData();
  const [v, setV] = useState<Partial<Vacation>>({ employeeId: employee.id, inicio: todayIso(), dias: 30 });
  const vacs = employeeVacations(employee.id);
  const periods = vacationPeriods(employee, vacs, todayIso());
  if (employee.vinculo !== 'clt') return <p className="text-xs text-slate-400">Controle de férias só para funcionários CLT.</p>;
  const add = () => { try { saveVacation(v); notify('Férias lançadas.'); setV({ employeeId: employee.id, inicio: todayIso(), dias: 30 }); } catch (err) { notifyError(err); } };
  const color = (s: string) => (s === 'vencido' ? 'red' : s === 'vencendo' ? 'amber' : s === 'quitado' ? 'green' : s === 'a_vencer' ? 'blue' : 'slate');
  return (
    <div>
      <table className="w-full mb-4">
        <thead><tr><th className={thCls}>Período aquisitivo</th><th className={thCls}>Tirar até</th><th className={`${thCls} text-right`}>Gozados</th><th className={`${thCls} text-right`}>Saldo</th><th className={thCls}>Situação</th></tr></thead>
        <tbody>
          {periods.map(p => (
            <tr key={p.inicio}>
              <td className={tdCls}>{dateBr(p.inicio)} a {dateBr(p.fim)}</td><td className={tdCls}>{dateBr(p.limite)}</td>
              <td className={`${tdCls} text-right`}>{p.gozados}</td><td className={`${tdCls} text-right font-semibold`}>{p.saldo}</td>
              <td className={tdCls}><Badge color={color(p.situacao)}>{VACATION_LABEL[p.situacao]}</Badge></td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4 className="font-bold text-xs mb-2">Férias lançadas</h4>
      {vacs.length === 0 ? <p className="text-xs text-slate-400 mb-3">Nenhuma.</p> : (
        <ul className="text-xs mb-3 space-y-1">
          {vacs.map(x => (
            <li key={x.id} className="flex items-center gap-2">
              {dateBr(x.inicio)} · {x.dias} dias{x.abonoDias ? ` + ${x.abonoDias} vendidos` : ''}{x.obs ? ` · ${x.obs}` : ''}
              <button type="button" className={btnIcon} onClick={async () => { if (await confirmAsk('Excluir estas férias?', { danger: true, okLabel: 'Excluir' })) removeRecord('vacations', x.id); }}><Trash2 className="w-3.5 h-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
        <Field label="Início"><input type="date" className={inputCls} value={v.inicio || ''} onChange={x => setV(p => ({ ...p, inicio: x.target.value }))} /></Field>
        <Field label="Dias de descanso"><NumberInput value={v.dias || 0} min={5} onChange={n => setV(p => ({ ...p, dias: n }))} /></Field>
        <Field label="Dias vendidos"><NumberInput value={v.abonoDias || 0} min={0} onChange={n => setV(p => ({ ...p, abonoDias: n || undefined }))} /></Field>
        <button type="button" className={btnPrimary} onClick={add}><Plus className="w-4 h-4" /> Lançar férias</button>
      </div>
      <p className="text-[10px] text-slate-400 mt-2">As férias abatem o período mais antigo. O pagamento (salário + 1/3) é feito pela contabilidade; lance-o em Contas a pagar.</p>
    </div>
  );
};
