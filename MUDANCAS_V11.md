# JVM 11 — módulo Gestão dentro da plataforma

Cópia do SPDA 10 (a pasta SPDA 10 não foi alterada), com o módulo **Gestão** (antes no app
independente `gestao/`, porta 3030) integrado à plataforma.

## O que entrou

- `src/modules/gestao/`: o mesmo módulo da fase local. Inclui orçamentos (com pedido de compra
  e anexo), precificação (planilha e catálogo), contas a receber e a pagar, recorrentes,
  conciliação (NFS-e e extrato OFX/CSV), DRE e diárias com transporte e refeição.
- Menu: escolha do módulo **Gestão** depois do login, com **Painel** no topo, **Clientes** logo abaixo (cadastro da plataforma, como nos outros módulos; sem Ordens de Serviço) e o bloco Gestão
  (Orçamentos, Precificação e Cadastros — profissionais, fornecedores, contas e categorias), e
  o submenu **Financeiro** (Contas a receber, Contas a pagar com o subitem Diárias de mão de
  obra, Conciliação e Resultado (DRE)). Os módulos agora aceitam submenus (`menuSections` no
  manifesto, `section` no item) e subitens (`parent`). **Parâmetros da Gestão** (dados da empresa nos PDFs,
  padrões e backup) fica em Configuração do Sistema, só para o administrador.
- Acesso: perfis **admin** e **administrativo**. Técnicos e clientes não veem o módulo. O
  módulo pode ser desligado por empresa e liberado por usuário (Gestão de Acessos e
  Configurações → Usuários), como os outros.
- Login, empresa e usuário vêm da plataforma (`host.platform.ts`).
- **Clientes:** são os do cadastro da plataforma, marcados com o módulo `gestao`. Um cliente
  criado no Gestão vai para o cadastro de clientes e é sincronizado pela tabela `clients`.
  - Se o CNPJ/CPF já existe em outro módulo, o cadastro é reaproveitado e passa a
    "Compartilhado".
  - O cadastro de clientes da plataforma ganhou a opção "Gestão" em "Módulo do cliente".
- **Dados no aparelho:** ficam no IndexedDB da plataforma (`jvm_gestao_data`,
  `jvm_gestao_settings`, `jvm_gestao_queue`).
- **Sincronização** (`sync.ts`) com a tabela `gestao_records`:
  - Funciona com uma fila de envio e um recebimento incremental. Um registro com edição
    pendente no aparelho não é sobrescrito pelo servidor.
  - Na primeira sincronização de cada aparelho, envia o que já existe nele.
  - A linha no topo de cada tela mostra o estado e tem o botão "Sincronizar agora".
- **Recorrentes:** cada lançamento tem código fixo (conta + mês), então dois aparelhos não
  duplicam o mesmo mês.
- **Backup da fase local:** o arquivo exportado do app `gestao/` (Configurações → Exportar
  backup) pode ser restaurado em Parâmetros da Gestão → Restaurar backup. Os clientes vão para
  o cadastro da plataforma e os orçamentos e lançamentos ficam ligados a eles.
- Removido na plataforma: o botão "Carregar dados de exemplo".
- Corrigido: as listas vazias do armazenamento eram compartilhadas (um aparelho sem dados do
  Gestão podia misturar registros ao recomeçar).

## Para usar com o banco

1. No SQL Editor do Supabase, execute `supabase/modules/gestao.sql`. Ele é idempotente e só
   cria a tabela `gestao_records` e as regras de acesso dela, que liberam só admin e
   administrativo da empresa com o módulo Gestão liberado.
2. Até isso ser feito, o módulo funciona no aparelho e a linha de sincronização avisa que falta
   a tabela.
3. `recriar_banco.sql` foi regenerado (`npm run build:sql`) e já inclui o módulo.

## NFS-e (Padrão Nacional)

Emissão de NFS-e direto na Sefin Nacional (a mesma base do Emissor Nacional), assinada com o
certificado A1 da empresa. Começa em **homologação** (produção restrita, sem valor fiscal).

**Onde fica**
- **Financeiro → Contas a receber → NFS-e**: lista das notas emitidas pelo sistema, botão
  "Emitir NFS-e", consultar na Sefin, DANFSe (PDF), XML e cancelamento.
