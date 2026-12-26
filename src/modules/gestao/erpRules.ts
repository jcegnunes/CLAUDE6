/**
 * Regras puras (sem gravação) das partes de ERP do módulo Gestão: estoque e
 * custo médio, compras, custo da obra por natureza, contratos, comissões,
 * cobrança PIX e estimativa do Simples Nacional.
 */
import { addMonths, round2 } from './rules';
import type {
  ContractStatus, ExpenseKind, PurchaseItem, PurchaseStatus, ReadjustIndex, SimplesAnexo, StockMove, StockMoveKind, VisitFrequency
} from './types';

// ------------------------------------------------------------------ estoque

export interface StockPosition { saldo: number; custoMedio: number; valor: number }

const moveOrder = (a: StockMove, b: StockMove) => a.data.localeCompare(b.data) || (a.createdAt || '').localeCompare(b.createdAt || '') || a.id.localeCompare(b.id);

/**
 * Saldo e custo médio ponderado de um material a partir dos movimentos.
 * Entrada recalcula o custo médio; saída e ajuste negativo só baixam o saldo;
 * ajuste positivo entra pelo custo médio atual (ou pelo informado, se ainda não houver).
 */
export function stockPosition(moves: StockMove[], custoReferencia = 0, ate?: string): StockPosition {
  let saldo = 0;
  let cm = custoReferencia;
  [...moves].filter(m => !m.deletedAt && (!ate || m.data <= ate)).sort(moveOrder).forEach(m => {
    const q = Number(m.quantidade) || 0;
    if (m.tipo === 'entrada') {
      const novo = saldo + q;
      cm = novo > 0 && saldo > 0 ? (saldo * cm + q * m.custoUnitario) / novo : m.custoUnitario || cm;
      saldo = novo;
    } else if (m.tipo === 'saida') {
      saldo -= q;
    } else {
      if (q > 0 && saldo <= 0 && m.custoUnitario) cm = m.custoUnitario;
      saldo += q;
    }
  });
  saldo = Math.round(saldo * 1000) / 1000;
  return { saldo, custoMedio: round2(cm), valor: round2(Math.max(0, saldo) * cm) };
}

/** Valor de um movimento (saída: quantidade × custo médio gravado na saída). */
export const moveValue = (m: Pick<StockMove, 'quantidade' | 'custoUnitario'>): number => round2((Number(m.quantidade) || 0) * (Number(m.custoUnitario) || 0));

export const STOCK_MOVE_LABEL: Record<StockMoveKind, string> = { entrada: 'Entrada', saida: 'Saída', ajuste: 'Ajuste de inventário' };

// ------------------------------------------------------------------ compras

export const PURCHASE_STATUS_LABEL: Record<PurchaseStatus, string> = { rascunho: 'Rascunho', enviado: 'Pedido enviado', recebido: 'Recebido', cancelado: 'Cancelado' };
export const PURCHASE_STATUS_COLOR: Record<PurchaseStatus, string> = { rascunho: 'slate', enviado: 'blue', recebido: 'green', cancelado: 'red' };

export function purchaseTotals(p: { itens: PurchaseItem[]; frete?: number; desconto?: number }): { itens: number; total: number } {
  const itens = round2(p.itens.reduce((s, i) => s + (Number(i.quantidade) || 0) * (Number(i.custoUnitario) || 0), 0));
  return { itens, total: round2(itens + (Number(p.frete) || 0) - (Number(p.desconto) || 0)) };
}

/**
 * Custo unitário de entrada de cada item: rateia frete e desconto pelo valor
 * dos itens (o frete encarece o material no estoque).
 */
export function landedUnitCost(p: { itens: PurchaseItem[]; frete?: number; desconto?: number }, item: PurchaseItem): number {
  const { itens } = purchaseTotals(p);
  const extra = (Number(p.frete) || 0) - (Number(p.desconto) || 0);
  if (!itens || !extra) return round2(item.custoUnitario);
  const share = (item.quantidade * item.custoUnitario) / itens;
  return round2(item.custoUnitario + (extra * share) / (item.quantidade || 1));
}

