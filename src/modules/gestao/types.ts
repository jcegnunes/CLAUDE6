/**
 * Tipos do módulo Gestão Administrativa (orçamentos, vendas de serviço,
 * precificação, contas a pagar/receber e diárias de mão de obra).
 *
 * Todo registro tem companyId, createdAt, updatedAt e deletedAt (exclusão
 * lógica): o mesmo formato dos demais módulos, pronto para a sincronização
 * com o Supabase (tabelas gestao_* com o registro completo em `payload`).
 */

export interface BaseRecord {
  id: string;
  companyId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  createdBy?: string;
}

// ------------------------------------------------------------------ cadastros

/** Cliente local (na integração, vem do cadastro de Clientes da plataforma). */
export interface GClient extends BaseRecord {
  tipo: 'PJ' | 'PF';
  /** logo do cliente (do cadastro da plataforma) */
  logoUrl?: string;
  /** representantes da empresa (nome, e-mail, telefone) */
  representantes?: Array<{ id: string; nome: string; email?: string; telefone?: string; cargo?: string }>;
  razaoSocial: string;
  nomeFantasia: string;
  documento: string; // CNPJ ou CPF
  endereco: string;
  cidade: string;
  estado: string;
  telefone: string;
  email: string;
  responsavel: string;
  observacoes?: string;
  /** forma de pagamento padrão (vai para os orçamentos do cliente) */
  pagamento?: PaymentTerm;
  /** condições de pagamento combinadas (texto da proposta) */
  condicoesPagamento?: string;
}

export interface Supplier extends BaseRecord {
  nome: string;
  documento: string;
  telefone: string;
  email: string;
  categoriaPadrao?: string;
  pix?: string;
  observacoes?: string;
}

/** Profissional pago por diária (mão de obra). */
export interface Worker extends BaseRecord {
  nome: string;
  cpf: string;
  funcao: string;
  telefone: string;
  valorDiaria: number;
  /** valores padrão por dia (preenchem o lançamento da diária) */
  valorTransporte?: number;
  valorRefeicao?: number;
  pix?: string;
  banco?: string;
  ativo: boolean;
  observacoes?: string;
}

export type ExpenseKind = 'mao_obra' | 'material' | 'equipamento' | 'deslocamento' | 'terceiro' | 'outro';

/** Item de custo da composição de preço de um serviço. */
export interface CostItem {
  id: string;
  kind: ExpenseKind;
  descricao: string;
  unidade: string; // diária, un, km, h...
  quantidade: number;
  custoUnitario: number;
}

/** Parâmetros do markup (percentuais sobre o preço de venda). */
export interface PricingParams {
  impostosPct: number; // ISS, PIS, COFINS, Simples...
  despesasIndiretasPct: number; // rateio administrativo
  comissaoPct: number;
  lucroPct: number;
}

/** Serviço do catálogo, com a composição de preço (precificação). */
export interface ServiceItem extends BaseRecord {
  codigo: string;
  nome: string;
  descricao: string;
  unidade: string;
  costItems: CostItem[];
  params: PricingParams;
  /** Preço praticado (pode ser arredondado ou diferente do sugerido). */
  precoVenda: number;
  ativo: boolean;
  /** códigos da NFS-e Nacional deste serviço (usados ao emitir a nota do orçamento) */
  nfse?: ServiceNfseCodes;
  /** categoria (Manutenção em Subestação, SPDA e Aterramento...) */
  categoria?: string;
  /** normas de referência (NBR 5419, NR-10...) */
  normas?: string[];
  /** instrumentos utilizados no serviço */
  instrumentos?: ServiceInstrument[];
  /** descrição detalhada do serviço (proposta completa) */
  escopo?: string;
  /** foto de capa da proposta completa */
  capa?: string;
  /** inspeções e ensaios realizados (proposta completa) */
  inspecoes?: string[];
}

/** Modelo da proposta em PDF: simplificada (cita as normas) ou completa (escopo, inspeções, normas e instrumentos). */
export type ProposalModel = 'simplificada' | 'completa';

export interface ServiceInstrument {
  id: string;
  nome: string;
  descricao?: string;
  /** foto do equipamento, reduzida (JPEG em data URL) para sincronizar junto com o serviço */
  imagem?: string;
  modelo?: string;
  marca?: string;
  /** ensaio em que o equipamento é usado (proposta completa: "Ensaio ... / Equipamento utilizado") */
  ensaio?: string;
  /** o que o ensaio verifica */
  ensaioDescricao?: string;
}

/** Imagens da proposta completa (registros próprios para não pesar nas configurações). */
export type ProposalAssetKind = 'timbrado' | 'portfolio' | 'cliente' | 'logo';
export interface ProposalAsset extends BaseRecord {
  tipo: ProposalAssetKind;
  /** JPEG/PNG reduzido em data URL */
  imagem: string;
  legenda?: string;
  ordem?: number;
}

