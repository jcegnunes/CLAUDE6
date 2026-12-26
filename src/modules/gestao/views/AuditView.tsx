/** Histórico de alterações do módulo (quem mudou o quê e quando), inclusive conflitos de sincronização. */
import React, { useMemo, useState } from 'react';
import { History } from 'lucide-react';
import { getCollection } from '../repository';
import type { AuditAction, AuditEntry } from '../types';
import { Badge, EmptyState, inputCls, matches, PageHeader, SearchBox, Table, tdCls, thCls, useGestaoData } from './ui';

export const COLLECTION_LABEL: Record<string, string> = {
  quotes: 'Orçamento', sales: 'Obra', entries: 'Lançamento financeiro', dailyLogs: 'Diária', payrolls: 'Fechamento de diárias',
  services: 'Serviço', suppliers: 'Fornecedor', workers: 'Profissional', accounts: 'Conta', categories: 'Categoria',
  pricingSheets: 'Ficha de precificação', invoices: 'Nota fiscal', bankTxs: 'Extrato', recurring: 'Conta recorrente', nfse: 'NFS-e',
  opportunities: 'Oportunidade', contacts: 'Contato', interactions: 'Interação', tasks: 'Tarefa', onCall: 'Escala',
  products: 'Material', stockMoves: 'Movimento de estoque', purchases: 'Compra', contracts: 'Contrato', commissionPayouts: 'Comissão', employees: 'Funcionário', payrollRuns: 'Folha mensal', vacations: 'Férias',
  vehicles: 'Veículo', fuelLogs: 'Abastecimento', vehicleExpenses: 'Despesa de veículo', trips: 'Diário de bordo', settings: 'Parâmetros'
};
const ACTION_LABEL: Record<AuditAction, string> = { criou: 'Criou', alterou: 'Alterou', excluiu: 'Excluiu', restaurou: 'Restaurou', conflito: 'Conflito resolvido' };
const ACTION_COLOR: Record<AuditAction, string> = { criou: 'green', alterou: 'blue', excluiu: 'red', restaurou: 'violet', conflito: 'amber' };

const PAGE = 200;

export const AuditView: React.FC<{ recordId?: string }> = ({ recordId }) => {
  useGestaoData();
  const [q, setQ] = useState('');
  const [col, setCol] = useState('');
  const [action, setAction] = useState('');
  const [user, setUser] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const all = getCollection('audit') as AuditEntry[];
  const users = useMemo(() => [...new Set(all.map(a => a.userName).filter(Boolean) as string[])].sort(), [all]);
  const rows = all
    .filter(a => (!recordId || a.recordId === recordId) && (!col || a.collection === col) && (!action || a.action === action) && (!user || a.userName === user)
      && matches(q, a.label, a.userName, ...(a.changes || []).flatMap(c => [c.campo, c.de, c.para])))
    .sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div>
      {!recordId && <PageHeader title="Histórico de alterações" subtitle="Cada criação, alteração e exclusão feita no módulo, com o usuário e o que mudou. Conflitos = dois aparelhos editaram o mesmo registro ao mesmo tempo." />}
      <div className="flex flex-wrap gap-2 mb-3">
        <SearchBox value={q} onChange={setQ} placeholder="Buscar registro, campo ou valor..." />
        {!recordId && (
          <select className={`${inputCls} max-w-[200px]`} value={col} onChange={e => setCol(e.target.value)}>
            <option value="">Todos os registros</option>
            {Object.entries(COLLECTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        )}
        <select className={`${inputCls} max-w-[170px]`} value={action} onChange={e => setAction(e.target.value)}>
          <option value="">Todas as ações</option>
          {(Object.keys(ACTION_LABEL) as AuditAction[]).map(k => <option key={k} value={k}>{ACTION_LABEL[k]}</option>)}
        </select>
        <select className={`${inputCls} max-w-[170px]`} value={user} onChange={e => setUser(e.target.value)}>
          <option value="">Todos os usuários</option>
          {users.map(u => <option key={u} value={u}>{u}</option>)}
        </select>
      </div>
      {rows.length === 0 ? <EmptyState icon={History} title="Nada registrado" text="As alterações passam a aparecer aqui a partir desta versão." /> : (
        <Table head={<><th className={thCls}>Quando</th><th className={thCls}>Usuário</th><th className={thCls}>Ação</th><th className={thCls}>Registro</th><th className={thCls}>O que mudou</th></>}>
          {rows.slice(0, limit).map(a => (
            <tr key={a.id}>
              <td className={`${tdCls} whitespace-nowrap`}>{new Date(a.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
              <td className={tdCls}>{a.userName || '—'}</td>
              <td className={tdCls}><Badge color={ACTION_COLOR[a.action]}>{ACTION_LABEL[a.action]}</Badge></td>
              <td className={tdCls}><span className="text-slate-400">{COLLECTION_LABEL[a.collection] || a.collection}</span><br /><b>{a.label || a.recordId.slice(0, 8)}</b></td>
              <td className={tdCls}>
                {(a.changes || []).length === 0 ? <span className="text-slate-400">—</span> : (
                  <ul className="space-y-0.5">
                    {(a.changes || []).slice(0, 8).map((c, i) => (
                      <li key={i}><span className="font-semibold">{c.campo}</span>: <span className="text-red-700 line-through decoration-red-300">{c.de}</span> → <span className="text-emerald-700">{c.para}</span></li>
                    ))}
                    {(a.changes || []).length > 8 && <li className="text-slate-400">+{(a.changes || []).length - 8} campo(s)</li>}
                  </ul>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {rows.length > limit && <button type="button" className="mt-3 text-xs text-blue-600 hover:underline" onClick={() => setLimit(l => l + PAGE)}>Mostrar mais ({rows.length - limit} restantes)</button>}
    </div>
  );
};
