/** Contas a receber e contas a pagar (mesma tela, filtrada pelo tipo). */
import React, { useState } from 'react';
import { CheckCircle2, Pencil, Plus, QrCode, ReceiptText, Repeat, RotateCcw, Trash2, Wallet } from 'lucide-react';
import { ChargeDialog } from './ChargeDialog';
import { NfseEmitDialog } from './NfseView';
import { draftFor, nfseOfEntry, type EmissionDraft } from '../nfse/service';
import { RecurringDialog } from './RecurringDialog';
import { ImportNotaButtons } from './ImportNotaDialog';
import {
  accountName, active, categoryName, clientName, getCollection, host, reopenEntry, removeRecord, saleLabel, saveEntries, settleEntries, settleEntry,
  supplierName, workerName
} from '../repository';
import { dateBr, entrySituation, ENTRY_SITUATION_LABEL, money, PAYMENT_LABEL, round2, settledAmount, todayIso, addDays } from '../rules';
import type { EntryType, FinanceEntry, PaymentMethod } from '../types';
import { AccountSelect, CategorySelect, ClientSelect, SaleSelect, SupplierSelect, WorkerSelect } from './pickers';
import {
  Badge, btnIcon, btnPrimary, btnSecondary, btnSuccess, confirmAsk, EmptyState, Field, inputCls, inputSm, matches, Modal, MoneyInput, notify,
  NumberInput, PageHeader, SearchBox, Table, tdCls, thCls, useGestaoData
} from './ui';

const SIT_COLOR = { aberto: 'blue', vencido: 'red', vence_hoje: 'amber', pago: 'green', cancelado: 'slate' } as const;

type Filter = 'abertos' | 'vencidos' | 'proximos7' | 'pagos' | 'todos';