/** Textos da proposta completa (Configurações). */
export interface ProposalSettings {
  inscricaoEstadual?: string;
  creaEmpresa?: string;
  responsavelTecnico?: string;
  /** ex.: Eng. Eletricista */
  responsavelTitulo?: string;
  creaResponsavel?: string;
  /** outros registros, um por linha (ex.: Cadastro Bombeiro-DF: CED EMP-S/421-23) */
  outrosRegistros?: string;
  cep?: string;
  quemSomos?: string;
  /** frase padrão ao fim do objetivo */
  objetivoPadrao?: string;
  /** rodapé da proposta simplificada */
  site?: string;
  instagram?: string;
}

export interface ServiceNfseCodes { cTribNac: string; cNBS?: string; cIndOp?: string; cstIbsCbs?: string; cClassTrib?: string }

/** Categoria de serviço (cadastro em Parâmetros da Gestão → Categorias de serviço e NFS-e), com os dados da NFS-e. */
export interface ServiceCategory {
  id: string;
  nome: string;
  ativo?: boolean;
  /** códigos da NFS-e das notas desta categoria */
  nfse?: ServiceNfseCodes;
  /** texto padrão da discriminação do serviço na nota */
  descricaoNota?: string;
  /** o tomador costuma reter o ISS nesta categoria */
  issRetido?: boolean;
  /** alíquota do ISS (%) quando retido */
  issAliq?: number;
}

export interface FinanceAccount extends BaseRecord {
  nome: string; // Caixa, Banco X...
  tipo: 'caixa' | 'banco' | 'cartao' | 'outro';
  saldoInicial: number;
  ativo: boolean;
  /** dados bancários (para a proposta e para o cliente pagar) */
  banco?: string;
  agencia?: string;
  conta?: string;
  pix?: string;
  /** favorecido / titular (nome e CNPJ/CPF) */
  favorecido?: string;
  /** dados que vão por padrão nas novas propostas */
  padraoProposta?: boolean;
}

/** Forma de pagamento do orçamento. */
export type PaymentTermKind = 'avista' | 'prazo' | 'parcelado';
export interface PaymentTerm {
  tipo: PaymentTermKind;
  /** a prazo: dias para o pagamento (30, 60, 90...) */
  dias?: number;
  /** parcelado: nº de parcelas, dias até a 1ª (0 = na aprovação/entrada) e intervalo entre elas */
  parcelas?: number;
  primeiraDias?: number;
  intervaloDias?: number;
}

/** Linha do DRE em que a categoria entra. */
export type DreGroup = 'receita' | 'receita_financeira' | 'imposto' | 'custo' | 'despesa' | 'fora';

export interface Category extends BaseRecord {
  nome: string;
  tipo: 'receita' | 'despesa';
  /** ausente: definido pelo nome/tipo (ver dreGroupOf) */
  grupoDre?: DreGroup;
}

// ----------------------------------------------------------------- comercial

export type LineKind = 'servico' | 'material';

export interface QuoteLine {
  id: string;
  /** Serviço ou material (ausente = serviço, orçamentos antigos) */
  tipo?: LineKind;
  serviceId?: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  precoUnitario: number;
  /** Custo unitário estimado (da composição), para mostrar a margem. */
  custoUnitario: number;
  /** gerado pela ficha de precificação (refeito a cada sincronização) */
  fromSheet?: boolean;
}

/** Arquivo anexado (o conteúdo fica no IndexedDB, ver attachments.ts). */
export interface Attachment {
  id: string;
  nome: string;
  tipo: string;
  tamanho: number;
  enviadoEm: string;
}

/** Pedido de compra (PC/OC) emitido pelo cliente para o orçamento. */
export interface PurchaseOrder {
  numero: string;
  data?: string;
  valor?: number;
  /** outras referências do cliente: requisição, OS, contrato... */
  referencias?: string;
  comprador?: string;
  observacoes?: string;
  anexos: Attachment[];
}

export type QuoteStatus = 'rascunho' | 'enviado' | 'aprovado' | 'recusado' | 'cancelado';

