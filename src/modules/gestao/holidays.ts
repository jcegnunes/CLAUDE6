/**
 * Feriados nacionais e do Distrito Federal (e os pontos facultativos mais usados), calculados por ano.
 * Nacionais: Lei 662/1949, Lei 6.802/1980, Lei 14.759/2023 (Consciência Negra) e a Sexta-feira da Paixão.
 * DF: 21/04 Fundação de Brasília (junto com Tiradentes) e 30/11 Dia do Evangélico (Lei distrital 963/1995).
 * Carnaval, Quarta-feira de Cinzas e Corpus Christi são ponto facultativo (não são feriado por lei federal).
 */
export type HolidayKind = 'nacional' | 'distrital' | 'facultativo';
export interface Holiday { data: string; nome: string; tipo: HolidayKind }

const iso = (d: Date) => d.toISOString().slice(0, 10);
const shift = (d: Date, days: number) => new Date(d.getTime() + days * 86400000);

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
export function easter(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(new Date(Date.UTC(year, month - 1, day)));
}

const cache = new Map<number, Holiday[]>();

export function holidaysOf(year: number): Holiday[] {
  const hit = cache.get(year);
  if (hit) return hit;
  const p = new Date(`${easter(year)}T00:00:00Z`);
  const fixed = (md: string, nome: string, tipo: HolidayKind = 'nacional'): Holiday => ({ data: `${year}-${md}`, nome, tipo });
  const list: Holiday[] = [
    fixed('01-01', 'Confraternização Universal'),
    { data: iso(shift(p, -48)), nome: 'Carnaval', tipo: 'facultativo' as const },
    { data: iso(shift(p, -47)), nome: 'Carnaval', tipo: 'facultativo' as const },
    { data: iso(shift(p, -46)), nome: 'Quarta-feira de Cinzas (até 14h)', tipo: 'facultativo' as const },
    { data: iso(shift(p, -2)), nome: 'Paixão de Cristo', tipo: 'nacional' as const },
    fixed('04-21', 'Tiradentes · Fundação de Brasília'),
    fixed('05-01', 'Dia do Trabalho'),
    { data: iso(shift(p, 60)), nome: 'Corpus Christi', tipo: 'facultativo' as const },
    fixed('09-07', 'Independência do Brasil'),
    fixed('10-12', 'Nossa Senhora Aparecida'),
    fixed('11-02', 'Finados'),
    fixed('11-15', 'Proclamação da República'),
    ...(year >= 2024 ? [fixed('11-20', 'Consciência Negra')] : []),
    fixed('11-30', 'Dia do Evangélico (DF)', 'distrital'),
    fixed('12-25', 'Natal')
  ].sort((a, b) => a.data.localeCompare(b.data));
  cache.set(year, list);
  return list;
}

/** Feriados/pontos facultativos de um dia (aaaa-mm-dd). */
export const holidaysOn = (date: string): Holiday[] => holidaysOf(Number(date.slice(0, 4))).filter(h => h.data === date);

/** Dia sem expediente por lei (nacional ou distrital; ponto facultativo não conta). */
export const isHoliday = (date: string) => holidaysOn(date).some(h => h.tipo !== 'facultativo');
