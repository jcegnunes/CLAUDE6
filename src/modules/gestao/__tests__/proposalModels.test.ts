import { beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const mem: Record<string, string> = {};
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (k in mem ? mem[k] : null),
  setItem: (k: string, v: string) => { mem[k] = String(v); },
  removeItem: (k: string) => { delete mem[k]; },
  clear: () => { Object.keys(mem).forEach(k => delete mem[k]); },
  key: (i: number) => Object.keys(mem)[i] ?? null,
  get length() { return Object.keys(mem).length; }
} as Storage);

import { __resetCache, configureStore, saveSettings, upsertRecord } from '../store';
import { __resetLocalStoreForTests } from '../../../services/localStore';
import { getSettings, newQuoteDraft, quoteNormas, quoteObjetivoSugerido, saveQuote } from '../repository';
import { quotePdf } from '../pdf';
import type { ProposalAsset, Quote, ServiceItem } from '../types';

/** PNG (cinza) gerado na hora, para testar as fotos. */
function pngDataUrl(w = 40, h = 30): string {
  const crc = (buf: Buffer) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h, 0x99); for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return 'data:image/png;base64,' + png.toString('base64');
}

// PROPOSTA_IMGS: pasta com imagens reais (só para gerar o PDF de amostra; os testes usam o PNG cinza)
const IMGS = process.env.PROPOSTA_IMGS;
const img = (name: string): string => {
  const p = IMGS && `${IMGS}/${name}`;
  if (!p || !existsSync(p)) return pngDataUrl();
  const b = readFileSync(p);
  return `data:image/${b[0] === 0x89 ? 'png' : 'jpeg'};base64,${b.toString('base64')}`;
};

beforeEach(() => {
  Object.keys(mem).forEach(k => delete mem[k]);
  __resetLocalStoreForTests();
  __resetCache();
  configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
});