// ------------------------------------------------------- custo da obra por natureza

export const COST_KINDS: ExpenseKind[] = ['mao_obra', 'material', 'equipamento', 'deslocamento', 'terceiro', 'outro'];

/** Natureza do custo pelo nome da categoria da conta a pagar. */
export function kindFromCategory(nome?: string): ExpenseKind {
  const n = (nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/terceir/.test(n)) return 'terceiro';
  if (/mao de obra|diaria|salario|folha/.test(n)) return 'mao_obra';
  if (/materia|insumo|estoque/.test(n)) return 'material';
  if (/combust|desloc|viagem|passag|pedagio|km|veicul/.test(n)) return 'deslocamento';
  if (/equipament|aluguel|locac|ferrament/.test(n)) return 'equipamento';
  return 'outro';
}

export type KindTotals = Record<ExpenseKind, number>;
export const emptyKinds = (): KindTotals => ({ mao_obra: 0, material: 0, equipamento: 0, deslocamento: 0, terceiro: 0, outro: 0 });

// ------------------------------------------------------------------ contratos

export const CONTRACT_STATUS_LABEL: Record<ContractStatus, string> = { ativo: 'Ativo', suspenso: 'Suspenso', encerrado: 'Encerrado' };
export const CONTRACT_STATUS_COLOR: Record<ContractStatus, string> = { ativo: 'green', suspenso: 'amber', encerrado: 'slate' };
export const INDEX_LABEL: Record<ReadjustIndex, string> = { IPCA: 'IPCA', 'IGP-M': 'IGP-M', INPC: 'INPC', fixo: '% fixo', nenhum: 'Sem reajuste' };
export const VISIT_LABEL: Record<VisitFrequency, string> = {
  nenhuma: 'Sem visitas programadas', mensal: 'Mensal', bimestral: 'Bimestral', trimestral: 'Trimestral', semestral: 'Semestral', anual: 'Anual'
};
const VISIT_STEP: Record<VisitFrequency, number> = { nenhuma: 0, mensal: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 };

/** Datas das visitas programadas do início até `ate` (aaaa-mm-dd). */
export function visitDates(c: { inicio: string; fim?: string; visitas: VisitFrequency; diaVisita?: number }, ate: string): string[] {
  const step = VISIT_STEP[c.visitas];
  if (!step || !c.inicio) return [];
  const out: string[] = [];
  const dia = Math.min(28, Math.max(1, Math.floor(c.diaVisita || Number(c.inicio.slice(8, 10)) || 1)));
  const last = c.fim && c.fim < ate ? c.fim : ate;
  for (let i = 0; i < 600; i += step) {
    const d = `${addMonths(c.inicio, i).slice(0, 7)}-${String(dia).padStart(2, '0')}`;
    if (d > last) break;
    if (d >= c.inicio) out.push(d);
  }
  return out;
}

/** Próximo aniversário do contrato (data do reajuste anual) a partir de hoje. */
export function nextAnniversary(inicio: string, today: string): string {
  if (!inicio) return '';
  let d = addMonths(inicio, 12);
  for (let i = 0; d < today && i < 100; i++) d = addMonths(d, 12);
  return d;
}

/** Valor do contrato depois do reajuste (%). */
export const readjusted = (valor: number, pct: number): number => round2(valor * (1 + (Number(pct) || 0) / 100));

// ------------------------------------------------------------------ comissões

/** % da comissão: do orçamento, senão do vendedor, senão o padrão. */
export function commissionPct(q: { vendedor?: string; comissaoPct?: number } | undefined, s?: { padraoPct: number; porVendedor?: Record<string, number> }): number {
  if (!q?.vendedor) return 0;
  if (typeof q.comissaoPct === 'number' && Number.isFinite(q.comissaoPct)) return q.comissaoPct;
  const v = s?.porVendedor?.[q.vendedor];
  return typeof v === 'number' ? v : s?.padraoPct || 0;
}

export const commissionValue = (valorRecebido: number, pct: number): number => round2((valorRecebido * pct) / 100);

