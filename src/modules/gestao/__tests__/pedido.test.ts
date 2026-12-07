import { describe, expect, it } from 'vitest';
import { orderRefs } from '../repository';

describe('pedido de compra', () => {
  it('referências do pedido (nº do PC, REQ, OS)', () => {
    expect(orderRefs({ pedido: { numero: '6007', referencias: 'REQ 17039, OS 9205607', anexos: [] } })).toEqual(['6007', '17039', '9205607']);
    expect(orderRefs({ pedido: { numero: 'PC-2026/88', anexos: [] } })).toEqual(['PC-2026/88', 'PC-2026']);
    expect(orderRefs({})).toEqual([]);
  });
});