function montar(modelo: Quote['modeloProposta'], comImagens = true): Quote {
  saveSettings({
    ...getSettings(),
    empresa: { nome: 'JVM ENGENHARIA & TREINAMENTO', razaoSocial: 'JVM ENGENHARIA LTDA', documento: '29894500000104', endereco: 'EQ 304/307 Conj. F Lote 01 Loja 02', cidade: 'Santa Maria - DF', telefone: '61 98530-0679', email: '' },
    proposta: {
      inscricaoEstadual: '08.084.017.001-58', cep: '72.504-300', creaEmpresa: '16020', responsavelTecnico: 'João Carlos E.G. Nunes', responsavelTitulo: 'Eng. Eletricista',
      creaResponsavel: '24481/D-DF', outrosRegistros: 'Cadastro Bombeiro-DF: CED EMP-S/421-23',
      objetivoPadrao: 'Os serviços serão realizados em conformidade com as normas técnicas e boas práticas de engenharia, em atendimento às normas de segurança do trabalho.',
      quemSomos: 'A JVM Engenharia & Treinamentos atua nos segmentos de engenharia elétrica e qualificação profissional.\n\nNosso propósito é unir conhecimento, experiência e tecnologia.'
    }
  });
  if (comImagens) {
    upsertRecord('proposalAssets', { tipo: 'timbrado', imagem: img('image17.png') } as Partial<ProposalAsset>);
    ['image7.jpeg', 'image8.jpeg', 'image9.jpeg'].forEach((n, i) => upsertRecord('proposalAssets', { tipo: 'portfolio', imagem: img(n), ordem: i, legenda: i === 0 ? 'Ensaio em transformador' : undefined } as Partial<ProposalAsset>));
    ['image11.jpeg', 'image12.png', 'image13.jpg', 'image14.jpg'].forEach((n, i) => upsertRecord('proposalAssets', { tipo: 'cliente', imagem: img(n), ordem: i } as Partial<ProposalAsset>));
  }
  const cli = upsertRecord('clients', { tipo: 'PJ', razaoSocial: 'RCS TECNOLOGIA S/A - Banco do Brasil - Ed. Gráfica', nomeFantasia: 'RCS - BB Ed. Gráfica', documento: '08220952000122', endereco: 'SAAN Quadra 3, 480', cidade: 'Brasília', estado: 'DF', telefone: '', email: '', responsavel: 'Fulano' } as never);
  const sub = upsertRecord('services', {
    codigo: 'SRV-001', nome: 'Manutenção preventiva de subestação', descricao: 'Manutenção preventiva e ensaios elétricos', unidade: 'serviço', precoVenda: 16500, ativo: true, params: {} as any, costItems: [],
    categoria: 'Manutenção em Subestação', capa: img('image1.jpg'), normas: ['ABNT NBR 14039', 'NR-10'],
    escopo: 'Este orçamento visa realizar a manutenção preventiva, limpeza, lubrificação e reaperto dos componentes de alta e baixa tensão da subestação, bem como os ensaios elétricos dos equipamentos, com elaboração de laudo técnico e ART.',
    inspecoes: ['Manutenção preventiva do disjuntor de média tensão (13,8 kV)', '- Ensaio de isolação dos polos do disjuntor', '- Reaperto dos pontos detectados na aferição termográfica', 'Seccionadora de média tensão (13,8 kV)', '- Reaperto dos pontos detectados na aferição termográfica', 'Emissão de laudo técnico e relatório fotográfico com ART'],
    instrumentos: [
      { id: 'i1', ensaio: 'Termografia dos componentes', ensaioDescricao: 'Registro da imagem térmica de cada componente para identificar pontos com aquecimento.', nome: 'Câmera termográfica', modelo: 'Tsi 60+', marca: 'Fluke', imagem: img('image2.tmp') },
      { id: 'i2', ensaio: 'Ensaio da relação de transformação do transformador', ensaioDescricao: 'Verifica a relação de transformação das bobinas.', nome: 'Maleta TTR', modelo: 'TTR 8021', marca: 'Olisil', imagem: img('image3.png') },
      { id: 'i3', ensaio: 'Ensaio da resistência de isolação dos componentes', ensaioDescricao: 'Aplica 5 kV nos equipamentos para verificar falhas de isolação.', nome: 'Megômetro de 5 kV', modelo: 'MD5060x', marca: 'Megabras', imagem: img('image4.png') },
      { id: 'i4', ensaio: 'Ensaio da resistência de contato dos componentes', ensaioDescricao: 'Aplica até 100 A nos contatos de chaves e disjuntores.', nome: 'Micro-ohmímetro', modelo: 'MPK 102e', marca: 'Megabras', imagem: img('image5.png') },
      { id: 'i5', ensaio: 'Ensaio do relé de proteção', ensaioDescricao: 'Verifica o trip do relé e o desarme do disjuntor conforme o estudo de proteção.', nome: 'Maleta trifásica', modelo: 'LND 802', marca: 'Veluke', imagem: img('image6.png') }
    ]
  } as Partial<ServiceItem>);
  const piso = upsertRecord('services', {
    codigo: 'SRV-002', nome: 'Pintura de piso epóxi', descricao: '', unidade: 'serviço', precoVenda: 1500, ativo: true, params: {} as any, costItems: [], normas: ['NR-10', 'ABNT NBR 5410']
  } as Partial<ServiceItem>);
  return saveQuote({
    ...newQuoteDraft(), clientId: cli.id, titulo: 'Orçamento de Manutenção Preventiva e Ensaios Elétricos da Subestação de Energia Elétrica', modeloProposta: modelo, contato: 'Breno',
    prazoExecucao: 'Desligamento programado com antecedência mínima de 15 dias; execução em até 8 horas.', validadeDias: 30,
    lines: [
      { id: 'a', serviceId: sub.id, descricao: 'Manutenção preventiva de subestação', unidade: 'serviço', quantidade: 1, precoUnitario: 15000, custoUnitario: 0 },
      { id: 'b', serviceId: piso.id, descricao: 'Pintura de piso epóxi', unidade: 'serviço', quantidade: 1, precoUnitario: 1500, custoUnitario: 0 }
    ]
  });
}

