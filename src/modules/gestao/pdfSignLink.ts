/** Botão clicável "Assinar e aprovar online" desenhado nos PDFs da proposta (acima da assinatura do cliente). */
import type { jsPDF } from 'jspdf';
import type { Quote } from './types';

/** Endereço que o PDF leva: o link de aprovação pendente, já aberto no formulário de assinatura. */
export function pdfSignUrl(q: Pick<Quote, 'linkAprovacao' | 'aprovacaoCliente' | 'status'>): string | null {
  const l = q.linkAprovacao;
  if (!l || l.status !== 'pendente' || q.aprovacaoCliente || q.status === 'aprovado' || !l.url) return null;
  return `${l.url.split('#')[0]}#assinar`;
}

/** Altura ocupada (mm): botão + endereço por extenso. */
export const SIGN_LINK_H = 12;

/** Desenha o botão em (x, y) com largura w; o botão e o endereço abrem o link. */
export function drawSignLink(doc: jsPDF, url: string, x: number, y: number, w: number): void {
  const bh = 7.5;
  doc.setFillColor(5, 150, 105);
  doc.roundedRect(x, y, w, bh, 1.8, 1.8, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(255, 255, 255);
  doc.text('ASSINAR E APROVAR ONLINE  >', x + w / 2, y + 5, { align: 'center' });
  doc.link(x, y, w, bh, { url });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(6.3); doc.setTextColor(5, 120, 85);
  const shown = url.replace(/^https?:\/\//, '').replace(/#assinar$/, '');
  const txt = doc.splitTextToSize(`Clique para assinar: ${shown}`, w)[0] as string;
  doc.textWithLink(txt, x + w / 2 - doc.getTextWidth(txt) / 2, y + bh + 3, { url });
  doc.setTextColor(0, 0, 0);
}
