/** Dados de exemplo (para testar o módulo na fase local). */
import { saveRecurring, saveSheet, newSheetDraft, approveQuote, ensureDefaults, generateReceivables, saveClient, saveDailyLogsForTeam, saveEntries, saveQuote, saveService, saveSupplier, saveWorker, active, categoryByName, closePayroll } from './repository';
import { addDays, directCost, newId, suggestedPrice, todayIso } from './rules';
import { getSettings } from './store';
import type { CostItem } from './types';

export function loadDemoData(): void {
  ensureDefaults();
  const today = todayIso();
  const p = getSettings().defaultParams;
  const cx = active('accounts')[0]?.id;

  const c1 = saveClient({ tipo: 'PJ', razaoSocial: 'Metalúrgica Horizonte Ltda', nomeFantasia: 'Metalúrgica Horizonte', documento: '12345678000190', endereco: 'Rua das Indústrias, 450', cidade: 'Betim', estado: 'MG', telefone: '(31) 3333-1000', email: 'compras@horizonte.ind.br', responsavel: 'Carla Mendes' });
  const c2 = saveClient({ tipo: 'PJ', razaoSocial: 'Condomínio Residencial Bela Vista', nomeFantasia: 'Cond. Bela Vista', documento: '98765432000110', endereco: 'Av. Central, 1200', cidade: 'Contagem', estado: 'MG', telefone: '(31) 3444-2000', email: 'sindico@belavista.com.br', responsavel: 'Roberto Lima' });

  const w1 = saveWorker({ nome: 'José Pereira', cpf: '11122233344', funcao: 'Eletricista', telefone: '(31) 99999-1111', valorDiaria: 250, valorTransporte: 20, valorRefeicao: 45, pix: '11122233344', ativo: true });
  const w2 = saveWorker({ nome: 'Marcos Silva', cpf: '55566677788', funcao: 'Ajudante', telefone: '(31) 99999-2222', valorDiaria: 150, valorTransporte: 20, valorRefeicao: 45, pix: 'marcos@pix.com', ativo: true });
  saveWorker({ nome: 'Antônio Souza', cpf: '99988877766', funcao: 'Técnico de segurança', telefone: '(31) 99999-3333', valorDiaria: 320, ativo: true });
  const sup = saveSupplier({ nome: 'Elétrica Central Materiais', documento: '33444555000166', telefone: '(31) 3555-3000', email: 'vendas@eletricacentral.com.br' });

  const mk = (nome: string, descricao: string, unidade: string, items: Array<Omit<CostItem, 'id'>>) => {
    const costItems = items.map(i => ({ ...i, id: newId() }));
    const price = Math.ceil(suggestedPrice(directCost(costItems), p) / 10) * 10;
    return saveService({ nome, descricao, unidade, costItems, params: { ...p }, precoVenda: price, ativo: true });
  };
  const s1 = mk('Inspeção de SPDA com laudo', 'Inspeção visual, medição de continuidade e aterramento, laudo NBR 5419', 'serviço', [
    { kind: 'mao_obra', descricao: 'Eletricista', unidade: 'diária', quantidade: 1, custoUnitario: 250 },
    { kind: 'mao_obra', descricao: 'Ajudante', unidade: 'diária', quantidade: 1, custoUnitario: 150 },
    { kind: 'deslocamento', descricao: 'Combustível', unidade: 'km', quantidade: 80, custoUnitario: 1.2 },
    { kind: 'equipamento', descricao: 'Terrômetro (depreciação)', unidade: 'un', quantidade: 1, custoUnitario: 60 }
  ]);
  const s2 = mk('Ensaio dielétrico de EPI (luvas)', 'Ensaio dielétrico por par de luvas isolantes, com certificado', 'par', [
    { kind: 'mao_obra', descricao: 'Técnico de laboratório', unidade: 'h', quantidade: 0.5, custoUnitario: 45 },
    { kind: 'material', descricao: 'Insumos e etiqueta', unidade: 'un', quantidade: 1, custoUnitario: 8 }
  ]);
  const s3 = mk('Treinamento NR-10 (turma)', 'Treinamento básico NR-10, 40 h, até 15 participantes', 'turma', [
    { kind: 'mao_obra', descricao: 'Instrutor', unidade: 'diária', quantidade: 5, custoUnitario: 400 },
    { kind: 'material', descricao: 'Apostilas e certificados', unidade: 'un', quantidade: 15, custoUnitario: 25 }
  ]);

  const line = (s: typeof s1, qtd: number) => ({ id: newId(), tipo: 'servico' as const, serviceId: s.id, descricao: s.nome, unidade: s.unidade, quantidade: qtd, precoUnitario: s.precoVenda, custoUnitario: directCost(s.costItems) });
  const q1 = saveQuote({ clientId: c1.id, titulo: 'Inspeção de SPDA — galpões 1 e 2', dataEmissao: addDays(today, -20), validadeDias: 15, lines: [line(s1, 2), { id: newId(), tipo: 'material', descricao: 'Cabo de cobre nu 35 mm²', unidade: 'm', quantidade: 40, precoUnitario: 32, custoUnitario: 24 }, { id: newId(), tipo: 'material', descricao: 'Conector de medição', unidade: 'un', quantidade: 4, precoUnitario: 45, custoUnitario: 30 }], descontoValor: 100, condicoesPagamento: '50% na aprovação e 50% na entrega do laudo.', prazoExecucao: '10 dias úteis', observacoes: '', status: 'enviado', statusHistory: [] });
  saveQuote({ clientId: c2.id, titulo: 'Treinamento NR-10 para equipe de manutenção', dataEmissao: addDays(today, -3), validadeDias: 15, lines: [line(s3, 1)], descontoValor: 0, condicoesPagamento: 'À vista na conclusão.', prazoExecucao: 'A combinar', observacoes: '', status: 'enviado', statusHistory: [] });
  saveQuote({ clientId: c1.id, titulo: 'Ensaio de luvas isolantes', dataEmissao: today, validadeDias: 10, lines: [line(s2, 20)], descontoValor: 0, condicoesPagamento: '30 dias', prazoExecucao: '5 dias', observacoes: '', status: 'rascunho', statusHistory: [] });

  // ficha igual ao exemplo da planilha (1 dia, 1 engenheiro, 75 km/dia)
  saveSheet({ ...newSheetDraft(), clientId: c2.id, descricao: 'Inspeção de SPDA — bloco A (modelo da planilha)', dias: 1, ajudantes: 0, engenheiros: 1, kmDia: 75, visitas: 0, responsavel: 'Roberto Lima', email: 'sindico@belavista.com.br' });
  saveSheet({ ...newSheetDraft(), clientId: c1.id, descricao: 'Adequação de SPDA com troca de descidas', dias: 3, ajudantes: 2, engenheiros: 1, kmDia: 40, visitas: 1, materiais: 2400, locacoes: 300 });

  const { sale } = approveQuote(q1);
  generateReceivables(sale, { parcelas: 2, primeiroVencimento: addDays(today, -10), intervalo: 30, contaId: cx });
  const rec = active('entries').filter(e => e.saleId === sale.id).sort((a, b) => a.vencimento.localeCompare(b.vencimento))[0];
  if (rec) saveEntries({ ...rec, pagoEm: addDays(today, -9), valorPago: rec.valor, formaPagamento: 'pix' });

  saveDailyLogsForTeam([w1.id, w2.id], { data: addDays(today, -8), quantidade: 1, adicionais: 0, descontos: 0, saleId: sale.id, descricao: 'Inspeção galpão 1' });
  saveDailyLogsForTeam([w1.id, w2.id], { data: addDays(today, -7), quantidade: 1, adicionais: 0, descontos: 0, saleId: sale.id, descricao: 'Inspeção galpão 2' });
  closePayroll(w2.id, addDays(today, -30), today, { vencimento: addDays(today, -6), pagarAgora: { pagoEm: addDays(today, -6), formaPagamento: 'pix', contaId: cx } });
  saveDailyLogsForTeam([w1.id], { data: addDays(today, -1), quantidade: 0.5, adicionais: 0, descontos: 0, descricao: 'Manutenção de equipamentos' });

  saveEntries({ tipo: 'pagar', descricao: 'Cabos e conectores', supplierId: sup.id, saleId: sale.id, categoriaId: categoryByName('Materiais')?.id, valor: 380, vencimento: addDays(today, 5), contaId: cx });
  saveRecurring({ tipo: 'pagar', descricao: 'Aluguel do escritório', valor: 1800, valorVariavel: false, categoriaId: categoryByName('Despesas administrativas')?.id, contaId: cx, diaVencimento: 5, frequencia: 'mensal', inicio: today.slice(0, 7), ativo: true });
  saveRecurring({ tipo: 'pagar', descricao: 'Contador', valor: 650, valorVariavel: false, categoriaId: categoryByName('Despesas administrativas')?.id, contaId: cx, diaVencimento: 10, frequencia: 'mensal', inicio: today.slice(0, 7), ativo: true });
  saveEntries({ tipo: 'pagar', descricao: 'DAS — Simples Nacional', categoriaId: categoryByName('Impostos e taxas')?.id, valor: 640, vencimento: addDays(today, -2), contaId: cx });
}
