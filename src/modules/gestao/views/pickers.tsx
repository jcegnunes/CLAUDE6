/** Seletores reutilizados (cliente com cadastro rápido, obra/orçamento aprovado, profissional, conta, categoria). */
import React, { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { active, host, saleLabel, saveClient } from '../repository';
import { ClientPaymentEditor } from './ClientPaymentEditor';
import { categoryNames } from '../serviceCategories';
import type { EntryType, GClient } from '../types';
import { btnPrimary, btnSecondary, Field, inputCls, Modal, notify } from './ui';
import { ClientsView } from '../../../views/ClientsView';

/**
 * Cadastro de cliente: a mesma tela "Cadastrar Novo Cliente" do menu Clientes da
 * plataforma (consulta de CNPJ, trava de duplicidade, CEP, módulo do cliente).
 * onSaved recebe o cliente já no formato do módulo.
 */
export const PlatformClientForm: React.FC<{ onClose: () => void; onSaved?: (c: GClient) => void }> = ({ onClose, onSaved }) => (
  <ClientsView
    formOnly
    onFormClose={onClose}
    onFormSaved={saved => {
      const c = host.findClient(saved.id);
      notify(`Cliente ${saved.nomeFantasia || saved.razaoSocial} salvo.`);
      if (c) onSaved?.(c);
    }}
  />
);

export const ClientSelect: React.FC<{ value: string; onChange: (id: string) => void; required?: boolean }> = ({ value, onChange }) => {
  const [quick, setQuick] = useState(false);
  const clients = host.clients();
  return (
    <div className="flex gap-1.5">
      <select className={inputCls} value={value} onChange={e => onChange(e.target.value)}>
        <option value="">Selecione o cliente...</option>
        {clients.map(c => <option key={c.id} value={c.id}>{c.nomeFantasia || c.razaoSocial}</option>)}
      </select>
      {!host.sharedClients && (
        <button type="button" className={btnSecondary} title="Cadastrar cliente" onClick={() => setQuick(true)}><UserPlus className="w-4 h-4" /></button>
      )}
      {quick && <PlatformClientForm onClose={() => setQuick(false)} onSaved={c => onChange(c.id)} />}
    </div>
  );
};

export const emptyClient = (): Partial<GClient> => ({ tipo: 'PJ', razaoSocial: '', nomeFantasia: '', documento: '', endereco: '', cidade: '', estado: '', telefone: '', email: '', responsavel: '', observacoes: '' });

export const ClientForm: React.FC<{ initial?: Partial<GClient>; onClose: () => void; onSaved?: (c: GClient) => void }> = ({ initial, onClose, onSaved }) => {
  const [c, setC] = useState<Partial<GClient>>(initial || emptyClient());
  const set = (p: Partial<GClient>) => setC(prev => ({ ...prev, ...p }));
  const save = () => {
    if (!c.razaoSocial?.trim() && !c.nomeFantasia?.trim()) { notify('Informe o nome do cliente.', 'error'); return; }
    const saved = saveClient(c);
    notify('Cliente salvo.');
    onSaved?.(saved);
    onClose();
  };
  return (
    <Modal title={c.id ? 'Editar cliente' : 'Novo cliente'} onClose={onClose} footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Salvar</button></>}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Tipo">
          <select className={inputCls} value={c.tipo} onChange={e => set({ tipo: e.target.value as 'PJ' | 'PF' })}>
            <option value="PJ">Pessoa jurídica</option><option value="PF">Pessoa física</option>
          </select>
        </Field>
        <Field label={c.tipo === 'PF' ? 'CPF' : 'CNPJ'}><input className={inputCls} value={c.documento} onChange={e => set({ documento: e.target.value })} /></Field>
        <Field label={c.tipo === 'PF' ? 'Nome completo' : 'Razão social'} className="sm:col-span-2"><input className={inputCls} value={c.razaoSocial} onChange={e => set({ razaoSocial: e.target.value })} /></Field>
        <Field label="Nome fantasia / apelido" className="sm:col-span-2"><input className={inputCls} value={c.nomeFantasia} onChange={e => set({ nomeFantasia: e.target.value })} /></Field>
        <Field label="Responsável / contato"><input className={inputCls} value={c.responsavel} onChange={e => set({ responsavel: e.target.value })} /></Field>
        <Field label="Telefone / WhatsApp"><input className={inputCls} value={c.telefone} onChange={e => set({ telefone: e.target.value })} /></Field>
        <Field label="E-mail" className="sm:col-span-2"><input className={inputCls} value={c.email} onChange={e => set({ email: e.target.value })} /></Field>
        <Field label="Endereço" className="sm:col-span-2"><input className={inputCls} value={c.endereco} onChange={e => set({ endereco: e.target.value })} /></Field>
        <Field label="Cidade"><input className={inputCls} value={c.cidade} onChange={e => set({ cidade: e.target.value })} /></Field>
        <Field label="UF"><input className={inputCls} maxLength={2} value={c.estado} onChange={e => set({ estado: e.target.value.toUpperCase() })} /></Field>
        <Field label="Observações" className="sm:col-span-2"><textarea className={inputCls} rows={2} value={c.observacoes} onChange={e => set({ observacoes: e.target.value })} /></Field>
        <div className="sm:col-span-2"><ClientPaymentEditor pagamento={c.pagamento} condicoes={c.condicoesPagamento} onChange={p => set({ pagamento: p.pagamento, condicoesPagamento: p.condicoesPagamento || undefined })} /></div>
      </div>
    </Modal>
  );
};

