/**
 * CodigosBase de códigos da NFS-e Nacional para busca por número ou palavra:
 * código de tributação nacional (cTribNac), NBS e, para o IBS/CBS, o
 * indicador da operação (cIndOp) e a classificação tributária (cClassTrib)
 * que a tabela oficial de correlação (Anexo VIII) liga a cada serviço/NBS.
 * Os dados ficam num arquivo à parte, carregado só quando a busca é usada.
 */
export interface CodigoOpcao { codigo: string; descricao: string; detalhe?: string; sugerido?: boolean }

export interface CodigosBase {
  servicos: CodigoOpcao[];
  nbs: CodigoOpcao[];
  /** subitem (4 dígitos) → NBS → { cIndOp[], cClassTrib[] } */
  corr: Map<string, Map<string, { ind: string[]; cls: string[] }>>;
  classificacoes: Map<string, string>;
  indicadores: Map<string, string>;
}

let base: CodigosBase | null = null;
let carregando: Promise<CodigosBase> | null = null;

const linhas = (s: string) => s.split('\n').filter(Boolean).map(l => l.split('|'));

export function carregarCodigos(): Promise<CodigosBase> {
  if (base) return Promise.resolve(base);
  carregando ??= import('./codigosData').then(d => {
    const corr: CodigosBase['corr'] = new Map();
    for (const [sub, nbs, ind, cls] of linhas(d.CORRELACAO)) {
      if (!corr.has(sub)) corr.set(sub, new Map());
      corr.get(sub)!.set(nbs, { ind: ind ? ind.split(',') : [], cls: cls ? cls.split(',') : [] });
    }
    base = {
      servicos: linhas(d.SERVICOS).map(([codigo, descricao, sub]) => ({ codigo, descricao, detalhe: sub })),
      nbs: linhas(d.NBS).map(([codigo, descricao]) => ({ codigo, descricao })),
      corr,
      classificacoes: new Map(linhas(d.CLASSIFICACOES).map(([c, n]) => [c, n])),
      indicadores: new Map(linhas(d.INDICADORES).map(([c, n]) => [c, n]))
    };
    return base;
  });
  return carregando;
}

/** CodigosBase já carregada (para descrições síncronas na tela). */
export const codigosCarregados = () => base;

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const digitos = (s: string) => s.replace(/\D/g, '');

/** Filtra por número (parte do código, com ou sem pontos) ou por todas as palavras digitadas. */
export function filtrar(lista: CodigoOpcao[], q: string, limite = 40): CodigoOpcao[] {
  const t = q.trim();
  if (!t) return lista.slice(0, limite);
  const out: CodigoOpcao[] = [];
  if (/^[\d.\s/-]+$/.test(t)) {
    const d = digitos(t);
    for (const o of lista) if (o.codigo.startsWith(d)) out.push(o);
    if (out.length < limite) for (const o of lista) if (!o.codigo.startsWith(d) && o.codigo.includes(d)) out.push(o);
    return out.slice(0, limite);
  }
  const palavras = norm(t).split(/\s+/).filter(Boolean);
  for (const o of lista) {
    const texto = norm(`${o.descricao} ${o.detalhe || ''}`);
    if (palavras.every(p => texto.includes(p))) out.push(o);
    if (out.length >= limite) break;
  }
  return out;
}

/** Código de tributação nacional: 170901 → 17.09.01. */
export const fmtTribNac = (c: string) => (/^\d{6}$/.test(c) ? `${c.slice(0, 2)}.${c.slice(2, 4)}.${c.slice(4)}` : c);
/** NBS: 114044300 → 1.1404.43.00. */
export const fmtNbs = (c: string) => (/^\d{9}$/.test(c) ? `${c[0]}.${c.slice(1, 5)}.${c.slice(5, 7)}.${c.slice(7)}` : c);

export function buscarServicos(b: CodigosBase, q: string): CodigoOpcao[] {
  return filtrar(b.servicos, q);
}