describe('modelos de proposta', () => {
  it('normas e objetivo do orçamento vêm dos serviços do catálogo', () => {
    const q = montar('simplificada', false);
    expect(quoteNormas(q)).toEqual(['ABNT NBR 14039', 'NR-10', 'ABNT NBR 5410']);
    expect(quoteObjetivoSugerido(q)).toMatch(/^Este orçamento visa realizar/);
  });

  it('simplificada cita as normas, sem as seções da completa', () => {
    const simples = quotePdf(montar('simplificada', false)).output();
    expect(simples).toContain('ABNT NBR 14039; NR-10; ABNT NBR 5410');
    expect(simples).not.toContain('Dados do Cliente');
    expect(simples).not.toContain('Equipamento Utilizado');
  });

  it('completa segue o orçamento detalhado: dados, objetivo, ensaios, descritivo, valor por extenso, aceite e apresentação', () => {
    const doc = quotePdf(montar('completa'));
    const pdf = doc.output();
    for (const s of ['Dados da Empresa', 'I.E.: 08.084.017.001-58', 'Dados do Cliente', 'A/C Breno', 'Objetivo', 'Ensaios El', 'Equipamento Utilizado', 'Modelo: TTR 8021', 'Marca: Megabras',
      'Descritivo dos Servi', 'Ensaio de isola', 'Normas de Refer', 'Prazos', 'Validade da Proposta: 30 dias', 'Composi', 'Valor da Proposta: R$', 'Dezesseis mil e quinhentos reais',
      'Aceite da Proposta', 'Clientes Atendidos', 'Quem Somos', 'CREA 24481/D-DF']) expect(pdf).toContain(s);
    // o mesmo item em dois grupos do descritivo aparece duas vezes
    expect(pdf.split('Reaperto dos pontos detectados').length - 1).toBe(2);
    expect(pdf).toContain('/Subtype /Image');
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(3);
    if (process.env.PROPOSTA_DUMP) writeFileSync(process.env.PROPOSTA_DUMP + '/proposta-completa.pdf', Buffer.from(doc.output('arraybuffer')));
  });

  it('completa sem papel timbrado nem imagens também funciona', () => {
    const doc = quotePdf(montar('completa', false));
    const pdf = doc.output();
    expect(pdf).toContain('Valor da Proposta');
    expect(pdf).not.toContain('Clientes Atendidos');
    if (process.env.PROPOSTA_DUMP) writeFileSync(process.env.PROPOSTA_DUMP + '/proposta-completa-sem-timbrado.pdf', Buffer.from(doc.output('arraybuffer')));
  });
});

describe('proposta simplificada (modelo v5)', () => {
  it('cabeçalho com endereço e engenheiro, blocos e rodapé com contatos', async () => {
    const q = montar('simplificada', false);
    const st = getSettings();
    saveSettings({ ...st, empresa: { ...st.empresa, nome: 'JVM ENGENHARIA & TREINAMENTO', documento: '29894500000104', endereco: 'Quadra EQ 304/307, Santa Maria', cidade: 'Brasília/DF', telefone: '(61) 98530-0679', email: 'contato@exemplo.com.br' },
      proposta: {} });
    // dados da empresa de Configurações e Backup têm prioridade sobre os da Gestão
    vi.stubGlobal('window', Object.assign(globalThis.window || {}, { dispatchEvent: () => true }));
    const { DielectricStorageService } = await import('../../../services/syncEngine');
    DielectricStorageService.saveCompanyInfo({ ...DielectricStorageService.getCompanyInfo(), name: 'JVM ENGENHARIA & TREINAMENTO', cnpj: '29.894.500/0001-04', address: 'Quadra EQ 304/307', number: '', complement: '', neighborhood: 'Santa Maria', city: 'Brasília', state: 'DF', phone: '(61) 98530-0679', email: 'contato@exemplo.com.br', website: 'https://www.exemplo.com.br/', instagram: 'jvm_teste', logoUrl: '', ownerCompanyId: undefined,
      technicalResponsible: { name: 'Fulano de Tal', title: 'Responsável Técnico', creaNumber: '24481/D-DF', rnp: '' } });
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(quotePdf(q).output('arraybuffer')) }).promise;
    const tc = await (await pdf.getPage(1)).getTextContent();
    const txt = tc.items.map(i => ('str' in i ? i.str : '')).join('\n').replace(/ +/g, ' ');
    for (const s of ['Quadra EQ 304/307', 'Santa Maria – Brasília/DF', 'Eng. Fulano de Tal · CREA 24481/D-DF', 'Eng. Fulano de Tal · CREA 24481/D-DF', 'PROPOSTA COMERCIAL', 'CNPJ 29.894.500/0001-04',
      'CLIENTE', 'EMISSÃO', 'VÁLIDA ATÉ', 'SERVIÇOS', 'TOTAL DO ORÇAMENTO', 'De acordo', '(61) 98530-0679', 'www.exemplo.com.br', '@jvm_teste', 'Página 1 de 1']) {
      expect(txt, s).toContain(s);
    }
  });
});

