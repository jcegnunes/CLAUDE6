/** Cadastros: clientes, profissionais (diaristas), fornecedores, contas e categorias. */
import React, { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { accountBalance, active, getSettings, host, removeRecord, saveAccount, saveCategory, saveSupplier, saveWorker } from '../repository';
import { bankDetailsLines, DRE_GROUP_LABEL, dreGroupOf, formatDoc, money } from '../rules';
import type { Category, DreGroup, FinanceAccount, Supplier, Worker } from '../types';
import { ClientForm } from './pickers';
import { CatalogView } from './PricingView';
import { ServiceCategoriesView } from './ServiceCategoriesView';
import {
  Badge, btnIcon, btnPrimary, btnSecondary, confirmAsk, Field, inputCls, matches, Modal, MoneyInput, notify, PageHeader, SearchBox, Table,
  tdCls, thCls, useGestaoData
} from './ui';
import type { GClient } from '../types';

export type RegisterTab = Tab;
type Tab = 'clientes' | 'servicos' | 'catservico' | 'profissionais' | 'fornecedores' | 'contas' | 'categorias';
// clientes: menu próprio "Clientes" (cadastro da plataforma), abaixo do Painel
export const REGISTER_TABS: Array<[Tab, string]> = [['servicos', 'Catálogo de serviços'], ['catservico', 'Categorias de serviço e NFS-e'], ['profissionais', 'Profissionais (diaristas)'], ['fornecedores', 'Fornecedores'], ['contas', 'Contas / caixa'], ['categorias', 'Categorias financeiras']];

/** embedded: a aba vem de fora (Parâmetros da Gestão), sem título nem barra de abas próprios. */
export const RegistersView: React.FC<{ initialTab?: Tab; embedded?: Tab }> = ({ initialTab, embedded }) => {
  useGestaoData();
  const [ownTab, setTab] = useState<Tab>(initialTab || 'servicos');
  const tab = embedded || ownTab;
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<{ tab: Tab; rec: Record<string, unknown> } | null>(null);
  const del = async (col: 'suppliers' | 'workers' | 'accounts' | 'categories', id: string, name: string) => {
    if (await confirmAsk(`Excluir "${name}"?`, { danger: true, okLabel: 'Excluir', detail: 'Lançamentos já feitos continuam mostrando o nome.' })) { removeRecord(col, id); notify('Excluído.'); }
  };
  const newBtn = (label: string, rec: Record<string, unknown>) => <button type="button" className={btnPrimary} onClick={() => setEdit({ tab, rec })}><Plus className="w-4 h-4" /> {label}</button>;

  return (
    <div>
      {!embedded && <><PageHeader title="Cadastros" subtitle="Catálogo de serviços, categorias de serviço (com os dados da NFS-e), profissionais pagos por diária, fornecedores, contas e categorias financeiras. Os clientes ficam no menu Clientes." />
      <div className="flex flex-wrap gap-1 mb-4 border-b border-slate-200">
        {REGISTER_TABS.map(([k, l]) => <button key={k} type="button" onClick={() => { setTab(k); setQ(''); }} className={`px-3 py-2 text-xs font-semibold border-b-2 -mb-px ${tab === k ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{l}</button>)}
      </div></>}

      {tab === 'clientes' && <>
        <div className="flex justify-between gap-2 mb-3"><SearchBox value={q} onChange={setQ} />{!host.sharedClients && newBtn('Novo cliente', {})}</div>
        <Table head={<><th className={thCls}>Cliente</th><th className={thCls}>CNPJ/CPF</th><th className={thCls}>Contato</th><th className={thCls}>Cidade</th><th className={`${thCls} text-right`}>Ações</th></>}>
          {host.clients().filter(c => matches(q, c.razaoSocial, c.nomeFantasia, c.documento, c.responsavel)).map(c => (
            <tr key={c.id} className="hover:bg-slate-50">
              <td className={tdCls}><div className="font-semibold text-slate-900">{c.nomeFantasia || c.razaoSocial}</div>{c.nomeFantasia && <div className="text-slate-500">{c.razaoSocial}</div>}</td>
              <td className={tdCls}>{formatDoc(c.documento)}</td>
              <td className={tdCls}>{c.responsavel}<div className="text-slate-500">{[c.telefone, c.email].filter(Boolean).join(' · ')}</div></td>
              <td className={tdCls}>{[c.cidade, c.estado].filter(Boolean).join('/')}</td>
              <td className={`${tdCls} text-right whitespace-nowrap`}>
                <button type="button" className={btnIcon} onClick={() => setEdit({ tab: 'clientes', rec: c as unknown as Record<string, unknown> })}><Pencil className="w-4 h-4" /></button>
                <button type="button" className={btnIcon} onClick={async () => { if (await confirmAsk(`Excluir ${c.nomeFantasia || c.razaoSocial}?`, { danger: true, okLabel: 'Excluir' })) host.deleteClient(c.id); }}><Trash2 className="w-4 h-4" /></button>
              </td>
            </tr>
          ))}
        </Table>
      </>}

      {tab === 'servicos' && <CatalogView />}
      {tab === 'catservico' && <ServiceCategoriesView />}
      {tab === 'profissionais' && <WorkersPanel />}

      {tab === 'fornecedores' && <>
        <div className="flex justify-between gap-2 mb-3"><SearchBox value={q} onChange={setQ} />{newBtn('Novo fornecedor', { nome: '', documento: '', telefone: '', email: '', pix: '' })}</div>
        <Table head={<><th className={thCls}>Fornecedor</th><th className={thCls}>CNPJ/CPF</th><th className={thCls}>Contato</th><th className={`${thCls} text-right`}>Ações</th></>}>
          {active('suppliers').filter(s => matches(q, s.nome, s.documento)).sort((a, b) => a.nome.localeCompare(b.nome)).map(s => (
            <tr key={s.id} className="hover:bg-slate-50">
              <td className={`${tdCls} font-semibold`}>{s.nome}</td><td className={tdCls}>{formatDoc(s.documento)}</td>
              <td className={tdCls}>{[s.telefone, s.email].filter(Boolean).join(' · ')}{s.pix && <div className="text-slate-500">PIX {s.pix}</div>}</td>
              <td className={`${tdCls} text-right whitespace-nowrap`}>
                <button type="button" className={btnIcon} onClick={() => setEdit({ tab, rec: s as unknown as Record<string, unknown> })}><Pencil className="w-4 h-4" /></button>
                <button type="button" className={btnIcon} onClick={() => del('suppliers', s.id, s.nome)}><Trash2 className="w-4 h-4" /></button>
              </td>
            </tr>
          ))}
        </Table>
      </>}

      {tab === 'contas' && <>
        <div className="flex justify-end mb-3">{newBtn('Nova conta', { nome: '', tipo: 'banco', saldoInicial: 0, ativo: true })}</div>
        <Table head={<><th className={thCls}>Conta</th><th className={thCls}>Tipo</th><th className={`${thCls} text-right`}>Saldo inicial</th><th className={`${thCls} text-right`}>Saldo atual</th><th className={`${thCls} text-right`}>Ações</th></>}>
          {active('accounts').map(a => (
            <tr key={a.id} className="hover:bg-slate-50">
              <td className={tdCls}><div className="font-semibold text-slate-900">{a.nome}{a.padraoProposta && <span className="ml-1.5"><Badge color="blue">Na proposta</Badge></span>}</div>
                {bankDetailsLines(a).map(l => <div key={l} className="text-slate-500">{l}</div>)}</td>
              <td className={tdCls}>{a.tipo}</td>
              <td className={`${tdCls} text-right`}>{money(a.saldoInicial)}</td>
              <td className={`${tdCls} text-right font-bold ${accountBalance(a.id) < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{money(accountBalance(a.id))}</td>
              <td className={`${tdCls} text-right whitespace-nowrap`}>
                <button type="button" className={btnIcon} onClick={() => setEdit({ tab, rec: a as unknown as Record<string, unknown> })}><Pencil className="w-4 h-4" /></button>
                <button type="button" className={btnIcon} onClick={() => del('accounts', a.id, a.nome)}><Trash2 className="w-4 h-4" /></button>
              </td>
            </tr>
          ))}
        </Table>
      </>}

      {tab === 'categorias' && <>
        <div className="flex justify-end mb-3">{newBtn('Nova categoria', { nome: '', tipo: 'despesa' })}</div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(['receita', 'despesa'] as const).map(t => (
            <Table key={t} head={<><th className={thCls}>{t === 'receita' ? 'Receitas' : 'Despesas'}</th><th className={`${thCls} text-right`}>Ações</th></>}>
              {active('categories').filter(c => c.tipo === t).sort((a, b) => a.nome.localeCompare(b.nome)).map(c => (
                <tr key={c.id}><td className={tdCls}>{c.nome}<div className="text-[10px] text-slate-400">{DRE_GROUP_LABEL[dreGroupOf(c, c.tipo === 'receita' ? 'receber' : 'pagar')]}</div></td><td className={`${tdCls} text-right whitespace-nowrap`}>
                  <button type="button" className={btnIcon} onClick={() => setEdit({ tab, rec: c as unknown as Record<string, unknown> })}><Pencil className="w-4 h-4" /></button>
                  <button type="button" className={btnIcon} onClick={() => del('categories', c.id, c.nome)}><Trash2 className="w-4 h-4" /></button>
                </td></tr>
              ))}
            </Table>
          ))}
        </div>
      </>}

      {edit?.tab === 'clientes' && <ClientForm initial={Object.keys(edit.rec).length ? edit.rec as Partial<GClient> : undefined} onClose={() => setEdit(null)} />}
      {edit && edit.tab !== 'clientes' && <SimpleForm tab={edit.tab} initial={edit.rec} onClose={() => setEdit(null)} />}
    </div>
  );
};

const newWorker = (): Record<string, unknown> => ({ nome: '', cpf: '', funcao: '', telefone: '', valorDiaria: getSettings().sheetRef.diariaAjudante, valorTransporte: getSettings().sheetRef.passagem, valorRefeicao: getSettings().sheetRef.refeicao, pix: '', ativo: true });

/** Lista e cadastro dos profissionais diaristas (usado em Cadastros e em Diárias de mão de obra). */
export const WorkersPanel: React.FC = () => {
  useGestaoData();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Record<string, unknown> | null>(null);
  const del = async (id: string, name: string) => {
    if (await confirmAsk(`Excluir "${name}"?`, { danger: true, okLabel: 'Excluir', detail: 'Lançamentos já feitos continuam mostrando o nome.' })) { removeRecord('workers', id); notify('Excluído.'); }
  };
  const list = active('workers').filter(w => matches(q, w.nome, w.funcao, w.cpf)).sort((a, b) => a.nome.localeCompare(b.nome));
  return (
    <>
      <div className="flex justify-between gap-2 mb-3"><SearchBox value={q} onChange={setQ} /><button type="button" className={btnPrimary} onClick={() => setEdit(newWorker())}><Plus className="w-4 h-4" /> Novo profissional</button></div>
      <Table head={<><th className={thCls}>Nome</th><th className={thCls}>Função</th><th className={thCls}>CPF</th><th className={thCls}>Telefone / PIX</th><th className={`${thCls} text-right`}>Diária</th><th className={thCls}>Situação</th><th className={`${thCls} text-right`}>Ações</th></>}>
        {list.map(w => (
          <tr key={w.id} className="hover:bg-slate-50">
            <td className={`${tdCls} font-semibold`}>{w.nome}</td><td className={tdCls}>{w.funcao}</td><td className={tdCls}>{formatDoc(w.cpf)}</td>
            <td className={tdCls}>{w.telefone}{w.pix && <div className="text-slate-500">PIX {w.pix}</div>}</td>
            <td className={`${tdCls} text-right font-bold`}>{money(w.valorDiaria)}{(w.valorTransporte || w.valorRefeicao) ? <div className="text-[10px] font-normal text-slate-500">transp. {money(w.valorTransporte || 0)} · ref. {money(w.valorRefeicao || 0)}</div> : null}</td>
            <td className={tdCls}>{w.ativo === false ? <Badge color="slate">Inativo</Badge> : <Badge color="green">Ativo</Badge>}</td>
            <td className={`${tdCls} text-right whitespace-nowrap`}>
              <button type="button" className={btnIcon} title="Editar" onClick={() => setEdit(w as unknown as Record<string, unknown>)}><Pencil className="w-4 h-4" /></button>
              <button type="button" className={btnIcon} title="Excluir" onClick={() => del(w.id, w.nome)}><Trash2 className="w-4 h-4" /></button>
            </td>
          </tr>
        ))}
        {list.length === 0 && <tr><td colSpan={7} className={`${tdCls} text-center text-slate-400 py-6`}>{q ? 'Nada encontrado.' : 'Nenhum profissional cadastrado. Clique em “Novo profissional”.'}</td></tr>}
      </Table>
      {edit && <SimpleForm tab="profissionais" initial={edit} onClose={() => setEdit(null)} />}
    </>
  );
};

const SimpleForm: React.FC<{ tab: Tab; initial: Record<string, unknown>; onClose: () => void }> = ({ tab, initial, onClose }) => {
  const [r, setR] = useState<Record<string, unknown>>(initial);
  const set = (k: string, v: unknown) => setR(prev => ({ ...prev, [k]: v }));
  const str = (k: string) => (r[k] as string) ?? '';
  const txt = (k: string, label: string, cls = '') => <Field label={label} className={cls}><input className={inputCls} value={str(k)} onChange={e => set(k, e.target.value)} /></Field>;
  const save = () => {
    if (!str('nome').trim()) { notify('Informe o nome.', 'error'); return; }
    if (tab === 'profissionais') saveWorker(r as Partial<Worker>);
    if (tab === 'fornecedores') saveSupplier(r as Partial<Supplier>);
    if (tab === 'contas') saveAccount(r as Partial<FinanceAccount>);
    if (tab === 'categorias') saveCategory(r as Partial<Category>);
    notify('Salvo.');
    onClose();
  };
  const title = { profissionais: 'Profissional', fornecedores: 'Fornecedor', contas: 'Conta', categorias: 'Categoria', clientes: 'Cliente' }[tab];
  return (
    <Modal title={(r.id ? 'Editar ' : 'Novo(a) ') + title.toLowerCase()} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Salvar</button></>}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {txt('nome', 'Nome', 'sm:col-span-2')}
        {tab === 'profissionais' && <>
          {txt('funcao', 'Função (eletricista, ajudante...)')}
          {txt('cpf', 'CPF')}
          {txt('telefone', 'Telefone')}
          <Field label="Valor da diária"><MoneyInput value={(r.valorDiaria as number) || 0} onChange={n => set('valorDiaria', n)} /></Field>
          <Field label="Transporte por dia (padrão)" hint="Passagem ida e volta"><MoneyInput value={(r.valorTransporte as number) || 0} onChange={n => set('valorTransporte', n)} /></Field>
          <Field label="Refeição por dia (padrão)"><MoneyInput value={(r.valorRefeicao as number) || 0} onChange={n => set('valorRefeicao', n)} /></Field>
          {txt('pix', 'Chave PIX')}
          {txt('banco', 'Banco / agência / conta')}
          <Field label="Situação"><select className={inputCls} value={r.ativo === false ? '0' : '1'} onChange={e => set('ativo', e.target.value === '1')}><option value="1">Ativo</option><option value="0">Inativo</option></select></Field>
        </>}
        {tab === 'fornecedores' && <>
          {txt('documento', 'CNPJ/CPF')}
          {txt('telefone', 'Telefone')}
          {txt('email', 'E-mail')}
          {txt('pix', 'Chave PIX')}
        </>}
        {tab === 'contas' && <>
          <Field label="Tipo"><select className={inputCls} value={str('tipo')} onChange={e => set('tipo', e.target.value)}><option value="caixa">Caixa</option><option value="banco">Banco</option><option value="cartao">Cartão</option><option value="outro">Outro</option></select></Field>
          <Field label="Saldo inicial"><MoneyInput value={(r.saldoInicial as number) || 0} onChange={n => set('saldoInicial', n)} /></Field>
          <div className="sm:col-span-2 mt-1 pt-3 border-t border-slate-200">
            <h4 className="font-bold text-xs text-slate-800">Dados bancários</h4>
            <p className="text-[11px] text-slate-500">Podem aparecer na proposta (orçamento) para o cliente pagar.</p>
          </div>
          {txt('banco', 'Banco', 'sm:col-span-2')}
          {txt('agencia', 'Agência')}
          {txt('conta', 'Conta (com dígito)')}
          {txt('pix', 'Chave PIX', 'sm:col-span-2')}
          {txt('favorecido', 'Favorecido (nome e CNPJ/CPF)', 'sm:col-span-2')}
          <label className="sm:col-span-2 flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={r.padraoProposta === true} onChange={e => set('padraoProposta', e.target.checked)} />
            Mostrar estes dados nas novas propostas (conta padrão)
          </label>
        </>}
        {tab === 'categorias' && <Field label="Tipo"><select className={inputCls} value={str('tipo')} onChange={e => set('tipo', e.target.value)}><option value="receita">Receita</option><option value="despesa">Despesa</option></select></Field>}
        {tab === 'categorias' && (
          <Field label="Linha no resultado (DRE)" className="sm:col-span-2" hint={`Automático: ${DRE_GROUP_LABEL[dreGroupOf({ nome: str('nome'), tipo: (str('tipo') || 'despesa') as 'receita' | 'despesa' }, str('tipo') === 'receita' ? 'receber' : 'pagar')]}`}>
            <select className={inputCls} value={str('grupoDre')} onChange={e => set('grupoDre', e.target.value || undefined)}>
              <option value="">Automático (pelo nome)</option>
              {(Object.keys(DRE_GROUP_LABEL) as DreGroup[]).map(g => <option key={g} value={g}>{DRE_GROUP_LABEL[g]}</option>)}
            </select>
          </Field>
        )}
        {(tab === 'profissionais' || tab === 'fornecedores') && <Field label="Observações" className="sm:col-span-2"><textarea rows={2} className={inputCls} value={str('observacoes')} onChange={e => set('observacoes', e.target.value)} /></Field>}
      </div>
    </Modal>
  );
};
