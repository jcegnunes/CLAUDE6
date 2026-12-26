/** Condições de pagamento do cliente (cadastro) aplicadas ao orçamento e à ficha de precificação. */
import type { GClient, PaymentTerm, Quote } from './types';

const same = (a?: PaymentTerm, b?: PaymentTerm) => JSON.stringify(a || null) === JSON.stringify(b || null);
const blankOr = (cur: string | undefined, ...defaults: Array<string | undefined>) => !(cur || '').trim() || defaults.some(d => (d || '').trim() && (cur || '').trim() === (d || '').trim());

/**
 * Ao trocar o cliente do orçamento: usa a forma e o texto de pagamento do cliente novo, sem apagar
 * o que o usuário já escreveu (só troca o que está vazio, no padrão dos Parâmetros ou vindo do cliente anterior).
 */
export function paymentFromClient(q: Pick<Partial<Quote>, 'pagamento' | 'condicoesPagamento'>, next?: GClient, prev?: GClient, defaultText?: string): Pick<Partial<Quote>, 'pagamento' | 'condicoesPagamento'> {
  const out: Pick<Partial<Quote>, 'pagamento' | 'condicoesPagamento'> = {};
  if (!next) return out;
  if (next.pagamento && (!q.pagamento || same(q.pagamento, prev?.pagamento))) out.pagamento = { ...next.pagamento };
  else if (!next.pagamento && prev?.pagamento && same(q.pagamento, prev.pagamento)) out.pagamento = undefined;
  if (next.condicoesPagamento?.trim() && blankOr(q.condicoesPagamento, defaultText, prev?.condicoesPagamento)) out.condicoesPagamento = next.condicoesPagamento;
  else if (!next.condicoesPagamento?.trim() && prev?.condicoesPagamento?.trim() && blankOr(q.condicoesPagamento, prev.condicoesPagamento)) out.condicoesPagamento = defaultText || '';
  return out;
}

/** Texto "Cond. PG" da ficha ao escolher o cliente: só troca se estiver vazio, no padrão ou com o texto do cliente anterior. */
export const clientConditionText = (c?: GClient, termText?: string) => [termText, c?.condicoesPagamento].map(s => (s || '').trim()).filter(Boolean).join(' — ');
export function sheetConditionFromClient(cur: string | undefined, nextTxt: string, prevTxt?: string, defaultText?: string): string | undefined {
  if (!nextTxt) return undefined;
  return blankOr(cur, defaultText, prevTxt) ? nextTxt : undefined;
}