export interface Quote extends BaseRecord {
  numero: string;
  clientId: string;
  titulo: string;
  /** categoria do serviço (Manutenção em Subestação, SPDA e Aterramento...) */
  categoria?: string;
  dataEmissao: string;
  validadeDias: number;
  lines: QuoteLine[];
  descontoValor: number;
  condicoesPagamento: string;
  prazoExecucao: string;
  observacoes: string;
  status: QuoteStatus;
  /** Pedido de compra do cliente que autorizou o serviço */
  pedido?: PurchaseOrder;
  /** forma de pagamento (gera o texto na proposta e as parcelas ao aprovar) */
  pagamento?: PaymentTerm;
  /** conta cujos dados bancários aparecem na proposta */
  contaBancariaId?: string;
  /** não mostrar os dados bancários na proposta */
  ocultarDadosBancarios?: boolean;
  /** modelo do PDF da proposta (padrão: simplificada) */
  modeloProposta?: ProposalModel;
  /** proposta completa: mostrar a logo do cliente (do cadastro) nos dados do cliente */
  exibirLogoCliente?: boolean;
  /** aos cuidados de (contato do cliente) */
  contato?: string;
  /** objetivo da proposta completa (vazio: escopo dos serviços do catálogo) */
  objetivo?: string;
  /** oportunidade do funil comercial */
  opportunityId?: string;
  /** motivo da reprovação (perda) */
  motivoPerda?: string;
  motivoPerdaObs?: string;
  /** códigos da NFS-e deste orçamento (senão, os do serviço do catálogo de maior valor) */
  nfse?: ServiceNfseCodes;
  /** Obra (registro interno de execução/financeiro) criada ao aprovar */
  saleId?: string;
  /** vendedor (comissão): nome do responsável comercial */
  vendedor?: string;
  /** % de comissão deste orçamento (vazio = do vendedor ou padrão) */
  comissaoPct?: number;
  statusHistory: Array<{ status: QuoteStatus; at: string; by?: string }>;
  /** link de aprovação enviado ao cliente (o último) */
  linkAprovacao?: QuoteApprovalLink;
  /** resposta do cliente pelo link: aprovação assinada ou recusa */
  aprovacaoCliente?: QuoteClientApproval;
  /** envios da proposta ao cliente (WhatsApp, e-mail) */
  enviosProposta?: Array<{ canal: 'whatsapp' | 'email'; para: string; em: string; por?: string }>;
}

/** Link de aprovação do orçamento (a proposta fica congelada no servidor). */
export interface QuoteApprovalLink {
  token: string;
  url: string;
  criadoEm: string;
  expiraEm: string;
  /** SHA-256 da proposta enviada (resumo + PDF) */
  docHash: string;
  status: 'pendente' | 'aprovado' | 'recusado' | 'cancelado';
}

/** Resposta do cliente pelo link (registro da assinatura eletrônica). */
export interface QuoteClientApproval {
  decisao: 'aprovado' | 'recusado';
  nome: string;
  documento?: string;
  email?: string;
  /** imagem PNG (data URL) da assinatura feita na tela */
  assinatura?: string;
  motivo?: string;
  ip?: string;
  navegador?: string;
  em: string;
  docHash: string;
  token: string;
}

export type SaleStatus = 'aberta' | 'em_execucao' | 'aguardando_pagamento' | 'concluida' | 'cancelada';

/** Status do orçamento no dia a dia (aprovação + andamento da obra). */
export type QuoteAndamento = 'aguardando_aprovacao' | 'aprovado' | 'em_andamento' | 'aguardando_pagamento' | 'concluido' | 'reprovado';

export interface Sale extends BaseRecord {
  numero: string;
  clientId: string;
  quoteId?: string;
  titulo: string;
  /** categoria do serviço (vem do orçamento) */
  categoria?: string;
  dataVenda: string;
  lines: QuoteLine[];
  descontoValor: number;
  status: SaleStatus;
  dataInicio?: string;
  dataConclusao?: string;
  observacoes: string;
}

// ---------------------------------------------------------------- financeiro

export type EntryType = 'receber' | 'pagar';
export type PaymentMethod = 'pix' | 'dinheiro' | 'boleto' | 'transferencia' | 'cartao' | 'cheque' | 'outro';

/** Lançamento financeiro (uma parcela). */
export interface FinanceEntry extends BaseRecord {
  tipo: EntryType;
  descricao: string;
  /** gerado por uma conta recorrente (e o mês de referência, aaaa-mm) */
  recurringId?: string;
  competencia?: string;
  categoriaId?: string;
  clientId?: string;
  supplierId?: string;
  workerId?: string;
  saleId?: string;
  payrollId?: string;
  documento?: string; // NF, boleto...
  /** NFS-e que gerou a parcela (emitida a partir do orçamento) */
  nfseId?: string;
  parcela?: string; // "1/3"
  valor: number;
  vencimento: string;
  contaId?: string;
  /** Baixa */
  pagoEm?: string;
  valorPago?: number;
  jurosMulta?: number;
  desconto?: number;
  formaPagamento?: PaymentMethod;
  cancelado?: boolean;
  observacoes?: string;
  /** compra de material que gerou a parcela */
  purchaseId?: string;
  /** contrato de manutenção que gerou a parcela */
  contractId?: string;
  /** fechamento de comissão que pagou a comissão desta parcela recebida */
  commissionPayoutId?: string;
  /** funcionário (salário da folha) */
  employeeId?: string;
  /** folha mensal que gerou a parcela */
  payrollRunId?: string;
  /** veículo (abastecimento/manutenção da frota) */
  vehicleId?: string;
}

// ------------------------------------------------------------------- diárias

export interface DailyLog extends BaseRecord {
  workerId: string;
  data: string;
  /** 1 = diária inteira, 0.5 = meia diária */
  quantidade: number;
  valorDiaria: number;
  /** passagem / combustível do dia */
  transporte?: number;
  /** alimentação do dia */
  refeicao?: number;
  adicionais: number; // outros: hora extra, bônus
  descontos: number; // adiantamentos, faltas
  saleId?: string; // obra/serviço onde trabalhou
  /** orçamento da atividade da agenda que gerou a diária */
  quoteId?: string;
  /** atividade da agenda que gerou a diária */
  taskId?: string;
  descricao: string;
  /** Fechamento em que foi paga */
  payrollId?: string;
}

