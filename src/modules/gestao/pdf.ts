/** PDFs do módulo Gestão: proposta/orçamento e recibo de diárias. */
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { bankDetailsLines, dateBr, docTotals, paymentTermText, lineKind, lineTotal, payrollTotals, money, quoteExpiry, dailyLogTotal, formatDoc, PAYMENT_LABEL } from './rules';
import { getSettings, host, active, quoteNormas, saleLabel } from './repository';
import type { Payroll, Quote, Worker } from './types';
import { quotePdfCompleta } from './pdfCompleta';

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
  if (q.modeloProposta === 'completa') return quotePdfCompleta(q);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = header(doc, 'PROPOSTA COMERCIAL', q.numero);
  const c = host.findClient(q.clientId);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold'); doc.text('Cliente', 14, y);
  doc.setFont('helvetica', 'normal');
  const cl = [c?.razaoSocial || c?.nomeFantasia || '—', c?.documento && formatDoc(c.documento), c?.responsavel && `A/C ${c.responsavel}`, [c?.endereco, c?.cidade, c?.estado].filter(Boolean).join(', '), [c?.telefone, c?.email].filter(Boolean).join(' · ')].filter(Boolean) as string[];
  doc.text(cl, 14, y + 5);
  const w = doc.internal.pageSize.getWidth();
  doc.text([`Emissão: ${dateBr(q.dataEmissao)}`, `Validade: ${dateBr(quoteExpiry(q))}`, ...(q.pedido?.numero ? [`Pedido do cliente: ${q.pedido.numero}${q.pedido.data ? ` de ${dateBr(q.pedido.data)}` : ''}`] : [])], w - 14, y + 5, { align: 'right' });
  y += 7 + cl.length * 4;
  if (q.titulo) { doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(q.titulo, 14, y + 3); y += 8; }

  const t = docTotals(q.lines, q.descontoValor);
  const finalY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const groups: Array<[string, typeof q.lines, number, [number, number, number]]> = [
    ['SERVIÇOS', q.lines.filter(l => lineKind(l) === 'servico'), t.servicos, NAVY],
    ['MATERIAIS', q.lines.filter(l => lineKind(l) === 'material'), t.materiais, [154, 82, 22]]
  ];
  for (const [title, lines, sub, color] of groups) {
    if (!lines.length) continue;
    autoTable(doc, {
      startY: y,
      head: [
        [{ content: title, colSpan: 6, styles: { halign: 'left', fillColor: color } }],
        ['#', 'Descrição', 'Un.', 'Qtd.', 'Valor unit.', 'Total']
      ],
      body: lines.map((l, i) => [String(i + 1), l.descricao, l.unidade, l.quantidade.toLocaleString('pt-BR'), money(l.precoUnitario), money(lineTotal(l))]),
      foot: [['', '', '', '', `Subtotal ${title.toLowerCase()}`, money(sub)]],
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 2 },
      headStyles: { fillColor: [71, 85, 105] },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 8 }, 2: { cellWidth: 14 }, 3: { cellWidth: 14, halign: 'right' }, 4: { cellWidth: 30, halign: 'right' }, 5: { cellWidth: 30, halign: 'right' } }
    });
    y = finalY() + 4;
  }
  const w0 = doc.internal.pageSize.getWidth();
  autoTable(doc, {
    startY: y,
    body: [
      ...(t.servicos > 0 && t.materiais > 0 ? [['Total de serviços', money(t.servicos)], ['Total de materiais', money(t.materiais)]] : []),
      ...(t.desconto > 0 ? [['Desconto', `− ${money(t.desconto)}`]] : []),
      [{ content: 'TOTAL DO ORÇAMENTO', styles: { fontStyle: 'bold' } }, { content: money(t.total), styles: { fontStyle: 'bold' } }]
    ],
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: 1.5 },
    margin: { left: w0 - 14 - 90 },
    tableWidth: 90,
    columnStyles: { 1: { halign: 'right' } }
  });
  y = finalY() + 8;
  // simplificada: só cita as normas
  y = block(doc, y, 'Normas de referência', quoteNormas(q).join('; '));
  y = block(doc, y, 'Condições de pagamento', [paymentTermText(q.pagamento, t.total), q.condicoesPagamento].filter(s => (s || '').trim()).join('\n'));
  const conta = q.contaBancariaId ? active('accounts').find(a => a.id === q.contaBancariaId) : undefined;
  y = block(doc, y, 'Dados para pagamento', bankDetailsLines(conta).join('\n'));
  y = block(doc, y, 'Prazo de execução', q.prazoExecucao);
  y = block(doc, y, 'Observações', q.observacoes);

  const h = doc.internal.pageSize.getHeight();
  if (y > h - 45) { doc.addPage(); y = 30; }
  y = Math.max(y + 10, h - 45);
  doc.setDrawColor(148, 163, 184);
  doc.line(14, y, 90, y); doc.line(w - 90, y, w - 14, y);
  doc.setFontSize(8);
  doc.text(getSettings().empresa.nome || 'Empresa', 52, y + 4, { align: 'center' });
  doc.text('De acordo — ' + (c?.nomeFantasia || c?.razaoSocial || 'Cliente'), w - 52, y + 4, { align: 'center' });
  footer(doc);
  return doc;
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
  const url = doc.output('bloburl') as unknown as string;
  const win = window.open(url, '_blank');
  if (!win) doc.save(fileName);
}
