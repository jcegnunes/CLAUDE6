/** Contas recorrentes (aluguel, contador, DAS, contratos mensais): cadastro e lista. */
import React, { useState } from 'react';
import { Pause, Pencil, Play, Plus, Repeat, Trash2 } from 'lucide-react';
import { active, categoryName, clientName, deleteRecurring, recurringHorizon, saveRecurring, supplierName } from '../repository';
import { dateBr, dueDateIn, FREQ_LABEL, money, monthLabel, todayIso } from '../rules';
import type { EntryType, RecurringFrequency, RecurringRule } from '../types';
import { AccountSelect, CategorySelect, ClientSelect, SupplierSelect } from './pickers';
import { Badge, btnIcon, btnPrimary, btnSecondary, confirmAsk, EmptyState, Field, inputCls, Modal, MoneyInput, notify, NumberInput, tdCls, thCls, useGestaoData } from './ui';

const blank = (tipo: EntryType): Partial<RecurringRule> => ({
  tipo, descricao: '', valor: 0, valorVariavel: false, diaVencimento: 10, frequencia: 'mensal', inicio: todayIso().slice(0, 7), ativo: true,
  contaId: active('accounts').find(a => a.tipo === 'banco')?.id || active('accounts')[0]?.id
});

/** Próximo vencimento em aberto gerado pela conta. */
const nextDue = (r: RecurringRule) => active('entries').filter(e => e.recurringId === r.id && !e.pagoEm && !e.cancelado).sort((a, b) => a.vencimento.localeCompare(b.vencimento))[0];

