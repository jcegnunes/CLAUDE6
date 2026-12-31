/** PDFs do módulo Gestão: proposta/orçamento e recibo de diárias. */
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { bankDetailsLines, dateBr, docTotals, paymentTermText, lineKind, lineTotal, payrollTotals, money, quoteExpiry, dailyLogTotal, formatDoc, PAYMENT_LABEL } from './rules';
import { getSettings, host, active, quoteNormas, saleLabel } from './repository';
import type { Payroll, Quote, Worker } from './types';
import { quotePdfCompleta } from './pdfCompleta';
import { quotePdfSimples } from './pdfSimples';
import { openBlob } from './fileOut';
import { notifyError } from './views/ui';

const NAVY: [number, number, number] = [10, 37, 64];

function header(doc: jsPDF, title: string, numero: string): number {
  const s = getSettings().empresa;
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, w, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(s.nome || 'Sua empresa', 14, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const info = [s.razaoSocial, s.documento && `CNPJ/CPF ${formatDoc(s.documento)}`].filter(Boolean).join(' · ');
  const contact = [s.endereco, s.cidade, s.telefone, s.email].filter(Boolean).join(' · ');
  if (info) doc.text(info, 14, 16.5);
  if (contact) doc.text(contact, 14, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(title, w - 14, 11, { align: 'right' });
  doc.setFontSize(9);
  doc.text(numero, w - 14, 17, { align: 'right' });
  doc.setTextColor(30, 41, 59);
  return 34;
}

function footer(doc: jsPDF): void {
  const pages = doc.getNumberOfPages();
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(7);
    doc.setTextColor(120, 130, 140);
    doc.text(`Página ${i} de ${pages}`, w - 14, h - 8, { align: 'right' });
    doc.text(`Gerado em ${new Date().toLocaleString('pt-BR')}`, 14, h - 8);
  }
}

function block(doc: jsPDF, y: number, title: string, text: string): number {
  if (!text?.trim()) return y;
  const w = doc.internal.pageSize.getWidth();
  const lines = doc.splitTextToSize(text, w - 28);
  if (y + 10 + lines.length * 4 > doc.internal.pageSize.getHeight() - 20) { doc.addPage(); y = 20; }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(title, 14, y);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.text(lines, 14, y + 5);
  return y + 8 + lines.length * 4;
}

export function quotePdf(q: Quote): jsPDF {
  const doc = q.modeloProposta === 'completa' ? quotePdfCompleta(q) : quotePdfSimples(q);
  if (q.aprovacaoCliente?.decisao === 'aprovado') approvalPage(doc, q);
  return doc;
}

/** Última página: registro da aprovação assinada pelo cliente no link. */
function approvalPage(doc: jsPDF, q: Quote): void {
  const a = q.aprovacaoCliente!;
  doc.addPage();
  const w = doc.internal.pageSize.getWidth();
  let y = 24;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(6, 95, 70);
  doc.text('APROVAÇÃO DA PROPOSTA', 14, y);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(30, 41, 59);
  y += 10;
  const quando = new Date(a.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Sao_Paulo' });
  const linhas = [
    `Proposta ${q.numero} aprovada eletronicamente pelo cliente, pelo link de aprovação.`,
    `Assinado por: ${a.nome}${a.documento ? ` — ${formatDoc(a.documento)}` : ''}`,
    ...(a.email ? [`E-mail: ${a.email}`] : []),
    `Data e hora: ${quando} (horário de Brasília)`,
    ...(a.ip ? [`Endereço IP: ${a.ip}`] : [])
  ];
  linhas.forEach(l => { doc.text(doc.splitTextToSize(l, w - 28), 14, y); y += 6; });
  if (a.assinatura && /^data:image\/png/.test(a.assinatura)) {
    try {
      const p = doc.getImageProperties(a.assinatura);
      const k = Math.min(90 / p.width, 35 / p.height);
      y += 4;
      doc.addImage(a.assinatura, 'PNG', 14, y, p.width * k, p.height * k);
      y += p.height * k + 2;
    } catch { /* assinatura ilegível: fica só o registro */ }
  }
  doc.line(14, y, 104, y);
  doc.setFontSize(8);
  doc.text(a.nome, 14, y + 4);
  y += 14;
  doc.setTextColor(100, 116, 139);
  doc.text(doc.splitTextToSize(`Código de conferência da proposta aprovada (SHA-256 do resumo e do PDF enviados ao cliente): ${a.docHash}`, w - 28), 14, y);
  y += 8;
  if (a.navegador) doc.text(doc.splitTextToSize(`Aparelho/navegador: ${a.navegador}`, w - 28), 14, y);
  doc.setTextColor(0, 0, 0);
}

export function payrollPdf(p: Payroll, worker: Worker | undefined): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = header(doc, 'RECIBO DE DIÁRIAS', p.numero);
  const w = doc.internal.pageSize.getWidth();
  doc.setFontSize(9);
  doc.text([
    `Profissional: ${worker?.nome || '—'}${worker?.cpf ? ` — CPF ${formatDoc(worker.cpf)}` : ''}`,
    `Função: ${worker?.funcao || '—'}`,
    `Período: ${dateBr(p.periodoInicio)} a ${dateBr(p.periodoFim)}`,
    worker?.pix ? `PIX: ${worker.pix}` : ''
  ].filter(Boolean), 14, y);
  y += 20;
  const logs = active('dailyLogs').filter(l => p.logIds.includes(l.id)).sort((a, b) => a.data.localeCompare(b.data));
  const t = payrollTotals(logs);
  autoTable(doc, {
    startY: y,
    head: [['Data', 'Serviço / obra', 'Descrição', 'Qtd.', 'Diária', 'Transp.', 'Refeição', 'Outros', 'Desc.', 'Total']],
    body: logs.map(l => [dateBr(l.data), l.saleId ? saleLabel(l.saleId) : '—', l.descricao || '', l.quantidade.toLocaleString('pt-BR'), money(l.valorDiaria * l.quantidade), money(l.transporte || 0), money(l.refeicao || 0), money(l.adicionais), money(l.descontos), money(dailyLogTotal(l))]),
    foot: [
      ['', '', 'Subtotais', '', money(t.totalDiarias), money(t.totalTransporte), money(t.totalRefeicao), money(t.totalAdicionais), money(t.totalDescontos), ''],
      ['', '', '', '', '', '', '', '', 'TOTAL', money(p.total)]
    ],
    theme: 'grid',
    headStyles: { fillColor: NAVY },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    styles: { fontSize: 7.5, cellPadding: 1.6 },
    columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right' }, 9: { halign: 'right' } }
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  const empresa = getSettings().empresa.nome || 'a empresa';
  const txt = `Recebi de ${empresa} a importância de ${money(p.total)} referente às diárias de trabalho acima relacionadas (incluindo transporte de ${money(t.totalTransporte)} e refeição de ${money(t.totalRefeicao)}), no período de ${dateBr(p.periodoInicio)} a ${dateBr(p.periodoFim)}${p.formaPagamento ? `, pago via ${PAYMENT_LABEL[p.formaPagamento]}` : ''}, dando plena quitação.`;
  doc.setFontSize(9);
  doc.text(doc.splitTextToSize(txt, w - 28), 14, y);
  y += 30;
  doc.text(`${getSettings().empresa.cidade || ''}${getSettings().empresa.cidade ? ', ' : ''}${dateBr(p.pagoEm || new Date().toISOString().slice(0, 10))}`, 14, y - 10);
  doc.line(w / 2 - 45, y, w / 2 + 45, y);
  doc.setFontSize(8);
  doc.text(worker?.nome || 'Profissional', w / 2, y + 4, { align: 'center' });
  footer(doc);
  return doc;
}

export function openPdf(doc: jsPDF, fileName: string): void {
  // navegador: abre numa aba; APP: salva em Download e abre no leitor de PDF
  openBlob(doc.output('blob') as Blob, fileName).catch(e => notifyError(e, 'PDF'));
}
