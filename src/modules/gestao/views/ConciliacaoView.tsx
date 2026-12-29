/**
 * Conciliação: importa notas fiscais (PDF) e extratos (OFX/CSV), liga cada
 * recebimento do banco à parcela do orçamento e mostra quem já pagou.
 */
import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Ban, CheckCircle2, ExternalLink, FileText, Landmark, Link2, Pencil, UserCog, XCircle, Plus, RotateCcw, Sparkles, Trash2, Undo2, Upload, Users, Wand2 } from 'lucide-react';
import { accountName, active, cancelSale, categoryName, clientName, getCollection, host, saleLabel, saveAccount } from '../repository';
import { go, openQuote } from '../nav';
import { dateBr, docTotals, formatDoc, money, round2, todayIso } from '../rules';
import type { BankTx, FinanceEntry, Invoice } from '../types';
import { parseNfse, type NfseData } from '../conciliacao/nfse';
import { pdfToLines } from '../conciliacao/pdfText';
import { parseStatement, readTextFile } from '../conciliacao/extrato';
import { autoPick, PAYMENT_STATUS_LABEL, paymentStatus, type PaymentStatus } from '../conciliacao/match';
import {
  accountForStatement, autoReconcileAll, deleteBankTxs, patchUndoesReconcile, updateBankTxs, bankShortName, clientForInvoice, groupFor, reconcileGroup, clientFromTx, deleteInvoice, findDuplicateInvoice, ignoreTx, importStatement, invoiceLabel, invoiceOfEntry,
  reconcile, reconcileAsNew, relinkInvoice, salesForClient, saveInvoice, suggestSaleForInvoice, suggestionsFor, undoReconcile, type InvoiceInput
} from '../conciliacao/repo';
import { AccountSelect, CategorySelect, ClientSelect, SaleSelect } from './pickers';
import {
  Badge, btnIcon, btnPrimary, btnSecondary, btnSuccess, cardCls, confirmAsk, EmptyState, Field, inputCls, inputSm, matches, Modal, MoneyInput, notify, notifyError,
  PageHeader, SearchBox, StatCard, Table, tdCls, thCls, useGestaoData
} from './ui';

type Tab = 'extrato' | 'notas' | 'pagamentos';

