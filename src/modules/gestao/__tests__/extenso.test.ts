import { describe, expect, it } from 'vitest';
import { descritivoEmGrupos, linhasDeTexto, valorPorExtenso } from '../rules';

describe('valor por extenso', () => {
  it.each([
    [16500, 'dezesseis mil e quinhentos reais'],
    [1, 'um real'],
    [100, 'cem reais'],
    [101.5, 'cento e um reais e cinquenta centavos'],
    [1000, 'mil reais'],
    [1020, 'mil e vinte reais'],
    [2345.67, 'dois mil trezentos e quarenta e cinco reais e sessenta e sete centavos'],
    [1000000, 'um milhão de reais'],
    [1250000, 'um milhão, duzentos e cinquenta mil reais'],
    [0.01, 'um centavo']
  ])('%s', (v, txt) => expect(valorPorExtenso(v)).toBe(txt));
});

describe('descritivo em grupos', () => {
  it('linha sem traço vira grupo; repetidas ficam', () => {
    const l = linhasDeTexto('Disjuntor\n- Reaperto\n- Ensaio de isolação\n\nSeccionadora:\n- Reaperto\nEmissão de laudo');
    expect(descritivoEmGrupos(l)).toEqual([
      { titulo: 'Disjuntor', itens: ['Reaperto', 'Ensaio de isolação'] },
      { titulo: 'Seccionadora', itens: ['Reaperto'] },
      { titulo: 'Emissão de laudo', itens: [] }
    ]);
  });
});