export const SaleSelect: React.FC<{ value?: string; onChange: (id: string) => void; clientId?: string; placeholder?: string }> = ({ value, onChange, clientId, placeholder }) => {
  const sales = active('sales').filter(s => s.status !== 'cancelada' && (!clientId || s.clientId === clientId)).sort((a, b) => b.numero.localeCompare(a.numero));
  return (
    <select className={inputCls} value={value || ''} onChange={e => onChange(e.target.value)}>
      <option value="">{placeholder || 'Sem vínculo com obra'}</option>
      {sales.map(s => <option key={s.id} value={s.id}>{saleLabel(s.id)}</option>)}
    </select>
  );
};

export const WorkerSelect: React.FC<{ value: string; onChange: (id: string) => void; includeInactive?: boolean }> = ({ value, onChange, includeInactive }) => {
  const workers = active('workers').filter(w => includeInactive || w.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome));
  return (
    <select className={inputCls} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">Selecione o profissional...</option>
      {workers.map(w => <option key={w.id} value={w.id}>{w.nome} — {w.funcao}</option>)}
    </select>
  );
};

export const AccountSelect: React.FC<{ value?: string; onChange: (id: string) => void }> = ({ value, onChange }) => (
  <select className={inputCls} value={value || ''} onChange={e => onChange(e.target.value)}>
    <option value="">—</option>
    {active('accounts').filter(a => a.ativo !== false).map(a => <option key={a.id} value={a.id}>{a.nome}</option>)}
  </select>
);

export const CategorySelect: React.FC<{ value?: string; onChange: (id: string) => void; tipo: EntryType }> = ({ value, onChange, tipo }) => (
  <select className={inputCls} value={value || ''} onChange={e => onChange(e.target.value)}>
    <option value="">Sem categoria</option>
    {active('categories').filter(c => c.tipo === (tipo === 'receber' ? 'receita' : 'despesa')).sort((a, b) => a.nome.localeCompare(b.nome)).map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
  </select>
);

export const SupplierSelect: React.FC<{ value?: string; onChange: (id: string) => void }> = ({ value, onChange }) => (
  <select className={inputCls} value={value || ''} onChange={e => onChange(e.target.value)}>
    <option value="">—</option>
    {active('suppliers').sort((a, b) => a.nome.localeCompare(b.nome)).map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}
  </select>
);

/** Categoria do serviço (lista do catálogo); mantém um valor antigo fora da lista. */
export function ServiceCategorySelect({ value, onChange, className }: { value?: string; onChange: (v: string | undefined) => void; className?: string }) {
  const nomes = categoryNames();
  const extra = value && !nomes.includes(value) ? [value] : [];
  return (
    <select className={className || inputCls} value={value || ''} onChange={e => onChange(e.target.value || undefined)}>
      <option value="">Sem categoria</option>
      {[...nomes, ...extra].map(c => <option key={c} value={c}>{c}</option>)}
    </select>
  );
}
