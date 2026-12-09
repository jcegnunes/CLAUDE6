/**
 * NFS-e Padrão Nacional: montagem do XML da DPS (Declaração de Prestação de
 * Serviço) e do pedido de cancelamento (evento e101101).
 *
 * Código puro (sem dependências): usado pela Edge Function "nfse-nacional"
 * (Deno) e pelo app (validação e prévia). O XML sai sem espaços entre as tags
 * e já na forma canônica (C14N), que é o que a assinatura exige.
 *
 * Layouts:
 *  - '20260209': XSD v1.01 de 09/02/2026 (produção);
 *  - '20261124': XSD da produção restrita de 24/11/2026 (homologação), que
 *    exige finNFSe e indDest e muda a ordem de cServ.
 */

export type NfseLayout = '20260209' | '20261124';
export type NfseAmbiente = 1 | 2; // 1 produção, 2 homologação (produção restrita)

export const NFSE_NS = 'http://www.sped.fazenda.gov.br/nfse';
export const NFSE_VERSAO = '1.01';

export const NFSE_URLS: Record<NfseAmbiente, string> = {
  1: 'https://sefin.nfse.gov.br/SefinNacional',
  2: 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional'
};

/** Layout que cada ambiente aceita hoje (a produção restrita recebe as mudanças antes). */
export const DEFAULT_LAYOUT: Record<NfseAmbiente, NfseLayout> = { 1: '20260209', 2: '20261124' };

export interface DpsPrestador {
  /** CNPJ (14) ou CPF (11) */
  doc: string;
  im?: string;
  fone?: string;
  email?: string;
  /** 1 não optante, 2 MEI, 3 ME/EPP */
  opSimpNac: 1 | 2 | 3;
  /** só ME/EPP: 1 tributos federais e municipal pelo SN; 2 ISSQN fora; 3 ambos fora */
  regApTribSN?: 1 | 2 | 3;
  /**
   * NT 009: regime de apuração do IBS/CBS no Simples — 1 IBS e CBS pelo SN;
   * 2 CBS pelo SN e IBS pelo regime regular; 3 ambos pelo regime regular.
   * Só vai no XML quando DpsInput.camposSnNt009 (o XSD em vigor ainda não tem o campo).
   */
  regApIBSCBSSN?: 1 | 2 | 3;
  /** 0 nenhum */
  regEspTrib: number;
}

export interface DpsEndereco {
  /** código IBGE (7) */
  cMun: string;
  cep: string;
  xLgr: string;
  nro: string;
  xCpl?: string;
  xBairro: string;
}

export interface DpsTomador {
  doc: string;
  nome: string;
  im?: string;
  end?: DpsEndereco;
  fone?: string;
  email?: string;
}

export interface DpsServico {
  /** código IBGE do município onde o serviço foi prestado */
  cLocPrestacao: string;
  /** código de tributação nacional (6 dígitos: item, subitem e desdobro da LC 116) */
  cTribNac: string;
  /** código NBS (9 dígitos) */
  cNBS?: string;
  xDescServ: string;
  xInfComp?: string;
}

export interface DpsValores {
  vServ: number;
  vDescIncond?: number;
  vDescCond?: number;
  /** 1 tributável */
  tribISSQN: 1 | 2 | 3 | 4;
  /** 1 não retido, 2 retido pelo tomador, 3 retido pelo intermediário */
  tpRetISSQN: 1 | 2 | 3;
  /** alíquota do ISS em % (obrigatória quando retido) */
  pAliq?: number;
  /** Simples Nacional: % aproximado total dos tributos (alíquota efetiva do SN) */
  pTotTribSN?: number;
  /** PIS/COFINS (tribFed/piscofins): CST de 2 dígitos e tipo de retenção (0 = não retidos) */
  pisCofins?: { cst: string; tpRet: number };
}

/**
 * Grupo IBS/CBS da DPS (reforma tributária, LC 214/2025). Opcional em 2026;
 * obrigatório a partir de 2027 (também para o Simples Nacional).
 */
export interface DpsIbsCbs {
  /** código indicador da operação (Anexo VII, 6 dígitos), ex.: 100301 */
  cIndOp: string;
  /** CST do IBS/CBS (3 dígitos), ex.: 000 */
  cst: string;
  /** classificação tributária (6 dígitos), ex.: 000001 */
  cClassTrib: string;
  /** 1 = operação de uso ou consumo pessoal (art. 57) */
  indFinal?: 0 | 1;
}

