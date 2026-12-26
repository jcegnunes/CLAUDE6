/** Parâmetros das partes de ERP: acesso por área, comissões e Simples Nacional. */
import React from 'react';
import { companyUsers } from '../host.platform';
import { AREA_LABEL, AREAS } from '../access';
import type { GestaoArea, GestaoSettings, SimplesAnexo } from '../types';
import { cardCls, Field, inputCls, MoneyInput, NumberInput } from './ui';

export const ErpSettingsCard: React.FC<{ s: GestaoSettings; setS: React.Dispatch<React.SetStateAction<GestaoSettings>> }> = ({ s, setS }) => {
  const users = companyUsers();
  const acessos = s.acessos || {};
  const com = s.comissao || { padraoPct: 0, porVendedor: {} };
  const simples = s.simples || { anexo: 'III' as SimplesAnexo };

  const toggle = (userId: string, area: GestaoArea) => setS(prev => {
    const atual = prev.acessos?.[userId] || [...AREAS];
    const next = atual.includes(area) ? atual.filter(a => a !== area) : [...atual, area];
    return { ...prev, acessos: { ...(prev.acessos || {}), [userId]: next } };
  });
  const setCom = (p: Partial<NonNullable<GestaoSettings['comissao']>>) => setS(prev => ({ ...prev, comissao: { padraoPct: 0, ...(prev.comissao || {}), ...p } }));
  const setSimples = (p: Partial<NonNullable<GestaoSettings['simples']>>) => setS(prev => ({ ...prev, simples: { anexo: 'III', ...(prev.simples || {}), ...p } }));
  const vendedores = Object.entries(com.porVendedor || {});

  return (
    <>
      <div className={`${cardCls} p-4 mb-4`}>
        <h3 className="font-bold text-sm text-slate-800 mb-1">Acesso por área</h3>
        <p className="text-[11px] text-slate-500 mb-3">O administrador vê tudo. Para os usuários do perfil administrativo, marque as áreas que cada um pode abrir (menu e telas). Os dados continuam no mesmo banco: é um controle de uso, não de sigilo.</p>
        {users.filter(u => u.role !== 'admin').length === 0 ? <p className="text-xs text-slate-400">Nenhum usuário administrativo cadastrado nesta empresa.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr><th className="text-left p-2">Usuário</th>{AREAS.map(a => <th key={a} className="p-2 capitalize" title={AREA_LABEL[a]}>{a}</th>)}</tr></thead>
              <tbody>
                {users.filter(u => u.role !== 'admin').map(u => {
                  const set = acessos[u.id] || AREAS;
                  return (
                    <tr key={u.id} className="border-t border-slate-100">
                      <td className="p-2 font-semibold">{u.name}</td>
                      {AREAS.map(a => <td key={a} className="p-2 text-center"><input type="checkbox" aria-label={`${u.name}: ${a}`} checked={set.includes(a)} onChange={() => toggle(u.id, a)} /></td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={`${cardCls} p-4 mb-4`}>
        <h3 className="font-bold text-sm text-slate-800 mb-1">Comissões de venda</h3>
        <p className="text-[11px] text-slate-500 mb-3">Calculadas sobre o valor recebido das obras cujo orçamento tem vendedor. O % do orçamento vale sobre o do vendedor, que vale sobre o padrão.</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
          <Field label="% padrão"><NumberInput step={0.1} min={0} value={com.padraoPct} onChange={n => setCom({ padraoPct: n })} /></Field>
        </div>
        {vendedores.map(([nome, p]) => (
          <div key={nome} className="flex items-center gap-2 mb-2">
            <span className="text-xs font-semibold w-48 truncate">{nome}</span>
            <div className="w-28"><NumberInput step={0.1} min={0} value={p} onChange={n => setCom({ porVendedor: { ...(com.porVendedor || {}), [nome]: n } })} /></div>
            <button type="button" className="text-[11px] text-red-600 hover:underline" onClick={() => { const next = { ...(com.porVendedor || {}) }; delete next[nome]; setCom({ porVendedor: next }); }}>remover</button>
          </div>
        ))}
        <select className={`${inputCls} max-w-xs`} value="" onChange={e => { if (e.target.value) setCom({ porVendedor: { ...(com.porVendedor || {}), [e.target.value]: com.padraoPct } }); }}>
          <option value="">+ % próprio para um vendedor…</option>
          {users.filter(u => !(u.name in (com.porVendedor || {}))).map(u => <option key={u.id} value={u.name}>{u.name}</option>)}
        </select>
      </div>

      <div className={`${cardCls} p-4 mb-4`}>
        <h3 className="font-bold text-sm text-slate-800 mb-1">Simples Nacional (estimativa da alíquota)</h3>
        <p className="text-[11px] text-slate-500 mb-3">A tela Resultado (DRE) calcula a alíquota efetiva pela receita recebida nos últimos 12 meses. Confirme o anexo com o seu contador.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Anexo">
            <select className={inputCls} value={simples.anexo} onChange={e => setSimples({ anexo: e.target.value as SimplesAnexo })}>
              <option value="III">Anexo III</option><option value="IV">Anexo IV</option><option value="V">Anexo V (com fator R)</option>
            </select>
          </Field>
          {simples.anexo === 'V' && (
            <Field label="Folha 12 meses (fator R)" hint="Salários, pró-labore e encargos dos últimos 12 meses">
              <MoneyInput value={simples.folha12m || 0} onChange={n => setSimples({ folha12m: n })} />
            </Field>
          )}
        </div>
      </div>
    </>
  );
};
