/**
 * Municípios pelo IBGE (código de 7 dígitos), para escolher o local da
 * prestação pelo nome. A lista de cada UF vem da API pública do IBGE e fica
 * guardada no aparelho; Brasília já vem pronta (não depende da internet).
 */
export interface Municipio { codigo: string; nome: string; uf: string }

export const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];

const UF_CODIGO: Record<string, string> = {
  RO: '11', AC: '12', AM: '13', RR: '14', PA: '15', AP: '16', TO: '17', MA: '21', PI: '22', CE: '23', RN: '24', PB: '25', PE: '26', AL: '27',
  SE: '28', BA: '29', MG: '31', ES: '32', RJ: '33', SP: '35', PR: '41', SC: '42', RS: '43', MS: '50', MT: '51', GO: '52', DF: '53'
};

/** UF pelo código IBGE do município (2 primeiros dígitos). */
export const ufDoCodigo = (codigo: string) => Object.keys(UF_CODIGO).find(uf => UF_CODIGO[uf] === String(codigo).slice(0, 2)) || '';

const KEY = (uf: string) => `jvm_gestao_municipios_${uf}`;
const memoria = new Map<string, Municipio[]>([['DF', [{ codigo: '5300108', nome: 'Brasília', uf: 'DF' }]]]);

/** Municípios de uma UF, em ordem alfabética. */
export async function municipiosDaUf(uf: string): Promise<Municipio[]> {
  const sigla = uf.toUpperCase();
  const cached = memoria.get(sigla);
  if (cached) return cached;
  try {
    const salvo = localStorage.getItem(KEY(sigla));
    if (salvo) { const l = JSON.parse(salvo) as Municipio[]; memoria.set(sigla, l); return l; }
  } catch { /* sem cache */ }
  const res = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${sigla}/municipios?orderBy=nome`);
  if (!res.ok) throw new Error('Não foi possível carregar os municípios do IBGE.');
  const json = await res.json() as Array<{ id: number; nome: string }>;
  const lista = json.map(m => ({ codigo: String(m.id), nome: m.nome, uf: sigla })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  memoria.set(sigla, lista);
  try { localStorage.setItem(KEY(sigla), JSON.stringify(lista)); } catch { /* cheio */ }
  return lista;
}

/** Nome do município já carregado (ou undefined). */
export function nomeMunicipio(codigo: string): string | undefined {
  const uf = ufDoCodigo(codigo);
  return (memoria.get(uf) || []).find(m => m.codigo === codigo)?.nome;
}