/** A partir desta competência o grupo IBS/CBS passa a ser exigido. */
export const IBSCBS_OBRIGATORIO_DESDE = '2027-01-01';

/** Dados da nota que o usuário preenche (sem numeração, que o servidor reserva). */
export interface DpsDados {
  /** AAAA-MM-DD */
  dCompet: string;
  prest: DpsPrestador;
  toma?: DpsTomador;
  serv: DpsServico;
  valores: DpsValores;
  ibsCbs?: DpsIbsCbs;
}

export interface DpsInput extends DpsDados {
  layout: NfseLayout;
  tpAmb: NfseAmbiente;
  /** município emissor (IBGE) */
  cLocEmi: string;
  serie: string;
  nDPS: number | string;
  /** data e hora da emissão (o XML leva o horário de Brasília, -03:00) */
  dhEmi: Date | string;
  verAplic: string;
  /** atributo versao da DPS (padrão 1.01) */
  versao?: string;
  /** envia os campos do Simples da NT 009 (regApIBSCBSSN) — ligar quando o XSD (Release 4) tiver */
  camposSnNt009?: boolean;
}

export const onlyDigits = (v: unknown) => String(v ?? '').replace(/\D/g, '');

/** Escapa texto/atributo do jeito da forma canônica (C14N). */
export function xmlEscape(v: string, attr = false): string {
  let s = String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  if (attr) return s.replace(/"/g, '&quot;').replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;');
  s = s.replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
  return s;
}

/** Limpa o texto livre: sem caracteres de controle, espaços repetidos nem pontas. */
export function cleanText(v: unknown, max: number, keepLines = false): string {
  let s = String(v ?? '').normalize('NFC').replace(/\r\n?/g, '\n');
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  s = keepLines ? s.split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ');
  return s.trim().slice(0, max).trim();
}

/** Valor com 2 casas e ponto (vServ, vDescIncond...). */
export const dec2 = (n: number) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);

/** "AAAA-MM-DDThh:mm:ss-03:00" no horário de Brasília. */
export function brasiliaDateTime(d: Date | string): string {
  if (typeof d === 'string' && /T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(d)) return d;
  const t = new Date(typeof d === 'string' ? d : d.getTime());
  const b = new Date(t.getTime() - 3 * 3600_000);
  return `${b.toISOString().slice(0, 19)}-03:00`;
}

const tag = (name: string, value: string | undefined | null) =>
  value === undefined || value === null || value === '' ? '' : `<${name}>${xmlEscape(value)}</${name}>`;

const docTag = (doc: string) => {
  const d = onlyDigits(doc);
  return d.length === 11 ? tag('CPF', d) : tag('CNPJ', d);
};

/** Id da DPS: "DPS" + município (7) + tipo (1 CPF, 2 CNPJ) + inscrição (14) + série (5) + número (15). */
export function dpsId(cLocEmi: string, prestDoc: string, serie: string, nDPS: number | string): string {
  const d = onlyDigits(prestDoc);
  const tipo = d.length === 11 ? '1' : '2';
  return `DPS${onlyDigits(cLocEmi).padStart(7, '0')}${tipo}${d.padStart(14, '0')}${onlyDigits(serie).padStart(5, '0')}${String(nDPS).padStart(15, '0')}`;
}

function endTag(e: DpsEndereco | undefined): string {
  if (!e) return '';
  return `<end><endNac>${tag('cMun', onlyDigits(e.cMun))}${tag('CEP', onlyDigits(e.cep))}</endNac>${tag('xLgr', cleanText(e.xLgr, 255))}${tag('nro', cleanText(e.nro, 60) || 'S/N')}${tag('xCpl', cleanText(e.xCpl, 156))}${tag('xBairro', cleanText(e.xBairro, 60))}</end>`;
}

const fone = (v?: string) => { const d = onlyDigits(v); return d.length >= 6 ? d.slice(0, 20) : undefined; };
const email = (v?: string) => { const s = cleanText(v, 80); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s : undefined; };