- Em **Contas a receber**, cada parcela tem o botão de nota (ícone de recibo), que abre a
  emissão já com o cliente e o valor; depois de autorizada, a parcela mostra "NFS-e nº".
- **Parâmetros da Gestão → NFS-e**: município emissor (IBGE, Brasília 5300108), inscrição
  municipal, Simples Nacional (ME/EPP), % de tributos do Simples, alíquota do ISS retido,
  catálogo de serviços (código de tributação nacional de 6 dígitos + NBS + texto padrão).
  O bloco "guardados no servidor" tem o ambiente, a série, a numeração, o algoritmo da
  assinatura e o certificado A1 (só o administrador altera).

**Regras**
- Homologação: a nota fica só na lista de NFS-e (marcada "Homologação"), sem lançar nada.
- Produção: a nota autorizada também entra em Conciliação → Notas fiscais e é ligada à parcela
  a receber (valor líquido, com o ISS retido descontado). O cancelamento cancela a nota da
  conciliação e a parcela criada por ela.
- O número da DPS é reservado no banco (sem repetir entre aparelhos). Rejeitada: o número volta.
  Sem resposta da Sefin: a nota fica "Sem resposta" e o botão "Consultar" descobre se ela foi
  gerada (nunca emita de novo antes de consultar).
- Use uma **série diferente** da do Emissor Nacional (lá costuma ser 70000) para os números
  não colidirem. Padrão: série 1.
- O certificado é conferido com a senha no aparelho e guardado **criptografado no banco**; só a
  Edge Function lê. Ele não fica no navegador.

**Por que um servidor Node.js (Vercel)**
A Sefin (IIS) só pede o certificado depois de abrir a conexão, por *renegociação* do TLS.
O motor das Edge Functions do Supabase (Deno/rustls) não faz renegociação e a conexão cai
("http2 error" / "connection error"). O Node.js (OpenSSL) faz — testado contra a produção
restrita. Por isso o envio sai de uma função Node.js na Vercel (região São Paulo, `gru1`),
pasta `nfse-server/`. A lógica é a mesma (`supabase/functions/_shared/nfse/core.ts`); a
Edge Function `nfse-nacional` ficou só como reserva.

**Implantação (uma vez)**
1. SQL Editor do Supabase: execute de novo `supabase/modules/gestao.sql`.
2. Publique o servidor: dê dois cliques em `nfse-serverpublicar.bat` (ou, no terminal,
   `cd "...JVM 11
fse-server"; .publicar.bat`). Na 1ª vez a Vercel pede login (conta grátis)
   e pergunta se cria o projeto: aceite, nome `jvm-nfse`, pasta atual.
3. No painel da Vercel → projeto jvm-nfse → Settings → Environment Variables, crie
   (ambiente Production):
   - `SUPABASE_URL` = `https://cdtbzbshylrcprvmjpgc.supabase.co`
   - `SUPABASE_ANON_KEY` = a mesma chave anon do `.env` do app
   - `SUPABASE_SERVICE_ROLE_KEY` = Supabase → Project Settings → API → service_role
     (secreta: só na Vercel, nunca no app)
   Depois rode o `publicar.bat` de novo para valer.
4. Abra `https://<seu-projeto>.vercel.app/api/nfse` no navegador: deve mostrar `{"ok":true,...}`.
5. Parâmetros da Gestão → NFS-e: cole o endereço em "Servidor da NFS-e (Vercel)", clique em
   **Salvar** no topo, depois envie o certificado A1 e clique em **Testar conexão**.
6. Emita uma nota de teste em homologação. Se a Sefin recusar a assinatura, troque
   "Assinatura" para RSA-SHA256 e teste de novo.
7. Para produção: Parâmetros → Ambiente "Produção", confira série e próximo número, salve.

Ao mudar o código da NFS-e, rode o `publicar.bat` de novo (ele regera `api/nfse.mjs`).
Teste local do transporte (sem certificado real): `node nfse-server/selftest.mjs`.

**Pontos a confirmar no primeiro teste**
- SHA-1 x SHA-256 na assinatura (as bibliotecas divergem).
- Versão da DPS: produção restrita exige `versao="1.02"` desde 07/12/2026 (Release 3 da NT 009);
  produção usa `1.01` (conferido num XML do Emissor Nacional). Se a Sefin recusar a versão (E1235),
  o servidor tenta as outras com o mesmo número. Para fixar: variáveis `NFSE_VERSAO_HOM`/`NFSE_VERSAO_PROD` na Vercel.
