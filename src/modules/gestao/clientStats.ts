/**
 * Resumo dos orçamentos de cada cliente, para o cartão do cliente na tela de
 * Clientes da plataforma quando o módulo aberto é o Gestão.
 */
import { active } from './repository';
import { docTotals, money } from './rules';

export interface ClientQuoteStats { orcamentos: number; aprovados: number; valorAprovado: number }

/** Orçamentos por cliente (excluídos não contam; cancelados e recusados contam no total, não nos aprovados). */
export function quoteStatsByClient(): Record<string, ClientQuoteStats> {
  const out: Record<string, ClientQuoteStats> = {};
  for (const q of active('quotes')) {
    if (!q.clientId) continue;
    const s = (out[q.clientId] ||= { orcamentos: 0, aprovados: 0, valorAprovado: 0 });
    s.orcamentos++;
    if (q.status === 'aprovado') {
      s.aprovados++;
      s.valorAprovado += docTotals(q.lines || [], q.descontoValor || 0).total;
    }
  }
  return out;
}

export { money };
