/**
 * Proposta comercial simplificada (modelo "ORC v5"): faixa no topo, logo e dados da empresa,
 * cartões de cliente e datas, tabelas de serviços (azul) e materiais (verde), total em destaque,
 * blocos de condições, dados para pagamento, prazo e observações, assinaturas e rodapé com contatos.
 */
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { active, getSettings, host, quoteBankAccount, quoteNormas } from './repository';
import { platformCompany } from './host.platform';
import { bankDetailsLines, dateBr, docTotals, formatDoc, lineKind, lineTotal, money, paymentTermText, quoteExpiry } from './rules';
import type { Quote } from './types';
import { drawSignLink, pdfSignUrl, SIGN_LINK_H } from './pdfSignLink';

type RGB = [number, number, number];
const NAVY: RGB = [31, 58, 95];
const BLUE: RGB = [29, 127, 196];
const TEAL: RGB = [15, 123, 116];
const CARD: RGB = [241, 245, 249];
const TEXT: RGB = [30, 41, 59];
const GRAY: RGB = [100, 116, 139];
const LINE: RGB = [203, 213, 225];
const W = 210, H = 297, M = 14, CW = W - 2 * M;
/** limite inferior do conteúdo (acima das assinaturas/rodapé) */
const BOTTOM = H - 24;

const imgFormat = (d: string) => (/^data:image\/png/i.test(d) ? 'PNG' : 'JPEG');

function topStripe(doc: jsPDF): void {
  doc.setFillColor(...NAVY); doc.rect(0, 0, W * 0.71, 2.2, 'F');
  doc.setFillColor(...BLUE); doc.rect(W * 0.71, 0, W * 0.29, 2.2, 'F');
}

/** Ícones simples desenhados (sem fontes de ícones): telefone, e-mail, site e Instagram. */
function icon(doc: jsPDF, kind: 'fone' | 'email' | 'site' | 'insta', x: number, y: number): void {
  const s = 3.2;
  doc.setDrawColor(...NAVY); doc.setFillColor(...NAVY); doc.setLineWidth(0.35);
  if (kind === 'fone') {
    doc.circle(x + s / 2, y - s / 2 + 0.3, s / 2, 'S');
    doc.setLineWidth(0.6); doc.line(x + 1.0, y - 2.2, x + 1.5, y - 1.0); doc.line(x + 1.5, y - 1.0, x + 2.3, y - 0.8);
  } else if (kind === 'email') {
    doc.rect(x, y - s + 0.6, s + 0.6, s - 0.8, 'F');
    doc.setDrawColor(255, 255, 255); doc.setLineWidth(0.3);
    doc.line(x + 0.2, y - s + 0.8, x + (s + 0.6) / 2, y - 1.0); doc.line(x + (s + 0.6) / 2, y - 1.0, x + s + 0.4, y - s + 0.8);
  } else if (kind === 'site') {
    const cx = x + s / 2, cy = y - s / 2 + 0.3;
    doc.circle(cx, cy, s / 2, 'S'); doc.ellipse(cx, cy, s / 5, s / 2, 'S'); doc.line(cx - s / 2, cy, cx + s / 2, cy);
  } else {
    doc.roundedRect(x, y - s + 0.3, s, s, 0.9, 0.9, 'S'); doc.circle(x + s / 2, y - s / 2 + 0.3, s / 4.5, 'S'); doc.circle(x + s - 0.75, y - s + 1.05, 0.15, 'F');
  }
}