- A produção restrita usa o leiaute novo (XSD 24/11/2026, com `finNFSe`/`indDest`); a
  produção usa o XSD v1.01 de 09/02/2026. Quando a produção mudar, crie na Vercel a variável
  `NFSE_LAYOUT_PROD=20261124`.
- O DANFSe é gerado no aparelho (a API oficial foi desativada), no leiaute do DANFSe v2.0 do
  Emissor Nacional; o documento fiscal é o XML.
- **CRM comercial (fase 1)**: novo grupo "Comercial (CRM)" no menu da Gestão.
  - **Funil comercial**: oportunidades em kanban (Primeiro contato → Visita técnica → Proposta enviada →
    Negociação → Ganho/Perdido), arrastar muda a etapa; valor previsto, chance (padrão por etapa),
    previsão de fechamento, origem do lead, categoria, responsável, lead sem cadastro. Indicadores (em
    negociação, previsão ponderada, ganhos e conversão em 90 dias) e "Por que perdemos" (12 meses).
  - O funil acompanha o orçamento: orçamento novo cria a oportunidade (Proposta); aprovado → Ganho;
    reprovado (com motivo obrigatório) → Perdido; cópia/revisão fica na mesma oportunidade; "Criar
    orçamento" na oportunidade abre o orçamento ligado. Orçamentos antigos em aberto entram pelo botão
    "Trazer para o funil".
  - **Tarefas e follow-ups**: atrasadas / hoje / 7 dias / adiante / concluídas, com atalhos de data;
    "Propostas para acompanhar" (enviadas há 5+ dias sem contato ou com validade vencendo).
  - **Cliente 360**: vários contatos por cliente (principal, cargo, telefone, WhatsApp, e-mail, com
    links), resumo (vendido, recebido, último contato, próximo passo), registro de contatos (ligação,
    WhatsApp, e-mail, visita, reunião, anotação) e linha do tempo (contatos, funil, orçamentos, obras,
    NFS-e e recebimentos).
  - Coleções novas (sincronizam como as demais): `opportunities`, `contacts`, `interactions`, `tasks`.
    Painel ganhou os cartões "Funil comercial" e "Tarefas do comercial".
- **Dois modelos de proposta (PDF)**: no orçamento, "Modelo da proposta": Simplificada (itens, total
  e as normas de referência citadas numa linha) ou Completa, no formato do orçamento detalhado da JVM
  (ex.: 0133-2026): capa (título, foto de capa do serviço, cliente, A/C, data por extenso, engenheiro e
  CREA); Dados da Empresa; Dados do Cliente; Objetivo; Ensaios e equipamento utilizado em cada ensaio
  (nome, modelo, marca e foto); Descritivo dos serviços (grupos e etapas); Normas; Prazos; Validade;
  Condições de pagamento com dados bancários; Composição do valor; Valor da proposta por extenso;
  Aceite; e no fim Serviços executados (fotos), Clientes atendidos (logos) e Quem somos.
  - Papel timbrado (imagem A4) vai de fundo em todas as páginas, com "Orçamento nº" e a página.
  - Configurações → "Proposta completa": I.E., CEP, CREA da empresa, responsável técnico e CREA,
    outros registros, frase padrão do objetivo, Quem somos e as imagens (timbrado, serviços
    executados, clientes). As imagens ficam na coleção `proposalAssets` (não pesam nas configurações).
  - Catálogo: Objetivo/escopo, Foto de capa, Descritivo ("Grupo" e "- etapa" por linha) e, em cada
    equipamento, o ensaio, o que ele verifica, modelo e marca.
  - Orçamento: A/C e Objetivo (vazio usa o do catálogo).
- **Catálogo de serviços: categoria, normas e instrumentos**: cada serviço tem categoria
  (Manutenção em Subestação, Qualidade de Energia, Termografia, SPDA e Aterramento... ou Outra),
  normas de referência (uma por linha) e instrumentos utilizados (foto, nome e descrição). A foto é
  reduzida no navegador (até 480 px, JPEG) e fica no próprio registro para sincronizar. A lista do
  catálogo filtra por categoria e busca por norma/instrumento. "Salvar no catálogo" do orçamento copia
  esses dados do serviço principal.
