import { describe, expect, it } from 'vitest';
import { clientConditionText, paymentFromClient, sheetConditionFromClient } from '../clientPayment';
import type { GClient } from '../types';

const cli = (o: Partial<GClient>) => ({ id: 'c', razaoSocial: 'X', ...o }) as GClient;
const PADRAO = '50% na aprovação e 50% na entrega.';

describe('condições de pagamento do cliente no orçamento', () => {
  const a = cli({ pagamento: { tipo: 'prazo', dias: 28 }, condicoesPagamento: 'Boleto após a medição' });
  const b = cli({ id: 'b', pagamento: { tipo: 'avista' } });
  it('preenche orçamento vazio ou no texto padrão', () => {
    expect(paymentFromClient({ condicoesPagamento: PADRAO }, a, undefined, PADRAO)).toEqual({ pagamento: { tipo: 'prazo', dias: 28 }, condicoesPagamento: 'Boleto após a medição' });
  });
  it('não apaga o que o usuário escreveu ou escolheu', () => {
    expect(paymentFromClient({ condicoesPagamento: 'Combinado por telefone', pagamento: { tipo: 'parcelado', parcelas: 3 } }, a, undefined, PADRAO)).toEqual({});
  });
  it('troca de cliente substitui o que veio do anterior', () => {
    const q = { pagamento: { tipo: 'prazo' as const, dias: 28 }, condicoesPagamento: 'Boleto após a medição' };
    expect(paymentFromClient(q, b, a, PADRAO)).toEqual({ pagamento: { tipo: 'avista' }, condicoesPagamento: PADRAO });
  });
  it('cliente sem condições não mexe', () => {
    expect(paymentFromClient({ condicoesPagamento: PADRAO }, cli({}), undefined, PADRAO)).toEqual({});
  });
  it('ficha: texto da forma + condições', () => {
    const txt = clientConditionText(a, 'A prazo: 28 dias');
    expect(txt).toBe('A prazo: 28 dias — Boleto após a medição');
    expect(sheetConditionFromClient(PADRAO, txt, undefined, PADRAO)).toBe(txt);
    expect(sheetConditionFromClient('Outro acordo', txt, undefined, PADRAO)).toBeUndefined();
  });
});