export const ConciliacaoView: React.FC = () => {
  useGestaoData();
  const [tab, setTab] = useState<Tab>('pagamentos');
  const pend = active('bankTxs').filter(t => t.status === 'pendente').length;
  return (
    <div>
      <PageHeader title="Conciliação" subtitle="Importe as notas fiscais e o extrato do banco: o sistema liga cada recebimento ao orçamento e mostra quem já pagou." />
      <div className="flex flex-wrap gap-1 mb-4 border-b border-slate-200">
        {([['pagamentos', 'Quem já pagou'], ['extrato', `Extrato bancário${pend ? ` (${pend} a conciliar)` : ''}`], ['notas', 'Notas fiscais']] as Array<[Tab, string]>).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`px-3 py-2 text-xs font-semibold border-b-2 -mb-px ${tab === k ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{l}</button>
        ))}
      </div>
      {tab === 'pagamentos' && <PaymentsTab onNotas={() => setTab('notas')} />}
      {tab === 'extrato' && <StatementTab />}
      {tab === 'notas' && <InvoicesTab />}
    </div>
  );
};

// =============================================================== quem já pagou
const STATUS_COLOR: Record<PaymentStatus, string> = { quitado: 'green', parcial: 'blue', vencido: 'red', em_aberto: 'amber', sem_cobranca: 'slate' };

const PaymentsTab: React.FC<{ onNotas: () => void }> = ({ onNotas }) => {
  const [q, setQ] = useState('');
  const [f, setF] = useState<'' | PaymentStatus>('');
  const today = todayIso();
  const rows = useMemo(() => {
    const out: Array<{ key: string; saleId?: string; quoteId?: string; cliente: string; ref: string; total: number; nfs: Invoice[]; st: ReturnType<typeof paymentStatus> }> = [];
    for (const s of active('sales').filter(x => x.status !== 'cancelada')) {
      const nfs = active('invoices').filter(i => i.saleId === s.id && !i.cancelada);
      const ents = active('entries').filter(e => e.saleId === s.id && e.tipo === 'receber');
      const total = docTotals(s.lines, s.descontoValor).total;
      out.push({ key: s.id, saleId: s.id, quoteId: s.quoteId, cliente: clientName(s.clientId), ref: saleLabel(s.id), total, nfs, st: paymentStatus(total, ents, today, nfs.reduce((a, i) => a + i.retencoes, 0)) });
    }
    // notas sem orçamento: agrupadas por cliente
    const avulsas = active('invoices').filter(i => !i.saleId && !i.cancelada);
    const byClient = new Map<string, Invoice[]>();
    avulsas.forEach(i => { const k = i.clientId || i.tomadorDoc || i.tomadorNome; byClient.set(k, [...(byClient.get(k) || []), i]); });
    byClient.forEach((nfs, k) => {
      const ents = nfs.map(i => active('entries').find(e => e.id === i.entryId)).filter(Boolean) as FinanceEntry[];
      const total = round2(nfs.reduce((a, i) => a + i.valorServico, 0));
      out.push({ key: 'nf-' + k, cliente: nfs[0].clientId ? clientName(nfs[0].clientId) : nfs[0].tomadorNome, ref: 'Notas sem orçamento', total, nfs, st: paymentStatus(total, ents, today, nfs.reduce((a, i) => a + i.retencoes, 0)) });
    });
    const order: PaymentStatus[] = ['vencido', 'em_aberto', 'parcial', 'sem_cobranca', 'quitado'];
    return out.sort((a, b) => order.indexOf(a.st.status) - order.indexOf(b.st.status) || a.cliente.localeCompare(b.cliente));
  }, [today, active('entries').length, active('invoices').length, active('sales').filter(x => x.status === 'cancelada').length]); // eslint-disable-line react-hooks/exhaustive-deps
  const cancelar = async (r: { saleId?: string; ref: string; st: ReturnType<typeof paymentStatus> }) => {
    const sale = active('sales').find(s => s.id === r.saleId); if (!sale) return;
    const abertas = active('entries').filter(e => e.saleId === sale.id && e.tipo === 'receber' && !e.pagoEm && !e.cancelado).length;
    if (!(await confirmAsk(`Cancelar a obra ${r.ref}?`, {
      danger: true, okLabel: 'Cancelar obra',
      detail: [abertas ? `${abertas} parcela(s) a receber em aberto também serão canceladas.` : '', r.st.recebido > 0 ? `O que já foi recebido (${money(r.st.recebido)}) continua registrado.` : '', 'A obra sai desta lista. Ela volta se você mudar a situação da obra no orçamento, mas as parcelas canceladas não voltam sozinhas.'].filter(Boolean).join(' ')
    }))) return;
    const x = cancelSale(sale);
    notify(`Obra cancelada${x.parcelasCanceladas ? `; ${x.parcelasCanceladas} parcela(s) cancelada(s)` : ''}.`);
  };
  const list = rows.filter(r => matches(q, r.cliente, r.ref, ...r.nfs.map(n => invoiceLabel(n))) && (!f || r.st.status === f));
  const sum = (k: 'recebido' | 'aberto' | 'vencido') => rows.reduce((a, r) => a + r.st[k], 0);

  return (
    <div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <StatCard label="Recebido" value={money(sum('recebido'))} tone="green" icon={CheckCircle2} />
        <StatCard label="A receber" value={money(sum('aberto'))} tone="blue" />
        <StatCard label="Em atraso" value={money(sum('vencido'))} tone="red" icon={AlertTriangle} onClick={() => setF('vencido')} />
        <StatCard label="Quitados" value={String(rows.filter(r => r.st.status === 'quitado').length)} hint={`de ${rows.length} orçamentos/clientes`} />
      </div>
      <div className="flex flex-wrap gap-2 mb-3">
        <SearchBox value={q} onChange={setQ} placeholder="Buscar cliente, orçamento ou NF..." />
        <select className={`${inputSm} w-48`} value={f} onChange={e => setF(e.target.value as PaymentStatus | '')}>
          <option value="">Todas as situações</option>
          {(Object.keys(PAYMENT_STATUS_LABEL) as PaymentStatus[]).map(s => <option key={s} value={s}>{PAYMENT_STATUS_LABEL[s]}</option>)}
        </select>
      </div>
      {rows.length === 0 ? <EmptyState icon={Users} title="Nada para acompanhar ainda" text="Aprove orçamentos e importe as notas fiscais; depois importe o extrato para dar baixa nos recebimentos." /> : (
        <Table head={<>
          <th className={thCls}>Cliente</th><th className={thCls}>Orçamento / obra</th><th className={thCls}>Notas fiscais</th>
          <th className={`${thCls} text-right`}>Valor</th><th className={`${thCls} text-right`}>Recebido</th><th className={`${thCls} text-right`}>Falta receber</th>
          <th className={thCls}>Último pagamento</th><th className={thCls}>Situação</th><th className={`${thCls} text-right`}>Ações</th>
        </>}>
          {list.map(r => (
            <tr key={r.key} className="hover:bg-slate-50">
              <td className={`${tdCls} font-semibold text-slate-900`}>{r.cliente}</td>
              <td className={tdCls}>{r.ref}</td>
              <td className={tdCls}>{r.nfs.length ? r.nfs.map(n => invoiceLabel(n)).join(', ') : <span className="text-slate-400">—</span>}</td>
              <td className={`${tdCls} text-right`}>{money(r.total)}</td>
              <td className={`${tdCls} text-right font-semibold text-emerald-700`}>{money(r.st.recebido)}</td>
              <td className={`${tdCls} text-right font-semibold`}>{money(r.st.aberto + r.st.semCobranca)}
                {r.st.semCobranca > 0 && <div className="text-[10px] text-amber-600 font-normal">{money(r.st.semCobranca)} sem nota/parcela</div>}
                {r.st.vencido > 0 && <div className="text-[10px] text-red-600 font-normal">{money(r.st.vencido)} vencido</div>}</td>
              <td className={tdCls}>{dateBr(r.st.ultimoPagamento)}</td>
              <td className={tdCls}><Badge color={STATUS_COLOR[r.st.status]}>{PAYMENT_STATUS_LABEL[r.st.status]}</Badge></td>
              <td className={`${tdCls} text-right whitespace-nowrap`}>
                {r.quoteId && <button type="button" className={btnIcon} title="Abrir o orçamento (editar)" onClick={() => openQuote(r.quoteId!)}><ExternalLink className="w-4 h-4" /></button>}
                {!r.saleId && <button type="button" className={btnIcon} title="Ver as notas (editar ou excluir)" onClick={onNotas}><FileText className="w-4 h-4" /></button>}
                <button type="button" className={btnIcon} title="Editar o cadastro do cliente" onClick={() => go('clients')}><UserCog className="w-4 h-4" /></button>
                {r.saleId && <button type="button" className={`${btnIcon} text-red-600`} title="Cancelar a obra (sai desta lista)" onClick={() => cancelar(r)}><XCircle className="w-4 h-4" /></button>}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
};

// ================================================================== extrato
const StatementTab: React.FC = () => {
  const fileRef = useRef<HTMLInputElement>(null);
  const banks = active('accounts').filter(a => a.ativo !== false);
  const [conta, setConta] = useState(banks.find(a => a.tipo === 'banco')?.id || banks[0]?.id || '');
  const [status, setStatus] = useState<'pendente' | 'conciliado' | 'ignorado' | ''>('pendente');
  const [sentido, setSentido] = useState<'credito' | 'debito' | ''>('credito');
  const [q, setQ] = useState('');
  const [choose, setChoose] = useState<BankTx | null>(null);
  const [asNew, setAsNew] = useState<BankTx | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [editTx, setEditTx] = useState<BankTx[] | null>(null);
  const txs = active('bankTxs').filter(t => (!status || t.status === status) && (!sentido || (sentido === 'credito' ? t.valor > 0 : t.valor < 0)) && matches(q, t.descricao, accountName(t.contaId)))
    .sort((a, b) => b.data.localeCompare(a.data));

  const importFiles = async (files: FileList) => {
    let novos = 0, repetidos = 0; const avisos: string[] = [];
    for (const f of Array.from(files)) {
      try {
        const p = parseStatement(await readTextFile(f), f.name);
        avisos.push(...p.avisos.map(a => `${f.name}: ${a}`));
        // o OFX diz o banco e a conta: usa a conta cadastrada com esse número (ou cria)
        let destino = conta;
        if (p.conta) {
          const found = accountForStatement(p.conta);
          if (found) destino = found.id;
          else {
            const nome = `${bankShortName(p.banco)} ${p.conta}`;
            if (await confirmAsk(`Criar a conta "${nome}"?`, { detail: `O extrato ${f.name} é dessa conta, que ainda não está cadastrada. Se preferir, cancele para importar na conta escolhida na tela (${accountName(conta) || 'nenhuma'}).`, okLabel: 'Criar conta' })) {
              destino = saveAccount({ nome, tipo: 'banco', saldoInicial: 0, ativo: true }).id;
            }
          }
          setConta(destino);
        }
        if (!destino) { notify('Escolha a conta do extrato (cadastre em Parâmetros da Gestão → Contas / caixa).', 'error'); return; }
        const r = importStatement(destino, p.linhas, f.name);
        novos += r.novos; repetidos += r.repetidos;
      } catch (e) { notifyError(e, `Não foi possível ler ${f.name}`); }
    }
    if (avisos.length) notify(avisos.join(' '), 'error');
    notify(`${novos} lançamento(s) importado(s)${repetidos ? `, ${repetidos} já estavam importados` : ''}.`);
    const n = autoReconcileAll();
    if (n) notify(`${n} recebimento(s)/pagamento(s) conciliado(s) automaticamente.`);
  };

  const selecionados = txs.filter(t => sel.has(t.id));
  const todos = txs.length > 0 && selecionados.length === txs.length;
  const toggle = (id: string) => setSel(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const excluir = async (list: BankTx[]) => {
    const conc = list.filter(t => t.status === 'conciliado').length;
    if (!(await confirmAsk(list.length > 1 ? `Excluir ${list.length} lançamentos do extrato?` : 'Excluir este lançamento do extrato?', {
      danger: true, okLabel: 'Excluir',
      detail: (conc ? `${conc} já conciliado(s): a conciliação é desfeita e a baixa das contas é estornada. ` : '') + 'Se importar o mesmo extrato de novo, o lançamento volta.'
    }))) return;
    const r = deleteBankTxs(list);
    setSel(new Set());
    notify(`${r.excluidos} lançamento(s) excluído(s)${r.desfeitas ? `, ${r.desfeitas} conciliação(ões) desfeita(s)` : ''}.`);
  };

  return (
    <div>
      <div className={`${cardCls} p-3 mb-4 flex flex-wrap items-end gap-3`}>
        <Field label="Conta do extrato" className="w-56"><AccountSelect value={conta} onChange={setConta} /></Field>
        <button type="button" className={btnPrimary} onClick={() => fileRef.current?.click()}><Upload className="w-4 h-4" /> Importar extrato (OFX ou CSV)</button>
        <input ref={fileRef} type="file" multiple accept=".ofx,.csv,.txt,application/x-ofx,text/csv" className="hidden" onChange={e => { if (e.target.files?.length) importFiles(e.target.files); e.target.value = ''; }} />
        <button type="button" className={btnSuccess} onClick={() => { const n = autoReconcileAll(); notify(n ? `${n} lançamento(s) conciliado(s).` : 'Nenhuma correspondência segura encontrada; confira as sugestões abaixo.'); }}>
          <Wand2 className="w-4 h-4" /> Conciliar automaticamente
        </button>
        <p className="text-[11px] text-slate-500 basis-full">No internet banking, exporte o extrato em <b>OFX</b> (recomendado) ou <b>CSV</b>. Lançamentos já importados são ignorados, então pode importar o mês inteiro de novo.</p>
      </div>

      <div className="flex flex-wrap gap-2 mb-3">
        <select className={`${inputSm} w-40`} value={status} onChange={e => setStatus(e.target.value as typeof status)}>
          <option value="pendente">A conciliar</option><option value="conciliado">Conciliados</option><option value="ignorado">Ignorados</option><option value="">Todos</option>
        </select>
        <select className={`${inputSm} w-36`} value={sentido} onChange={e => setSentido(e.target.value as typeof sentido)}>
          <option value="credito">Entradas</option><option value="debito">Saídas</option><option value="">Entradas e saídas</option>
        </select>
        <SearchBox value={q} onChange={setQ} placeholder="Buscar no extrato..." />
      </div>
      {selecionados.length > 0 && (
        <div className="mb-3 p-2.5 rounded-xl bg-blue-50 border border-blue-200 flex flex-wrap items-center gap-2 text-xs">
          <b className="text-blue-900">{selecionados.length} selecionado(s)</b>
          <span className="text-blue-800">· {money(selecionados.reduce((a, t) => a + t.valor, 0))}</span>
          <span className="flex-1" />
          <button type="button" className={btnSecondary} onClick={() => setEditTx(selecionados)}><Pencil className="w-4 h-4" /> Editar</button>
          {selecionados.some(t => t.status === 'pendente') && <button type="button" className={btnSecondary} onClick={() => { const l = selecionados.filter(t => t.status === 'pendente'); l.forEach(t => ignoreTx(t)); setSel(new Set()); notify(`${l.length} lançamento(s) ignorado(s).`); }}><Ban className="w-4 h-4" /> Ignorar</button>}
          <button type="button" className={`${btnSecondary} text-red-700`} onClick={() => excluir(selecionados)}><Trash2 className="w-4 h-4" /> Excluir</button>
          <button type="button" className="text-blue-700 font-semibold px-2" onClick={() => setSel(new Set())}>Limpar seleção</button>
        </div>
      )}

      {active('bankTxs').length === 0 ? <EmptyState icon={Landmark} title="Nenhum extrato importado" text="Importe o extrato do banco para dar baixa automática nas parcelas dos orçamentos." /> : (
        <Table head={<>
          <th className={`${thCls} w-8`}><input type="checkbox" aria-label="Selecionar todos do filtro" checked={todos} onChange={() => setSel(todos ? new Set() : new Set(txs.map(t => t.id)))} /></th>
          <th className={thCls}>Data</th><th className={thCls}>Descrição no extrato</th><th className={`${thCls} text-right`}>Valor</th>
          <th className={thCls}>Correspondência</th><th className={`${thCls} text-right`}>Ações</th>
        </>}>
          {txs.map(t => <TxRow key={t.id} tx={t} selected={sel.has(t.id)} onToggle={() => toggle(t.id)} onEdit={() => setEditTx([t])} onDelete={() => excluir([t])} onChoose={() => setChoose(t)} onNew={() => setAsNew(t)} />)}
          {txs.length === 0 && <tr><td colSpan={6} className={`${tdCls} text-center text-slate-400 py-6`}>Nada neste filtro.</td></tr>}
        </Table>
      )}
      {choose && <ChooseEntry tx={choose} onClose={() => setChoose(null)} />}
      {asNew && <NewFromTx tx={asNew} onClose={() => setAsNew(null)} />}
      {editTx && <EditTxDialog list={editTx} onClose={() => setEditTx(null)} onDone={() => setSel(new Set())} />}
    </div>
  );
};

/** Editar um lançamento (data, descrição, valor, conta) ou vários (conta e descrição). */
const EditTxDialog: React.FC<{ list: BankTx[]; onClose: () => void; onDone: () => void }> = ({ list, onClose, onDone }) => {
  const um = list.length === 1 ? list[0] : undefined;
  const [data, setData] = useState(um?.data || '');
  const [descricao, setDescricao] = useState(um?.descricao || '');
  const [valor, setValor] = useState(um ? Math.abs(um.valor) : 0);
  const [sinal, setSinal] = useState<1 | -1>(um && um.valor < 0 ? -1 : 1);
  const [contaId, setContaId] = useState(um?.contaId || '');
  const patch = um
    ? { data: data || um.data, descricao, valor: sinal * valor, contaId: contaId || um.contaId }
    : { contaId: contaId || undefined, descricao: descricao.trim() ? descricao : undefined };
  const afeta = list.filter(t => patchUndoesReconcile(t, patch)).length;
  const salvar = async () => {
    if (um && !(valor > 0)) { notify('Informe o valor.', 'error'); return; }
    if (!um && !patch.contaId && !patch.descricao) { notify('Escolha a conta ou escreva a descrição para aplicar.', 'error'); return; }
    if (afeta && !(await confirmAsk('Desfazer a conciliação?', { detail: `Mudar data, valor ou conta de ${afeta} lançamento(s) conciliado(s) desfaz a conciliação e estorna a baixa. Eles voltam para "a conciliar".`, okLabel: 'Salvar mesmo assim' }))) return;
    const d = updateBankTxs(list, patch);
    notify(`${list.length > 1 ? `${list.length} lançamentos atualizados` : 'Lançamento atualizado'}${d ? `; ${d} conciliação(ões) desfeita(s)` : ''}.`);
    onDone(); onClose();
  };
  return (
    <Modal title={um ? 'Editar lançamento do extrato' : `Editar ${list.length} lançamentos`} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={salvar}>Salvar</button></>}>
      {um ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Data"><input type="date" className={inputCls} value={data} onChange={e => setData(e.target.value)} /></Field>
          <Field label="Conta"><AccountSelect value={contaId} onChange={setContaId} /></Field>
          <Field label="Descrição" className="sm:col-span-2"><input className={inputCls} value={descricao} onChange={e => setDescricao(e.target.value)} /></Field>
          <Field label="Tipo"><select className={inputCls} value={sinal} onChange={e => setSinal(Number(e.target.value) as 1 | -1)}><option value={1}>Entrada (crédito)</option><option value={-1}>Saída (débito)</option></select></Field>
          <Field label="Valor"><MoneyInput value={valor} onChange={setValor} /></Field>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          <p className="text-xs text-slate-600">Preencha só o que quer mudar em todos. Data e valor se editam um de cada vez.</p>
          <Field label="Mover para a conta" hint="Vazio: cada um fica na sua conta."><AccountSelect value={contaId} onChange={setContaId} /></Field>
          <Field label="Descrição" hint="Vazio: mantém a descrição de cada um."><input className={inputCls} value={descricao} onChange={e => setDescricao(e.target.value)} /></Field>
        </div>
      )}
      {afeta > 0 && <p className="mt-3 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">{afeta} lançamento(s) conciliado(s) vão ter a conciliação desfeita (a baixa é estornada).</p>}
    </Modal>
  );
};

const entryLine = (e: FinanceEntry) => {
  const inv = invoiceOfEntry(e);
  const who = e.clientId ? clientName(e.clientId) : e.saleId ? clientName(active('sales').find(s => s.id === e.saleId)?.clientId) : '';
  return { titulo: `${e.descricao}${e.parcela ? ` (${e.parcela})` : ''}`, sub: [who, inv ? invoiceLabel(inv) : e.documento, `venc. ${dateBr(e.vencimento)}`, money(e.valor)].filter(Boolean).join(' · ') };
};

const TxRow: React.FC<{ tx: BankTx; selected: boolean; onToggle: () => void; onEdit: () => void; onDelete: () => void; onChoose: () => void; onNew: () => void }> = ({ tx, selected, onToggle, onEdit, onDelete, onChoose, onNew }) => {
  const sugg = tx.status === 'pendente' ? suggestionsFor(tx) : [];
  const exact = sugg.some(s => s.motivos.includes('mesmo valor'));
  // sem parcela de valor igual: várias parcelas do cliente que somam o valor recebido
  const group = tx.status === 'pendente' && !exact ? groupFor(tx) : undefined;
  const best = group ? undefined : (autoPick(sugg) ?? sugg[0]);
  const linkedIds = tx.entryIds?.length ? tx.entryIds : tx.entryId ? [tx.entryId] : [];
  const linked = linkedIds.map(id => getCollection('entries').find(e => e.id === id)).filter(Boolean) as FinanceEntry[];
  return (
    <tr className={`hover:bg-slate-50 align-top ${selected ? 'bg-blue-50/60' : ''}`}>
      <td className={tdCls}><input type="checkbox" aria-label={`Selecionar ${tx.descricao}`} checked={selected} onChange={onToggle} /></td>
      <td className={`${tdCls} whitespace-nowrap`}>{dateBr(tx.data)}<div className="text-[10px] text-slate-400">{accountName(tx.contaId)}</div></td>
      <td className={`${tdCls} max-w-[280px]`}><span className="break-words">{tx.descricao || '—'}</span></td>
      <td className={`${tdCls} text-right font-bold whitespace-nowrap ${tx.valor >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{tx.valor >= 0 ? '+' : '−'}{money(Math.abs(tx.valor))}</td>
      <td className={`${tdCls} min-w-[260px]`}>
        {tx.status === 'conciliado' && linked.length > 0 && <>
          <Badge color="green">{linked.length > 1 ? `Conciliado — ${linked.length} parcelas` : 'Conciliado'}</Badge>
          {linked.length === 1
            ? <><div className="mt-1 font-semibold text-slate-800">{entryLine(linked[0]).titulo}</div><div className="text-[10px] text-slate-500">{entryLine(linked[0]).sub}</div></>
            : <GroupList entries={linked} />}
        </>}
        {tx.status === 'ignorado' && <Badge color="slate">Ignorado</Badge>}
        {tx.status === 'pendente' && group && (
          <div>
            <div className="flex items-center gap-1.5"><Badge color="violet">Quita {group.length} parcelas</Badge><span className="text-[10px] text-slate-400">mesmo cliente, soma igual ao valor</span></div>
            <GroupList entries={group} />
          </div>
        )}
        {tx.status === 'pendente' && !group && (best ? (
          <div>
            <div className="flex items-center gap-1.5"><Badge color={best.score >= 85 ? 'green' : best.score >= 60 ? 'blue' : 'amber'}>{best.score >= 85 ? 'Muito provável' : best.score >= 60 ? 'Provável' : 'Possível'}</Badge><span className="text-[10px] text-slate-400">{best.motivos.join(', ')}</span></div>
            <div className="mt-1 font-semibold text-slate-800">{entryLine(best.entry).titulo}</div>
            <div className="text-[10px] text-slate-500">{entryLine(best.entry).sub}</div>
            {sugg.length > 1 && <div className="text-[10px] text-slate-400">+{sugg.length - 1} outra(s) possibilidade(s)</div>}
          </div>
        ) : <span className="text-[11px] text-slate-400">Nenhuma conta em aberto com esse valor. Use "Escolher" para marcar várias parcelas.</span>)}
      </td>
      <td className={`${tdCls} text-right whitespace-nowrap`}>
        {tx.status === 'pendente' && <>
          {group && <button type="button" className={`${btnIcon} text-emerald-600`} title={`Confirmar: quita ${group.length} parcelas`} onClick={() => { reconcileGroup(tx, group); notify(`Conciliado: ${group.length} parcelas baixadas.`); }}><CheckCircle2 className="w-4 h-4" /></button>}
          {best && <button type="button" className={`${btnIcon} text-emerald-600`} title="Confirmar esta correspondência" onClick={() => { reconcile(tx, best.entry); notify('Conciliado: baixa registrada.'); }}><CheckCircle2 className="w-4 h-4" /></button>}
          <button type="button" className={btnIcon} title="Escolher a(s) conta(s)" onClick={onChoose}><Link2 className="w-4 h-4" /></button>
          <button type="button" className={btnIcon} title={tx.valor >= 0 ? 'Lançar como receita nova' : 'Lançar como despesa nova'} onClick={onNew}><Plus className="w-4 h-4" /></button>
          <button type="button" className={btnIcon} title="Ignorar (não é cliente/fornecedor)" onClick={() => ignoreTx(tx)}><Ban className="w-4 h-4" /></button>
        </>}
        {tx.status === 'conciliado' && <button type="button" className={btnIcon} title="Desfazer conciliação" onClick={async () => { if (await confirmAsk('Desfazer a conciliação?', { detail: 'A baixa das contas é estornada e o lançamento volta para "a conciliar".', okLabel: 'Desfazer' })) undoReconcile(tx); }}><Undo2 className="w-4 h-4" /></button>}
        {tx.status === 'ignorado' && <button type="button" className={btnIcon} title="Voltar para a conciliar" onClick={() => ignoreTx(tx, false)}><RotateCcw className="w-4 h-4" /></button>}
        <button type="button" className={btnIcon} title="Editar" onClick={onEdit}><Pencil className="w-4 h-4" /></button>
        <button type="button" className={`${btnIcon} text-red-600`} title="Excluir" onClick={onDelete}><Trash2 className="w-4 h-4" /></button>
      </td>
    </tr>
  );
};

/** Lista curta das parcelas de um pagamento agrupado. */
const GroupList: React.FC<{ entries: FinanceEntry[] }> = ({ entries }) => {
  const [open, setOpen] = useState(false);
  const first = entries[0];
  const who = first.clientId ? clientName(first.clientId) : first.saleId ? clientName(active('sales').find(s => s.id === first.saleId)?.clientId) : '';
  const nfs = entries.map(e => invoiceOfEntry(e)).filter(Boolean).map(i => invoiceLabel(i!).replace('NF ', ''));
  return (
    <div className="mt-1">
      <div className="font-semibold text-slate-800">{who}{nfs.length ? ` — NF ${nfs.join(', ')}` : ''}</div>
      <button type="button" className="text-[10px] text-blue-600 font-semibold" onClick={() => setOpen(!open)}>{open ? 'esconder' : `ver as ${entries.length} parcelas`} · total {money(entries.reduce((a, e) => a + e.valor, 0))}</button>
      {open && <ul className="mt-1 space-y-0.5">{entries.map(e => <li key={e.id} className="text-[10px] text-slate-500">{entryLine(e).titulo} · {entryLine(e).sub}</li>)}</ul>}
    </div>
  );
};

const ChooseEntry: React.FC<{ tx: BankTx; onClose: () => void }> = ({ tx, onClose }) => {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const tipo = tx.valor >= 0 ? 'receber' : 'pagar';
  const valor = round2(Math.abs(tx.valor));
  const sugg = new Map(suggestionsFor(tx).map(s => [s.entry.id, s]));
  const all = active('entries').filter(e => e.tipo === tipo && !e.pagoEm && !e.cancelado);
  const open = all.filter(e => sel.includes(e.id) || matches(q, e.descricao, e.documento, entryLine(e).sub))
    .sort((a, b) => (sugg.get(b.id)?.score || 0) - (sugg.get(a.id)?.score || 0) || a.vencimento.localeCompare(b.vencimento));
  const chosen = all.filter(e => sel.includes(e.id));
  const soma = round2(chosen.reduce((a, e) => a + e.valor, 0));
  const diff = round2(valor - soma);
  const go = () => {
    if (!chosen.length) return;
    if (chosen.length === 1) reconcile(tx, chosen[0]); else reconcileGroup(tx, chosen);
    notify(chosen.length > 1 ? `Conciliado: ${chosen.length} parcelas baixadas.` : 'Conciliado: baixa registrada.');
    onClose();
  };
  return (
    <Modal size="lg" title={`Escolher a(s) conta(s) — ${money(valor)} em ${dateBr(tx.data)}`} onClose={onClose}
      footer={<>
        <span className={`mr-auto text-xs font-semibold ${Math.abs(diff) <= 0.01 ? 'text-emerald-700' : diff < 0 ? 'text-amber-700' : 'text-slate-600'}`}>
          {chosen.length ? <>Selecionado {money(soma)} de {money(valor)}{Math.abs(diff) <= 0.01 ? ' ✓ fecha certinho' : diff < 0 ? ` — a última fica com baixa parcial (${money(-diff)} em aberto)` : ` — sobram ${money(diff)}`}</> : 'Marque uma ou mais parcelas'}
        </span>
        <button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button>
        <button type="button" className={btnPrimary} disabled={!chosen.length || diff > 0.01 && chosen.length > 1} onClick={go}>Conciliar {chosen.length > 1 ? `${chosen.length} parcelas` : ''}</button>
      </>}>
      <p className="text-xs text-slate-500 mb-2">Extrato: <b>{tx.descricao}</b>. Marque várias parcelas quando um único pagamento quitou mais de uma nota.</p>
      <div className="mb-2"><SearchBox value={q} onChange={setQ} placeholder="Buscar cliente, orçamento, NF..." /></div>
      <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-[50vh] overflow-y-auto">
        {open.map(e => {
          const s = sugg.get(e.id); const l = entryLine(e); const on = sel.includes(e.id);
          return (
            <label key={e.id} className={`w-full px-3 py-2 text-xs flex items-center gap-3 cursor-pointer ${on ? 'bg-blue-50' : 'hover:bg-slate-50'}`}>
              <input type="checkbox" checked={on} onChange={ev => setSel(ev.target.checked ? [...sel, e.id] : sel.filter(x => x !== e.id))} />
              <div className="flex-1"><div className="font-semibold text-slate-900">{l.titulo}</div><div className="text-[10px] text-slate-500">{l.sub}</div></div>
              {s && <Badge color={s.score >= 60 ? 'blue' : 'amber'}>{s.motivos[0]}</Badge>}
              <span className="font-bold">{money(e.valor)}</span>
            </label>
          );
        })}
        {open.length === 0 && <p className="p-4 text-center text-xs text-slate-400">Nenhuma conta {tipo === 'receber' ? 'a receber' : 'a pagar'} em aberto.</p>}
      </div>
    </Modal>
  );
};

const NewFromTx: React.FC<{ tx: BankTx; onClose: () => void }> = ({ tx, onClose }) => {
  const rec = tx.valor >= 0;
  const guess = rec ? clientFromTx(tx) : undefined;
  const [descricao, setDescricao] = useState(tx.descricao.slice(0, 80));
  const [categoriaId, setCategoriaId] = useState('');
  const [clientId, setClientId] = useState(guess?.id || '');
  const [saleId, setSaleId] = useState('');
  return (
    <Modal title={rec ? 'Lançar como receita (já recebida)' : 'Lançar como despesa (já paga)'} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={() => { reconcileAsNew(tx, { descricao, categoriaId: categoriaId || undefined, clientId: clientId || undefined, saleId: saleId || undefined }); notify('Lançado e conciliado.'); onClose(); }}>Lançar {money(Math.abs(tx.valor))}</button></>}>
      <div className="grid grid-cols-1 gap-3">
        <Field label="Descrição"><input className={inputCls} value={descricao} onChange={e => setDescricao(e.target.value)} /></Field>
        <Field label="Categoria"><CategorySelect tipo={rec ? 'receber' : 'pagar'} value={categoriaId} onChange={setCategoriaId} /></Field>
        {rec && <Field label="Cliente" hint={guess ? 'Sugerido pelo nome/CNPJ no extrato.' : undefined}><ClientSelect value={clientId} onChange={setClientId} /></Field>}
        <Field label="Orçamento / obra"><SaleSelect value={saleId} onChange={setSaleId} clientId={clientId || undefined} /></Field>
      </div>
    </Modal>
  );
};

// ============================================================= notas fiscais
interface Draft extends InvoiceInput { key: string; incluir: boolean; duplicada?: string }

const InvoicesTab: React.FC = () => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [relink, setRelink] = useState<Invoice | null>(null);
  const invoices = active('invoices').filter(i => matches(q, i.numero, i.numeroDps, i.tomadorNome, i.descricao, clientName(i.clientId))).sort((a, b) => b.dataEmissao.localeCompare(a.dataEmissao) || Number(b.numero) - Number(a.numero));

  const toDraft = (d: NfseData, arquivo: string): Draft => {
    const c = clientForInvoice(d);
    const dup = findDuplicateInvoice(d);
    return { ...d, key: Math.random().toString(36).slice(2), arquivo, clientId: c?.id, criarCliente: !c, saleId: suggestSaleForInvoice(d, c?.id), incluir: !dup, duplicada: dup ? invoiceLabel(dup) : undefined };
  };

  const readPdfs = async (files: FileList) => {
    setBusy(true);
    const out: Draft[] = [];
    for (const f of Array.from(files)) {
      try { out.push(toDraft(parseNfse(await pdfToLines(await f.arrayBuffer()), f.name), f.name)); }
      catch (e) { notifyError(e, `Não foi possível ler ${f.name}`); }
    }
    setBusy(false);
    if (out.length) setDrafts(out);
  };

  const manual = () => setDrafts([toDraft({ numero: '', numeroDps: '', dataEmissao: todayIso(), prestadorDoc: '', tomadorDoc: '', tomadorNome: '', descricao: '', valorServico: 0, valorLiquido: 0, retencoes: 0, cancelada: false, avisos: [] }, '')]);

  return (
    <div>
      <div className={`${cardCls} p-3 mb-4 flex flex-wrap items-center gap-2`}>
        <button type="button" className={btnPrimary} disabled={busy} onClick={() => fileRef.current?.click()}><Upload className="w-4 h-4" /> {busy ? 'Lendo as notas...' : 'Importar notas (PDF)'}</button>
        <input ref={fileRef} type="file" multiple accept="application/pdf,.pdf" className="hidden" onChange={e => { if (e.target.files?.length) readPdfs(e.target.files); e.target.value = ''; }} />
        <button type="button" className={btnSecondary} onClick={manual}><Plus className="w-4 h-4" /> Digitar nota</button>
        <span className="text-[11px] text-slate-500">Lê o DANFSe (emissor nacional) e as NFS-e do ISS.NET/DF. Pode selecionar várias de uma vez; você confere antes de gravar.</span>
      </div>
      <div className="mb-3"><SearchBox value={q} onChange={setQ} placeholder="Buscar nº, tomador, descrição..." /></div>
      {active('invoices').length === 0 ? <EmptyState icon={FileText} title="Nenhuma nota importada" text="Importe os PDFs das NFS-e emitidas: cada nota vira a parcela a receber do orçamento, com o valor líquido (depois das retenções)." /> : (
        <Table head={<>
          <th className={thCls}>Nota</th><th className={thCls}>Emissão</th><th className={thCls}>Tomador</th><th className={thCls}>Orçamento / obra</th>
          <th className={`${thCls} text-right`}>Serviço</th><th className={`${thCls} text-right`}>Líquido</th><th className={thCls}>Recebimento</th><th className={`${thCls} text-right`}>Ações</th>
        </>}>
          {invoices.map(i => {
            const e = i.entryId ? getCollection('entries').find(x => x.id === i.entryId && !x.deletedAt) : undefined;
            return (
              <tr key={i.id} className={`hover:bg-slate-50 ${i.cancelada ? 'opacity-50' : ''}`}>
                <td className={`${tdCls} font-bold whitespace-nowrap`}>{invoiceLabel(i)}</td>
                <td className={tdCls}>{dateBr(i.dataEmissao)}</td>
                <td className={tdCls}><div className="font-semibold">{i.clientId ? clientName(i.clientId) : i.tomadorNome}</div><div className="text-[10px] text-slate-500">{formatDoc(i.tomadorDoc)}</div></td>
                <td className={tdCls}>{i.saleId ? saleLabel(i.saleId) : <span className="text-slate-400">sem orçamento</span>}</td>
                <td className={`${tdCls} text-right`}>{money(i.valorServico)}</td>
                <td className={`${tdCls} text-right font-semibold`}>{money(i.valorLiquido)}{i.retencoes > 0 && <div className="text-[10px] text-slate-400 font-normal">retido {money(i.retencoes)}</div>}</td>
                <td className={tdCls}>{i.cancelada ? <Badge color="slate">Cancelada</Badge> : e?.pagoEm ? <Badge color="green">Recebido {dateBr(e.pagoEm)}</Badge> : e ? <Badge color={e.vencimento < todayIso() ? 'red' : 'amber'}>Aguardando</Badge> : <Badge color="slate">Sem parcela</Badge>}</td>
                <td className={`${tdCls} text-right whitespace-nowrap`}>
                  {!i.cancelada && !e?.pagoEm && <button type="button" className={btnIcon} title="Ligar a outro orçamento" onClick={() => setRelink(i)}><Link2 className="w-4 h-4" /></button>}
                  {!e?.pagoEm && <button type="button" className={btnIcon} title="Excluir nota" onClick={async () => { if (await confirmAsk(`Excluir a ${invoiceLabel(i)}?`, { danger: true, okLabel: 'Excluir', detail: 'A parcela a receber criada pela nota também é removida.' })) deleteInvoice(i); }}><Trash2 className="w-4 h-4" /></button>}
                </td>
              </tr>
            );
          })}
        </Table>
      )}
      {drafts && <ReviewInvoices drafts={drafts} setDrafts={setDrafts} onClose={() => setDrafts(null)} />}
      {relink && <RelinkDialog inv={relink} onClose={() => setRelink(null)} />}
    </div>
  );
};