- **Status do orçamento**: campo "Status" na lista e no editor: Aguardando aprovação, Aprovado, Em
  andamento, Aguardando pagamento e Concluído. Antes de aprovar é "Aguardando aprovação"; escolher
  outro aprova (confirma; cria a obra uma vez) e grava o andamento na obra (novo status de obra
  "Aguardando pagamento"; datas de início/conclusão preenchidas). Não volta a "Aguardando aprovação"
  depois de aprovado. Recusado/cancelado continuam pelos botões. O filtro da lista usa os mesmos status.
- **Dados bancários e forma de pagamento**: contas (Cadastros → Contas / caixa) têm banco, agência,
  conta, PIX e favorecido; uma pode ser a padrão das propostas. O orçamento escolhe a forma de
  pagamento (à vista, 30/60/90 dias, outro prazo ou parcelado com nº de parcelas, 1ª parcela e
  intervalo) e a conta cujos dados aparecem no PDF ("Condições de pagamento" + "Dados para
  pagamento"). "Gerar parcelas" do orçamento aprovado já começa com essa forma e essa conta.
- **NFS-e do orçamento**: botão "Emitir NFS-e" na lista de orçamentos e no editor. Abre a emissão
  já preenchida (tomador, serviço/códigos, descrição = título + itens, valor bruto + desconto do
  orçamento, nº do orçamento e do pedido de compra nas informações complementares); só conferir e
  emitir. A nota fica ligada ao orçamento (`quoteId`); avisa se o orçamento não está aprovado ou se
  já tem nota. Os códigos vêm do serviço da Precificação (seção "Nota fiscal (NFS-e)" do cadastro)
  do item de maior valor; sem isso, do catálogo da NFS-e em Parâmetros.
- **Não informar IBS/CBS**: em Parâmetros → NFS-e, "IBS/CBS na NFS-e" = "Não informar" (e a
  caixa "Informar IBS/CBS nesta nota" na emissão) omite o grupo, como no portal nacional. Só é
  aceito até 31/12/2026; competência de 2027 sem o grupo é barrada.
- **Apuração do IBS/CBS no Simples** (`regApIBSCBSSN` 1/2/3): fica salva nos parâmetros e só
  entra no XML com a variável do servidor `NFSE_SN_NT009_HOM` / `NFSE_SN_NT009_PROD` = `1`,
  quando a Sefin publicar o XSD da Release 4 (previsto ~24/12/2026). Antes disso a Sefin rejeitaria.
- **IBS/CBS (reforma tributária)**: opcional em 2026 e obrigatório a partir da competência
  01/01/2027, também no Simples. Cada serviço do catálogo guarda indicador da operação (cIndOp),
  CST e cClassTrib (confirmar com o contador). Sem os
  códigos, a emissão com competência de 2027 é barrada antes de ir à Sefin. O grupo sai nos dois
  leiautes (homologação: CST/cClassTrib em `trib`; produção: em `trib/gIBSCBS`, com
  `finNFSe`/`indDest` dentro do grupo). Campos da NT 009 ainda fora do XSD disponível
  (`regApIBSCBSSN`, `cAtvSN`) não são enviados.
- PIS/COFINS: para o Simples a DPS leva `CST 00` e `tpRetPisCofins 0`, igual ao Emissor Nacional.
- Local da prestação e município emissor: escolha por UF e nome (lista do IBGE, guardada no aparelho).
- **Busca de códigos**: cód. de tributação nacional, NBS, cIndOp e cClassTrib aceitam número ou
  palavra e listam a base oficial (`src/modules/gestao/nfse/codigosData.ts`, carregada sob demanda),
  gerada do Anexo B v1.01 (lista de serviços + NBS 2.0) e do Anexo VIII v1.02 (correlação
  item × NBS × cIndOp × cClassTrib) do Portal da NFS-e. Escolhido o serviço/NBS, o sistema preenche
  o que a correlação indica sem ambiguidade (CST = 3 primeiros dígitos da cClassTrib) e marca as
  demais opções como "indicado p/ o serviço". Quando o portal publicar nova versão das planilhas,
  é preciso regerar esse arquivo.

## Ainda não sincroniza

- Os **anexos** (pedidos de compra) continuam só no navegador onde foram anexados. Para
  levá-los a outro computador, use o backup (.json), que leva os anexos.

## Rodar

- `npm run dev` ou `executar.bat` abrem a plataforma em http://localhost:3040. A porta é
  diferente da do SPDA 10 (3020), para as duas rodarem juntas.
- Testes: `npm test` (493 testes). Build: `npm run build`.

## Gestão — Calendário de tarefas e escala de plantão (24x72)

- Tarefas e follow-ups tem a vista **Calendário** (padrão) e **Lista**. O calendário segue a planilha de agenda: mês com cabeçalho azul, fim de semana em amarelo-claro, compromissos em blocos coloridos e os **dias de plantão em vermelho** com o nome do plantonista.
- Clique num dia para agendar; clique num compromisso para editar. Compromissos podem ter **último dia** (ex.: viagem, que vira uma faixa) e **cor** (ou cor automática por cliente).
- **Escalas de plantão** (botão na tela): nome, regime 24x72 / 24x48 / 12x36, início do revezamento, hora da troca, fim opcional e equipe em ordem (digitada ou do cadastro de profissionais), com prévia dos próximos dias e aviso de cobertura (ex.: 24x72 precisa de 4 pessoas para cobrir todos os dias; 1 pessoa = plantão individual).
- Na tarefa, **Atribuir ao plantão**: o responsável passa a ser quem estiver de plantão na data.
- Novos: `escala.ts`, `views/EscalaEditor.tsx`, `views/TaskCalendar.tsx`; coleção `onCall`; tarefa ganha `ate`, `cor`, `escalaId`. Testes: `__tests__/escala.test.ts`.
- Atividade (tarefa) ganha **Colaboradores** (vários, do cadastro de profissionais) e **Orçamento vinculado** (escolher o orçamento preenche o cliente; o botão ao lado abre o orçamento). No calendário o bloco mostra o nº do orçamento e a equipe; na lista também. Campo novo: `colaboradores` na tarefa.
- **Mão de obra da agenda → realizado**: ao salvar uma atividade com orçamento e colaboradores, entra em Diárias de mão de obra uma diária por colaborador e dia (diária + transporte + refeição do cadastro), descrita como "atividade — nº do orçamento". O total vai para **Mão de obra terceira** em Despesas realizadas da planilha de precificação do orçamento. Salvar de novo não duplica; tirar colaborador/dia ou excluir a atividade remove as diárias ainda não pagas (pagas ficam); trocar o orçamento move as diárias. Na aprovação, as diárias passam para a obra. Na planilha, "Atualizar mão de obra da agenda" quando o valor difere. Campos novos na diária: `quoteId`, `taskId`. Testes: `__tests__/taskLabor.test.ts`.
- Atividade **sem orçamento** com colaboradores também lança as diárias (descrição = título da atividade; não entra em planilha). Se depois ganhar orçamento, as diárias passam a ele. Em Diárias, aviso das diárias da agenda fora do período, etiqueta "Agenda" e o orçamento na coluna Obra mesmo antes da aprovação.
- **Funil com os status do orçamento**: colunas Visita técnica (prospecção), Aguardando aprovação, Aprovado, Em andamento, Aguardando pagamento, Concluído e Reprovado. A coluna segue o orçamento principal da oportunidade (o aprovado mais adiantado; senão o aguardando mais recente; senão o reprovado). Arrastar o cartão muda o status do orçamento com as mesmas regras da tela de orçamentos (Reprovado pede motivo, aprovar confirma e cria a obra, aprovado não volta). No editor, o campo Status faz o mesmo. Lógica compartilhada em `views/quoteStatusActions.ts`; `crm.ts` ganha `oppStatus`, `oppMainQuote`, `funnelByStatus`.
- Cartões do topo do Funil: **Em negociação** (visita técnica + aguardando aprovação), **Aprovado** (aprovado + em andamento), **Aguardando pagamento** e **Pago** (concluído, últimos 60 dias). Somam as colunas do quadro e respeitam a busca e o filtro de responsável.
- **NFS-e do orçamento → Aguardando pagamento e contas a receber**: ao autorizar a NFS-e emitida a partir do orçamento, ele vai para Aguardando pagamento (aprova antes, se preciso; Concluído fica). As contas a receber passam a ser as da nota: valor líquido dividido pela forma de pagamento do orçamento, prazos contados da emissão, com nº da nota, conta de recebimento do orçamento e vínculo à obra. Parcelas em aberto da obra que ainda não eram de nenhuma nota saem (pagas ficam). Uma vez por nota (`nfseId` na parcela). Vale também em homologação (parcela marcada como teste). Função `applyQuoteNfse`; testes em `__tests__/quoteNfse.test.ts`.

## Treinamentos — Relatórios (certificados emitidos)

- Novo item **Relatórios** no menu do módulo Treinamentos (abaixo de "Emissão por relatórios"), com o relatório dos **certificados emitidos**.
- Filtros: **colaborador** (nome ou CPF, com sugestões), **empresa** (só as cadastradas em Clientes do módulo Treinamentos; encontra também os certificados com o nome fantasia ou outra grafia da empresa), **ano** e **mês** de emissão (só o ano, ou mês e ano; o mês fica bloqueado até escolher o ano) e "Incluir certificados cancelados" (fora por padrão). "Limpar filtros" volta tudo.
- Mostra os totais (certificados, colaboradores, empresas, treinamentos e, com cancelados, quantos), os **totais por agrupamento** (empresa, treinamento, mês de emissão ou colaborador, com certificados e colaboradores distintos) e a lista: colaborador, CPF, empresa, treinamento, nº do certificado, emissão, validade e situação. A tela mostra até 500 linhas; PDF e planilha levam todas.
- **Emitir PDF**: A4 paisagem no padrão do relatório analítico (logos e cor do Modelo do Certificado), com indicadores, totais por empresa, por curso e por mês e a lista completa. Arquivo `Certificados_emitidos_<ano[-mês]|todos>.pdf`.
- **Planilha (CSV)**: separador ";" com BOM UTF-8 (abre direto no Excel), mesmas colunas da lista.
- Grafias diferentes da mesma empresa só em maiúsculas/acentos ficam juntas; o mesmo CPF com ou sem máscara conta como um colaborador.
- Novos: `src/modules/treinamentos/issuedReport.ts` (filtro, agrupamento, CSV), `issuedReportPdf.ts`, `views/IssuedReportPanel.tsx`; tela `TrainingIssuedReportView` (id `treinamentos_relatorio_emitidos`). Testes: `__tests__/issuedReport.test.ts`.

## Treinamentos — Empresa do colaborador pelo cadastro de Clientes

- Na **emissão individual** e na **edição do certificado**, o campo Empresa virou uma lista com as empresas cadastradas em Clientes do módulo Treinamentos. No certificado sai a **razão social** (a opção mostra também o nome fantasia). Há "Sem empresa" e "Outra empresa (não cadastrada)…", que abre um campo de texto. Um certificado antigo com o nome fantasia ou outra grafia de uma empresa cadastrada passa ao nome do cadastro ao salvar.
- Na **importação por planilha** (Certificados → Importar planilha), o novo campo **Empresa dos colaboradores**:
  - Com uma empresa escolhida, ela vale para todos os alunos e a coluna da planilha é ignorada.
  - Em "Usar a da planilha", a empresa da coluna "Colaborador da Empresa" é trocada pelo nome do cadastro quando reconhecida (razão social, nome fantasia ou CNPJ, sem diferenciar maiúsculas, acentos e pontuação). As não reconhecidas aparecem na prévia como "Empresa não cadastrada: …".
- Em **Emissão por relatórios**, o campo "Colaborador da Empresa" também passou a ser a lista do cadastro.
- Novos: `companies.ts`, `views/CompanySelect.tsx`; `ImportDefaults.company` e `clients` em `buildImportRows`. Testes: `__tests__/companies.test.ts`.
- **Turmas (Nova turma / editar)**:
  - O campo "Cliente (empresa contratante)" mostra as empresas do cadastro pela razão social, com o nome fantasia entre parênteses, em ordem alfabética.
  - A turma guarda a razão social como nome do cliente. As turmas antigas passam a ela quando forem salvas de novo.
  - A empresa de cada aluno também é escolhida na lista do cadastro, com "Outra empresa" para digitar.
  - Alunos incluídos por planilha ou lista colada ficam com o nome do cadastro quando a empresa é reconhecida.
