/**
 * DANFSe (documento auxiliar da NFS-e) gerado no aparelho a partir do XML
 * autorizado: a API oficial de DANFSe foi desativada e o leiaute de referência
 * é o da NT 008. Esta versão traz os campos principais e o QR Code da consulta
 * pública; o documento fiscal é o XML.
 */
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { xmlText } from '../../../../supabase/functions/_shared/nfse/dps.ts';
import { gunzipB64 } from '../../../../supabase/functions/_shared/nfse/xmldsig.ts';
import { dateBr, formatDoc, money } from '../rules';
import type { NfseNote } from '../types';

export const consultaUrl = (chave: string) => `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${chave}`;

const block = (xml: string, name: string) => {
  const m = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`).exec(xml);
  return m ? m[1] : '';
};
const docIn = (xml: string) => xmlText(xml, 'CNPJ') || xmlText(xml, 'CPF');
const num = (v: string) => (v ? Number(v) : undefined);

export interface DanfseData {
  chave: string; numero: string; dps: string; serie: string; emissao: string; competencia: string; ambiente: 1 | 2;
  prest: { nome: string; doc: string; im: string; endereco: string; fone: string; email: string; simples: string };
  toma: { nome: string; doc: string; endereco: string; email: string };
  serv: { cTribNac: string; descTrib: string; cNBS: string; local: string; descricao: string; info: string };
  valores: { vServ?: number; vDesc?: number; vBC?: number; pAliq?: number; vISS?: number; retido: boolean; vLiq?: number; pTotTribSN?: number };
}

const SN: Record<string, string> = { '1': 'Não optante', '2': 'Optante — MEI', '3': 'Optante — ME/EPP' };

export function danfseData(xml: string, ambiente: 1 | 2): DanfseData {
  const inf = block(xml, 'infNFSe');
  const emit = block(inf, 'emit');
  const dps = block(xml, 'infDPS');
  const toma = block(dps, 'toma');
  const enderEmit = block(emit, 'enderNac') || block(emit, 'end');
  const endToma = block(toma, 'end');
  const valNfse = block(inf, 'valores');
  const valDps = block(dps, 'valores');
  const idm = /<infNFSe[^>]*\sId="NFS(\d{50})"/.exec(xml);
  return {
    chave: idm ? idm[1] : '', numero: xmlText(inf, 'nNFSe'), dps: xmlText(dps, 'nDPS'), serie: xmlText(dps, 'serie'),
    emissao: (xmlText(inf, 'dhProc') || xmlText(dps, 'dhEmi')), competencia: xmlText(dps, 'dCompet'), ambiente,
    prest: {
      nome: xmlText(emit, 'xNome'), doc: docIn(emit), im: xmlText(emit, 'IM'),
      endereco: [xmlText(enderEmit, 'xLgr'), xmlText(enderEmit, 'nro'), xmlText(enderEmit, 'xBairro'), xmlText(inf, 'xLocEmi'), xmlText(enderEmit, 'UF'), xmlText(enderEmit, 'CEP')].filter(Boolean).join(', '),
      fone: xmlText(emit, 'fone'), email: xmlText(emit, 'email'), simples: SN[xmlText(dps, 'opSimpNac')] || ''
    },
    toma: {
      nome: xmlText(toma, 'xNome'), doc: docIn(toma), email: xmlText(toma, 'email'),
      endereco: [xmlText(endToma, 'xLgr'), xmlText(endToma, 'nro'), xmlText(endToma, 'xBairro'), xmlText(endToma, 'CEP')].filter(Boolean).join(', ')
    },
    serv: {
      cTribNac: xmlText(dps, 'cTribNac'), descTrib: xmlText(inf, 'xTribNac'), cNBS: xmlText(dps, 'cNBS'),
      local: xmlText(inf, 'xLocPrestacao') || xmlText(dps, 'cLocPrestacao'), descricao: xmlText(dps, 'xDescServ'), info: xmlText(dps, 'xInfComp')
    },
    valores: {
      vServ: num(xmlText(valDps, 'vServ')), vDesc: num(xmlText(valDps, 'vDescIncond')), vBC: num(xmlText(valNfse, 'vBC')),
      pAliq: num(xmlText(valNfse, 'pAliqAplic') || xmlText(valDps, 'pAliq')), vISS: num(xmlText(valNfse, 'vISSQN')),
      retido: xmlText(valDps, 'tpRetISSQN') === '2', vLiq: num(xmlText(valNfse, 'vLiq')), pTotTribSN: num(xmlText(valDps, 'pTotTribSN'))
    }
  };
}

export async function danfsePdf(n: NfseNote): Promise<jsPDF> {
  if (!n.nfseXmlGz) throw new Error('Esta nota não tem o XML autorizado.');
  const d = danfseData(await gunzipB64(n.nfseXmlGz), n.ambiente);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const M = 10;
  let y = M;
  const line = (h: number) => { doc.setDrawColor(150); doc.rect(M, y, W - 2 * M, h); };
  const label = (t: string, x: number, yy: number) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); doc.setTextColor(90); doc.text(t.toUpperCase(), x, yy); };
  const value = (t: string, x: number, yy: number, maxW?: number, size = 8.5) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(size); doc.setTextColor(20);
    const parts = maxW ? doc.splitTextToSize(t || '—', maxW) : [t || '—'];
    doc.text(parts, x, yy);
    return parts.length;
  };

  // cabeçalho
  line(26);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(20);
  doc.text('DANFSe — Documento Auxiliar da NFS-e', M + 3, y + 7);
  doc.setFontSize(8); doc.setFont('helvetica', 'normal');
  doc.text('Padrão Nacional (Sefin Nacional)', M + 3, y + 11.5);
  label('Chave de acesso', M + 3, y + 17); value(d.chave.replace(/(\d{5})(?=\d)/g, '$1 '), M + 3, y + 21, undefined, 8);
  const qr = await QRCode.toDataURL(consultaUrl(d.chave), { margin: 0, width: 220 });
  doc.addImage(qr, 'PNG', W - M - 23, y + 2, 21, 21);
  y += 26;
  line(11);
  const cols = [M + 3, M + 45, M + 85, M + 125, M + 160];
  [['Número da NFS-e', d.numero], ['Emissão', d.emissao ? `${dateBr(d.emissao.slice(0, 10))} ${d.emissao.slice(11, 16)}` : ''], ['Competência', dateBr(d.competencia)], ['DPS (série/nº)', `${d.serie}/${d.dps}`], ['Ambiente', d.ambiente === 1 ? 'Produção' : 'Homologação']]
    .forEach(([l, v], i) => { label(l, cols[i], y + 4); value(v, cols[i], y + 8.5); });
  y += 11;

  const party = (title: string, p: { nome: string; doc: string; endereco: string; email: string }, extra: Array<[string, string]>) => {
    const h = 20;
    line(h);
    label(title, M + 3, y + 4);
    value(p.nome, M + 3, y + 8.5, 120, 9);
    label('CNPJ/CPF', M + 130, y + 4); value(formatDoc(p.doc), M + 130, y + 8.5);
    value([p.endereco, p.email].filter(Boolean).join(' · '), M + 3, y + 13, W - 2 * M - 6, 7.5);
    value(extra.filter(([, v]) => v).map(([l, v]) => `${l}: ${v}`).join(' · '), M + 3, y + 17.5, W - 2 * M - 6, 7.5);
    y += h;
  };
  party('Prestador / emitente', { nome: d.prest.nome, doc: d.prest.doc, endereco: d.prest.endereco, email: d.prest.email }, [['IM', d.prest.im], ['Fone', d.prest.fone], ['Simples Nacional', d.prest.simples]]);
  party('Tomador do serviço', d.toma, []);

  // serviço
  const descLines = doc.splitTextToSize(d.serv.descricao || '—', W - 2 * M - 6) as string[];
  const infoLines = d.serv.info ? doc.splitTextToSize(d.serv.info, W - 2 * M - 6) as string[] : [];
  const hServ = 16 + descLines.length * 3.8 + (infoLines.length ? 5 + infoLines.length * 3.4 : 0);
  line(hServ);
  label('Serviço', M + 3, y + 4);
  value(`${d.serv.cTribNac}${d.serv.descTrib ? ` — ${d.serv.descTrib}` : ''}${d.serv.cNBS ? ` · NBS ${d.serv.cNBS}` : ''}`, M + 3, y + 8.5, W - 2 * M - 6, 7.5);
  label('Local da prestação', M + 3, y + 12.5); value(d.serv.local, M + 33, y + 12.5, undefined, 7.5);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(20);
  doc.text(descLines, M + 3, y + 17);
  if (infoLines.length) {
    const yi = y + 17 + descLines.length * 3.8 + 1;
    label('Informações complementares', M + 3, yi);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(20);
    doc.text(infoLines, M + 3, yi + 4);
  }
  y += hServ;

  // valores
  line(16);
  const v = d.valores;
  const vals: Array<[string, string]> = [
    ['Valor do serviço', money(v.vServ)], ['Desconto incond.', money(v.vDesc || 0)], ['Base de cálculo', money(v.vBC ?? v.vServ)],
    ['Alíquota ISS', v.pAliq !== undefined ? `${v.pAliq.toFixed(2)}%` : '—'], [v.retido ? 'ISS retido' : 'ISS', v.vISS !== undefined ? money(v.vISS) : (v.retido ? '—' : 'no DAS (SN)')]
  ];
  vals.forEach(([l, t], i) => { label(l, cols[i], y + 4); value(t, cols[i], y + 8.5); });
  label('Valor líquido', cols[4], y + 12); doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(money(v.vLiq ?? n.valorLiquido), cols[4] + 22, y + 12.3);
  if (v.pTotTribSN !== undefined) { label('Tributos aprox. (SN)', M + 3, y + 13); value(`${v.pTotTribSN.toFixed(2)}%`, M + 32, y + 13.2, undefined, 7.5); }
  y += 16;

  doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100);
  doc.text(`Consulte a autenticidade em ${consultaUrl(d.chave)}`, M, y + 5);
  if (n.status === 'cancelada') stamp(doc, 'NFS-e CANCELADA');
  else if (d.ambiente === 2) stamp(doc, 'SEM VALOR FISCAL — HOMOLOGAÇÃO');
  return doc;
}

function stamp(doc: jsPDF, text: string) {
  const W = doc.internal.pageSize.getWidth();
  doc.setTextColor(220, 38, 38);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.text(text, W / 2, 150, { align: 'center', angle: 20 });
}