/** Fechamento/pagamento das diárias de um profissional em um período. */
export interface Payroll extends BaseRecord {
  numero: string;
  workerId: string;
  periodoInicio: string;
  periodoFim: string;
  logIds: string[];
  totalDiarias: number;
  totalTransporte?: number;
  totalRefeicao?: number;
  totalAdicionais: number;
  totalDescontos: number;
  total: number;
  /** Lançamento em contas a pagar */
  entryId?: string;
  pagoEm?: string;
  formaPagamento?: PaymentMethod;
}

// ------------------------------------------------------------- configuração

export interface GestaoSettings {
  companyId: string;
  empresa: {
    nome: string;
    razaoSocial: string;
    documento: string;
    endereco: string;
    cidade: string;
    telefone: string;
    email: string;
  };
  defaultParams: PricingParams;
  quoteValidadeDias: number;
  quoteCondicoes: string;
  quoteObservacoes: string;
  counters: { orcamento: number; venda: number; fechamento: number; servico: number; precificacao?: number; oportunidade?: number; compra?: number; contrato?: number; material?: number; comissao?: number };
  /** áreas que cada usuário acessa (id do usuário → áreas); sem registro = todas. Administrador sempre vê tudo. */
  acessos?: Record<string, GestaoArea[]>;
  /** comissões de venda */
  comissao?: CommissionSettings;
  /** Simples Nacional: anexo e folha (fator R) para estimar a alíquota efetiva */
  simples?: SimplesSettings;
  /** carência (dias) e mensagem de cobrança por WhatsApp */
  cobranca?: { mensagem?: string };
  /** folha de pagamento (tabelas e percentuais; confira os vigentes com o contador) */
  rh?: RhSettings;
  /** Valores padrão das novas fichas de precificação */
  sheetRef: SheetRefValues;
  sheetPct: SheetPercents;
  /** Dados fiscais da NFS-e (os do certificado, ambiente e numeração ficam no servidor) */
  nfse?: NfseSettings;
  /** textos da proposta completa */
  proposta?: ProposalSettings;
  /** categorias de serviço (vazio = lista padrão) */
  categoriasServico?: ServiceCategory[];
  updatedAt: string;
}

// ---------------------------------------------------------------- NFS-e

/** Serviço do catálogo fiscal (código de tributação nacional + NBS + texto padrão). */
export interface NfseServico {
  id: string;
  nome: string;
  /** 6 dígitos: item, subitem e desdobro (LC 116) */
  cTribNac: string;
  /** 9 dígitos */
  cNBS?: string;
  descricao: string;
  /** IBS/CBS (obrigatório a partir de 2027): indicador da operação (6 dígitos, Anexo VII) */
  cIndOp?: string;
  /** IBS/CBS: CST (3 dígitos) */
  cstIbsCbs?: string;
  /** IBS/CBS: classificação tributária (6 dígitos) */
  cClassTrib?: string;
}

export interface NfseSettings {
  /** município emissor (IBGE, 7 dígitos) */
  cLocEmi: string;
  /** inscrição municipal (opcional) */
  im?: string;
  /** 1 não optante, 2 MEI, 3 ME/EPP */
  opSimpNac: 1 | 2 | 3;
  /** 1 tributos federais e municipal pelo SN, 2 ISSQN fora do SN, 3 ambos fora */
  regApTribSN: 1 | 2 | 3;
  regEspTrib: number;
  /** informar o grupo IBS/CBS nas notas (padrão sim; "não" só vale até 31/12/2026) */
  ibsCbsInformar?: boolean;
  /** Simples: regime de apuração do IBS/CBS — 1 pelo SN; 2 CBS pelo SN e IBS regular; 3 ambos regular */
  regApIBSCBSSN?: 1 | 2 | 3;
  /** % aproximado total dos tributos no Simples (alíquota efetiva) */
  pTotTribSN: number;
  /** alíquota do ISS quando retido pelo tomador */
  issAliq: number;
  servicos: NfseServico[];
  /** texto padrão das informações complementares */
  infoPadrao?: string;
  /** endereço do servidor Node.js da NFS-e (Vercel), ex.: https://jvm-nfse.vercel.app/api/nfse */
  servidorUrl?: string;
}

export type NfseStatus = 'autorizada' | 'rejeitada' | 'pendente' | 'cancelada';

/** NFS-e emitida por este sistema (homologação ou produção). */
export interface NfseNote extends BaseRecord {
  ambiente: 1 | 2;
  status: NfseStatus;
  serie: string;
  nDPS: number;
  idDps: string;
  chave?: string;
  numero?: string;
  codigoVerificacao?: string;
  dataEmissao: string;
  dCompet: string;
  clientId?: string;
  saleId?: string;
  /** orçamento que originou a nota */
  quoteId?: string;
  entryId?: string;
  invoiceId?: string;
  tomadorDoc: string;
  tomadorNome: string;
  cTribNac: string;
  descricao: string;
  valorServico: number;
  desconto: number;
  issRetido: boolean;
  pAliq?: number;
  valorLiquido: number;
  erros?: Array<{ codigo: string; descricao: string }>;
  alertas?: Array<{ codigo: string; descricao: string }>;
  /** XML da NFS-e (gzip + base64, como a Sefin devolve) */
  nfseXmlGz?: string;
  eventoXmlGz?: string;
  canceladaEm?: string;
  motivoCancelamento?: string;
}