// ------------------------------------------------------------------ PIX (BR Code)

const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;

const plain = (s: string, max: number) => (s || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^A-Za-z0-9 .\-/]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, max);

export function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Normaliza a chave PIX (telefone com +55, CPF/CNPJ só dígitos, e-mail/aleatória como estão). */
export function normalizePixKey(key: string): string {
  const k = (key || '').trim();
  if (k.includes('@')) return k.toLowerCase();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k)) return k.toLowerCase();
  const d = k.replace(/\D/g, '');
  if (k.startsWith('+')) return `+${d}`;
  // telefone digitado como (61) 99999-9999: o padrão exige +55
  if (k.includes('(') && (d.length === 10 || d.length === 11)) return `+55${d}`;
  return d.length === 11 || d.length === 14 ? d : k;
}

/** "PIX copia e cola" estático com valor (padrão EMV do Banco Central). */
export function pixPayload(o: { chave: string; nome: string; cidade: string; valor?: number; txid?: string; descricao?: string }): string {
  const chave = normalizePixKey(o.chave);
  if (!chave) throw new Error('A conta não tem chave PIX.');
  const gui = tlv('00', 'br.gov.bcb.pix') + tlv('01', chave) + (o.descricao ? tlv('02', plain(o.descricao, 40)) : '');
  const txid = (o.txid || '***').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  let p = tlv('00', '01')
    + tlv('26', gui)
    + tlv('52', '0000')
    + tlv('53', '986')
    + (o.valor && o.valor > 0 ? tlv('54', o.valor.toFixed(2)) : '')
    + tlv('58', 'BR')
    + tlv('59', plain(o.nome, 25) || 'RECEBEDOR')
    + tlv('60', plain(o.cidade, 15) || 'BRASILIA')
    + tlv('62', tlv('05', txid));
  p += '6304';
  return p + crc16(p);
}

// ------------------------------------------------------------- Simples Nacional

/** Faixas (receita bruta 12 meses, alíquota nominal %, parcela a deduzir) — LC 123/2006 com redação da LC 155/2016. */
export const SIMPLES_TABLES: Record<SimplesAnexo, Array<[number, number, number]>> = {
  III: [[180000, 6, 0], [360000, 11.2, 9360], [720000, 13.5, 17640], [1800000, 16, 35640], [3600000, 21, 125640], [4800000, 33, 648000]],
  IV: [[180000, 4.5, 0], [360000, 9, 8100], [720000, 10.2, 12420], [1800000, 14, 39780], [3600000, 22, 183780], [4800000, 33, 828000]],
  V: [[180000, 15.5, 0], [360000, 18, 4500], [720000, 19.5, 9900], [1800000, 20.5, 17100], [3600000, 23, 62100], [4800000, 30.5, 540000]]
};

export interface SimplesEstimate { anexo: SimplesAnexo; faixa: number; nominal: number; deducao: number; efetiva: number; fatorR?: number }

/**
 * Alíquota efetiva = (RBT12 × nominal − dedução) / RBT12. No Anexo V, com fator R
 * (folha 12 meses / RBT12) de 28% ou mais, a tributação é pelo Anexo III.
 */
export function simplesEstimate(rbt12: number, anexo: SimplesAnexo, folha12m?: number): SimplesEstimate {
  let ax = anexo;
  let fatorR: number | undefined;
  if (anexo === 'V' && folha12m !== undefined && rbt12 > 0) {
    fatorR = round2((folha12m / rbt12) * 100);
    if (fatorR >= 28) ax = 'III';
  }
  const table = SIMPLES_TABLES[ax];
  const base = Math.max(rbt12, 0);
  const found = table.findIndex(([lim]) => base <= lim);
  const idx = found === -1 ? table.length - 1 : found;
  const [, nominal, deducao] = table[idx];
  const efetiva = base > 0 ? ((base * nominal) / 100 - deducao) / base * 100 : nominal;
  return { anexo: ax, faixa: idx + 1, nominal, deducao, efetiva: round2(Math.max(efetiva, 0)), fatorR };
}