describe('logo do cliente na proposta completa (opcional)', () => {
  const imagens = (q: Quote) => (quotePdf(q).output().match(/\/Subtype \/Image/g) || []).length;
  it('só entra quando marcada no orçamento e o cliente tem logo', async () => {
    const q = montar('completa', false);
    const { host } = await import('../repository');
    const cli = { id: q.clientId, tipo: 'PJ', razaoSocial: 'RCS TECNOLOGIA S/A', nomeFantasia: 'RCS', documento: '08220952000122', endereco: 'SAAN Quadra 3', cidade: 'Brasília', estado: 'DF', telefone: '', email: '', responsavel: 'Fulano' } as never as ReturnType<typeof host.findClient> & object;
    const spy = vi.spyOn(host, 'findClient').mockReturnValue(cli);
    const sem = imagens(q);
    spy.mockReturnValue({ ...cli, logoUrl: pngDataUrl(80, 40) });
    expect(imagens(q)).toBe(sem);
    expect(imagens({ ...q, exibirLogoCliente: true })).toBe(sem + 1);
    spy.mockRestore();
  });
});

describe('dados bancários nas propostas', () => {
  const texto = async (q: Quote) => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(quotePdf(q).output('arraybuffer')) }).promise;
    let t = '';
    for (let i = 1; i <= pdf.numPages; i++) t += (await (await pdf.getPage(i)).getTextContent()).items.map(x => ('str' in x ? x.str : '')).join('\n') + '\n';
    return t.replace(/ +/g, ' ');
  };
  it('aparecem na simplificada e na completa (conta padrão ou primeira com dados) e somem com "não exibir"', async () => {
    for (const modelo of ['simplificada', 'completa'] as const) {
      const q = { ...montar(modelo, false), contaBancariaId: undefined };
      upsertRecord('accounts', { nome: 'Inter', tipo: 'banco', saldoInicial: 0, ativo: true, banco: 'INTER', agencia: '0001-9', conta: '12345678', pix: 'pix@empresa.com.br', favorecido: 'JVM ENGENHARIA LTDA' } as never);
      const t = await texto(q);
      expect(t, modelo).toContain('PIX: pix@empresa.com.br');
      expect(t, modelo).toContain('Banco: INTER');
      expect(t, modelo).toMatch(modelo === 'completa' ? /Dados Bancários para Pagamento/ : /DADOS PARA PAGAMENTO/);
      expect(await texto({ ...q, ocultarDadosBancarios: true }), modelo).not.toContain('pix@empresa.com.br');
      Object.keys(mem).forEach(k => delete mem[k]); __resetLocalStoreForTests(); __resetCache(); configureStore({ companyId: () => 'emp', userName: () => 'Teste' });
    }
  });
});
