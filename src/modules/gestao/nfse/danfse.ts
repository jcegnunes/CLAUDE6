/**
 * DANFSe (documento auxiliar da NFS-e) gerado no aparelho a partir do XML
 * autorizado, no mesmo leiaute do DANFSe v2.0 do Emissor Nacional: cabeçalho
 * com logo, chave e QR Code, blocos de prestador, tomador, serviço, tributação
 * municipal, federal e IBS/CBS, totais, informações complementares e canhoto.
 * As posições (mm) foram tiradas do PDF oficial. O documento fiscal é o XML.
 */
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { xmlText } from '../../../../supabase/functions/_shared/nfse/dps.ts';
import { gunzipB64 } from '../../../../supabase/functions/_shared/nfse/xmldsig.ts';
import { formatDoc, money } from '../rules';
import type { NfseNote } from '../types';
import { NFSE_LOGO_PNG } from './danfseLogo';

export const consultaUrl = (chave: string) => `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${chave}`;

const block = (xml: string, name: string) => {
  const m = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`).exec(xml);
  return m ? m[1] : '';
};
const digits = (s: string) => s.replace(/\D/g, '');
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
const num = (v: string) => (v ? Number(v) : undefined);
const DASH = '-';
const or = (v: string | undefined) => (v && v.trim() ? v : DASH);
const brl = (v: number | undefined) => (v === undefined ? DASH : money(v).replace(/ /g, ' '));
const brlZero = (v: number | undefined) => (v ? brl(v) : DASH);
const pctTxt = (v: number | undefined) => (v === undefined ? DASH : `${v.toFixed(2).replace('.', ',')}%`);

/** 2026-12-04T15:18:13-03:00 → 04/12/2026 15:18:13 (hora do próprio documento). */
const dataHora = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}:\d{2}))?/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}` : ''}` : DASH;
};
const fone = (s: string) => {
  const d = digits(s);
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  return or(s);
};
const cep = (s: string) => { const d = digits(s); return d.length === 8 ? `${d.slice(0, 2)}.${d.slice(2, 5)}-${d.slice(5)}` : or(s); };
const ibge = (s: string) => { const d = digits(s); return d.length === 7 ? `${d.slice(0, 2)}.${d.slice(2)}` : or(s); };
const tribNac = (s: string) => { const d = digits(s); return d.length === 6 ? `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4)}` : or(s); };
const nbs = (s: string) => { const d = digits(s); return d.length === 9 ? `${d[0]}.${d.slice(1, 5)}.${d.slice(5, 7)}.${d.slice(7)}` : or(s); };

const UF: Record<string, string> = {
  '11': 'RO', '12': 'AC', '13': 'AM', '14': 'RR', '15': 'PA', '16': 'AP', '17': 'TO', '21': 'MA', '22': 'PI', '23': 'CE', '24': 'RN',
  '25': 'PB', '26': 'PE', '27': 'AL', '28': 'SE', '29': 'BA', '31': 'MG', '32': 'ES', '33': 'RJ', '35': 'SP', '41': 'PR', '42': 'SC',
  '43': 'RS', '50': 'MS', '51': 'MT', '52': 'GO', '53': 'DF'
};
const ufDe = (cMun: string) => UF[digits(cMun).slice(0, 2)] || '';

const SIMPLES: Record<string, string> = {
  '1': 'Não Optante',
  '2': 'Optante - Microempreendedor Individual (MEI)',
  '3': 'Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)'
};
const REGIME_SN: Record<string, string> = {
  '1': 'Regime de apuração dos tributos federais e municipal pelo Simples Nacional',
  '2': 'Regime de apuração dos tributos federais pelo SN e o ISSQN pela NFS-e conforme respectiva legislação municipal do tributo',
  '3': 'Regime de apuração dos tributos federais e municipal pela NFS-e conforme respectivas legislações federal e municipal de cada tributo'
};
const TRIB_ISSQN: Record<string, string> = { '1': 'Operação Tributável', '2': 'Imunidade', '3': 'Exportação de serviço', '4': 'Não Incidência' };
const RET_ISSQN: Record<string, string> = { '1': 'Não Retido', '2': 'Retido pelo Tomador', '3': 'Retido pelo Intermediário' };
const RET_PISCOFINS: Record<string, string> = { '0': 'PIS/COFINS/CSLL Não Retidos', '1': 'PIS/COFINS/CSLL Retidos' };
const EMITENTE: Record<string, string> = { '1': 'Prestador', '2': 'Tomador', '3': 'Intermediário' };

interface Parte { nome: string; doc: string; im: string; fone: string; email: string; municipio: string; ibgeCep: string; endereco: string }

export interface DanfseData {
  chave: string; numero: string; competencia: string; emissaoNfse: string;
  nDps: string; serie: string; emissaoDps: string; emitente: string; situacao: string; finalidade: string;
  municipioEmissor: string; ambGer: string; tpAmb: string; ambiente: 1 | 2;
  prest: Parte & { simples: string; regimeSN: string };
  toma?: Parte;
  serv: { codigo: string; nbs: string; local: string; descTrib: string; descricao: string };
  iss: { tipo: string; incidencia: string; bc: string; aliquota: string; retencao: string; apurado: string };
  fed: { irrf: string; cp: string; contribRetidas: string; pis: string; cofins: string; descContrib: string };
  ibscbs: {
    cstClass: string; operacao: string; bc: string; redAliq: string; aliqIbs: string;
    efetMun: string; vMun: string; efetUf: string; vUf: string; vIbs: string; pCbs: string; efetCbs: string; vCbs: string;
  };
  totais: { servico: string; descIncond: string; descCond: string; retencoes: string; liquido: string; ibscbs: string; liquidoIbscbs: string };
  info: string[];
}

/** Lê do XML autorizado da NFS-e tudo o que o DANFSe mostra, já formatado. */
export function danfseData(xml: string, ambiente: 1 | 2, cancelada = false): DanfseData {
  const inf = block(xml, 'infNFSe');
  const emit = block(inf, 'emit');
  const dps = block(xml, 'infDPS');
  const prest = block(dps, 'prest');
  const toma = block(dps, 'toma');
  const enderEmit = block(emit, 'enderNac');
  const endToma = block(toma, 'end');
  const valNfse = block(inf, 'valores');
  const valDps = block(dps, 'valores');
  const tribMun = block(valDps, 'tribMun');
  const tribFed = block(valDps, 'tribFed');
  const piscofins = block(tribFed, 'piscofins');
  const idm = /<infNFSe[^>]*\sId="NFS([0-9A-Za-z]{44,60})"/.exec(xml);

  const cMunEmit = xmlText(enderEmit, 'cMun') || xmlText(dps, 'cLocEmi');
  const locais: Record<string, string> = {};
  const nomeLocal = (c: string, nome: string) => { if (c && nome) locais[digits(c)] = nome; };
  nomeLocal(cMunEmit, xmlText(inf, 'xLocEmi'));
  nomeLocal(xmlText(dps, 'cLocPrestacao'), xmlText(inf, 'xLocPrestacao'));
  nomeLocal(xmlText(inf, 'cLocIncid'), xmlText(inf, 'xLocIncid'));
  /** Nome / UF de um município pelo IBGE (o XML só traz nomes dos locais da nota). */
  const munUf = (c: string, sep = ' / ') => (c ? `${locais[digits(c)] || c}${sep}${ufDe(c) || DASH}` : DASH);
  const endereco = (e: string) => squash([xmlText(e, 'xLgr'), xmlText(e, 'nro'), xmlText(e, 'xCpl'), xmlText(e, 'xBairro')].filter(Boolean).join(', '));
  const docDe = (x: string) => { const d = xmlText(x, 'CNPJ') || xmlText(x, 'CPF'); return d ? formatDoc(d) : or(xmlText(x, 'NIF')); };

  const cMunToma = xmlText(endToma, 'cMun');
  const vServ = num(xmlText(valDps, 'vServ'));
  const vLiq = num(xmlText(valNfse, 'vLiq'));
  const issRetido = ['2', '3'].includes(xmlText(tribMun, 'tpRetISSQN'));
  const vISS = num(xmlText(valNfse, 'vISSQN'));
  const vIRRF = num(xmlText(tribFed, 'vRetIRRF'));
  const vCP = num(xmlText(tribFed, 'vRetCP'));
  const vCSLL = num(xmlText(tribFed, 'vRetCSLL'));
  const tpRetPC = xmlText(piscofins, 'tpRetPisCofins');
  const pcRetido = tpRetPC === '1';
  const vPis = num(xmlText(piscofins, 'vPis'));
  const vCofins = num(xmlText(piscofins, 'vCofins'));
  const contribRetidas = (vCSLL || 0) + (pcRetido ? (vPis || 0) + (vCofins || 0) : 0);
  const retencoes = num(xmlText(valNfse, 'vTotalRet')) ?? ((issRetido ? vISS || 0 : 0) + (vIRRF || 0) + (vCP || 0) + contribRetidas);
  const ibscbs = block(dps, 'IBSCBS');
  const ibsNfse = block(inf.replace(/<DPS[\s\S]*/, ''), 'IBSCBS');
  const cLocIbs = xmlText(ibsNfse, 'cLocalidadeIncid');
  // Valores do IBS/CBS calculados pela Sefin (grupo IBSCBS da NFS-e), quando houver.
  const ibsVal = block(ibsNfse, 'valores');
  const ibsUf = block(ibsVal, 'uf');
  const ibsMun = block(ibsVal, 'mun');
  const ibsFed = block(ibsVal, 'fed');
  const totC = block(ibsNfse, 'totCIBS');
  const vIbsTot = num(xmlText(block(totC, 'gIBS'), 'vIBSTot'));
  const vCbs = num(xmlText(block(totC, 'gCBS'), 'vCBS'));
  const totIbsCbs = (vIbsTot || 0) + (vCbs || 0);
  const vTotNF = num(xmlText(totC, 'vTotNF'));
  const p = (x: string, t: string) => pctTxt(num(xmlText(x, t)));
  const locPrest = xmlText(dps, 'cLocPrestacao');

  const totTrib = block(valDps, 'totTrib');
  const vTot = block(totTrib, 'vTotTrib');
  const pTot = block(totTrib, 'pTotTrib');
  const aprox = (campo: string) => (vTot ? brl(num(xmlText(vTot, `vTotTrib${campo}`))) : pTot ? pctTxt(num(xmlText(pTot, `pTotTrib${campo}`))) : DASH);
  const infComp = squash(xmlText(dps, 'xInfComp'));
  const finNFSe = xmlText(dps, 'finNFSe');

  return {
    chave: idm ? idm[1] : '', numero: or(xmlText(inf, 'nNFSe')), competencia: dataHora(xmlText(dps, 'dCompet')), emissaoNfse: dataHora(xmlText(inf, 'dhProc')),
    nDps: or(xmlText(dps, 'nDPS')), serie: or(xmlText(dps, 'serie')), emissaoDps: dataHora(xmlText(dps, 'dhEmi')),
    emitente: EMITENTE[xmlText(dps, 'tpEmit')] || DASH,
    situacao: cancelada ? 'NFS-e Cancelada' : 'NFS-e Gerada',
    finalidade: finNFSe === '0' ? 'NFS-e regular' : DASH,
    municipioEmissor: munUf(cMunEmit, ' - '), ambGer: or(xmlText(inf, 'ambGer')), tpAmb: or(xmlText(dps, 'tpAmb')), ambiente,
    prest: {
      nome: or(xmlText(emit, 'xNome')), doc: docDe(emit), im: or(xmlText(emit, 'IM') || xmlText(prest, 'IM')),
      fone: fone(xmlText(emit, 'fone')), email: or(xmlText(emit, 'email')), municipio: munUf(cMunEmit),
      ibgeCep: `${ibge(cMunEmit)} / ${cep(xmlText(enderEmit, 'CEP'))}`, endereco: or(endereco(enderEmit)),
      simples: SIMPLES[xmlText(prest, 'opSimpNac')] || DASH, regimeSN: REGIME_SN[xmlText(prest, 'regApTribSN')] || DASH
    },
    toma: toma ? {
      nome: or(xmlText(toma, 'xNome')), doc: docDe(toma), im: or(xmlText(toma, 'IM')), fone: fone(xmlText(toma, 'fone')),
      email: or(xmlText(toma, 'email')), municipio: munUf(cMunToma),
      ibgeCep: cMunToma || xmlText(endToma, 'CEP') ? `${ibge(cMunToma)} / ${cep(xmlText(endToma, 'CEP'))}` : DASH,
      endereco: or(endereco(endToma))
    } : undefined,
    serv: {
      codigo: `${tribNac(xmlText(dps, 'cTribNac'))} / ${or(xmlText(dps, 'cTribMun'))}`, nbs: nbs(xmlText(dps, 'cNBS')),
      local: locPrest ? `${munUf(locPrest)} / ${DASH}` : or(xmlText(dps, 'cPaisPrestacao')),
      descTrib: squash(xmlText(inf, 'xTribNac')), descricao: or(squash(xmlText(dps, 'xDescServ')))
    },
    iss: {
      tipo: TRIB_ISSQN[xmlText(tribMun, 'tribISSQN')] || DASH,
      incidencia: xmlText(inf, 'cLocIncid') ? `${munUf(xmlText(inf, 'cLocIncid'))} / ${DASH}` : DASH,
      bc: brl(num(xmlText(valNfse, 'vBC'))), aliquota: pctTxt(num(xmlText(valNfse, 'pAliqAplic'))),
      retencao: RET_ISSQN[xmlText(tribMun, 'tpRetISSQN')] || DASH, apurado: brl(vISS)
    },
    fed: {
      irrf: brlZero(vIRRF), cp: brlZero(vCP), contribRetidas: brlZero(contribRetidas),
      pis: pcRetido ? DASH : brlZero(vPis), cofins: pcRetido ? DASH : brlZero(vCofins),
      descContrib: tpRetPC ? `${tpRetPC} - ${RET_PISCOFINS[tpRetPC] || 'Ver XML'}` : DASH
    },
    ibscbs: {
      cstClass: `${or(xmlText(ibscbs, 'CST'))} / ${or(xmlText(ibscbs, 'cClassTrib'))}`,
      operacao: `${or(xmlText(ibscbs, 'cIndOp'))} / ${cLocIbs ? ibge(cLocIbs) : DASH} / ${or(xmlText(ibsNfse, 'xLocalidadeIncid'))} / ${cLocIbs ? ufDe(cLocIbs) || DASH : DASH}`,
      bc: brl(num(xmlText(ibsVal, 'vBC'))),
      redAliq: `${p(ibsUf, 'pRedAliqUF')} / ${p(ibsMun, 'pRedAliqMun')} / ${p(ibsFed, 'pRedAliqCBS')}`,
      aliqIbs: `${p(ibsUf, 'pIBSUF')} / ${p(ibsMun, 'pIBSMun')}`,
      efetMun: p(ibsMun, 'pAliqEfetMun'), vMun: brl(num(xmlText(block(totC, 'gIBSMunTot'), 'vIBSMun'))),
      efetUf: p(ibsUf, 'pAliqEfetUF'), vUf: brl(num(xmlText(block(totC, 'gIBSUFTot'), 'vIBSUF'))),
      vIbs: brl(vIbsTot), pCbs: p(ibsFed, 'pCBS'), efetCbs: p(ibsFed, 'pAliqEfetCBS'), vCbs: brl(vCbs)
    },
    totais: {
      servico: brl(vServ), descIncond: brlZero(num(xmlText(valDps, 'vDescIncond'))), descCond: brlZero(num(xmlText(valDps, 'vDescCond'))),
      retencoes: brlZero(retencoes), liquido: brl(vLiq), ibscbs: brl(totIbsCbs), liquidoIbscbs: brl(vTotNF ?? (vLiq === undefined ? undefined : vLiq + totIbsCbs))
    },
    info: [
      ...(infComp ? [`Inf. Cont.: ${infComp}`] : []),
      `Totais aproximados dos Tributos cfe. Lei n° 12.741/2012: Federais: ${aprox('Fed')}; Estaduais: ${aprox('Est')}; Municipais: ${aprox('Mun')};`
    ]
  };
}

// --- leiaute (mm, A4), igual ao DANFSe v2.0 do Emissor Nacional ---
const COL = [3, 54, 105, 156];
const PAD = 1.2;
const RIGHT = 207;
const ROW = 6.7;
const GREY = 242;

export async function danfsePdf(n: NfseNote): Promise<jsPDF> {
  if (!n.nfseXmlGz) throw new Error('Esta nota não tem o XML autorizado.');
  const d = danfseData(await gunzipB64(n.nfseXmlGz), n.ambiente, n.status === 'cancelada');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const PT = 25.4 / 72;
  doc.setTextColor(0);
  doc.setDrawColor(0);

  const font = (bold: boolean, size: number) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); };
  /** Corta o texto na largura com "..." (como o DANFSe oficial). */
  const fit = (t: string, w: number) => {
    if (doc.getTextWidth(t) <= w) return t;
    let s = t;
    while (s.length > 1 && doc.getTextWidth(`${s}...`) > w) s = s.slice(0, -1);
    return `${s.trimEnd()}...`;
  };
  const text = (t: string, x: number, y: number, bold: boolean, size: number, w = RIGHT - x - PAD) => { font(bold, size); doc.text(fit(t, w), x, y); };
  const hline = (y: number, x1 = COL[0], x2 = RIGHT) => { doc.setLineWidth(0.5 * PT); doc.line(x1, y, x2, y); };
  const grey = (x: number, y: number, w: number, h: number) => { doc.setFillColor(GREY, GREY, GREY); doc.rect(x, y, w, h, 'F'); };
  /** Célula: rótulo (6 negrito) e valor (7 normal); span = colunas ocupadas. */
  const cell = (col: number, top: number, label: string, value: string, span = 1) => {
    const x = COL[col] + PAD;
    const w = (col + span >= COL.length ? RIGHT : COL[col + span]) - COL[col] - 2 * PAD;
    text(label, x, top + 2.1, true, 6, w);
    text(value, x, top + 4.8, false, 7, w);
  };
  /** Seção com título na 1ª coluna (fundo cinza) e linhas de células. */
  const section = (top: number, title: string, rows: Array<Array<[number, string, string, number?]>>) => {
    grey(COL[0], top + 0.1, COL[1] - COL[0], ROW);
    hline(top);
    text(title, COL[0] + PAD, top + 2.4, true, 7, COL[1] - COL[0] - 2 * PAD);
    rows.forEach((r, i) => r.forEach(([col, label, value, span]) => cell(col, top + ROW * i, label, value, span)));
    return top + ROW * rows.length + 0.3;
  };
  const centered = (top: number, t: string) => { hline(top); text(t, 105 - (font(false, 7), doc.getTextWidth(t)) / 2, top + 2.3, false, 7); return top + 2.95; };

  // moldura
  doc.setLineWidth(1 * PT);
  doc.rect(1.8, 1.8, 206.3, 293.5);

  // cabeçalho
  grey(3, 2, 51, 12); grey(54, 2, 102, 12); grey(156, 2, 51, 12);
  doc.addImage(NFSE_LOGO_PNG, 'PNG', 4.2, 3.6, 40.8, 8.1);
  font(true, 9);
  doc.text('DANFSe v2.0', 105, 7.3, { align: 'center' });
  doc.text('Documento Auxiliar da NFS-e', 105, 11.0, { align: 'center' });
  text(`Município: ${d.municipioEmissor}`, 157.2, 6.6, false, 8);
  text(`Ambiente Gerador: ${d.ambGer}`, 157.2, 9.2, false, 6);
  text(`Tipo de Ambiente: ${d.tpAmb}`, 157.2, 11.5, false, 6);
  hline(14.1);

  // chave, números e datas (rótulos 7 negrito)
  const big = (x: number, y: number, label: string, value: string) => { text(label, x, y, true, 7, 49); text(value, x, y + 2.8, false, 7, 150); };
  big(4.2, 18.0, 'CHAVE DE ACESSO DA NFS-e', d.chave);
  grey(3, 37.1, 51, 7.1);
  const ids: Array<[string, string, string, string, string, string]> = [
    ['NÚMERO DA NFS-e', d.numero, 'COMPETÊNCIA DA NFS-e', d.competencia, 'DATA E HORA DA EMISSÃO DA NFS-e', d.emissaoNfse],
    ['NÚMERO DA DPS', d.nDps, 'SÉRIE DA DPS', d.serie, 'DATA E HORA DA EMISSÃO DA DPS', d.emissaoDps],
    ['EMITENTE DA NFS-e', d.emitente, 'SITUAÇÃO DA NFS-e', d.situacao, 'FINALIDADE', d.finalidade]
  ];
  ids.forEach((r, i) => {
    const y = 25.1 + 7.15 * i;
    for (let c = 0; c < 3; c++) { text(r[c * 2], COL[c] + PAD, y, true, 7, 49); text(r[c * 2 + 1], COL[c] + PAD, y + 2.8, false, 7, 49); }
  });
  const qr = await QRCode.toDataURL(consultaUrl(d.chave), { margin: 0, width: 300, errorCorrectionLevel: 'M' });
  doc.addImage(qr, 'PNG', 173.6, 15.8, 15.9, 15.9);
  ['A autenticidade desta NFS-e pode ser verificada', 'pela leitura deste código QR ou pela consulta da', 'chave de acesso no portal nacional da NFS-e']
    .forEach((t, i) => text(t, 157.2, 34.4 + 2.4 * i, false, 6, 50));

  // prestador
  const p = d.prest;
  let y = section(44.3, 'PRESTADOR / FORNECEDOR', [
    [[1, 'CNPJ / CPF / NIF', p.doc], [2, 'Indicador Municipal (Inscrição)', p.im], [3, 'Telefone', p.fone]],
    [[0, 'Nome / Nome Empresarial', p.nome, 2], [2, 'Município / Sigla UF', p.municipio], [3, 'Código IBGE / CEP', p.ibgeCep]],
    [[0, 'Endereço', p.endereco, 2], [2, 'E-mail', p.email, 2]],
    [[0, 'Simples Nacional na Data de Competência', p.simples], [1, 'Regime de Apuração Tributária pelo SN', p.regimeSN, 3]]
  ]);

  // tomador
  const t = d.toma;
  y = t ? section(y, 'TOMADOR / ADQUIRENTE', [
    [[1, 'CNPJ / CPF / NIF', t.doc], [2, 'Indicador Municipal (Inscrição)', t.im], [3, 'Telefone', t.fone]],
    [[0, 'Nome / Nome Empresarial', t.nome, 2], [2, 'Município / Sigla UF', t.municipio], [3, 'Código IBGE / CEP', t.ibgeCep]],
    [[0, 'Endereço', t.endereco, 2], [2, 'E-mail', t.email, 2]]
  ]) : centered(y, 'TOMADOR / ADQUIRENTE NÃO IDENTIFICADO NA NFS-e');
  y = centered(y, 'DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');
  y = centered(y, 'INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');

  // serviço (a descrição quebra em linhas e empurra o resto)
  const sTop = y;
  section(sTop, 'SERVIÇO PRESTADO', [[[1, 'Código de Tributação Nacional/Municipal', d.serv.codigo], [2, 'Código da NBS', d.serv.nbs], [3, 'Local da Prestação / Sigla UF / País', d.serv.local]]]);
  text(d.serv.descTrib || DASH, COL[0] + PAD, sTop + 9.1, false, 7);
  text('Descrição do Serviço', COL[0] + PAD, sTop + 13.1, true, 6);
  font(false, 7);
  const desc = doc.splitTextToSize(d.serv.descricao, RIGHT - COL[0] - 2 * PAD) as string[];
  doc.text(desc, COL[0] + PAD, sTop + 15.8, { lineHeightFactor: 1.15 });
  y = sTop + 17.9 + (desc.length - 1) * 2.84;

  y = section(y, 'TRIBUTAÇÃO MUNICIPAL (ISSQN)', [
    [[1, 'Tipo de Tributação do ISSQN', d.iss.tipo], [2, 'Município / Sigla UF / País de Incidência do ISSQN', d.iss.incidencia, 2]],
    [[0, 'BC ISSQN', d.iss.bc], [1, 'Alíquota Aplicada', d.iss.aliquota], [2, 'Retenção do ISSQN', d.iss.retencao], [3, 'ISSQN Apurado', d.iss.apurado]]
  ]);
  y = section(y, 'TRIBUTAÇÃO FEDERAL (EXCETO CBS)', [
    [[1, 'IRRF', d.fed.irrf], [2, 'Contribuição Previdenciária - Retida', d.fed.cp], [3, 'Contribuições Sociais - Retidas', d.fed.contribRetidas]],
    [[0, 'PIS - Débito Apuração Própria', d.fed.pis], [1, 'COFINS - Débito Apuração Própria', d.fed.cofins], [2, 'Descrição Contrib. Sociais - Retidas', d.fed.descContrib, 2]]
  ]);
  y = section(y, 'TRIBUTAÇÃO IBS/CBS', [
    [[1, 'CST / cClassTrib', d.ibscbs.cstClass], [2, 'Indicador de Operação / Código IBGE Incidência / Município Incidência / Sigla UF', d.ibscbs.operacao, 2]],
    [[0, 'Exclusões e Reduções da Base de Cálculo', 'R$ 0,00'], [1, 'Base de Cálculo Após Exclusões e Reduções', d.ibscbs.bc], [2, 'Red. Alíquota IBS / Red. Alíquota CBS', d.ibscbs.redAliq], [3, 'Alíquota - IBS UF / IBS Mun', d.ibscbs.aliqIbs]],
    [[0, 'Alíq. Efetiva Municipal - IBS', d.ibscbs.efetMun], [1, 'Valor Apurado Municipal - IBS', d.ibscbs.vMun], [2, 'Alíq. Efetiva Estadual - IBS', d.ibscbs.efetUf], [3, 'Valor Apurado Estadual - IBS', d.ibscbs.vUf]],
    [[0, 'Valor Total Apurado - IBS', d.ibscbs.vIbs], [1, 'Alíquota - CBS', d.ibscbs.pCbs], [2, 'Alíquota Efetiva - CBS', d.ibscbs.efetCbs], [3, 'Valor Total Apurado - CBS', d.ibscbs.vCbs]]
  ]);
  const vTop = y;
  grey(COL[3], vTop + ROW + 0.1, RIGHT - COL[3], ROW);
  y = section(vTop, 'VALOR TOTAL DA NFS-e', [
    [[1, 'VALOR DA OPERAÇÃO / SERVIÇO', d.totais.servico], [2, 'Desconto Incondicionado', d.totais.descIncond], [3, 'Desconto Condicionado', d.totais.descCond]],
    [[0, 'Total das Retenções (ISSQN / Federais)', d.totais.retencoes], [1, 'VALOR LÍQUIDO DA NFS-e', d.totais.liquido], [2, 'Total do IBS/CBS', d.totais.ibscbs], [3, 'VALOR LÍQUIDO DA NFS-e + IBS/CBS', d.totais.liquidoIbscbs]]
  ]);
  hline(y);

  // informações complementares
  text('INFORMAÇÕES COMPLEMENTARES', COL[0] + PAD, y + 2.4, true, 7);
  font(false, 7);
  const info = d.info.flatMap((l) => doc.splitTextToSize(l, RIGHT - COL[0] - 2 * PAD) as string[]);
  const maxLinhas = Math.floor((278 - (y + 6.7)) / 2.8) + 1;
  info.slice(0, maxLinhas).forEach((l, i) => doc.text(l, COL[0] + PAD, y + 6.7 + 2.8 * i));

  // canhoto
  doc.setLineWidth(1 * PT);
  doc.rect(3.2, 280.8, 51, 7.0); doc.rect(54.2, 280.8, 51, 7.0); doc.rect(105.2, 280.8, 102, 7.0);
  text('DATA CIENTIFICAÇÃO:', 4.6, 282.9, true, 6, 48);
  text('IDENTIFICAÇÃO E ASSINATURA', 55.6, 282.9, true, 6, 48);
  text('N° NFS-e / CHAVE NFS-e', 106.6, 282.9, true, 6, 99);
  text(`${d.numero} / ${d.chave}`, 106.6, 285.6, false, 7, 99);

  if (n.status === 'cancelada') stamp(doc, 'NFS-e CANCELADA');
  else if (d.ambiente === 2) stamp(doc, 'SEM VALOR FISCAL — HOMOLOGAÇÃO');
  return doc;
}

function stamp(doc: jsPDF, text: string) {
  const W = doc.internal.pageSize.getWidth();
  doc.setTextColor(220, 38, 38);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.text(text, W / 2, 160, { align: 'center', angle: 20 });
  doc.setTextColor(0);
}