export interface GestaoData {
  clients: GClient[];
  suppliers: Supplier[];
  workers: Worker[];
  services: ServiceItem[];
  accounts: FinanceAccount[];
  categories: Category[];
  quotes: Quote[];
  sales: Sale[];
  entries: FinanceEntry[];
  dailyLogs: DailyLog[];
  payrolls: Payroll[];
  pricingSheets: PricingSheet[];
  invoices: Invoice[];
  bankTxs: BankTx[];
  recurring: RecurringRule[];
  nfse: NfseNote[];
  proposalAssets: ProposalAsset[];
  opportunities: Opportunity[];
  contacts: Contact[];
  interactions: Interaction[];
  tasks: CrmTask[];
  onCall: OnCallSchedule[];
  audit: AuditEntry[];
  products: Product[];
  stockMoves: StockMove[];
  purchases: Purchase[];
  contracts: Contract[];
  commissionPayouts: CommissionPayout[];
  employees: Employee[];
  payrollRuns: PayrollRun[];
  vacations: Vacation[];
  vehicles: Vehicle[];
  fuelLogs: FuelLog[];
  vehicleExpenses: VehicleExpense[];
  trips: Trip[];
}

export type CollectionName = keyof GestaoData;

// ------------------------------------------------ ficha de precificação (planilha JVM)

/** Valores de referência da planilha "Precificação Serviços JVM". */
export interface SheetRefValues {
  diariaAjudante: number;
  diariaEngenharia: number;
  refeicao: number;
  passagem: number; // ida e volta
  gasolina: number; // R$/litro
  visita: number; // visita técnica / orçamento
  custosFixos: number; // contador, água, luz, uniforme, EPI
  manutencaoKm: number; // seguro + manutenção + IPVA por km
  kmPorLitro: number; // consumo do veículo (planilha: 10)
}

export interface SheetPercents {
  outrasDespesas: number; // sobre os materiais (10%)
  impostoMateriais: number; // sobre os materiais (12%)
  impostoNota: number; // sobre subtotal + margem (10%)
  margem: number; // sobre o subtotal operacional (30%)
  desconto: number; // folga para desconto, somada ao total da nota (13%)
  /** lucro mínimo aceitável, em % do preço (análise de desconto) */
  lucroMinimo?: number;
}

export interface SheetRealized {
  materiais: number;
  maoObraTerceira: number;
  maoObraEngenharia: number;
  despesasOperacionais: number;
}

export type PricingSheetStatus = 'em_elaboracao' | 'enviado' | 'aprovado' | 'recusado' | 'cancelado';

export interface PricingSheet extends BaseRecord {
  numero: string;
  data: string;
  status: PricingSheetStatus;
  clientId: string;
  condPagamento: string;
  responsavel: string;
  email: string;
  descricao: string;
  /** categoria do serviço (vai para o orçamento) */
  categoria?: string;
  // Locação de Homem Hora - HH
  dias: number;
  ajudantes: number;
  engenheiros: number;
  kmDia: number;
  visitas: number;
  ref: SheetRefValues;
  // Custo dos materiais
  materiais: number;
  locacoes: number;
  pct: SheetPercents;
  observacao: string;
  realizado: SheetRealized;
  quoteId?: string;
  saleId?: string;
}

// ----------------------------------------------------------------- conciliação

/** Nota fiscal de serviço emitida (importada do PDF ou digitada). */
export interface Invoice extends BaseRecord {
  numero: string;
  numeroDps?: string;
  dataEmissao: string;
  tomadorDoc: string;
  tomadorNome: string;
  descricao: string;
  valorServico: number;
  /** o que o cliente deposita (serviço − retenções) */
  valorLiquido: number;
  retencoes: number;
  cancelada: boolean;
  arquivo?: string;
  clientId?: string;
  /** obra (orçamento aprovado) */
  saleId?: string;
  /** parcela a receber ligada à nota */
  entryId?: string;
  /** NFS-e emitida pelo sistema: chave de acesso e registro da emissão */
  chaveAcesso?: string;
  nfseId?: string;
}

export type BankTxStatus = 'pendente' | 'conciliado' | 'ignorado';

/** Lançamento do extrato bancário importado. */
export interface BankTx extends BaseRecord {
  contaId: string;
  data: string;
  valor: number; // + crédito, − débito
  descricao: string;
  fitid: string;
  status: BankTxStatus;
  entryId?: string;
  /** pagamento único que quitou várias parcelas */
  entryIds?: string[];
  /** lançamento criado pela própria conciliação (receita/despesa avulsa) */
  entryCriado?: boolean;
  arquivo?: string;
}