export const RecurringDialog: React.FC<{ tipo: EntryType; onClose: () => void }> = ({ tipo, onClose }) => {
  useGestaoData();
  const [editing, setEditing] = useState<Partial<RecurringRule> | null>(null);
  const rules = active('recurring').filter(r => r.tipo === tipo).sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.descricao.localeCompare(b.descricao));
  const mensal = rules.filter(r => r.ativo).reduce((s, r) => s + r.valor / ({ mensal: 1, trimestral: 3, anual: 12 }[r.frequencia] || 1), 0);
  const rec = tipo === 'receber';
  return (
    <Modal size="lg" title={rec ? 'Receitas recorrentes' : 'Despesas recorrentes'} onClose={onClose}
      footer={<><span className="mr-auto text-xs text-slate-500">Equivale a <b>{money(mensal)}</b> por mês. Lançamentos gerados até {monthLabel(recurringHorizon())}.</span>
        <button type="button" className={btnSecondary} onClick={onClose}>Fechar</button>
        <button type="button" className={btnPrimary} onClick={() => setEditing(blank(tipo))}><Plus className="w-4 h-4" /> Nova</button></>}>
      <p className="text-xs text-slate-500 mb-3">
        {rec ? 'Contratos e mensalidades de clientes.' : 'Aluguel, contador, internet, DAS, seguro...'} O sistema lança sozinho cada mês em {rec ? 'Contas a receber' : 'Contas a pagar'} (até 2 meses à frente, para a previsão do caixa).
        Corrigir o valor de um mês direto no lançamento não altera a conta recorrente.
      </p>
      {rules.length === 0 ? <EmptyState icon={Repeat} title="Nenhuma conta recorrente" action={<button type="button" className={btnPrimary} onClick={() => setEditing(blank(tipo))}><Plus className="w-4 h-4" /> Nova</button>} /> : (
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full min-w-[640px]">
            <thead><tr><th className={thCls}>Descrição</th><th className={thCls}>Categoria</th><th className={thCls}>Repete</th><th className={`${thCls} text-right`}>Valor</th><th className={thCls}>Próximo</th><th className={`${thCls} text-right`}>Ações</th></tr></thead>
            <tbody>
              {rules.map(r => {
                const n = nextDue(r);
                return (
                  <tr key={r.id} className={r.ativo ? '' : 'opacity-50'}>
                    <td className={tdCls}><div className="font-semibold text-slate-900">{r.descricao}</div><div className="text-[10px] text-slate-500">{r.supplierId ? supplierName(r.supplierId) : r.clientId ? clientName(r.clientId) : ''}</div></td>
                    <td className={tdCls}>{categoryName(r.categoriaId)}</td>
                    <td className={tdCls}>{FREQ_LABEL[r.frequencia]}, dia {r.diaVencimento}{r.fim && <div className="text-[10px] text-slate-500">até {monthLabel(r.fim)}</div>}</td>
                    <td className={`${tdCls} text-right font-bold`}>{money(r.valor)}{r.valorVariavel && <div className="text-[10px] font-normal text-amber-600">estimado</div>}</td>
                    <td className={tdCls}>{!r.ativo ? <Badge color="slate">Pausada</Badge> : n ? dateBr(n.vencimento) : '—'}</td>
                    <td className={`${tdCls} text-right whitespace-nowrap`}>
                      <button type="button" className={btnIcon} title="Editar" onClick={() => setEditing(r)}><Pencil className="w-4 h-4" /></button>
                      <button type="button" className={btnIcon} title={r.ativo ? 'Pausar (remove os próximos lançamentos em aberto)' : 'Reativar'} onClick={() => { saveRecurring({ ...r, ativo: !r.ativo }); notify(r.ativo ? 'Conta pausada.' : 'Conta reativada.'); }}>{r.ativo ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}</button>
                      <button type="button" className={btnIcon} title="Excluir" onClick={async () => { if (await confirmAsk(`Excluir "${r.descricao}"?`, { danger: true, okLabel: 'Excluir', detail: 'Os lançamentos futuros em aberto são removidos; os já pagos ficam no histórico.' })) { deleteRecurring(r); notify('Conta recorrente excluída.'); } }}><Trash2 className="w-4 h-4" /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && <RecurringForm initial={editing} onClose={() => setEditing(null)} />}
    </Modal>
  );
};

const RecurringForm: React.FC<{ initial: Partial<RecurringRule>; onClose: () => void }> = ({ initial, onClose }) => {
  const [r, setR] = useState<Partial<RecurringRule>>(initial);
  const set = (p: Partial<RecurringRule>) => setR(prev => ({ ...prev, ...p }));
  const rec = r.tipo === 'receber';
  const save = () => {
    if (!r.descricao?.trim()) { notify('Informe a descrição.', 'error'); return; }
    if (!r.valor || r.valor <= 0) { notify('Informe o valor.', 'error'); return; }
    if (r.fim && r.inicio && r.fim < r.inicio) { notify('O último mês é antes do primeiro.', 'error'); return; }
    saveRecurring(r);
    notify(r.id ? 'Conta recorrente atualizada (lançamentos em aberto também).' : 'Conta recorrente criada e lançada.');
    onClose();
  };
  return (
    <Modal title={r.id ? 'Editar conta recorrente' : rec ? 'Nova receita recorrente' : 'Nova despesa recorrente'} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Salvar</button></>}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Descrição" className="sm:col-span-2"><input className={inputCls} autoFocus value={r.descricao} onChange={e => set({ descricao: e.target.value })} placeholder={rec ? 'Ex.: Contrato de manutenção mensal' : 'Ex.: Aluguel do escritório'} /></Field>
        <Field label="Valor"><MoneyInput value={r.valor || 0} onChange={n => set({ valor: n })} /></Field>
        <label className="flex items-center gap-2 text-xs font-semibold self-end pb-2"><input type="checkbox" checked={!!r.valorVariavel} onChange={e => set({ valorVariavel: e.target.checked })} /> Valor muda todo mês (estimado)</label>
        <Field label="Repete">
          <select className={inputCls} value={r.frequencia} onChange={e => set({ frequencia: e.target.value as RecurringFrequency })}>
            {(Object.keys(FREQ_LABEL) as RecurringFrequency[]).map(k => <option key={k} value={k}>{FREQ_LABEL[k]}</option>)}
          </select>
        </Field>
        <Field label="Dia do vencimento" hint={r.inicio ? `Primeiro: ${dateBr(dueDateIn(r.inicio, r.diaVencimento || 1))}` : undefined}><NumberInput value={r.diaVencimento || 1} min={1} onChange={n => set({ diaVencimento: Math.min(31, Math.max(1, Math.floor(n))) })} /></Field>
        <Field label="Primeiro mês"><input type="month" className={inputCls} value={r.inicio} onChange={e => set({ inicio: e.target.value })} /></Field>
        <Field label="Último mês (opcional)"><input type="month" className={inputCls} value={r.fim || ''} onChange={e => set({ fim: e.target.value || undefined })} /></Field>
        <Field label="Categoria"><CategorySelect tipo={r.tipo!} value={r.categoriaId} onChange={id => set({ categoriaId: id || undefined })} /></Field>
        <Field label="Conta"><AccountSelect value={r.contaId} onChange={id => set({ contaId: id || undefined })} /></Field>
        {rec
          ? <Field label="Cliente" className="sm:col-span-2"><ClientSelect value={r.clientId || ''} onChange={id => set({ clientId: id || undefined })} /></Field>
          : <Field label="Fornecedor" className="sm:col-span-2"><SupplierSelect value={r.supplierId} onChange={id => set({ supplierId: id || undefined })} /></Field>}
      </div>
    </Modal>
  );
};
