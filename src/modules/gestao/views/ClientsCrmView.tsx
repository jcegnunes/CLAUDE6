/** Cliente 360: contatos, resumo, próximos passos, histórico e linha do tempo de cada cliente. */
import React, { useState } from 'react';
import { ExternalLink, Pencil, Plus, Star, Trash2, Users } from 'lucide-react';
import { active, host, removeRecord } from '../repository';
import { clientContacts, clientCrmSummary, clientTimeline, newOpportunityDraft, saveContact, type TimelineEvent } from '../crm';
import { openQuote } from '../nav';
import { formatDoc, money } from '../rules';
import type { Contact, GClient, Opportunity } from '../types';
import { ActivityPanel, ContactLinks, TaskDue } from './crmShared';
import { OpportunityEditor } from './FunnelView';
import {
  Badge, btnIcon, btnPrimary, btnSecondary, cardCls, confirmAsk, EmptyState, Field, inputCls, matches, Modal, notify, notifyError, PageHeader, SearchBox, useGestaoData
} from './ui';

const fmtData = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '—');
const nomeCli = (c: GClient) => c.nomeFantasia || c.razaoSocial || '(sem nome)';

const ContactForm: React.FC<{ initial: Partial<Contact>; onClose: () => void }> = ({ initial, onClose }) => {
  const [c, setC] = useState<Partial<Contact>>(initial);
  const set = (p: Partial<Contact>) => setC(prev => ({ ...prev, ...p }));
  const save = () => { try { saveContact(c); notify('Contato salvo.'); onClose(); } catch (e) { notifyError(e); } };
  return (
    <Modal title={c.id ? 'Contato' : 'Novo contato'} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Salvar</button></>}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Nome"><input autoFocus className={inputCls} value={c.nome || ''} onChange={e => set({ nome: e.target.value })} /></Field>
        <Field label="Cargo / função"><input className={inputCls} value={c.cargo || ''} onChange={e => set({ cargo: e.target.value })} placeholder="Ex.: Engenheiro de manutenção, Compras, Síndico" /></Field>
        <Field label="Telefone"><input className={inputCls} value={c.telefone || ''} onChange={e => set({ telefone: e.target.value })} /></Field>
        <Field label="WhatsApp"><input className={inputCls} value={c.whatsapp || ''} onChange={e => set({ whatsapp: e.target.value })} placeholder="Se for outro número" /></Field>
        <Field label="E-mail" className="sm:col-span-2"><input type="email" className={inputCls} value={c.email || ''} onChange={e => set({ email: e.target.value })} /></Field>
        <Field label="Observações" className="sm:col-span-2"><textarea rows={2} className={inputCls} value={c.observacoes || ''} onChange={e => set({ observacoes: e.target.value })} placeholder="Ex.: decide junto com a diretoria; prefere WhatsApp" /></Field>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!c.principal} onChange={e => set({ principal: e.target.checked })} /> Contato principal</label>
      </div>
    </Modal>
  );
};

const TL_LABEL: Record<TimelineEvent['kind'], string> = { interacao: 'Contato', tarefa: 'Tarefa', oportunidade: 'Funil', orcamento: 'Orçamento', obra: 'Obra', nfse: 'NFS-e', recebimento: 'Financeiro' };