// ------------------------------------------------------------ recorrentes

export type RecurringFrequency = 'mensal' | 'trimestral' | 'anual';

/** Conta que se repete (aluguel, contador, DAS, internet, contrato mensal de cliente...). */
export interface RecurringRule extends BaseRecord {
  tipo: EntryType;
  descricao: string;
  valor: number;
  /** valor muda todo mês (DAS, energia): o lançamento é uma estimativa */
  valorVariavel: boolean;
  categoriaId?: string;
  supplierId?: string;
  clientId?: string;
  contaId?: string;
  diaVencimento: number;
  frequencia: RecurringFrequency;
  inicio: string; // aaaa-mm (primeiro mês)
  fim?: string; // aaaa-mm (último mês), vazio = sem fim
  ativo: boolean;
  observacoes?: string;
}

// ------------------------------------------------------------------ CRM (comercial)

/** Etapas do funil comercial. */
export type OpportunityStage = 'contato' | 'visita' | 'proposta' | 'negociacao' | 'ganho' | 'perdido';
export type LeadOrigin = 'indicacao' | 'cliente_recorrente' | 'site' | 'whatsapp' | 'telefone' | 'redes_sociais' | 'licitacao' | 'prospeccao' | 'outro';

/** Oportunidade de venda (antes e durante o orçamento). */
export interface Opportunity extends BaseRecord {
  numero: string;
  titulo: string;
  clientId?: string;
  /** lead ainda sem cadastro de cliente (nome/empresa) */
  prospect?: string;
  prospectContato?: string;
  contatoId?: string;
  origem?: LeadOrigin;
  etapa: OpportunityStage;
  valorPrevisto: number;
  /** % de chance (vazio = padrão da etapa) */
  probabilidade?: number;
  previsaoFechamento?: string;
  categoria?: string;
  responsavel?: string;
  motivoPerda?: string;
  motivoPerdaObs?: string;
  /** data em que virou ganho/perdido */
  fechadaEm?: string;
  observacoes?: string;
}

/** Contato (pessoa) de um cliente. */
export interface Contact extends BaseRecord {
  clientId: string;
  nome: string;
  cargo?: string;
  telefone?: string;
  whatsapp?: string;
  email?: string;
  principal?: boolean;
  observacoes?: string;
}

export type InteractionKind = 'ligacao' | 'whatsapp' | 'email' | 'visita' | 'reuniao' | 'nota';

/** Registro de contato com o cliente (histórico). */
export interface Interaction extends BaseRecord {
  tipo: InteractionKind;
  /** data e hora (ISO) */
  data: string;
  resumo: string;
  clientId?: string;
  opportunityId?: string;
  quoteId?: string;
  contatoId?: string;
  autor?: string;
}

/** Tarefa / follow-up. */
export interface CrmTask extends BaseRecord {
  titulo: string;
  /** aaaa-mm-dd */
  vencimento: string;
  /** último dia, para compromissos de vários dias (ex.: viagem) */
  ate?: string;
  hora?: string;
  /** cor no calendário (chave de TASK_COLORS) */
  cor?: string;
  clientId?: string;
  opportunityId?: string;
  quoteId?: string;
  responsavel?: string;
  /** colaboradores escalados para a atividade (cadastro de profissionais) */
  colaboradores?: string[];
  /** responsável = plantonista do dia desta escala */
  escalaId?: string;
  /** visita preventiva gerada por um contrato de manutenção */
  contractId?: string;
  concluidaEm?: string;
  observacoes?: string;
}

// ------------------------------------------------------------------ escala de plantão

/** Regime do plantão: horas trabalhadas x horas de descanso. */
export type ShiftRegime = '24x72' | '24x48' | '12x36';

export interface OnCallMember {
  id: string;
  nome: string;
  /** profissional do cadastro de diárias (opcional) */
  workerId?: string;
  telefone?: string;
}

/** Escala de plantão (ex.: 24x72 com 4 técnicos = um plantonista por dia). */
export interface OnCallSchedule extends BaseRecord {
  nome: string;
  regime: ShiftRegime;
  /** primeiro dia do ciclo (aaaa-mm-dd): o 1º da equipe entra neste dia */
  inicio: string;
  /** hora da troca de plantão (ex.: 07:00) */
  horaTroca: string;
  /** ordem do revezamento */
  equipe: OnCallMember[];
  /** último dia (opcional) */
  fim?: string;
  ativo?: boolean;
  observacoes?: string;
}

// ------------------------------------------------------------------ auditoria

export type AuditAction = 'criou' | 'alterou' | 'excluiu' | 'restaurou' | 'conflito';
export interface AuditChange { campo: string; de: string; para: string }

/** Histórico de alterações (quem, quando, o quê). Gravado pelo store a cada alteração. */
export interface AuditEntry extends BaseRecord {
  at: string;
  userId?: string;
  userName?: string;
  action: AuditAction;
  collection: string;
  recordId: string;
  label?: string;
  changes?: AuditChange[];
}