/** Monta o XML da DPS (sem assinatura). */
export function buildDpsXml(i: DpsInput): { xml: string; id: string } {
  const id = dpsId(i.cLocEmi, i.prest.doc, i.serie, i.nDPS);
  const hom = i.layout === '20261124';
  const p = i.prest;
  const prest = `<prest>${docTag(p.doc)}${tag('IM', cleanText(p.im, 15))}${tag('fone', fone(p.fone))}${tag('email', email(p.email))}`
    + `<regTrib>${tag('opSimpNac', String(p.opSimpNac))}${p.opSimpNac === 3 ? tag('regApTribSN', String(p.regApTribSN || 1)) : ''}`
    + `${i.camposSnNt009 && p.opSimpNac !== 1 && p.regApIBSCBSSN ? tag('regApIBSCBSSN', String(p.regApIBSCBSSN)) : ''}${tag('regEspTrib', String(p.regEspTrib || 0))}</regTrib></prest>`;
  const t = i.toma;
  const toma = t && onlyDigits(t.doc)
    ? `<toma>${docTag(t.doc)}${tag('IM', cleanText(t.im, 15))}${tag('xNome', cleanText(t.nome, 300))}${endTag(t.end)}${tag('fone', fone(t.fone))}${tag('email', email(t.email))}</toma>`
    : '';
  const s = i.serv;
  const desc = tag('xDescServ', cleanText(s.xDescServ, 2000, true));
  const nbs = tag('cNBS', onlyDigits(s.cNBS) || undefined);
  const cServ = `<cServ>${tag('cTribNac', onlyDigits(s.cTribNac))}${hom ? nbs + desc : desc + nbs}</cServ>`;
  const infoCompl = cleanText(s.xInfComp, 2000, true) ? `<infoCompl>${tag('xInfComp', cleanText(s.xInfComp, 2000, true))}</infoCompl>` : '';
  const serv = `<serv><locPrest>${tag('cLocPrestacao', onlyDigits(s.cLocPrestacao))}</locPrest>${cServ}${infoCompl}</serv>`;
  const v = i.valores;
  const desconto = (v.vDescIncond || 0) > 0 || (v.vDescCond || 0) > 0
    ? `<vDescCondIncond>${(v.vDescIncond || 0) > 0 ? tag('vDescIncond', dec2(v.vDescIncond!)) : ''}${(v.vDescCond || 0) > 0 ? tag('vDescCond', dec2(v.vDescCond!)) : ''}</vDescCondIncond>`
    : '';
  const aliq = v.pAliq !== undefined && v.pAliq !== null && (v.tpRetISSQN !== 1 || p.opSimpNac !== 3) && Number(v.pAliq) > 0 ? tag('pAliq', dec2(v.pAliq)) : '';
  const tribMun = `<tribMun>${tag('tribISSQN', String(v.tribISSQN))}${tag('tpRetISSQN', String(v.tpRetISSQN))}${aliq}</tribMun>`;
  const totTrib = v.pTotTribSN !== undefined && p.opSimpNac !== 1
    ? `<totTrib>${tag('pTotTribSN', dec2(v.pTotTribSN))}</totTrib>`
    : '<totTrib><indTotTrib>0</indTotTrib></totTrib>';
  const pc = v.pisCofins;
  const tribFed = pc ? `<tribFed><piscofins>${tag('CST', onlyDigits(pc.cst).padStart(2, '0'))}${tag('tpRetPisCofins', String(pc.tpRet))}</piscofins></tribFed>` : '';
  const valores = `<valores><vServPrest>${tag('vServ', dec2(v.vServ))}</vServPrest>${desconto}<trib>${tribMun}${tribFed}${totTrib}</trib></valores>`;
  const ib = i.ibsCbs;
  // homologação (NT 009): finNFSe/indDest ficam no infDPS e CST/cClassTrib direto em trib;
  // produção (09/02/2026): finNFSe/indDest dentro do grupo e CST/cClassTrib em trib/gIBSCBS.
  const ibTrib = ib ? `${tag('CST', onlyDigits(ib.cst))}${tag('cClassTrib', onlyDigits(ib.cClassTrib))}` : '';
  const ibscbs = ib
    ? `<IBSCBS>${hom ? '' : tag('finNFSe', '0')}${tag('indFinal', ib.indFinal ? '1' : '0')}${tag('cIndOp', onlyDigits(ib.cIndOp))}${hom ? '' : tag('indDest', '0')}`
      + `<valores><trib>${hom ? ibTrib : `<gIBSCBS>${ibTrib}</gIBSCBS>`}</trib></valores></IBSCBS>`
    : '';
  const inf = `<infDPS Id="${id}">${tag('tpAmb', String(i.tpAmb))}${tag('dhEmi', brasiliaDateTime(i.dhEmi))}${tag('verAplic', cleanText(i.verAplic, 20))}`
    + `${tag('serie', onlyDigits(i.serie))}${tag('nDPS', String(i.nDPS))}${tag('dCompet', i.dCompet)}${tag('tpEmit', '1')}`
    + `${hom ? tag('finNFSe', '0') : ''}${tag('cLocEmi', onlyDigits(i.cLocEmi))}${prest}${toma}${hom ? tag('indDest', '0') : ''}${serv}${valores}${ibscbs}</infDPS>`;
  return { id, xml: `<DPS xmlns="${NFSE_NS}" versao="${i.versao || NFSE_VERSAO}">${inf}</DPS>` };
}

