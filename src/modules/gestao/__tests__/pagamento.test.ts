import { describe, expect, it } from 'vitest';
import { bankDetailsLines, paymentDays, paymentTermText } from '../rules';

const nb = (s: string) => s.replace(/ /g, ' ');

describe('forma de pagamento do orçamento', () => {
  it('prazos de cada parcela', () => {
    expect(paymentDays({ tipo: 'avista' })).toEqual([0]);
    expect(paymentDays({ tipo: 'prazo', dias: 60 })).toEqual([60]);
    expect(paymentDays({ tipo: 'parcelado', parcelas: 3, primeiraDias: 30, intervaloDias: 30 })).toEqual([30, 60, 90]);
    expect(paymentDays({ tipo: 'parcelado', parcelas: 3, primeiraDias: 0, intervaloDias: 30 })).toEqual([0, 30, 60]);
  });

  it('texto que vai na proposta', () => {
    expect(paymentTermText(undefined, 100)).toBe('');
    expect(nb(paymentTermText({ tipo: 'avista' }, 1500))).toBe('À vista: R$ 1.500,00.');
    expect(nb(paymentTermText({ tipo: 'prazo', dias: 30 }, 1500))).toBe('A prazo: pagamento em 30 dias (R$ 1.500,00).');
    expect(nb(paymentTermText({ tipo: 'parcelado', parcelas: 3, primeiraDias: 30, intervaloDias: 30 }, 3000))).toBe('Parcelado em 3x de R$ 1.000,00: 30 dias, 60 dias e 90 dias.');
    expect(nb(paymentTermText({ tipo: 'parcelado', parcelas: 3, primeiraDias: 0, intervaloDias: 30 }, 1000))).toBe('Parcelado em 3x (1ª de R$ 333,34 e as demais de R$ 333,33): na aprovação, 30 dias e 60 dias.');
    expect(paymentTermText({ tipo: 'avista' })).toBe('À vista.');
  });

  it('dados bancários da conta', () => {
    expect(bankDetailsLines({ banco: '341 Itaú', agencia: '1234', conta: '56789-0', pix: '29.894.500/0001-04', favorecido: 'JVM Engenharia' }))
      .toEqual(['Banco: 341 Itaú  ·  Agência: 1234  ·  Conta: 56789-0', 'PIX: 29.894.500/0001-04', 'Favorecido: JVM Engenharia']);
    expect(bankDetailsLines({ pix: 'a@b.com' })).toEqual(['PIX: a@b.com']);
    expect(bankDetailsLines(undefined)).toEqual([]);
  });
});