const ClientDetail: React.FC<{ c: GClient }> = ({ c }) => {
  const [contact, setContact] = useState<Partial<Contact> | null>(null);
  const [opp, setOpp] = useState<Partial<Opportunity> | null>(null);
  const [tudo, setTudo] = useState(false);
  const s = clientCrmSummary(c.id);
  const contatos = clientContacts(c.id);
  const tl = clientTimeline(c.id);
  const abertas = active('opportunities').filter(o => o.clientId === c.id && o.etapa !== 'ganho' && o.etapa !== 'perdido');
  return (
    <div className="space-y-3">
      <div className={`${cardCls} p-3`}>
        <div className="flex flex-wrap items-start gap-2">
          <div className="flex-1 min-w-0">
            <h3 className="font-bold text-base text-slate-900">{nomeCli(c)}</h3>
            <p className="text-[11px] text-slate-500">{[c.razaoSocial !== c.nomeFantasia && c.razaoSocial, c.documento && formatDoc(c.documento), [c.cidade, c.estado].filter(Boolean).join('/')].filter(Boolean).join(' · ')}</p>
            {(c.telefone || c.email) && <p className="text-[11px] text-slate-600 flex items-center gap-1">{[c.telefone, c.email].filter(Boolean).join(' · ')} <ContactLinks telefone={c.telefone} email={c.email} /></p>}
          </div>
          <button type="button" className={btnPrimary} onClick={() => setOpp(newOpportunityDraft({ clientId: c.id, origem: s.aprovados ? 'cliente_recorrente' : undefined }))}><Plus className="w-4 h-4" /> Oportunidade</button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 text-center">
          {[
            ['Oportunidades abertas', String(s.oportunidadesAbertas)],
            ['Orçamentos (aprovados)', `${s.orcamentos} (${s.aprovados})`],
            ['Vendido', money(s.valorAprovado)],
            ['Recebido', money(s.recebido)]
          ].map(([l, v]) => <div key={l} className="p-2 rounded-xl bg-slate-50"><p className="text-[10px] text-slate-500">{l}</p><p className="text-sm font-bold text-slate-800">{v}</p></div>)}
        </div>
        <p className="text-[11px] text-slate-500 mt-2">Último contato: {fmtData(s.ultimoContato)}{s.proximaTarefa ? <> · Próximo passo: {s.proximaTarefa.titulo} <TaskDue t={s.proximaTarefa} /></> : ' · Sem próximo passo agendado'}</p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <div className="space-y-3">
          <div className={`${cardCls} p-3`}>
            <div className="flex items-center justify-between mb-2">
              <h4 className="font-bold text-xs text-slate-800">Contatos</h4>
              <button type="button" className={btnSecondary} onClick={() => setContact({ clientId: c.id, principal: contatos.length === 0 })}><Plus className="w-4 h-4" /> Contato</button>
            </div>
            {contatos.length === 0 ? <p className="text-[11px] text-slate-400">{c.responsavel ? `Responsável no cadastro: ${c.responsavel}. ` : ''}Cadastre as pessoas com quem você fala (compras, manutenção, financeiro).</p> : (
              <ul className="divide-y divide-slate-100">
                {contatos.map(k => (
                  <li key={k.id} className="flex items-center gap-2 py-1.5 text-xs">
                    {k.principal ? <Star className="w-3.5 h-3.5 text-amber-500 shrink-0" /> : <span className="w-3.5" />}
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold truncate">{k.nome}{k.cargo ? <span className="font-normal text-slate-500"> · {k.cargo}</span> : null}</p>
                      <p className="text-[10px] text-slate-500 truncate">{[k.telefone, k.email].filter(Boolean).join(' · ')}</p>
                    </div>
                    <ContactLinks telefone={k.telefone} whatsapp={k.whatsapp} email={k.email} />
                    <button type="button" className={btnIcon} aria-label="Editar contato" onClick={() => setContact(k)}><Pencil className="w-3.5 h-3.5" /></button>
                    <button type="button" className={btnIcon} aria-label="Excluir contato" onClick={async () => { if (await confirmAsk(`Excluir o contato ${k.nome}?`, { danger: true, okLabel: 'Excluir' })) removeRecord('contacts', k.id); }}><Trash2 className="w-3.5 h-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {abertas.length > 0 && (
            <div className={`${cardCls} p-3`}>
              <h4 className="font-bold text-xs text-slate-800 mb-1">Oportunidades em aberto</h4>
              <ul className="divide-y divide-slate-100">
                {abertas.map(o => (
                  <li key={o.id} className="flex items-center gap-2 py-1.5 text-xs">
                    <button type="button" className="flex-1 min-w-0 text-left truncate hover:underline" onClick={() => setOpp(o)}>{o.titulo}</button>
                    <span>{money(o.valorPrevisto || 0)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className={`${cardCls} p-3`}><ActivityPanel clientId={c.id} compact /></div>
        </div>

        <div className={`${cardCls} p-3`}>
          <h4 className="font-bold text-xs text-slate-800 mb-2">Linha do tempo</h4>
          {tl.length === 0 ? <p className="text-[11px] text-slate-400">Nada registrado ainda.</p> : (
            <ol className="relative border-l border-slate-200 ml-1.5 space-y-2">
              {(tudo ? tl : tl.slice(0, 40)).map((e, i) => (
                <li key={i} className="ml-3 text-xs">
                  <span className={`absolute -left-[5px] mt-1 w-2.5 h-2.5 rounded-full ${e.color === 'green' ? 'bg-emerald-500' : e.color === 'red' ? 'bg-red-500' : e.color === 'amber' ? 'bg-amber-500' : e.color === 'blue' ? 'bg-blue-500' : 'bg-slate-400'}`} />
                  <p className="text-[10px] text-slate-500">{new Date(e.at).toLocaleDateString('pt-BR')} · {TL_LABEL[e.kind]}</p>
                  <p className="font-semibold text-slate-800 flex items-center gap-1">
                    {e.title}
                    {e.ref?.collection === 'quotes' && <button type="button" className={btnIcon} title="Abrir o orçamento" onClick={() => openQuote(e.ref!.id)}><ExternalLink className="w-3 h-3" /></button>}
                    {e.ref?.collection === 'opportunities' && <button type="button" className={btnIcon} title="Abrir a oportunidade" onClick={() => { const o = active('opportunities').find(x => x.id === e.ref!.id); if (o) setOpp(o); }}><ExternalLink className="w-3 h-3" /></button>}
                  </p>
                  {e.detail && <p className="text-slate-600 whitespace-pre-line">{e.detail}</p>}
                </li>
              ))}
            </ol>
          )}
          {!tudo && tl.length > 40 && <button type="button" className="text-[11px] text-blue-700 hover:underline mt-2" onClick={() => setTudo(true)}>Ver todos ({tl.length})</button>}
        </div>
      </div>

      {contact && <ContactForm initial={contact} onClose={() => setContact(null)} />}
      {opp && <OpportunityEditor initial={opp} onClose={() => setOpp(null)} />}
    </div>
  );
};

export const ClientsCrmView: React.FC = () => {
  useGestaoData();
  const [busca, setBusca] = useState('');
  const [sel, setSel] = useState('');
  const clientes = host.clients().slice().sort((a, b) => nomeCli(a).localeCompare(nomeCli(b)));
  const lista = clientes.filter(c => matches(busca, c.nomeFantasia, c.razaoSocial, c.documento, c.cidade, ...clientContacts(c.id).map(k => k.nome)));
  const atual = clientes.find(c => c.id === sel);
  return (
    <div>
      <PageHeader title="Cliente 360" subtitle="Contatos, oportunidades, próximos passos e tudo o que aconteceu com cada cliente." />
      {clientes.length === 0 ? <EmptyState icon={Users} title="Nenhum cliente" text="Cadastre os clientes em Clientes." /> : (
        <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-3">
          <div className={`${cardCls} p-2 lg:max-h-[75vh] flex flex-col`}>
            <SearchBox value={busca} onChange={setBusca} placeholder="Buscar cliente ou contato…" />
            <ul className="mt-2 overflow-y-auto divide-y divide-slate-100">
              {lista.map(c => {
                const s = clientCrmSummary(c.id);
                return (
                  <li key={c.id}>
                    <button type="button" onClick={() => setSel(c.id)} className={`w-full text-left px-2 py-1.5 rounded-lg ${sel === c.id ? 'bg-blue-50' : 'hover:bg-slate-50'}`}>
                      <p className="text-xs font-semibold text-slate-800 truncate">{nomeCli(c)}</p>
                      <p className="text-[10px] text-slate-500 flex flex-wrap gap-1 items-center">
                        {s.oportunidadesAbertas > 0 && <Badge color="amber">{s.oportunidadesAbertas} aberta(s)</Badge>}
                        {s.proximaTarefa && <TaskDue t={s.proximaTarefa} />}
                        <span>Último contato: {fmtData(s.ultimoContato)}</span>
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          {atual ? <ClientDetail key={atual.id} c={atual} /> : <EmptyState icon={Users} title="Escolha um cliente" text="Veja contatos, oportunidades, tarefas e a linha do tempo." />}
        </div>
      )}
    </div>
  );
};