export const FinanceView: React.FC<{ tipo: EntryType }> = ({ tipo }) => {
  useGestaoData();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('abertos');
  const [month, setMonth] = useState('');
  const [editing, setEditing] = useState<Partial<FinanceEntry> | null>(null);
  const [settling, setSettling] = useState<FinanceEntry | null>(null);
  const [recorrentes, setRecorrentes] = useState(false);
  const [nfse, setNfse] = useState<EmissionDraft | null>(null);
  const [charging, setCharging] = useState<FinanceEntry | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState(false);
  const rec = tipo === 'receber';
  const today = todayIso();
  const in7 = addDays(today, 7);

  const party = (e: FinanceEntry) => (e.clientId ? clientName(e.clientId) : e.supplierId ? supplierName(e.supplierId) : e.workerId ? workerName(e.workerId) : '');
  const all = active('entries').filter(e => e.tipo === tipo);
  const list = all.filter(e => {
    const sit = entrySituation(e, today);
    if (filter === 'abertos' && (sit === 'pago' || sit === 'cancelado')) return false;
    if (filter === 'vencidos' && sit !== 'vencido') return false;
    if (filter === 'proximos7' && !(sit !== 'pago' && sit !== 'cancelado' && e.vencimento >= today && e.vencimento <= in7)) return false;
    if (filter === 'pagos' && sit !== 'pago') return false;
    if (month && !(filter === 'pagos' ? (e.pagoEm || '') : e.vencimento).startsWith(month)) return false;
    return matches(q, e.descricao, party(e), e.documento, categoryName(e.categoriaId));
  }).sort((a, b) => (filter === 'pagos' ? (b.pagoEm || '').localeCompare(a.pagoEm || '') : a.vencimento.localeCompare(b.vencimento)));

  // seleção para baixa em lote: só as contas em aberto que estão na lista (filtro atual)
  const abertas = list.filter(e => !e.pagoEm && !e.cancelado);
  const selecionadas = abertas.filter(e => sel.has(e.id));
  const sumSel = round2(selecionadas.reduce((s, e) => s + e.valor, 0));
  const todasMarcadas = abertas.length > 0 && selecionadas.length === abertas.length;
  const toggle = (id: string) => setSel(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleTodas = () => setSel(todasMarcadas ? new Set() : new Set(abertas.map(e => e.id)));

  const sumOpen = round2(list.filter(e => !e.pagoEm && !e.cancelado).reduce((s, e) => s + e.valor, 0));
  const sumPaid = round2(list.filter(e => e.pagoEm).reduce((s, e) => s + settledAmount(e), 0));
  const overdue = round2(all.filter(e => entrySituation(e, today) === 'vencido').reduce((s, e) => s + e.valor, 0));

  const blank = (): Partial<FinanceEntry> => ({ tipo, descricao: '', valor: 0, vencimento: today, contaId: active('accounts')[0]?.id });

  return (
    <div>
      <PageHeader title={rec ? 'Contas a receber' : 'Contas a pagar'}
        subtitle={rec ? 'Parcelas de orçamentos aprovados e outras receitas. Dê baixa quando o dinheiro entrar.' : 'Despesas, fornecedores e diárias fechadas. Dê baixa quando pagar.'}
        actions={<>
          {!rec && <ImportNotaButtons mode="pagar" />}
          <button type="button" className={btnSecondary} onClick={() => setRecorrentes(true)}><Repeat className="w-4 h-4" /> Recorrentes ({active('recurring').filter(r => r.tipo === tipo && r.ativo).length})</button>
          <button type="button" className={btnPrimary} onClick={() => setEditing(blank())}><Plus className="w-4 h-4" /> {rec ? 'Nova receita' : 'Nova despesa'}</button>
        </>} />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4 text-xs">
        <div className="bg-white rounded-2xl border border-slate-200 p-3"><span className="text-slate-500">Em aberto (filtro)</span><div className={`text-lg font-extrabold ${rec ? 'text-blue-700' : 'text-slate-900'}`}>{money(sumOpen)}</div></div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3"><span className="text-slate-500">Vencido (geral)</span><div className="text-lg font-extrabold text-red-700">{money(overdue)}</div></div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3"><span className="text-slate-500">{rec ? 'Recebido' : 'Pago'} (filtro)</span><div className="text-lg font-extrabold text-emerald-700">{money(sumPaid)}</div></div>
      </div>

      <div className="flex flex-wrap gap-2 mb-3">
        <div className="inline-flex rounded-xl border border-slate-300 bg-white overflow-hidden text-xs">
          {([['abertos', 'Em aberto'], ['vencidos', 'Vencidos'], ['proximos7', 'Próx. 7 dias'], ['pagos', rec ? 'Recebidos' : 'Pagos'], ['todos', 'Todos']] as Array<[Filter, string]>).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setFilter(k)} className={`px-3 py-2 font-semibold ${filter === k ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{l}</button>
          ))}
        </div>
        <input type="month" className={`${inputSm} w-40`} value={month} onChange={e => setMonth(e.target.value)} title={filter === 'pagos' ? 'Mês da baixa' : 'Mês do vencimento'} />
        <SearchBox value={q} onChange={setQ} placeholder="Buscar descrição, cliente, fornecedor..." />
      </div>

      {selecionadas.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-3 p-2.5 rounded-xl border border-emerald-200 bg-emerald-50 text-xs">
          <span className="font-semibold text-emerald-900">{selecionadas.length} selecionada(s) · {money(sumSel)}</span>
          <button type="button" className={btnSuccess} onClick={() => setBulk(true)}><CheckCircle2 className="w-4 h-4" /> {rec ? 'Receber selecionadas' : 'Baixar selecionadas'}</button>
          <button type="button" className={btnSecondary} onClick={() => setSel(new Set())}>Limpar seleção</button>
        </div>
      )}

      {all.length === 0 ? (
        <EmptyState icon={Wallet} title={rec ? 'Nada a receber' : 'Nada a pagar'} text={rec ? 'As parcelas aparecem aqui ao gerar no orçamento aprovado, ou lance uma receita avulsa.' : 'Lance despesas aqui. Fechamentos de diárias entram automaticamente.'} />
      ) : (
        <Table head={<>
          <th className={`${thCls} w-8`}><input type="checkbox" aria-label="Selecionar todas em aberto" title="Selecionar todas em aberto (filtro atual)" checked={todasMarcadas} disabled={abertas.length === 0} onChange={toggleTodas} /></th>
          <th className={thCls}>Vencimento</th><th className={thCls}>Descrição</th><th className={thCls}>{rec ? 'Cliente' : 'Favorecido'}</th><th className={thCls}>Categoria</th>
          <th className={`${thCls} text-right`}>Valor</th><th className={thCls}>Situação</th><th className={`${thCls} text-right`}>Ações</th>
        </>}>
          {list.map(e => {
            const sit = entrySituation(e, today);
            return (
              <tr key={e.id} className={sel.has(e.id) && !e.pagoEm ? 'bg-emerald-50/60' : 'hover:bg-slate-50'}>
                <td className={tdCls}>{!e.pagoEm && !e.cancelado && <input type="checkbox" aria-label={`Selecionar ${e.descricao}`} checked={sel.has(e.id)} onChange={() => toggle(e.id)} />}</td>
                <td className={`${tdCls} whitespace-nowrap`}>{dateBr(e.vencimento)}{e.pagoEm && <div className="text-[10px] text-emerald-700">baixa {dateBr(e.pagoEm)}</div>}</td>
                <td className={tdCls}><div className="font-semibold text-slate-900">{e.descricao}{e.parcela && <span className="text-slate-400 font-normal"> ({e.parcela})</span>}{e.recurringId && <Repeat className="w-3 h-3 inline ml-1 text-slate-400" aria-label="recorrente" />}</div>
                  {e.saleId && <div className="text-[10px] text-slate-500">{saleLabel(e.saleId)}</div>}</td>
                <td className={tdCls}>{party(e) || '—'}</td>
                <td className={tdCls}>{categoryName(e.categoriaId)}</td>
                <td className={`${tdCls} text-right font-bold whitespace-nowrap`}>{money(e.valor)}{e.pagoEm && settledAmount(e) !== e.valor && <div className="text-[10px] text-slate-500 font-normal">baixado {money(settledAmount(e))}</div>}</td>
                <td className={tdCls}><Badge color={SIT_COLOR[sit]}>{ENTRY_SITUATION_LABEL[sit]}</Badge></td>
                <td className={`${tdCls} text-right whitespace-nowrap`}>
                  {!e.pagoEm && !e.cancelado && <button type="button" className={`${btnIcon} text-emerald-600`} title={rec ? 'Receber' : 'Pagar'} onClick={() => setSettling(e)}><CheckCircle2 className="w-4 h-4" /></button>}
                  {rec && !e.pagoEm && !e.cancelado && <button type="button" className={btnIcon} title="Cobrar (PIX e WhatsApp)" onClick={() => setCharging(e)}><QrCode className="w-4 h-4" /></button>}
                  {rec && !e.cancelado && (() => {
                    const notas = nfseOfEntry(e.id);
                    const ok = notas.find(n => n.status === 'autorizada');
                    return ok
                      ? <span className="inline-block align-middle mr-1" title={`NFS-e ${ok.numero} (${ok.ambiente === 1 ? 'produção' : 'homologação'})`}><Badge color={ok.ambiente === 1 ? 'green' : 'amber'}>NFS-e {ok.numero}</Badge></span>
                      : <button type="button" className={btnIcon} title="Emitir NFS-e" onClick={() => setNfse(draftFor({ client: e.clientId ? host.findClient(e.clientId) : undefined, saleId: e.saleId, entryId: e.id, valor: e.valor, descricao: e.descricao }))}><ReceiptText className="w-4 h-4" /></button>;
                  })()}
                  {e.pagoEm && <button type="button" className={btnIcon} title="Estornar baixa" onClick={async () => { if (await confirmAsk('Estornar a baixa deste lançamento?')) { reopenEntry(e); notify('Baixa estornada.'); } }}><RotateCcw className="w-4 h-4" /></button>}
                  {!e.payrollId && <button type="button" className={btnIcon} title="Editar" onClick={() => setEditing(e)}><Pencil className="w-4 h-4" /></button>}
                  {!e.payrollId && <button type="button" className={btnIcon} title="Excluir" onClick={async () => { if (await confirmAsk('Excluir este lançamento?', { danger: true, okLabel: 'Excluir' })) { removeRecord('entries', e.id); notify('Lançamento excluído.'); } }}><Trash2 className="w-4 h-4" /></button>}
                </td>
              </tr>
            );
          })}
          {list.length === 0 && <tr><td colSpan={8} className={`${tdCls} text-center text-slate-400 py-6`}>Nenhum lançamento neste filtro.</td></tr>}
        </Table>
      )}

      {editing && <EntryEditor initial={editing} onClose={() => setEditing(null)} />}
      {recorrentes && <RecurringDialog tipo={tipo} onClose={() => setRecorrentes(false)} />}
      {settling && <SettleDialog entry={settling} onClose={() => setSettling(null)} />}
      {bulk && <BulkSettleDialog entries={selecionadas} onClose={() => setBulk(false)} onDone={() => { setBulk(false); setSel(new Set()); }} />}
      {nfse && <NfseEmitDialog initial={nfse} onClose={() => setNfse(null)} />}
      {charging && <ChargeDialog entry={charging} onClose={() => setCharging(null)} />}
    </div>
  );
};

const EntryEditor: React.FC<{ initial: Partial<FinanceEntry>; onClose: () => void }> = ({ initial, onClose }) => {
  const [e, setE] = useState<Partial<FinanceEntry>>(initial);
  const [parcelas, setParcelas] = useState(1);
  const [intervalo, setIntervalo] = useState<'mensal' | number>('mensal');
  const [party, setParty] = useState<'supplier' | 'worker' | 'none'>(initial.workerId ? 'worker' : initial.supplierId ? 'supplier' : 'none');
  const set = (p: Partial<FinanceEntry>) => setE(prev => ({ ...prev, ...p }));
  const rec = e.tipo === 'receber';
  const save = () => {
    if (!e.descricao?.trim()) { notify('Informe a descrição.', 'error'); return; }
    if (!e.valor || e.valor <= 0) { notify('Informe o valor.', 'error'); return; }
    const out = saveEntries(e, { parcelas, intervalo });
    notify(out.length > 1 ? `${out.length} lançamentos criados.` : 'Lançamento salvo.');
    onClose();
  };
  return (
    <Modal title={e.id ? 'Editar lançamento' : rec ? 'Nova conta a receber' : 'Nova conta a pagar'} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimary} onClick={save}>Salvar</button></>}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Descrição" className="sm:col-span-2"><input className={inputCls} autoFocus value={e.descricao} onChange={x => set({ descricao: x.target.value })} /></Field>
        <Field label={parcelas > 1 ? 'Valor total' : 'Valor'}><MoneyInput value={e.valor || 0} onChange={n => set({ valor: n })} /></Field>
        <Field label={parcelas > 1 ? '1º vencimento' : 'Vencimento'}><input type="date" className={inputCls} value={e.vencimento} onChange={x => set({ vencimento: x.target.value })} /></Field>
        <Field label="Categoria"><CategorySelect tipo={e.tipo!} value={e.categoriaId} onChange={id => set({ categoriaId: id || undefined })} /></Field>
        <Field label="Conta"><AccountSelect value={e.contaId} onChange={id => set({ contaId: id || undefined })} /></Field>
        {rec ? (
          <Field label="Cliente" className="sm:col-span-2"><ClientSelect value={e.clientId || ''} onChange={id => set({ clientId: id || undefined })} /></Field>
        ) : (
          <>
            <Field label="Favorecido">
              <select className={inputCls} value={party} onChange={x => { const v = x.target.value as typeof party; setParty(v); set({ supplierId: undefined, workerId: undefined }); }}>
                <option value="none">—</option><option value="supplier">Fornecedor</option><option value="worker">Profissional (mão de obra)</option>
              </select>
            </Field>
            <Field label={party === 'worker' ? 'Profissional' : 'Fornecedor'}>
              {party === 'worker' ? <WorkerSelect value={e.workerId || ''} onChange={id => set({ workerId: id || undefined })} includeInactive />
                : party === 'supplier' ? <SupplierSelect value={e.supplierId} onChange={id => set({ supplierId: id || undefined })} />
                : <input className={inputCls} disabled value="" />}
            </Field>
          </>
        )}
        <Field label={rec ? 'Orçamento / obra vinculada' : 'Custo da obra (orçamento aprovado)'} className="sm:col-span-2" hint={rec ? undefined : 'Vincule para somar no resultado real do orçamento.'}>
          <SaleSelect value={e.saleId} onChange={id => set({ saleId: id || undefined })} />
        </Field>
        <Field label="Documento (NF, boleto...)"><input className={inputCls} value={e.documento || ''} onChange={x => set({ documento: x.target.value })} /></Field>
        {!e.id && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Parcelas"><NumberInput value={parcelas} min={1} onChange={n => setParcelas(Math.max(1, Math.floor(n)))} /></Field>
            <Field label="Intervalo">
              <select className={inputCls} value={String(intervalo)} disabled={parcelas <= 1} onChange={x => setIntervalo(x.target.value === 'mensal' ? 'mensal' : Number(x.target.value))}>
                <option value="mensal">Mensal</option><option value="7">7 dias</option><option value="15">15 dias</option>
              </select>
            </Field>
          </div>
        )}
        <Field label="Observações" className="sm:col-span-2"><textarea rows={2} className={inputCls} value={e.observacoes || ''} onChange={x => set({ observacoes: x.target.value })} /></Field>
      </div>
    </Modal>
  );
};

/** Baixa de várias contas de uma vez (mesma data, forma e conta; cada uma pelo seu valor). */
const BulkSettleDialog: React.FC<{ entries: FinanceEntry[]; onClose: () => void; onDone: () => void }> = ({ entries, onClose, onDone }) => {
  const rec = entries[0]?.tipo === 'receber';
  const [pagoEm, setPagoEm] = useState(todayIso());
  const [forma, setForma] = useState<PaymentMethod>('pix');
  const [conta, setConta] = useState('');
  const total = round2(entries.reduce((s, e) => s + e.valor, 0));
  const go = () => {
    const feitas = settleEntries(entries, { pagoEm, formaPagamento: forma, contaId: conta || undefined });
    notify(`${feitas.length} ${rec ? 'recebimento(s)' : 'pagamento(s)'} registrado(s) — ${money(round2(feitas.reduce((s, e) => s + e.valor, 0)))}.`);
    onDone();
  };
  return (
    <Modal title={rec ? `Receber ${entries.length} conta(s)` : `Baixar ${entries.length} conta(s)`} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnSuccess} onClick={go} disabled={!entries.length}><CheckCircle2 className="w-4 h-4" /> Confirmar {money(total)}</button></>}>
      <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 mb-3 text-xs">
        {entries.map(e => (
          <div key={e.id} className="flex items-center gap-2 px-3 py-1.5">
            <span className="text-slate-500 whitespace-nowrap">{dateBr(e.vencimento)}</span>
            <span className="flex-1 truncate font-semibold text-slate-800">{e.descricao}{e.parcela ? ` (${e.parcela})` : ''}</span>
            <span className="font-bold whitespace-nowrap">{money(e.valor)}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={rec ? 'Data do recebimento' : 'Data do pagamento'}><input type="date" className={inputCls} value={pagoEm} onChange={e => setPagoEm(e.target.value)} /></Field>
        <Field label="Forma">
          <select className={inputCls} value={forma} onChange={e => setForma(e.target.value as PaymentMethod)}>
            {(Object.keys(PAYMENT_LABEL) as PaymentMethod[]).map(k => <option key={k} value={k}>{PAYMENT_LABEL[k]}</option>)}
          </select>
        </Field>
        <Field label="Conta" className="col-span-2" hint={conta ? undefined : 'Vazio: cada lançamento sai da sua própria conta.'}><AccountSelect value={conta} onChange={setConta} /></Field>
      </div>
      <p className="text-[11px] text-slate-500 mt-3">Cada conta é baixada pelo seu valor, sem juros nem desconto. Para lançar juros ou desconto, dê a baixa individual.</p>
    </Modal>
  );
};

export const SettleDialog: React.FC<{ entry: FinanceEntry; onClose: () => void }> = ({ entry, onClose }) => {
  const [pagoEm, setPagoEm] = useState(todayIso());
  const [juros, setJuros] = useState(0);
  const [desc, setDesc] = useState(0);
  const [forma, setForma] = useState<PaymentMethod>('pix');
  const [conta, setConta] = useState(entry.contaId || active('accounts')[0]?.id || '');
  const total = round2(entry.valor + juros - desc);
  const rec = entry.tipo === 'receber';
  const go = () => {
    settleEntry(entry, { pagoEm, valorPago: total, jurosMulta: juros, desconto: desc, formaPagamento: forma, contaId: conta || undefined });
    notify(rec ? 'Recebimento registrado.' : 'Pagamento registrado.');
    onClose();
  };
  return (
    <Modal title={rec ? 'Registrar recebimento' : 'Registrar pagamento'} onClose={onClose}
      footer={<><button type="button" className={btnSecondary} onClick={onClose}>Cancelar</button><button type="button" className={btnSuccess} onClick={go}><CheckCircle2 className="w-4 h-4" /> Confirmar {money(total)}</button></>}>
      <p className="text-xs text-slate-600 mb-3"><b>{entry.descricao}</b>{entry.parcela ? ` (${entry.parcela})` : ''} — vencimento {dateBr(entry.vencimento)} — {money(entry.valor)}</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={rec ? 'Data do recebimento' : 'Data do pagamento'}><input type="date" className={inputCls} value={pagoEm} onChange={e => setPagoEm(e.target.value)} /></Field>
        <Field label="Forma">
          <select className={inputCls} value={forma} onChange={e => setForma(e.target.value as PaymentMethod)}>
            {(Object.keys(PAYMENT_LABEL) as PaymentMethod[]).map(k => <option key={k} value={k}>{PAYMENT_LABEL[k]}</option>)}
          </select>
        </Field>
        <Field label="Juros / multa"><MoneyInput value={juros} onChange={setJuros} /></Field>
        <Field label="Desconto"><MoneyInput value={desc} onChange={setDesc} /></Field>
        <Field label="Conta" className="col-span-2"><AccountSelect value={conta} onChange={setConta} /></Field>
      </div>
      {getCollection('accounts').length === 0 && <p className="text-xs text-amber-700 mt-2">Cadastre uma conta em Parâmetros da Gestão → Contas para controlar saldos.</p>}
      <p className="text-xs text-slate-500 mt-3">Conta atual: {accountName(conta)}</p>
    </Modal>
  );
};