export function quotePdfSimples(q: Quote): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const st = getSettings();
  const emp = st.empresa;
  const pr = st.proposta || {};
  // dados da empresa: Configurações e Backup (os mesmos dos laudos); os da Gestão só completam o que faltar
  const pc = platformCompany();
  const telefone = pc.phone || emp.telefone || '';
  const email = pc.email || emp.email || '';
  const site = (pc.website || pr.site || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
  const instagram = (pc.instagram || pr.instagram || '').trim();
  const logo = pc.logoUrl || active('proposalAssets').find(a => a.tipo === 'logo')?.imagem;
  const c = host.findClient(q.clientId);
  const t = docTotals(q.lines, q.descontoValor);
  const nomeEmp = pc.nome || emp.nome || pc.razaoSocial || emp.razaoSocial || 'Sua empresa';

  // ------------------------------------------------------------ cabeçalho
  topStripe(doc);
  let textX = M;
  if (logo && /^data:image/.test(logo)) {
    try {
      const p = doc.getImageProperties(logo);
      const k = Math.min(36 / p.width, 24 / p.height);
      doc.addImage(logo, imgFormat(logo), M, 9, p.width * k, p.height * k);
      textX = M + Math.max(p.width * k, 30) + 6;
    } catch { /* logo inválido: só o texto */ }
  }
  doc.setTextColor(...NAVY); doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5);
  doc.text(nomeEmp, textX, 14);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.8); doc.setTextColor(...GRAY);
  const respNome = pc.responsavel || pr.responsavelTecnico;
  // "Responsável Técnico" é o rótulo padrão do cadastro: com CREA, vira "Eng."
  const titulo = pr.responsavelTitulo || (pc.responsavelTitulo && !/^respons[aá]vel t[ée]cnico$/i.test(pc.responsavelTitulo.trim()) ? pc.responsavelTitulo : (pc.crea || pr.creaResponsavel) ? 'Eng.' : '');
  const crea = pc.crea || pr.creaResponsavel;
  const engenheiro = [respNome && [titulo, respNome].filter(Boolean).join(' '), crea && `CREA ${crea}`].filter(Boolean).join('  ·  ');
  const doc1 = pc.cnpj || emp.documento;
  const infoEmp = [
    doc1 && `CNPJ ${formatDoc(doc1)}`,
    ...(pc.endereco ? [pc.endereco, pc.cidadeUf] : [[emp.endereco, emp.cidade].filter(Boolean).join(' – ')]),
    engenheiro
  ].filter(Boolean) as string[];
  // não invade o número da proposta à direita
  const maxW = W - M - 52 - textX;
  const wrapped = infoEmp.flatMap(l => doc.splitTextToSize(l, maxW) as string[]);
  wrapped.slice(0, 5).forEach((l, i) => doc.text(l, textX, 19 + i * 3.9));
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...BLUE);
  doc.text('PROPOSTA COMERCIAL', W - M, 14, { align: 'right' });
  doc.setFontSize(15.5); doc.setTextColor(...NAVY);
  doc.text(q.numero || '', W - M, 21, { align: 'right' });
  doc.setDrawColor(...LINE); doc.setLineWidth(0.25); doc.line(M, 38.5, W - M, 38.5);

  // ------------------------------------------------------------ cliente e datas
  const cliLines = [
    c?.documento && `CNPJ/CPF: ${formatDoc(c.documento)}`,
    [c?.endereco, c?.cidade, c?.estado].filter(Boolean).join(', '),
    [q.contato || c?.responsavel ? `A/C ${q.contato || c?.responsavel}` : '', c?.telefone].filter(Boolean).join('  ·  ')
  ].filter(Boolean) as string[];
  doc.setFontSize(8.6);
  const nomeCli: string[] = doc.splitTextToSize(c?.razaoSocial || c?.nomeFantasia || '—', 118);
  const cardH = Math.max(25, 11 + nomeCli.length * 4.3 + cliLines.length * 4.3 + 1.5);
  const top = 45;
  doc.setFillColor(...CARD);
  doc.roundedRect(M, top, 122, cardH, 2, 2, 'F');
  doc.roundedRect(M + 126, top, CW - 126, cardH, 2, 2, 'F');
  doc.setTextColor(...NAVY); doc.setFont('helvetica', 'bold'); doc.setFontSize(9.2);
  doc.text('CLIENTE', M + 5, top + 6.5);
  doc.setTextColor(...TEXT); doc.setFontSize(8.8);
  doc.text(nomeCli, M + 5, top + 11.5);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.4);
  cliLines.forEach((l, i) => doc.text(l, M + 5, top + 11.5 + nomeCli.length * 4.3 + i * 4.3));
  const dx = M + 131;
  const datas: Array<[string, string]> = [['EMISSÃO', dateBr(q.dataEmissao)], ['VÁLIDA ATÉ', dateBr(quoteExpiry(q))]];
  if (q.pedido?.numero) datas.push(['PEDIDO DO CLIENTE', q.pedido.numero]);
  const passo = datas.length > 2 ? 7.8 : 10;
  datas.forEach(([lab, val], i) => {
    const yy = top + 5.5 + i * passo;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6.6); doc.setTextColor(...GRAY); doc.text(lab, dx, yy);
    doc.setFontSize(datas.length > 2 ? 9.2 : 10.5); doc.setTextColor(...NAVY); doc.text(val, dx, yy + 4.6);
  });
  let y = top + cardH + 7;
  if (q.titulo?.trim()) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...NAVY);
    const tt: string[] = doc.splitTextToSize(q.titulo.trim(), CW);
    doc.text(tt, M, y + 1); y += tt.length * 5 + 3;
  }

  // ------------------------------------------------------------ itens
  const finalY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const groups: Array<[string, typeof q.lines, number, RGB]> = [
    ['SERVIÇOS', q.lines.filter(l => lineKind(l) === 'servico'), t.servicos, NAVY],
    ['MATERIAIS', q.lines.filter(l => lineKind(l) === 'material'), t.materiais, TEAL]
  ];
  for (const [title, lines, sub, color] of groups) {
    if (!lines.length) continue;
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M, top: 12, bottom: 26 },
      head: [
        [{ content: title, colSpan: 6, styles: { fillColor: color, textColor: 255, fontStyle: 'bold', fontSize: 9, cellPadding: { top: 2.6, bottom: 2.6, left: 3, right: 3 } } }],
        ['#', 'Descrição', 'Un.', 'Qtd.', 'Valor unit.', 'Total']
      ],
      body: lines.map((l, i) => [String(i + 1), l.descricao, l.unidade, l.quantidade.toLocaleString('pt-BR'), money(l.precoUnitario), money(lineTotal(l))]),
      foot: [[{ content: `Subtotal ${title.toLowerCase()}`, colSpan: 5, styles: { halign: 'right' } }, { content: money(sub), styles: { halign: 'right' } }]],
      theme: 'plain',
      styles: { fontSize: 8.5, cellPadding: { top: 2.2, bottom: 2.2, left: 3, right: 3 }, textColor: TEXT, valign: 'top' },
      headStyles: { fillColor: CARD, textColor: NAVY, fontStyle: 'bold' },
      footStyles: { fillColor: [255, 255, 255], textColor: TEXT, fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 10 }, 2: { cellWidth: 20 }, 3: { cellWidth: 16, halign: 'right' }, 4: { cellWidth: 32, halign: 'right' }, 5: { cellWidth: 30, halign: 'right' } },
      didParseCell: d => {
        if (d.section === 'head' && d.row.index === 1 && d.column.index >= 3) d.cell.styles.halign = 'right';
        if (d.section === 'body') { d.cell.styles.lineWidth = { bottom: 0.2 }; d.cell.styles.lineColor = LINE; }
      },
      willDrawPage: () => topStripe(doc)
    });
    y = finalY() + 6;
  }

  // ------------------------------------------------------------ total
  const boxW = 91;
  const linhasTotal: Array<[string, string]> = [];
  if (t.desconto > 0) linhasTotal.push(['Subtotal', money(t.subtotal)], ['Desconto', `− ${money(t.desconto)}`]);
  if (y + 14 + linhasTotal.length * 5 > BOTTOM) { doc.addPage(); topStripe(doc); y = 14; }
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.8); doc.setTextColor(...TEXT);
  linhasTotal.forEach(([a, b]) => { doc.text(a, W - M - boxW + 4, y + 3); doc.text(b, W - M - 4, y + 3, { align: 'right' }); y += 5; });
  doc.setFillColor(...NAVY); doc.rect(W - M - boxW, y, boxW, 10.5, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(10.2);
  doc.text('TOTAL DO ORÇAMENTO', W - M - boxW + 4.5, y + 6.9);
  doc.setFontSize(12.5); doc.text(money(t.total), W - M - 3.5, y + 7.1, { align: 'right' });
  y += 10.5 + 5;

  // ------------------------------------------------------------ blocos de texto
  const block = (title: string, text: string) => {
    if (!text?.trim()) return;
    doc.setFontSize(8.5);
    const lines: string[] = doc.splitTextToSize(text.trim(), CW - 10);
    const h = 10.5 + lines.length * 4.1;
    if (y + h > BOTTOM) { doc.addPage(); topStripe(doc); y = 14; }
    doc.setFillColor(...CARD); doc.roundedRect(M, y, CW, h, 2, 2, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...NAVY); doc.text(title.toUpperCase(), M + 5, y + 6);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...TEXT); doc.text(lines, M + 5, y + 11);
    y += h + 3.5;
  };
  block('Normas de referência', quoteNormas(q).join('; '));
  block('Condições de pagamento', [paymentTermText(q.pagamento, t.total), q.condicoesPagamento].map(s => (s || '').trim()).filter(Boolean).join(' '));
  const conta = quoteBankAccount(q);
  block('Dados para pagamento', bankDetailsLines(conta).join('  ·  '));
  block('Prazo de execução', q.prazoExecucao);
  block('Observações', q.observacoes);

  // ------------------------------------------------------------ assinaturas
  const sigY = H - 38;
  // link de aprovação pendente: botão clicável acima da assinatura do cliente (com espaço para assinar à mão)
  const signUrl = pdfSignUrl(q);
  const linkTop = sigY - 9 - SIGN_LINK_H;
  if (y > (signUrl ? linkTop - 3 : sigY - 6)) { doc.addPage(); topStripe(doc); }
  doc.setDrawColor(...GRAY); doc.setLineWidth(0.25);
  const half = (CW - 20) / 2;
  if (signUrl) drawSignLink(doc, signUrl, W - M - half, linkTop, half);
  doc.setDrawColor(...GRAY); doc.setLineWidth(0.25);
  doc.line(M, sigY, M + half, sigY); doc.line(W - M - half, sigY, W - M, sigY);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.3); doc.setTextColor(...TEXT);
  doc.text(nomeEmp, M + half / 2, sigY + 4, { align: 'center' });
  doc.text('De acordo', W - M - half / 2, sigY + 4, { align: 'center' });
  doc.text(doc.splitTextToSize(c?.razaoSocial || c?.nomeFantasia || 'Cliente', half), W - M - half / 2, sigY + 7.8, { align: 'center' });

  // ------------------------------------------------------------ rodapé (todas as páginas)
  const contatos = ([['fone', telefone], ['email', email], ['site', site], ['insta', instagram && (instagram.startsWith('@') ? instagram : `@${instagram}`)]] as const)
    .filter(([, v]) => !!v) as Array<['fone' | 'email' | 'site' | 'insta', string]>;
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.25); doc.line(M, H - 17, W - M, H - 17);
    if (contatos.length) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7.6);
      const widths = contatos.map(([, v]) => doc.getTextWidth(v) + 5);
      const gap = contatos.length > 1 ? (CW - widths.reduce((a, b) => a + b, 0)) / (contatos.length - 1) : 0;
      let x = M;
      contatos.forEach(([k, v], j) => {
        icon(doc, k, x, H - 11.3);
        doc.setTextColor(...NAVY); doc.text(v, x + 5, H - 11.6);
        x += widths[j] + Math.max(3, gap);
      });
    }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...GRAY);
    doc.text(`Página ${i} de ${pages}`, W - M, H - 6, { align: 'right' });
  }
  return doc;
}