/** Confere os dados antes de reservar o número (mensagens para o usuário). */
export function validateDps(d: DpsDados & { cLocEmi?: string; serie?: string }): string[] {
  const e: string[] = [];
  const pd = onlyDigits(d.prest?.doc);
  if (pd.length !== 14 && pd.length !== 11) e.push('CNPJ do prestador (emitente) inválido.');
  if (d.cLocEmi !== undefined && !/^\d{7}$/.test(onlyDigits(d.cLocEmi))) e.push('Código IBGE do município emissor deve ter 7 dígitos.');
  if (d.serie !== undefined && !/^([0-9]{1,4}|[0-8][0-9]{4})$/.test(onlyDigits(d.serie))) e.push('Série da DPS inválida (1 a 89999).');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dCompet || '')) e.push('Data de competência inválida.');
  if (d.toma) {
    const td = onlyDigits(d.toma.doc);
    if (td.length !== 14 && td.length !== 11) e.push('CPF/CNPJ do tomador inválido.');
    else if (!(td.length === 14 ? isCnpj(td) : isCpf(td))) e.push(`${td.length === 14 ? 'CNPJ' : 'CPF'} do tomador com dígito verificador errado.`);
    if (!cleanText(d.toma.nome, 300)) e.push('Informe o nome do tomador.');
    if (d.toma.end) {
      if (!/^\d{7}$/.test(onlyDigits(d.toma.end.cMun))) e.push('Endereço do tomador: código IBGE do município com 7 dígitos.');
      if (!/^\d{8}$/.test(onlyDigits(d.toma.end.cep))) e.push('Endereço do tomador: CEP com 8 dígitos.');
      if (!cleanText(d.toma.end.xLgr, 255)) e.push('Endereço do tomador: informe o logradouro.');
      if (!cleanText(d.toma.end.xBairro, 60)) e.push('Endereço do tomador: informe o bairro.');
    }
  }
  if (!/^\d{7}$/.test(onlyDigits(d.serv?.cLocPrestacao))) e.push('Código IBGE do local da prestação deve ter 7 dígitos.');
  if (!/^\d{6}$/.test(onlyDigits(d.serv?.cTribNac))) e.push('Código de tributação nacional deve ter 6 dígitos.');
  if (d.serv?.cNBS && !/^\d{9}$/.test(onlyDigits(d.serv.cNBS))) e.push('Código NBS deve ter 9 dígitos.');
  if (!cleanText(d.serv?.xDescServ, 2000)) e.push('Informe a descrição do serviço.');
  const v = d.valores;
  if (!(v?.vServ > 0)) e.push('Valor do serviço deve ser maior que zero.');
  if (v && (v.vDescIncond || 0) + (v.vDescCond || 0) >= v.vServ) e.push('O desconto não pode ser igual ou maior que o valor do serviço.');
  if (v?.tpRetISSQN === 2 && !(Number(v.pAliq) > 0)) e.push('ISS retido pelo tomador: informe a alíquota do ISS.');
  if (v?.pAliq !== undefined && (Number(v.pAliq) < 0 || Number(v.pAliq) > 5)) e.push('Alíquota do ISS deve ficar entre 0 e 5%.');
  const ib = d.ibsCbs;
  if (ib) {
    if (!/^\d{6}$/.test(onlyDigits(ib.cIndOp))) e.push('IBS/CBS: o indicador da operação (cIndOp) tem 6 dígitos.');
    if (!/^\d{3}$/.test(onlyDigits(ib.cst))) e.push('IBS/CBS: o CST tem 3 dígitos.');
    if (!/^\d{6}$/.test(onlyDigits(ib.cClassTrib))) e.push('IBS/CBS: a classificação tributária (cClassTrib) tem 6 dígitos.');
  } else if ((d.dCompet || '') >= IBSCBS_OBRIGATORIO_DESDE) {
    e.push('A partir de 2027 a NFS-e exige IBS/CBS: marque "Informar IBS/CBS" e preencha o indicador da operação, o CST e a classificação tributária.');
  }
  if (d.prest?.opSimpNac === 3 && v?.pTotTribSN !== undefined && !(v.pTotTribSN >= 0 && v.pTotTribSN < 100)) e.push('% de tributos do Simples Nacional inválido.');
  return e;
}

