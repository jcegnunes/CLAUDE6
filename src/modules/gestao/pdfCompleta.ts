/**
 * Proposta completa (modelo do orçamento detalhado da JVM): capa, dados da empresa e do cliente,
 * objetivo, ensaios com o equipamento usado em cada um, descritivo dos serviços, normas, prazos,
 * validade, pagamento, valor por extenso, aceite e, no fim, serviços executados, clientes e quem somos.
 * Com papel timbrado (Configurações), ele vai de fundo em todas as páginas.
 */
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { bankDetailsLines, dateBr, descritivoEmGrupos, docTotals, formatDoc, lineTotal, money, paymentTermText, quoteExpiry, valorPorExtenso } from './rules';
import { active, getSettings, host, quoteBankAccount, quoteCatalogServices, quoteNormas, quoteObjetivoSugerido } from './repository';
import { drawSignLink, pdfSignUrl, SIGN_LINK_H } from './pdfSignLink';
import type { ProposalAsset, Quote, ServiceInstrument } from './types';

const NAVY: [number, number, number] = [16, 64, 128];
const TEXT: [number, number, number] = [30, 41, 59];
const W = 210, H = 297;
const ML = 22, MR = 22;
const CW = W - ML - MR;

type Ctx = { doc: jsPDF; y: number; top: number; bottom: number; bg?: string };

const imgFormat = (data: string) => (/^data:image\/png/i.test(data) ? 'PNG' : 'JPEG');

