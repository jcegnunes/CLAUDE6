/** PDF do calendário do mês (Tarefas): A5 deitado (ou A4), como na tela — plantões, feriados, fim de semana e compromissos coloridos. */
import { jsPDF } from 'jspdf';
import { active, clientName, getSettings } from './repository';
import { taskWorkers } from './crm';
import { MONTH_NAMES, monthMatrix, onDutyAll, taskColor, tasksOnDay, WEEKDAY_NAMES } from './escala';
import { holidaysOn } from './holidays';
import type { CrmTask } from './types';

type RGB = [number, number, number];
const hex = (h: string): RGB => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const NAVY: RGB = hex('#1f3864');
const WEEKEND: RGB = hex('#ffffcc');
const FERIADO: RGB = hex('#fde2e2');
const PLANTAO: RGB = hex('#ff0000');

/** Corta o texto para caber na largura (com reticências). */
function fit(doc: jsPDF, s: string, w: number): string {
  if (doc.getTextWidth(s) <= w) return s;
  let t = s;
  while (t.length > 1 && doc.getTextWidth(t + '…') > w) t = t.slice(0, -1);
  return t + '…';
}

export function calendarPdf(month: string, tasks: CrmTask[], opts: { responsavel?: string; formato?: 'a4' | 'a5' } = {}): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: opts.formato || 'a5' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  // medidas desenhadas para A4: no A5 tudo diminui na mesma proporção
  const k = W / 297;
  const fsz = (n: number) => doc.setFontSize(n * k);
  const M = 8 * k;
  const [y, m] = month.split('-').map(Number);
  const escalas = active('onCall');
  const variasEscalas = escalas.filter(e => e.ativo !== false).length > 1;
  const weeks = monthMatrix(month);
  const empresa = getSettings().empresa.nome || '';

  // título
  doc.setFillColor(...NAVY);
  doc.rect(M, M, W - 2 * M, 10 * k, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  fsz(14);
  doc.text(`${MONTH_NAMES[m - 1]} ${y}`, W / 2, M + 7 * k, { align: 'center' });
  fsz(8);
  doc.setFont('helvetica', 'normal');
  if (empresa) doc.text(fit(doc, empresa, 80 * k), M + 3 * k, M + 6.5 * k);
  if (opts.responsavel) doc.text(fit(doc, `Responsável: ${opts.responsavel}`, 80 * k), W - M - 3 * k, M + 6.5 * k, { align: 'right' });

  // dias da semana
  const colW = (W - 2 * M) / 7;
  let top = M + 10 * k;
  // no PDF a cor do texto e a do preenchimento são a mesma: refaz o azul antes da faixa
  doc.setFillColor(...NAVY);
  doc.rect(M, top, W - 2 * M, 6 * k, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  fsz(8);
  WEEKDAY_NAMES.forEach((d, i) => doc.text(d, M + i * colW + colW / 2, top + 4.2 * k, { align: 'center' }));
  top += 6 * k;

  const rodape = 8 * k;
  const rowH = (H - top - M - rodape) / weeks.length;
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.2 * k);

  weeks.forEach((w, wi) => {
    w.forEach((d, i) => {
      const x = M + i * colW;
      const yy = top + wi * rowH;
      const fora = d.slice(0, 7) !== month;
      const feriados = fora ? [] : holidaysOn(d);
      const feriado = feriados.some(h => h.tipo !== 'facultativo');
      const fds = i === 0 || i === 6;
      const fundo: RGB = fora ? [255, 255, 255] : feriado ? FERIADO : fds ? WEEKEND : [255, 255, 255];
      doc.setFillColor(...fundo);
      doc.rect(x, yy, colW, rowH, 'FD');
      // número do dia
      doc.setFont('helvetica', 'bold');
      fsz(9);
      const cor: RGB = fora ? [203, 213, 225] : feriado ? [185, 28, 28] : NAVY;
      doc.setTextColor(...cor);
      doc.text(String(Number(d.slice(8))), x + 1.5 * k, yy + 3.8 * k);
      if (fora) return;

      let cy = yy + 5 * k;
      fsz(6);
      for (const h of feriados) {
        doc.setFont('helvetica', h.tipo === 'facultativo' ? 'italic' : 'bold');
        doc.setTextColor(...(h.tipo === 'facultativo' ? [100, 116, 139] as RGB : [185, 28, 28] as RGB));
        doc.text(fit(doc, h.nome + (h.tipo === 'facultativo' ? ' · facultativo' : ''), colW - 3 * k), x + 1.5 * k, cy + 1.8 * k);
        cy += 2.6 * k;
      }

      // plantão: faixa vermelha no fundo do dia, com o nome embaixo
      const plantoes = onDutyAll(d, escalas);
      const rodapeDia = plantoes.length ? 3.2 * k : 0;
      if (plantoes.length) {
        doc.setFillColor(...PLANTAO);
        doc.rect(x + 0.2 * k, cy, colW - 0.4 * k, yy + rowH - cy - 0.2 * k, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        fsz(5.5);
        const txt = plantoes.map(p => (variasEscalas ? `${p.escala.nome}: ${p.membro.nome}` : `Plantão ${p.escala.regime} · ${p.membro.nome}`)).join(' / ');
        doc.text(fit(doc, txt, colW - 2 * k), x + colW / 2, yy + rowH - 1.1 * k, { align: 'center' });
      }

      // compromissos
      const items = tasksOnDay(d, tasks);
      const altura = 4.6 * k;
      const gap = 0.4 * k;
      const cabe = Math.max(0, Math.floor((yy + rowH - cy - rodapeDia - 0.5 * k) / (altura + gap)));
      const mostrar = items.length > cabe ? Math.max(0, cabe - 1) : items.length;
      items.slice(0, mostrar).forEach(t => {
        const c = taskColor(t);
        const varios = !!t.ate && t.ate > t.vencimento;
        doc.setFillColor(...hex(c.bg));
        doc.rect(x + 0.6 * k, cy, colW - 1.2 * k, altura, 'F');
        doc.setTextColor(...hex(c.fg));
        doc.setFont('helvetica', 'bold');
        fsz(6);
        const titulo = `${t.hora && !varios ? `${t.hora} ` : ''}${t.titulo}${t.concluidaEm ? ' (concluída)' : ''}`;
        const orc = t.quoteId ? active('quotes').find(q => q.id === t.quoteId)?.numero : undefined;
        const sub = [t.clientId ? clientName(t.clientId) : '', orc, taskWorkers(t).join(', ')].filter(Boolean).join(' · ');
        doc.text(fit(doc, titulo, colW - 2.4 * k), x + colW / 2, cy + (sub ? 1.9 : 3.1) * k, { align: 'center' });
        if (sub) {
          doc.setFont('helvetica', 'normal');
          fsz(5);
          doc.text(fit(doc, sub, colW - 2.4 * k), x + colW / 2, cy + 3.9 * k, { align: 'center' });
        }
        cy += altura + gap;
      });
      if (items.length > mostrar) {
        doc.setTextColor(...(plantoes.length ? [255, 255, 255] as RGB : [29, 78, 216] as RGB));
        doc.setFont('helvetica', 'bold');
        fsz(6);
        doc.text(`+ ${items.length - mostrar} mais`, x + colW / 2, cy + 2.6 * k, { align: 'center' });
      }
    });
  });

  // legenda
  const ly = H - M - 2.5 * k;
  doc.setFont('helvetica', 'normal');
  fsz(7);
  let lx = M;
  const leg = (cor: RGB, txt: string) => {
    doc.setFillColor(...cor);
    doc.rect(lx, ly - 2.6 * k, 3 * k, 3 * k, 'FD');
    doc.setTextColor(71, 85, 105);
    doc.text(txt, lx + 4.2 * k, ly);
    lx += (4.2 + 6) * k + doc.getTextWidth(txt);
  };
  leg(PLANTAO, 'Plantão (escala)');
  leg(WEEKEND, 'Fim de semana');
  leg(FERIADO, 'Feriado nacional ou do DF');
  doc.setTextColor(148, 163, 184);
  doc.text(`Gerado em ${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`, W - M, ly, { align: 'right' });
  return doc;
}