// ------------------------------------------------------------------ acessos

/** Áreas do módulo para o controle de acesso por usuário. */
export type GestaoArea = 'comercial' | 'financeiro' | 'operacional' | 'rh' | 'cadastros';

// ------------------------------------------------------------- materiais e estoque

export interface Product extends BaseRecord {
  codigo: string;
  nome: string;
  unidade: string;
  categoria?: string;
  /** abaixo disso aparece em "repor" */
  estoqueMinimo: number;
  /** custo de referência quando ainda não houve entrada */
  custoReferencia: number;
  fornecedorId?: string;
  localizacao?: string;
  ativo: boolean;
  observacoes?: string;
  /** códigos do item nas notas dos fornecedores (reconhece o material na próxima importação) */
  codigosFornecedor?: string[];
}

export type StockMoveKind = 'entrada' | 'saida' | 'ajuste';

/** Movimento de estoque. Entrada/saída: quantidade positiva; ajuste: + ou −. */
export interface StockMove extends BaseRecord {
  productId: string;
  data: string;
  tipo: StockMoveKind;
  quantidade: number;
  /** entrada: custo pago por unidade; saída: custo médio na data (gravado na saída) */
  custoUnitario: number;
  /** saída para uma obra (entra no custo real dela) */
  saleId?: string;
  purchaseId?: string;
  observacao?: string;
}

// ------------------------------------------------------------------ compras

export type PurchaseStatus = 'rascunho' | 'enviado' | 'recebido' | 'cancelado';

export interface PurchaseItem {
  id: string;
  productId?: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  custoUnitario: number;
}

/** Pedido de compra a fornecedor. Com obra: vai direto para a obra; sem obra: entra no estoque. */
export interface Purchase extends BaseRecord {
  numero: string;
  supplierId?: string;
  data: string;
  previsaoEntrega?: string;
  status: PurchaseStatus;
  itens: PurchaseItem[];
  frete: number;
  desconto: number;
  /** compra direto para a obra (não passa pelo estoque) */
  saleId?: string;
  /** parcelas a pagar */
  parcelas: number;
  primeiroVencimento?: string;
  intervaloDias?: number;
  contaId?: string;
  recebidoEm?: string;
  observacoes?: string;
  /** nota fiscal do fornecedor (importada do XML, PDF ou foto) */
  notaNumero?: string;
  notaSerie?: string;
  notaChave?: string;
}

// ------------------------------------------------------------------ contratos

export type ContractStatus = 'ativo' | 'suspenso' | 'encerrado';
export type ReadjustIndex = 'IPCA' | 'IGP-M' | 'INPC' | 'fixo' | 'nenhum';
export type VisitFrequency = 'nenhuma' | 'mensal' | 'bimestral' | 'trimestral' | 'semestral' | 'anual';

export interface ContractReadjust { data: string; pct: number; valorAnterior: number; valorNovo: number; indice: ReadjustIndex; obs?: string }

/** Contrato de manutenção: faturamento recorrente, reajuste anual e visitas programadas. */
export interface Contract extends BaseRecord {
  numero: string;
  clientId: string;
  titulo: string;
  escopo?: string;
  /** aaaa-mm-dd */
  inicio: string;
  fim?: string;
  valorMensal: number;
  diaVencimento: number;
  frequencia: RecurringFrequency;
  indice: ReadjustIndex;
  /** % do reajuste quando o índice é fixo */
  pctFixo?: number;
  reajustes: ContractReadjust[];
  visitas: VisitFrequency;
  /** dia do mês preferido para as visitas */
  diaVisita?: number;
  responsavel?: string;
  /** prazo de atendimento de chamados (horas) */
  slaHoras?: number;
  status: ContractStatus;
  contaId?: string;
  categoriaId?: string;
  /** conta recorrente que gera as parcelas */
  recurringId?: string;
  quoteId?: string;
  observacoes?: string;
}

// ------------------------------------------------------------------ comissões

export interface CommissionSettings {
  /** % padrão sobre o valor recebido */
  padraoPct: number;
  /** % por vendedor (nome → %) */
  porVendedor?: Record<string, number>;
}

/** Fechamento das comissões de um vendedor (gera a conta a pagar). */
export interface CommissionPayout extends BaseRecord {
  numero: string;
  vendedor: string;
  /** parcelas recebidas incluídas */
  entryIds: string[];
  base: number;
  total: number;
  entryId?: string;
  data: string;
}

// ------------------------------------------------------------------ Simples Nacional

export type SimplesAnexo = 'III' | 'IV' | 'V';
export interface SimplesSettings {
  anexo: SimplesAnexo;
  /** folha de salários dos últimos 12 meses (com pró-labore e encargos), para o fator R */
  folha12m?: number;
}

// ------------------------------------------------------------------ RH

export type EmploymentType = 'clt' | 'pro_labore' | 'estagio' | 'pj';

/** Documento com validade (ASO, CNH, contrato de experiência...). */
export interface EmployeeDoc { id: string; tipo: string; descricao?: string; validade?: string }