function drawBackground(c: Ctx, numero: string): void {
  const { doc } = c;
  if (c.bg) {
    try { doc.addImage(c.bg, imgFormat(c.bg), 0, 0, W, H, 'timbrado', 'FAST'); } catch { /* imagem inválida */ }
  } else {
    const s = getSettings().empresa;
    doc.setFillColor(...NAVY); doc.rect(0, 0, W, 18, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    doc.text(s.nome || 'Sua empresa', ML, 11.5);
  }
  doc.setTextColor(...NAVY); doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
  if (c.bg) doc.text(`Orçamento nº ${numero}`, 62, 20);
  else { doc.setTextColor(255, 255, 255); doc.text(`Orçamento nº ${numero}`, W - MR, 11.5, { align: 'right' }); }
  doc.setTextColor(...TEXT);
}

function newPage(c: Ctx, numero: string): void {
  c.doc.addPage();
  drawBackground(c, numero);
  c.y = c.top;
}

function room(c: Ctx, need: number, numero: string): void {
  if (c.y + need > c.bottom) newPage(c, numero);
}

/** Título de seção: marcador quadrado + texto em negrito azul. */
function heading(c: Ctx, title: string, numero: string, level = 1): void {
  room(c, level === 1 ? 16 : 12, numero);
  const { doc } = c;
  const x = ML + (level === 1 ? 0 : 6);
  c.y += level === 1 ? 3 : 1.5;
  doc.setFillColor(...NAVY);
  if (level === 1) doc.rect(x, c.y - 2.8, 2.6, 2.6, 'F'); else doc.circle(x + 1.2, c.y - 1.4, 0.9, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(level === 1 ? 11 : 10); doc.setTextColor(...(level === 1 ? NAVY : TEXT));
  const lines: string[] = doc.splitTextToSize(title, CW - (x - ML) - 5);
  doc.text(lines, x + 5, c.y);
  c.y += lines.length * 5 + 1.5;
  doc.setTextColor(...TEXT);
}

/** Texto corrido justificado na margem; parágrafos separados por linha em branco. */
function para(c: Ctx, text: string, numero: string, indent = 7, opts: { bold?: boolean; size?: number; gap?: number; reserveRight?: number } = {}): void {
  const { doc } = c;
  const size = opts.size || 10;
  const lh = size * 0.47;
  for (const p of text.split(/\n\s*\n/).map(s => s.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean)) {
    doc.setFont('helvetica', opts.bold ? 'bold' : 'normal'); doc.setFontSize(size);
    const tw = CW - indent - (opts.reserveRight || 0);
    const lines: string[] = doc.splitTextToSize(p, tw);
    lines.forEach((ln, i) => {
      room(c, lh + 1, numero);
      doc.setFont('helvetica', opts.bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...TEXT);
      const last = i === lines.length - 1;
      doc.text(ln, ML + indent, c.y, last ? {} : { align: 'justify', maxWidth: tw });
      c.y += lh;
    });
    c.y += opts.gap ?? 2;
  }
}

/** Lista com marcadores. */
function bullets(c: Ctx, items: string[], numero: string, indent = 12, size = 10): void {
  const { doc } = c;
  const lh = size * 0.47;
  for (const it of items) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(size);
    const lines: string[] = doc.splitTextToSize(it, CW - indent - 5);
    lines.forEach((ln, i) => {
      room(c, lh + 1, numero);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(size); doc.setTextColor(...TEXT);
      if (i === 0) { doc.setFillColor(...TEXT); doc.circle(ML + indent + 1, c.y - 1.2, 0.6, 'F'); }
      doc.text(ln, ML + indent + 4, c.y);
      c.y += lh;
    });
    c.y += 0.8;
  }
  c.y += 1.5;
}

/** Caixa do equipamento: texto (nome / modelo / marca) à esquerda e foto à direita. */
function equipmentBox(c: Ctx, i: ServiceInstrument, numero: string): void {
  const { doc } = c;
  const x = ML + 12, w = CW - 12, h = i.imagem ? 36 : 18;
  room(c, h + 4, numero);
  const top = c.y - 2;
  doc.setDrawColor(148, 163, 184); doc.setLineWidth(0.25);
  doc.rect(x, top, w, h);
  const split = x + w * 0.55;
  doc.line(split, top, split, top + h);
  const linhas = [i.nome, i.modelo && `Modelo: ${i.modelo}`, i.marca && `Marca: ${i.marca}`].filter(Boolean) as string[];
  doc.setFontSize(10); doc.setTextColor(...TEXT);
  let ty = top + h / 2 - ((linhas.length - 1) * 5) / 2 + 1.2;
  linhas.forEach((l, k) => { doc.setFont('helvetica', k === 0 ? 'bold' : 'normal'); doc.text(l, x + (split - x) / 2, ty, { align: 'center' }); ty += 5; });
  if (i.descricao?.trim()) {
    doc.setFont('helvetica', 'italic'); doc.setFontSize(8);
    doc.text(doc.splitTextToSize(i.descricao, split - x - 6).slice(0, 2), x + (split - x) / 2, top + h - 3.5, { align: 'center' });
  }
  if (i.imagem) {
    try {
      const p = doc.getImageProperties(i.imagem);
      const bw = x + w - split - 4, bh = h - 4;
      const k = Math.min(bw / p.width, bh / p.height);
      doc.addImage(i.imagem, imgFormat(i.imagem), split + 2 + (bw - p.width * k) / 2, top + 2 + (bh - p.height * k) / 2, p.width * k, p.height * k);
    } catch { /* imagem inválida */ }
  }
  c.y = top + h + 6;
}

/** Grade de imagens (serviços executados / clientes). */
function imageGrid(c: Ctx, items: ProposalAsset[], cols: number, cellH: number, numero: string): void {
  const { doc } = c;
  const gap = 4;
  const cw = (CW - gap * (cols - 1)) / cols;
  const capH = items.some(a => a.legenda?.trim()) ? 5 : 0;
  for (let r = 0; r * cols < items.length; r++) {
    room(c, cellH + capH + gap, numero);
    items.slice(r * cols, r * cols + cols).forEach((a, k) => {
      const x = ML + k * (cw + gap);
      try {
        const p = doc.getImageProperties(a.imagem);
        const s = Math.min(cw / p.width, cellH / p.height);
        doc.addImage(a.imagem, imgFormat(a.imagem), x + (cw - p.width * s) / 2, c.y + (cellH - p.height * s) / 2, p.width * s, p.height * s);
      } catch { /* imagem inválida */ }
      if (a.legenda?.trim()) {
        doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.setTextColor(71, 85, 105);
        doc.text(doc.splitTextToSize(a.legenda, cw)[0], x + cw / 2, c.y + cellH + 3.5, { align: 'center' });
        doc.setTextColor(...TEXT);
      }
    });
    c.y += cellH + capH + gap;
  }
  c.y += 2;
}

const dataLonga = (iso: string) => {
  const d = new Date(`${(iso || '').slice(0, 10)}T12:00:00`);
  if (isNaN(d.getTime())) return '';
  const m = d.toLocaleDateString('pt-BR', { month: 'long' });
  return `${d.getDate()} de ${m.charAt(0).toUpperCase()}${m.slice(1)} de ${d.getFullYear()}`;
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function quotePdfCompleta(q: Quote): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const st = getSettings();
  const emp = st.empresa;
  const pr = st.proposta || {};
  const assets = active('proposalAssets');
  const bg = assets.find(a => a.tipo === 'timbrado')?.imagem;
  const c: Ctx = { doc, y: 0, top: bg ? 44 : 30, bottom: bg ? 262 : 280, bg };
  const num = q.numero;
  const cli = host.findClient(q.clientId);
  const svs = quoteCatalogServices(q);
  const contato = (q.contato || cli?.responsavel || '').trim();

  // ---------------------------------------------------------------- capa
  drawBackground(c, num);
  c.y = c.top + 8;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...NAVY);
  const titulo: string[] = doc.splitTextToSize(q.titulo || 'Proposta Técnica e Comercial', CW);
  doc.text(titulo, W / 2, c.y, { align: 'center' });
  c.y += titulo.length * 8 + 6;
  const capa = svs.find(s => s.capa)?.capa;
  if (capa) {
    try {
      const p = doc.getImageProperties(capa);
      const k = Math.min(CW / p.width, 105 / p.height);
      doc.addImage(capa, imgFormat(capa), (W - p.width * k) / 2, c.y, p.width * k, p.height * k);
      c.y += p.height * k + 12;
    } catch { c.y += 10; }
  } else c.y += 30;
  doc.setTextColor(...TEXT);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
  doc.text(doc.splitTextToSize(cli?.nomeFantasia || cli?.razaoSocial || 'Cliente', CW), W / 2, c.y, { align: 'center' });
  c.y += 8;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(12);
  if (contato) { doc.text(`A/C ${contato}`, W / 2, c.y, { align: 'center' }); c.y += 7; }
  doc.text(dataLonga(q.dataEmissao), W / 2, c.y, { align: 'center' });
  c.y += 14;
  if (pr.responsavelTecnico) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
    doc.text([pr.responsavelTitulo, pr.responsavelTecnico].filter(Boolean).join(' - '), W / 2, c.y, { align: 'center' });
    if (pr.creaResponsavel) { doc.setFont('helvetica', 'normal'); doc.text(`CREA ${pr.creaResponsavel}`, W / 2, c.y + 6, { align: 'center' }); }
  }

  // ---------------------------------------------------------------- dados
  newPage(c, num);
  heading(c, 'Dados da Empresa:', num);
  const linhaEmp = [
    emp.razaoSocial && `Razão Social: ${emp.razaoSocial}`,
    emp.nome && `Nome Fantasia: ${emp.nome}`,
    [emp.documento && `CNPJ: ${formatDoc(emp.documento)}`, pr.inscricaoEstadual && `I.E.: ${pr.inscricaoEstadual}`].filter(Boolean).join('     '),
    [emp.endereco, emp.cidade].filter(Boolean).join(' – ') && `Endereço: ${[emp.endereco, emp.cidade].filter(Boolean).join(' – ')}`,
    [pr.cep && `CEP: ${pr.cep}`, emp.telefone && `Tel.: ${emp.telefone}`].filter(Boolean).join('   '),
    emp.email && `E-mail: ${emp.email}`,
    pr.creaEmpresa && `Registro da empresa no CREA: ${pr.creaEmpresa}`,
    pr.creaResponsavel && `Registro do engenheiro no CREA: ${pr.creaResponsavel}`,
    ...(pr.outrosRegistros || '').split('\n').map(s => s.trim())
  ].filter(Boolean) as string[];
  para(c, linhaEmp.join('\n\n'), num, 7, { gap: 0.6 });
  c.y += 2;

  heading(c, 'Dados do Cliente:', num);
  const linhaCli = [
    `Razão Social: ${cli?.razaoSocial || cli?.nomeFantasia || '—'}`,
    cli?.documento && `${cli.tipo === 'PF' ? 'CPF' : 'CNPJ'}: ${formatDoc(cli.documento)}`,
    [cli?.endereco, cli?.cidade, cli?.estado].filter(Boolean).join(', ') && `Endereço: ${[cli?.endereco, cli?.cidade, cli?.estado].filter(Boolean).join(', ')}`,
    [contato, cli?.telefone, cli?.email].filter(Boolean).join(' · ') && `Contato: ${[contato, cli?.telefone, cli?.email].filter(Boolean).join(' · ')}`,
    q.pedido?.numero && `Pedido de compra: ${q.pedido.numero}${q.pedido.data ? ` de ${dateBr(q.pedido.data)}` : ''}`
  ].filter(Boolean) as string[];
  // logo do cliente (opcional, marcada no orçamento): à direita dos dados
  const logoCli = q.exibirLogoCliente && cli?.logoUrl && /^data:image\//.test(cli.logoUrl) ? cli.logoUrl : undefined;
  if (logoCli) {
    room(c, 28, num);
    const top = c.y - 3.5;
    try {
      const p = c.doc.getImageProperties(logoCli);
      const k = Math.min(36 / p.width, 22 / p.height);
      c.doc.addImage(logoCli, imgFormat(logoCli), W - MR - 36 + (36 - p.width * k) / 2, top + (22 - p.height * k) / 2, p.width * k, p.height * k);
    } catch { /* imagem inválida: segue sem logo */ }
    para(c, linhaCli.join('\n\n'), num, 7, { gap: 0.6, reserveRight: 40 });
    c.y = Math.max(c.y, top + 24);
  } else para(c, linhaCli.join('\n\n'), num, 7, { gap: 0.6 });
  c.y += 2;

  // ---------------------------------------------------------------- objetivo
  const objetivo = [(q.objetivo || '').trim() || quoteObjetivoSugerido(q), (pr.objetivoPadrao || '').trim()].filter(Boolean).join('\n\n');
  if (objetivo) { heading(c, 'Objetivo:', num); para(c, objetivo, num, 7, { gap: 3 }); }

  // ---------------------------------------------------------------- ensaios e equipamentos
  const seen = new Set<string>();
  const ensaios = svs.flatMap(s => s.instrumentos || []).filter(i => {
    const k = `${(i.ensaio || '').trim().toLowerCase()}|${(i.nome || '').trim().toLowerCase()}`;
    if (k === '|' || seen.has(k)) return false;
    seen.add(k); return true;
  });
  if (ensaios.length) {
    heading(c, ensaios.some(i => i.ensaio?.trim()) ? 'Ensaios Elétricos e Equipamentos Utilizados em Cada Ensaio:' : 'Equipamentos Utilizados:', num);
    for (const i of ensaios) {
      if (i.ensaio?.trim()) {
        // o ensaio (título, descrição e equipamento) fica inteiro na mesma página
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
        const descH = i.ensaioDescricao?.trim() ? (doc.splitTextToSize(i.ensaioDescricao, CW - 12) as string[]).length * 4.7 + 2 : 0;
        room(c, 12 + descH + 6 + (i.imagem ? 36 : 18) + 6, num);
        heading(c, `${i.ensaio.trim().replace(/:$/, '')}:`, num, 2);
        if (i.ensaioDescricao?.trim()) para(c, i.ensaioDescricao, num, 12);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
        room(c, 44, num);
        doc.text('Equipamento Utilizado:', ML + 12, c.y); c.y += 6;
      }
      equipmentBox(c, i, num);
    }
  }

  // ---------------------------------------------------------------- descritivo
  const comDescritivo = svs.filter(s => s.inspecoes?.length);
  if (comDescritivo.length) {
    heading(c, 'Descritivo dos Serviços que serão executados:', num);
    for (const s of comDescritivo) {
      if (comDescritivo.length > 1) { room(c, 10, num); para(c, s.nome, num, 7, { bold: true, gap: 1 }); }
      for (const g of descritivoEmGrupos(s.inspecoes || [])) {
        if (g.titulo && g.itens.length) heading(c, g.titulo, num, 2);
        if (g.titulo && !g.itens.length) bullets(c, [g.titulo], num, 7);
        if (g.itens.length) bullets(c, g.itens, num, 13, 9.5);
      }
    }
  }

  // ---------------------------------------------------------------- normas
  const normas = quoteNormas(q);
  if (normas.length) { heading(c, 'Normas de Referência:', num); bullets(c, normas, num, 7); }

  // ---------------------------------------------------------------- prazos, validade, pagamento
  if (q.prazoExecucao?.trim()) { heading(c, 'Prazos:', num); para(c, q.prazoExecucao, num); }
  heading(c, `Validade da Proposta: ${q.validadeDias || 0} dias (até ${dateBr(quoteExpiry(q))})`, num);

  const t = docTotals(q.lines, q.descontoValor);
  const pag = [paymentTermText(q.pagamento, t.total), q.condicoesPagamento].map(s => (s || '').trim()).filter(Boolean);
  const banco = bankDetailsLines(quoteBankAccount(q));
  if (pag.length) {
    heading(c, 'Condições de Pagamento:', num);
    if (pag.length) para(c, pag.join('\n\n'), num);
  }
  if (banco.length) {
    heading(c, 'Dados Bancários para Pagamento:', num);
    para(c, banco.join('\n\n'), num, 7, { gap: 0.8 });
  }

  // ---------------------------------------------------------------- valor
  const linhas = q.lines.filter(l => (l.descricao || '').trim() || lineTotal(l));
  if (linhas.length > 1 || t.desconto > 0) {
    // tabela curta + valor da proposta juntos na mesma página
    if (linhas.length <= 12) room(c, 30 + (linhas.length + (t.desconto > 0 ? 2 : 1)) * 7, num);
    heading(c, 'Composição do Valor:', num);
    autoTable(doc, {
      startY: c.y - 1,
      margin: { left: ML + 7, right: MR, top: c.top, bottom: H - c.bottom },
      head: [['Descrição', 'Qtd.', 'Valor unit.', 'Total']],
      body: linhas.map(l => [l.descricao, `${l.quantidade.toLocaleString('pt-BR')} ${l.unidade || ''}`.trim(), money(l.precoUnitario), money(lineTotal(l))]),
      foot: t.desconto > 0 ? [['Desconto', '', '', `− ${money(t.desconto)}`]] : undefined,
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 1.8, textColor: TEXT },
      headStyles: { fillColor: NAVY, textColor: [255, 255, 255] },
      footStyles: { fillColor: [241, 245, 249], textColor: TEXT, fontStyle: 'bold' },
      columnStyles: { 1: { cellWidth: 24, halign: 'right' }, 2: { cellWidth: 28, halign: 'right' }, 3: { cellWidth: 28, halign: 'right' } },
      willDrawPage: d => { if (d.pageNumber > 1) drawBackground(c, num); }
    });
    c.y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  }
  heading(c, `Valor da Proposta: ${money(t.total)} (${capitalize(valorPorExtenso(t.total))})`, num);
  if (q.observacoes?.trim()) { heading(c, 'Observações:', num); para(c, q.observacoes, num); }

  // ---------------------------------------------------------------- aceite
  // link de aprovação pendente: botão clicável no quadro, acima da linha de assinatura
  const signUrl = pdfSignUrl(q);
  const extra = signUrl ? SIGN_LINK_H + 2 : 0;
  room(c, 40 + extra, num);
  c.y += 4;
  doc.setDrawColor(148, 163, 184); doc.setLineWidth(0.3);
  doc.rect(ML + 7, c.y, CW - 7, 32 + extra);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
  doc.text('Aceite da Proposta', ML + 7 + (CW - 7) / 2, c.y + 6, { align: 'center' });
  if (signUrl) { drawSignLink(doc, signUrl, ML + 7 + (CW - 7) / 2 - 45, c.y + 9, 90); doc.setDrawColor(148, 163, 184); doc.setLineWidth(0.3); doc.setTextColor(...TEXT); c.y += extra; }
  doc.line(ML + 30, c.y + 22, W - MR - 23, c.y + 22);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  doc.text(`Responsável${cli ? ` — ${cli.nomeFantasia || cli.razaoSocial}` : ''}          Data: ____/____/______`, ML + 7 + (CW - 7) / 2, c.y + 27, { align: 'center' });
  c.y += 38;

  // ---------------------------------------------------------------- apresentação
  const portfolio = assets.filter(a => a.tipo === 'portfolio').sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  const clientes = assets.filter(a => a.tipo === 'cliente').sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  if (portfolio.length || clientes.length || pr.quemSomos?.trim()) {
    newPage(c, num);
    if (portfolio.length) { heading(c, 'Serviços Executados', num); imageGrid(c, portfolio, 2, 52, num); }
    if (clientes.length) { heading(c, 'Clientes Atendidos', num); imageGrid(c, clientes, 4, 22, num); }
    if (pr.quemSomos?.trim()) { heading(c, 'Quem Somos', num); para(c, pr.quemSomos, num, 7, { gap: 3 }); }
  }

  // número das páginas
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(100, 116, 139);
    if (bg) doc.text(`Página ${i} de ${pages}`, 62, 25);
    else doc.text(`Página ${i} de ${pages}`, W - MR, H - 8, { align: 'right' });
  }
  return doc;
}
