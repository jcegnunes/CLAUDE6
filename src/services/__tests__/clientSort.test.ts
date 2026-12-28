import { describe, expect, it } from 'vitest';
import { DielectricStorageService } from '../syncEngine';
import type { Client } from '../../types';

const c = (nomeFantasia: string, razaoSocial = '') => ({ id: nomeFantasia || razaoSocial, nomeFantasia, razaoSocial } as Client);

describe('ordem alfabética dos clientes', () => {
  it('ordena pelo nome fantasia (ou razão social), sem diferenciar maiúsculas e acentos', () => {
    const lista = [c('ESCAMAX DF'), c('Águas Claras'), c('bunge Uruçui'), c('', 'ZETA LTDA'), c('BIMBO - Polo JK'), c(' Embrapa')];
    expect(DielectricStorageService.sortClients(lista).map(x => (x.nomeFantasia || x.razaoSocial).trim()))
      .toEqual(['Águas Claras', 'BIMBO - Polo JK', 'bunge Uruçui', 'Embrapa', 'ESCAMAX DF', 'ZETA LTDA']);
  });
});