export function isCnpj(v: string): boolean {
  const d = onlyDigits(v);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (n: number) => {
    const w = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = w.reduce((a, x, k) => a + x * Number(d[k]), 0) % 11;
    return s < 2 ? 0 : 11 - s;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

export function isCpf(v: string): boolean {
  const d = onlyDigits(v);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const calc = (n: number) => {
    let s = 0;
    for (let k = 0; k < n; k++) s += Number(d[k]) * (n + 1 - k);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
}

// ----------------------------------------------------------- cancelamento

export interface CancelInput {
  tpAmb: NfseAmbiente;
  verAplic: string;
  dhEvento: Date | string;
  autorDoc: string;
  chNFSe: string;
  /** 1 erro na emissão, 2 serviço não prestado, 9 outros */
  cMotivo: 1 | 2 | 9;
  xMotivo: string;
  /** atributo versao (padrão 1.01) */
  versao?: string;
}

export const CANCEL_EVENT = '101101';

/** Id do pedido: "PRE" + chave (50) + tipo do evento (6), 59 posições (o XSD não tem lugar para o nº do pedido). */
export function pedRegId(chNFSe: string): string {
  return `PRE${chNFSe.trim()}${CANCEL_EVENT}`;
}

export function buildCancelXml(c: CancelInput): { xml: string; id: string } {
  const id = pedRegId(c.chNFSe);
  const autor = onlyDigits(c.autorDoc);
  const inf = `<infPedReg Id="${id}">${tag('tpAmb', String(c.tpAmb))}${tag('verAplic', cleanText(c.verAplic, 20))}${tag('dhEvento', brasiliaDateTime(c.dhEvento))}`
    + `${autor.length === 11 ? tag('CPFAutor', autor) : tag('CNPJAutor', autor)}${tag('chNFSe', c.chNFSe.trim())}`
    + `<e101101>${tag('xDesc', 'Cancelamento de NFS-e')}${tag('cMotivo', String(c.cMotivo))}${tag('xMotivo', cleanText(c.xMotivo, 255))}</e101101></infPedReg>`;
  return { id, xml: `<pedRegEvento xmlns="${NFSE_NS}" versao="${c.versao || NFSE_VERSAO}">${inf}</pedRegEvento>` };
}

// ------------------------------------------------------ leitura da nota

/** Primeiro texto de uma tag (sem prefixo) num XML simples da NFS-e. */
export function xmlText(xml: string, name: string): string {
  const m = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([^<]*)</(?:\\w+:)?${name}>`).exec(xml);
  return m ? m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#xD;/g, '\r').replace(/&amp;/g, '&') : '';
}

export interface NfseResumo {
  chave: string;
  numero: string;
  dataEmissao: string;
  codigoVerificacao: string;
  vLiq: number;
}

/** Dados principais do XML da NFS-e autorizada. */
export function readNfse(xml: string): NfseResumo {
  const idm = /<infNFSe[^>]*\sId="NFS([0-9A-Za-z]{44,60})"/.exec(xml);
  return {
    chave: idm ? idm[1] : '',
    numero: xmlText(xml, 'nNFSe'),
    dataEmissao: (xmlText(xml, 'dhProc') || xmlText(xml, 'dhEmi')).slice(0, 10),
    codigoVerificacao: xmlText(xml, 'cVerif'),
    vLiq: Number(xmlText(xml, 'vLiq')) || 0
  };
}
