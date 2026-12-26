import { describe, expect, it } from 'vitest';
import { easter, holidaysOf, holidaysOn, isHoliday } from '../holidays';

describe('feriados nacionais e do DF', () => {
  it('Páscoa e datas móveis', () => {
    expect([easter(2024), easter(2025), easter(2026), easter(2027)]).toEqual(['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28']);
    const h = holidaysOf(2026);
    const on = (n: string) => h.filter(x => x.nome.startsWith(n)).map(x => x.data);
    expect(on('Carnaval')).toEqual(['2026-02-16', '2026-02-17']);
    expect(on('Paixão')).toEqual(['2026-04-03']);
    expect(on('Corpus')).toEqual(['2026-06-04']);
  });
  it('fixos, DF e ponto facultativo', () => {
    expect(isHoliday('2026-11-20')).toBe(true);
    expect(isHoliday('2023-11-20')).toBe(false); // Consciência Negra nacional desde 2024
    expect(holidaysOn('2026-11-30')).toEqual([{ data: '2026-11-30', nome: 'Dia do Evangélico (DF)', tipo: 'distrital' }]);
    expect(isHoliday('2026-02-17')).toBe(false); // Carnaval é facultativo
    expect(holidaysOn('2026-04-21')[0].nome).toMatch(/Brasília/);
    expect(holidaysOf(2026).filter(x => x.tipo !== 'facultativo')).toHaveLength(11);
  });
});