/** NBS: primeiro os que a tabela oficial liga ao serviço escolhido. */
export function buscarNbs(b: CodigosBase, q: string, cTribNac?: string): CodigoOpcao[] {
  const ligados = cTribNac ? b.corr.get(digitos(cTribNac).slice(0, 4)) : undefined;
  if (!ligados?.size) return filtrar(b.nbs, q);
  const sug = b.nbs.filter(n => ligados.has(n.codigo)).map(n => ({ ...n, sugerido: true }));
  const resto = b.nbs.filter(n => !ligados.has(n.codigo));
  return [...filtrar(sug, q, 200), ...filtrar(resto, q, 40)].slice(0, 60);
}

/** Opções de IBS/CBS para o serviço + NBS (ou só o serviço, juntando os NBS dele). */
export function opcoesIbsCbs(b: CodigosBase, cTribNac: string, nbs?: string): { ind: CodigoOpcao[]; cls: CodigoOpcao[] } {
  const ligados = b.corr.get(digitos(cTribNac).slice(0, 4));
  const ind = new Set<string>(); const cls = new Set<string>();
  if (ligados) {
    const alvo = nbs && ligados.has(nbs) ? [ligados.get(nbs)!] : [...ligados.values()];
    for (const e of alvo) { e.ind.forEach(c => ind.add(c)); e.cls.forEach(c => cls.add(c)); }
  }
  return {
    ind: [...ind].map(c => ({ codigo: c, descricao: b.indicadores.get(c) || '', sugerido: true })),
    cls: [...cls].map(c => ({ codigo: c, descricao: b.classificacoes.get(c) || '', detalhe: `CST ${cstDe(c)}`, sugerido: true }))
  };
}

export function buscarIndicadores(b: CodigosBase, q: string, cTribNac?: string, nbs?: string): CodigoOpcao[] {
  const sug = cTribNac ? opcoesIbsCbs(b, cTribNac, nbs).ind : [];
  const todos = [...b.indicadores].map(([codigo, descricao]) => ({ codigo, descricao })).filter(o => !sug.some(s => s.codigo === o.codigo));
  return [...filtrar(sug, q), ...filtrar(todos, q)];
}

export function buscarClassificacoes(b: CodigosBase, q: string, cTribNac?: string, nbs?: string): CodigoOpcao[] {
  const sug = cTribNac ? opcoesIbsCbs(b, cTribNac, nbs).cls : [];
  const todos = [...b.classificacoes].map(([codigo, descricao]) => ({ codigo, descricao, detalhe: `CST ${cstDe(codigo)}` })).filter(o => !sug.some(s => s.codigo === o.codigo));
  return [...filtrar(sug, q), ...filtrar(todos, q)];
}

/** O CST do IBS/CBS são os 3 primeiros dígitos da classificação tributária. */
export const cstDe = (cClassTrib: string) => digitos(cClassTrib).slice(0, 3);

/**
 * Preenche o que a tabela oficial permite deduzir sem ambiguidade:
 * NBS (se o serviço só tem um), cIndOp e cClassTrib (se houver uma só opção).
 */
export function completar(b: CodigosBase, c: { cTribNac: string; cNBS?: string; cIndOp?: string; cClassTrib?: string }) {
  const out: { cNBS?: string; cIndOp?: string; cClassTrib?: string; cstIbsCbs?: string } = {};
  const ligados = b.corr.get(digitos(c.cTribNac).slice(0, 4));
  if (!ligados) return out;
  const nbs = c.cNBS || (ligados.size === 1 ? [...ligados.keys()][0] : undefined);
  if (!c.cNBS && nbs) out.cNBS = nbs;
  const o = opcoesIbsCbs(b, c.cTribNac, nbs);
  if (!c.cIndOp && o.ind.length === 1) out.cIndOp = o.ind[0].codigo;
  if (!c.cClassTrib && o.cls.length === 1) { out.cClassTrib = o.cls[0].codigo; out.cstIbsCbs = cstDe(o.cls[0].codigo); }
  return out;
}
