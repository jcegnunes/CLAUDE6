/** Configurações do módulo: dados da empresa (PDF), parâmetros padrão e backup. */
import React, { useRef, useState } from 'react';
import { Download, Save, Trash2, Upload } from 'lucide-react';
import { clearAll, ensureDefaults, exportAll, getSettings, importAll, saveSettings } from '../repository';
import { exportAttachments, importAttachments } from '../attachments';
import { pct, totalPct } from '../rules';
import type { GestaoSettings, SheetPercents, SheetRefValues } from '../types';
import { NfseSettingsCard } from './NfseSettingsCard';
import { ProposalSettingsCard } from './ProposalSettingsCard';
import { ErpSettingsCard } from './ErpSettingsCard';
import { RhSettingsCard } from './RhSettingsCard';
import { downloadBlob } from '../fileOut';
import { REGISTER_TABS, RegistersView, type RegisterTab } from './RegistersView';
import { EmailSenderPanel } from './EmailSenderPanel';
import { go } from '../nav';

const SHEET_REF_LABELS: Array<[keyof SheetRefValues, string]> = [
  ['diariaAjudante', 'Diária ajudante'], ['diariaEngenharia', 'Diária engenharia'], ['refeicao', 'Refeição'], ['passagem', 'Passagem ida e volta'],
  ['gasolina', 'Gasolina (litro)'], ['visita', 'Visita técnica'], ['custosFixos', 'Custos fixos'], ['manutencaoKm', 'Manutenção por km'], ['kmPorLitro', 'Km por litro']
];
const SHEET_PCT_LABELS: Array<[keyof SheetPercents, string]> = [
  ['impostoMateriais', 'Imposto materiais %'], ['outrasDespesas', 'Outras despesas %'], ['impostoNota', 'Imposto da nota %'], ['margem', 'Margem JVM %'], ['desconto', 'Percentual de desconto %'], ['lucroMinimo', 'Lucro mínimo (% do preço)']
];
import { btnDanger, btnPrimary, btnSecondary, cardCls, confirmAsk, Field, inputCls, MoneyInput, notify, notifyError, NumberInput, PageHeader } from './ui';

type ParamTab = 'parametros' | 'email' | RegisterTab;
let abaPendente: ParamTab | null = null;
/** Abre Parâmetros da Gestão já numa aba (ex.: 'contas', 'categorias'). */
export const openParametros = (tab: ParamTab) => { abaPendente = tab; go('gestao_config'); };