const ReviewInvoices: React.FC<{ drafts: Draft[]; setDrafts: (d: Draft[]) => void; onClose: () => void }> = ({ drafts, setDrafts, onClose }) => {
  const set = (key: string, p: Partial<Draft>) => setDrafts(drafts.map(d => (d.key === key ? { ...d, ...p } : d)));
  const save = () => {
    const ok = drafts.filter(d => d.incluir);
    const bad = ok.find(d => !d.numero || !d.valorServico);
    if (bad) { notify(`Complete o número e o valor da nota${bad.arquivo ? ` (${bad.arquivo})` : ''}.`, 'error'); return; }
    try {
      ok.forEach(d => saveInvoice(d));
      notify(`${ok.length} nota(s) gravada(s) e ligada(s) às contas a receber.`);
      onClose();
    } catch (e) { notifyError(e); }
  };
  return (
    <Modal size="xl" title={`Conferir ${drafts.length} nota(s)`} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}><CheckCircle2 className="w-4 h-4" /> Gravar {drafts.filter(d => d.incluir).length} nota(s)</button></>}>
      <p className="text-xs text-slate-500 mb-3">Confira os dados lidos. A nota vira (ou atualiza) a parcela <b>a receber</b> do orçamento escolhido, com o <b>valor líquido</b>, que é o que cai no banco.</p>
      <div className="space-y-3">
        {drafts.map(d => {
          const sales = salesForClient(d.clientId);
          return (
            <div key={d.key} className={`border rounded-xl p-3 ${d.incluir ? 'border-slate-300' : 'border-slate-200 opacity-60'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={d.incluir} onChange={e => set(d.key, { incluir: e.target.checked })} /> {d.arquivo || 'Nota digitada'}</label>
                <div className="flex flex-wrap gap-1">
                  {d.duplicada && <Badge color="amber">Já importada ({d.duplicada})</Badge>}
                  {d.cancelada && <Badge color="slate">Cancelada</Badge>}
                  {d.avisos.length > 0 && <Badge color="red">Conferir: {d.avisos.join(', ')}</Badge>}
                  {d.arquivo && !d.avisos.length && !d.duplicada && <Badge color="green"><Sparkles className="w-3 h-3 inline -mt-0.5" /> Lida</Badge>}
                </div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
                <Field label="Nº NFS-e"><input className={inputCls} value={d.numero} onChange={e => set(d.key, { numero: e.target.value })} /></Field>
                <Field label="Nº DPS"><input className={inputCls} value={d.numeroDps} onChange={e => set(d.key, { numeroDps: e.target.value })} /></Field>
                <Field label="Emissão"><input type="date" className={inputCls} value={d.dataEmissao} onChange={e => set(d.key, { dataEmissao: e.target.value })} /></Field>
                <Field label="Valor do serviço"><MoneyInput value={d.valorServico} onChange={n => set(d.key, { valorServico: n, valorLiquido: d.valorLiquido === d.valorServico ? n : d.valorLiquido })} /></Field>
                <Field label="Valor líquido"><MoneyInput value={d.valorLiquido} onChange={n => set(d.key, { valorLiquido: n })} /></Field>
                <Field label="Situação"><select className={inputCls} value={d.cancelada ? '1' : '0'} onChange={e => set(d.key, { cancelada: e.target.value === '1' })}><option value="0">Emitida</option><option value="1">Cancelada</option></select></Field>
                <Field label="Tomador (CNPJ/CPF)" className="md:col-span-2"><input className={inputCls} value={formatDoc(d.tomadorDoc)} onChange={e => set(d.key, { tomadorDoc: e.target.value })} /></Field>
                <Field label="Nome do tomador" className="md:col-span-4"><input className={inputCls} value={d.tomadorNome} onChange={e => set(d.key, { tomadorNome: e.target.value })} /></Field>
                <Field label="Cliente no sistema" className="md:col-span-3" hint={!d.clientId ? (d.criarCliente ? 'Não encontrado: será cadastrado com os dados da nota.' : 'Sem cliente.') : undefined}>
                  <select className={inputCls} value={d.clientId || (d.criarCliente ? '__novo' : '')} onChange={e => set(d.key, e.target.value === '__novo' ? { clientId: undefined, criarCliente: true, saleId: undefined } : { clientId: e.target.value || undefined, criarCliente: false, saleId: suggestSaleForInvoice(d, e.target.value) })}>
                    <option value="__novo">+ Cadastrar a partir da nota</option>
                    <option value="">Sem cliente</option>
                    {host.clients().map(c => <option key={c.id} value={c.id}>{c.nomeFantasia || c.razaoSocial}</option>)}
                  </select>
                </Field>
                <Field label="Orçamento / obra" className="md:col-span-3" hint={d.clientId && !sales.length ? 'Este cliente não tem orçamento aprovado: a nota fica como recebível do cliente.' : undefined}>
                  <select className={inputCls} value={d.saleId || ''} onChange={e => set(d.key, { saleId: e.target.value || undefined })}>
                    <option value="">Sem orçamento</option>
                    {sales.map(x => <option key={x.sale.id} value={x.sale.id}>{saleLabel(x.sale.id)} — falta faturar {money(Math.max(0, x.total - x.faturado))}</option>)}
                  </select>
                </Field>
                {d.descricao && <p className="md:col-span-6 text-[11px] text-slate-500 line-clamp-2">{d.descricao}</p>}
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
};

const RelinkDialog: React.FC<{ inv: Invoice; onClose: () => void }> = ({ inv, onClose }) => {
  const [clientId, setClientId] = useState(inv.clientId || '');
  const [saleId, setSaleId] = useState(inv.saleId || '');
  return (
    <Modal title={`Ligar ${invoiceLabel(inv)} a um orçamento`} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={() => { relinkInvoice(inv, saleId || undefined, clientId || undefined); notify('Nota religada.'); onClose(); }}>Salvar</button></>}>
      <div className="grid gap-3">
        <Field label="Cliente"><ClientSelect value={clientId} onChange={id => { setClientId(id); setSaleId(''); }} /></Field>
        <Field label="Orçamento / obra"><SaleSelect value={saleId} onChange={setSaleId} clientId={clientId || undefined} placeholder="Sem orçamento" /></Field>
        <p className="text-[11px] text-slate-500">Valor líquido {money(inv.valorLiquido)} · categoria {categoryName(active('categories').find(c => c.nome === 'Venda de serviços')?.id)}</p>
      </div>
    </Modal>
  );
};