export interface Employee extends BaseRecord {
  nome: string;
  cpf: string;
  cargo: string;
  telefone?: string;
  email?: string;
  /** aaaa-mm-dd */
  admissao: string;
  demissao?: string;
  vinculo: EmploymentType;
  salarioBase: number;
  /** adicional de periculosidade (eletricidade) */
  periculosidade: boolean;
  dependentesIR: number;
  /** custo do vale-transporte por dia útil */
  valeTransporteDia?: number;
  /** dias úteis no mês para o VT (padrão 22) */
  diasVT?: number;
  /** desconta 6% do salário de VT (padrão sim) */
  descontaVT?: boolean;
  valeRefeicaoMes?: number;
  planoSaudeMes?: number;
  outrosBeneficiosMes?: number;
  pix?: string;
  banco?: string;
  documentos: EmployeeDoc[];
  ativo: boolean;
  observacoes?: string;
}

/** Apropriação do custo do funcionário nas obras (% do mês). */
export interface PayrollRateio { saleId: string; pct: number }

/** Lançamentos do funcionário no mês. */
export interface PayslipLine {
  employeeId: string;
  /** dias trabalhados no mês (30 = mês cheio) */
  dias: number;
  he50: number;
  he100: number;
  faltas: number;
  outrosProventos: number;
  outrosDescontos: number;
  adiantamento: number;
  rateio: PayrollRateio[];
  /** valores informados pela contabilidade (substituem o cálculo) */
  inssManual?: number;
  irrfManual?: number;
  obs?: string;
}

export type PayrollRunStatus = 'aberta' | 'fechada';

/** Folha mensal (gerencial): proventos, descontos, encargos e custo de cada funcionário. */
export interface PayrollRun extends BaseRecord {
  /** aaaa-mm */
  competencia: string;
  status: PayrollRunStatus;
  linhas: PayslipLine[];
  fechadaEm?: string;
  vencimentoSalarios?: string;
}

export interface Vacation extends BaseRecord {
  employeeId: string;
  inicio: string;
  dias: number;
  /** dias vendidos (abono pecuniário) */
  abonoDias?: number;
  obs?: string;
}

export interface RhSettings {
  /** INSS do empregado: [teto da faixa, alíquota %] (progressivo) */
  inss: Array<[number, number]>;
  /** IRRF mensal: [teto da faixa, alíquota %, parcela a deduzir] */
  irrf: Array<[number, number, number]>;
  irrfDependente: number;
  /** desconto simplificado mensal (usa o mais vantajoso) */
  irrfSimplificado: number;
  /** redução do IR para rendimentos até R$ 7.350 (Lei 15.270/2025, a partir de 2026) */
  redutorLei15270: boolean;
  fgtsPct: number;
  /** INSS patronal + RAT + terceiros (no Simples Anexo III/V: 0, já está no DAS) */
  patronalPct: number;
  /** dia do pagamento dos salários no mês seguinte */
  diaSalario: number;
  periculosidadePct: number;
}

// ------------------------------------------------------------------ frota

export type VehicleKind = 'carro' | 'utilitario' | 'caminhonete' | 'caminhao' | 'moto' | 'outro';
export type FuelType = 'gasolina' | 'etanol' | 'flex' | 'diesel' | 'gnv' | 'eletrico';

export interface Vehicle extends BaseRecord {
  placa: string;
  modelo: string;
  marca?: string;
  ano?: number;
  tipo: VehicleKind;
  combustivel: FuelType;
  /** hodômetro quando entrou no sistema */
  kmInicial: number;
  renavam?: string;
  /** vencimentos (aaaa-mm-dd) */
  licenciamento?: string;
  seguroValidade?: string;
  ipvaVencimento?: string;
  /** próxima revisão */
  revisaoKm?: number;
  revisaoData?: string;
  responsavel?: string;
  ativo: boolean;
  observacoes?: string;
}

export interface FuelLog extends BaseRecord {
  vehicleId: string;
  data: string;
  /** hodômetro no abastecimento */
  km: number;
  litros: number;
  valor: number;
  posto?: string;
  motorista?: string;
  tanqueCheio?: boolean;
  /** conta a pagar gerada */
  entryId?: string;
}

export type VehicleExpenseKind = 'preventiva' | 'corretiva' | 'pneus' | 'ipva' | 'seguro' | 'licenciamento' | 'multa' | 'lavagem' | 'pedagio' | 'outro';

export interface VehicleExpense extends BaseRecord {
  vehicleId: string;
  data: string;
  km?: number;
  tipo: VehicleExpenseKind;
  descricao: string;
  valor: number;
  supplierId?: string;
  entryId?: string;
  /** manutenção: quando fazer a próxima */
  proximaKm?: number;
  proximaData?: string;
}

/** Diário de bordo: uso do veículo (km) numa obra. */
export interface Trip extends BaseRecord {
  vehicleId: string;
  data: string;
  kmInicial: number;
  kmFinal: number;
  saleId?: string;
  motorista?: string;
  destino?: string;
  /** custo por km do veículo na data (entra no custo da obra) */
  custoKm: number;
}
