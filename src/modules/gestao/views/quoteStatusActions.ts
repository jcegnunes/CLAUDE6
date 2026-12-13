/** Mudança de status do orçamento (tela de orçamentos e funil): mesmas confirmações nos dois lugares. */
import { quoteSale, setQuoteAndamento } from '../repository';
import { LOSS_REASONS } from '../crm';
import { quoteAndamento, QUOTE_ANDAMENTO_LABEL } from '../rules';
import type { Quote, QuoteAndamento } from '../types';
import { askLossReason, confirmAsk, notify, notifyError } from './ui';

export const andamentoOf = (x: Quote) => quoteAndamento(x, quoteSale(x)?.status);

/** Depois de aprovado (com obra) não volta para aguardando nem vira reprovado. */
export const bloqueado = (s: QuoteAndamento, st?: Quote['status']) => st === 'aprovado' && (s === 'aguardando_aprovacao' || s === 'reprovado');

/** Muda o status; Reprovado pede o motivo e aprovar pede confirmação (cria a obra). */
export async function mudarStatus(x: Quote, a: QuoteAndamento): Promise<Quote | null> {
  if (a === andamentoOf(x)) return x;
  if (bloqueado(a, x.status)) { notifyError(new Error(`O ${x.numero} já foi aprovado e tem obra: não volta para "${QUOTE_ANDAMENTO_LABEL[a]}". Para desfazer, cancele a obra.`)); return null; }
  if (a === 'reprovado') {
    // o motivo vai para o orçamento e para o funil
    const r = await askLossReason(`Orçamento ${x.numero} reprovado pelo cliente`, LOSS_REASONS);
    if (!r) return null;
    x = { ...x, motivoPerda: r.motivo, motivoPerdaObs: r.obs };
  }
  if (x.status !== 'aprovado' && a !== 'aguardando_aprovacao' && a !== 'reprovado' && !(await confirmAsk(`Aprovar o orçamento ${x.numero} e marcar como "${QUOTE_ANDAMENTO_LABEL[a]}"?`, { detail: 'Aprovar cria a obra: execução, parcelas a receber e resultado real.', okLabel: 'Aprovar' }))) return null;
  try {
    const r = setQuoteAndamento(x, a);
    notify(`${x.numero}: ${QUOTE_ANDAMENTO_LABEL[a]}.`);
    return r.quote;
  } catch (e) { notifyError(e); return null; }
}