/** Parâmetros da Gestão: configurações gerais + os cadastros (catálogo, categorias, diaristas, fornecedores, contas). */
export const SettingsView: React.FC = () => {
  const [tab, setTab] = useState<ParamTab>(() => { const t = abaPendente || 'parametros'; abaPendente = null; return t; });
  return (
    <div>
      <div className="flex flex-wrap gap-1 mb-4 border-b border-slate-200">
        {([['parametros', 'Configurações gerais'], ['email', 'E-mail de envio'], ...REGISTER_TABS] as Array<[ParamTab, string]>).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`px-3 py-2 text-xs font-semibold border-b-2 -mb-px ${tab === k ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{l}</button>
        ))}
      </div>
      {tab === 'parametros' ? <ParametrosPanel /> : tab === 'email' ? <EmailSenderPanel /> : <RegistersView key={tab} embedded={tab} />}
    </div>
  );
};

const ParametrosPanel: React.FC = () => {
  const [s, setS] = useState<GestaoSettings>(getSettings());
  const fileRef = useRef<HTMLInputElement>(null);
  const setEmp = (p: Partial<GestaoSettings['empresa']>) => setS(prev => ({ ...prev, empresa: { ...prev.empresa, ...p } }));
  const setPar = (p: Partial<GestaoSettings['defaultParams']>) => setS(prev => ({ ...prev, defaultParams: { ...prev.defaultParams, ...p } }));

  const save = () => { saveSettings(s); notify('Configurações salvas.'); };

  /** Anexos (pedidos de compra) referenciados pelos orçamentos. */
  const allAttachments = (data: ReturnType<typeof exportAll>['data']) => data.quotes.flatMap(q => q.pedido?.anexos || []);

  const doExport = async () => {
    const payload = exportAll() as ReturnType<typeof exportAll> & { anexos?: Record<string, string>; anexosTipos?: Record<string, string> };
    const atts = allAttachments(payload.data);
    if (atts.length) {
      try {
        payload.anexos = await exportAttachments(atts.map(a => a.id));
        payload.anexosTipos = Object.fromEntries(atts.map(a => [a.id, a.tipo]));
      } catch (e) { notifyError(e, 'Os anexos não entraram no backup'); }
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    await downloadBlob(blob, `backup-gestao-${new Date().toISOString().slice(0, 10)}.json`);
  };

  const doImport = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      if (!(await confirmAsk('Restaurar este backup?', { detail: 'Os registros do arquivo entram nesta empresa (substituem os de mesmo código) e os clientes vão para o cadastro de clientes da plataforma. Depois tudo é enviado ao servidor.', okLabel: 'Restaurar', danger: true }))) return;
      const r = importAll(data);
      const n = data.anexos ? await importAttachments(data.anexos, data.anexosTipos || {}) : 0;
      setS(getSettings());
      notify(`Backup restaurado${r.clientes ? ` · ${r.clientes} cliente(s)` : ''}${n ? ` · ${n} anexo(s)` : ''}.`);
    } catch (e) { notifyError(e, 'Backup inválido'); }
  };

  return (
    <div className="max-w-4xl">
      <PageHeader title="Configurações" subtitle="Dados que saem nos PDFs, valores padrão da precificação e dos orçamentos, NFS-e e backup."
        actions={<button type="button" className={btnPrimary} onClick={save}><Save className="w-4 h-4" /> Salvar</button>} />

      <div className={`${cardCls} p-4 mb-4`}>
        <h3 className="font-bold text-sm mb-3">Empresa (cabeçalho dos PDFs)</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Nome fantasia"><input className={inputCls} value={s.empresa.nome} onChange={e => setEmp({ nome: e.target.value })} /></Field>
          <Field label="Razão social"><input className={inputCls} value={s.empresa.razaoSocial} onChange={e => setEmp({ razaoSocial: e.target.value })} /></Field>
          <Field label="CNPJ/CPF"><input className={inputCls} value={s.empresa.documento} onChange={e => setEmp({ documento: e.target.value })} /></Field>
          <Field label="Telefone"><input className={inputCls} value={s.empresa.telefone} onChange={e => setEmp({ telefone: e.target.value })} /></Field>
          <Field label="Endereço"><input className={inputCls} value={s.empresa.endereco} onChange={e => setEmp({ endereco: e.target.value })} /></Field>
          <Field label="Cidade/UF"><input className={inputCls} value={s.empresa.cidade} onChange={e => setEmp({ cidade: e.target.value })} /></Field>
          <Field label="E-mail" className="sm:col-span-2"><input className={inputCls} value={s.empresa.email} onChange={e => setEmp({ email: e.target.value })} /></Field>
        </div>
        <p className="text-[11px] text-slate-400 mt-2">Na integração com a plataforma, estes dados virão de “Dados da empresa”.</p>
      </div>

      <ProposalSettingsCard value={s.proposta || {}} onChange={p => setS(prev => ({ ...prev, proposta: { ...(prev.proposta || {}), ...p } }))} />

      <div className={`${cardCls} p-4 mb-4`}>
        <h3 className="font-bold text-sm mb-1">Precificação — percentuais padrão</h3>
        <p className="text-xs text-slate-500 mb-3">Usados ao criar um serviço novo (cada serviço pode ter os seus). Soma atual: <b>{pct(totalPct(s.defaultParams))}</b>.</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Impostos %"><NumberInput step={0.5} value={s.defaultParams.impostosPct} onChange={n => setPar({ impostosPct: n })} /></Field>
          <Field label="Desp. indiretas %"><NumberInput step={0.5} value={s.defaultParams.despesasIndiretasPct} onChange={n => setPar({ despesasIndiretasPct: n })} /></Field>
          <Field label="Comissão %"><NumberInput step={0.5} value={s.defaultParams.comissaoPct} onChange={n => setPar({ comissaoPct: n })} /></Field>
          <Field label="Lucro %"><NumberInput step={0.5} value={s.defaultParams.lucroPct} onChange={n => setPar({ lucroPct: n })} /></Field>
        </div>
      </div>

      <div className={`${cardCls} p-4 mb-4`}>
        <h3 className="font-bold text-sm mb-1">Precificação (planilha) — valores padrão das novas fichas</h3>
        <p className="text-xs text-slate-500 mb-3">Cada ficha guarda os próprios valores; alterar aqui não muda fichas já feitas.</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {SHEET_REF_LABELS.map(([k, l]) => (
            <Field key={k} label={l}>{k === 'kmPorLitro'
              ? <NumberInput step={0.5} value={s.sheetRef[k]} onChange={n => setS({ ...s, sheetRef: { ...s.sheetRef, [k]: n } })} />
              : <MoneyInput value={s.sheetRef[k]} onChange={n => setS({ ...s, sheetRef: { ...s.sheetRef, [k]: n } })} />}</Field>
          ))}
          {SHEET_PCT_LABELS.map(([k, l]) => (
            <Field key={k} label={l}><NumberInput step={0.5} value={s.sheetPct[k]} onChange={n => setS({ ...s, sheetPct: { ...s.sheetPct, [k]: n } })} /></Field>
          ))}
        </div>
      </div>

      <div className={`${cardCls} p-4 mb-4`}>
        <h3 className="font-bold text-sm mb-3">Orçamentos — textos padrão</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Validade (dias)"><NumberInput value={s.quoteValidadeDias} min={0} onChange={n => setS({ ...s, quoteValidadeDias: n })} /></Field>
          <Field label="Condições de pagamento" className="sm:col-span-2"><input className={inputCls} value={s.quoteCondicoes} onChange={e => setS({ ...s, quoteCondicoes: e.target.value })} /></Field>
          <Field label="Observações" className="sm:col-span-3"><textarea rows={2} className={inputCls} value={s.quoteObservacoes} onChange={e => setS({ ...s, quoteObservacoes: e.target.value })} /></Field>
        </div>
      </div>

      <NfseSettingsCard s={s} setS={setS} />
      <ErpSettingsCard s={s} setS={setS} />
      <RhSettingsCard s={s} setS={setS} />

      <div className={`${cardCls} p-4`}>
        <h3 className="font-bold text-sm mb-1">Dados e backup</h3>
        <p className="text-xs text-slate-500 mb-3">Os dados ficam neste aparelho e são sincronizados com o servidor da plataforma. Os anexos (pedidos de compra) ficam só neste navegador: inclua-os no backup.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnSecondary} onClick={doExport}><Download className="w-4 h-4" /> Exportar backup (.json)</button>
          <button type="button" className={btnSecondary} onClick={() => fileRef.current?.click()}><Upload className="w-4 h-4" /> Restaurar backup</button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = ''; }} />
          <button type="button" className={btnDanger} onClick={async () => {
            if (await confirmAsk('Apagar TODOS os dados do módulo Gestão?', { detail: 'Apaga os dados desta empresa também no servidor e nos outros aparelhos. Não tem como desfazer: exporte um backup antes. Os clientes (cadastro da plataforma) não são apagados.', okLabel: 'Apagar tudo', danger: true })) {
              clearAll(); ensureDefaults(); setS(getSettings()); notify('Dados apagados.');
            }
          }}><Trash2 className="w-4 h-4" /> Apagar todos os dados</button>
        </div>
      </div>
    </div>
  );
};
