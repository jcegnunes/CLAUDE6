/**
 * PDF do relatório de certificados emitidos (A4 paisagem): indicadores, totais
 * por empresa, por curso e por mês, e a lista dos certificados.
 * Mesmo cabeçalho/rodapé do relatório analítico (logos e cor do modelo do certificado).
 */
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { hardenPdfText } from '../../utils/safePdf';
import { saveDocLocally } from '../../utils/nativeFileSaver';
import { DielectricStorageService } from '../../services/syncEngine';
import type { CompanyLabInfo } from '../../types';
import { imageFormat, loadAssets } from './certificatePdf';
import {
  describeFilter, groupIssuedCertificates, ISSUED_COLUMNS, issuedReportFileName, issuedRow, summarizeIssued,
  type IssuedGroup, type IssuedReportFilter
} from './issuedReport';
import { todayIso } from './rules';
import type { TrainingCertificate } from './types';

type Rgb = [number, number, number];
const TEXT: Rgb = [30, 41, 59];
const MUTED: Rgb = [110, 120, 135];
const LIGHT: Rgb = [245, 247, 250];
const RED: Rgb = [214, 64, 69];

const W = 297;
const H = 210;
const M = 10.5;
const RIGHT = W - M;

export async function exportIssuedReport(
  certs: TrainingCertificate[],
  filter: IssuedReportFilter,
  company: CompanyLabInfo = DielectricStorageService.getCompanyInfo()
): Promise<void> {
  const doc = hardenPdfText(new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }));
  const assets = await loadAssets(company);
  const navy = assets.navy;
  const generatedAt = new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const subtitle = `${describeFilter(filter)}   ·   Gerado em ${generatedAt}`;

  const font = (size: number, style: 'normal' | 'bold' = 'normal', color: Rgb = TEXT) => {
    doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color);
  };
  const logo = (img: string, x: number, y: number, maxW: number, maxH: number, align: 'left' | 'right') => {
    if (!img) return 0;
    try {
      const p = doc.getImageProperties(img);
      const r = Math.min(maxW / p.width, maxH / p.height);
      const w = p.width * r; const h = p.height * r;
      doc.addImage(img, imageFormat(img), align === 'left' ? x : x - w, y + (maxH - h) / 2, w, h, undefined, 'FAST');
      return w;
    } catch { return 0; }
  };
  const header = () => {
    const lw = logo(assets.logo, M, 7, 26, 17, 'left');
    logo(assets.logo2, RIGHT, 8, 48, 13, 'right');
    const x = M + (lw ? lw + 6 : 0);
    font(16, 'bold', navy);
    doc.text('Relatório de certificados emitidos', x, 15.5);
    font(9, 'normal', MUTED);
    doc.text(subtitle, x, 21.5, { maxWidth: RIGHT - x - 52 });
    doc.setDrawColor(...TEXT); doc.setLineWidth(0.35);
    doc.line(M, 27, RIGHT, 27);
  };

  // ------------------------------------------------ indicadores
  header();
  const s = summarizeIssued(certs);
  const cards: Array<{ label: string; value: string; color: Rgb }> = [
    { label: 'CERTIFICADOS', value: String(s.total), color: navy },
    { label: 'COLABORADORES', value: String(s.participants), color: navy },
    { label: 'EMPRESAS', value: String(s.companies), color: navy },
    { label: 'CURSOS', value: String(s.courses), color: navy },
    ...(filter.includeCancelled ? [{ label: 'CANCELADOS', value: String(s.cancelled), color: RED }] : [])
  ];
  const gap = 3.2;
  const cardW = (RIGHT - M - gap * (cards.length - 1)) / cards.length;
  cards.forEach((c, i) => {
    const x = M + i * (cardW + gap);
    doc.setFillColor(...LIGHT); doc.roundedRect(x, 31, cardW, 15, 1.5, 1.5, 'F');
    doc.setFillColor(...c.color); doc.rect(x, 31, 1.1, 15, 'F');
    font(6.6, 'bold', [70, 80, 95]); doc.text(c.label, x + 4, 36);
    font(15, 'bold', TEXT); doc.text(c.value, x + 4, 43.3);
  });

  // ------------------------------------------------ totais (3 tabelas lado a lado)
  // até MAX_ROWS linhas por tabela (cabem na 1ª página); o resto vira "Demais (n)"
  const MAX_ROWS = 22;
  const capped = (groups: IssuedGroup[]): string[][] => {
    const rows = groups.map(g => [g.label, String(g.total), String(g.participants)]);
    if (rows.length <= MAX_ROWS) return rows;
    const rest = groups.slice(MAX_ROWS - 1);
    return [...rows.slice(0, MAX_ROWS - 1), [`Demais (${rest.length})`, String(rest.reduce((t, g) => t + g.total, 0)), '']];
  };
  const groupTable = (title: string, groups: IssuedGroup[], x: number, width: number, startY: number) => {
    autoTable(doc, {
      startY,
      margin: { left: x, right: W - x - width, top: 33, bottom: 14 },
      tableWidth: width,
      head: [[title, 'Certif.', 'Colab.']],
      body: capped(groups),
      styles: { fontSize: 7.2, cellPadding: 1.4, lineColor: [225, 229, 235], lineWidth: 0.15, textColor: TEXT, overflow: 'ellipsize' },
      headStyles: { fillColor: navy, textColor: 255, fontSize: 7.2 },
      alternateRowStyles: { fillColor: LIGHT },
      columnStyles: { 1: { cellWidth: 14, halign: 'right' }, 2: { cellWidth: 13, halign: 'right' } }
    });
    return (doc as any).lastAutoTable?.finalY || startY;
  };
  const colGap = 5;
  const colW = (RIGHT - M - 2 * colGap) / 3;
  let bottom = 51;
  ([['Por empresa', 'empresa'], ['Por curso', 'curso'], ['Por mês de emissão', 'mes']] as const).forEach(([title, by], i) => {
    doc.setPage(1);
    bottom = Math.max(bottom, groupTable(title, groupIssuedCertificates(certs, by), M + i * (colW + colGap), colW, 51));
  });
  // lista começa depois da tabela de totais mais longa
  doc.setPage(doc.getNumberOfPages());
  let y = bottom + 9;
  if (y > H - 40) { doc.addPage(); header(); y = 35; }

  // ------------------------------------------------ lista
  font(11, 'bold', navy);
  doc.text('Certificados', M, y);
  const today = todayIso();
  const headed = new Set(Array.from({ length: doc.getNumberOfPages() }, (_, i) => i + 1));
  autoTable(doc, {
    startY: y + 2.5,
    margin: { left: M, right: M, top: 33, bottom: 14 },
    head: [ISSUED_COLUMNS],
    body: certs.map(c => issuedRow(c, today)),
    styles: { fontSize: 7.3, cellPadding: 1.6, lineColor: [225, 229, 235], lineWidth: 0.15, textColor: TEXT, valign: 'middle' },
    headStyles: { fillColor: navy, textColor: 255, fontSize: 7.3 },
    alternateRowStyles: { fillColor: LIGHT },
    columnStyles: { 1: { cellWidth: 25 }, 4: { cellWidth: 26 }, 5: { cellWidth: 18 }, 6: { cellWidth: 22 }, 7: { cellWidth: 22 } },
    didParseCell: d => {
      if (d.section === 'body' && d.column.index === 7 && d.cell.raw === 'Cancelado') d.cell.styles.textColor = RED;
    },
    // cabeçalho nas páginas novas da lista (as anteriores já têm)
    didDrawPage: () => { const n = doc.getCurrentPageInfo().pageNumber; if (!headed.has(n)) { headed.add(n); header(); } }
  });
  if (!certs.length) { font(8, 'normal', MUTED); doc.text('Nenhum certificado emitido com estes filtros.', M, ((doc as any).lastAutoTable?.finalY || y) + 6); }

  // ------------------------------------------------ rodapé
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(225, 229, 235); doc.setLineWidth(0.2);
    doc.line(M, H - 9, RIGHT, H - 9);
    font(6.5, 'normal', MUTED);
    doc.text(`${company.name || ''}${company.name ? '   ·   ' : ''}Certificados de treinamento emitidos`, M, H - 5.5);
    doc.text(`Página ${p} de ${pages}`, RIGHT, H - 5.5, { align: 'right' });
  }

  const filename = issuedReportFileName(filter, 'pdf');
  await saveDocLocally(doc, filename, filename.replace(/\.pdf$/, ''), 'outro');
}
