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

## Gestão — bloqueio de acesso igual aos demais módulos

- Conta nova com módulos definidos: a empresa passa a nascer com a **Gestão desligada** quando ela não foi pedida
  (antes a Gestão ficava de fora da lista e, sem a chave, contava como ligada — o administrador da conta nova a via).
  Vale no app (`CompanySetupView`, via `enabledModulesForAccount` em `src/modules/workspaces.ts`) e no banco.
- "Criar conta": a Gestão aparece entre os módulos de interesse (o master aprova como os demais).
- Banco (executar no SQL Editor do Supabase): `supabase/modules/cadastro.sql` (aceita `gestao` no pedido e na
  aprovação) e `supabase/modules/acessos.sql` (gatilho `jvm_guard_company_modules`). `recriar_banco.sql` regerado.
- As empresas já cadastradas não mudam: as de clientes já estavam com a Gestão desligada em Gestão de Acessos.
- Testes: `src/modules/__tests__/workspaces.test.ts`.

## Gestão — partes de ERP (2026-12-23)

- **Sincronização sem perder edição**: cada alteração entra na fila com a versão-base; no envio, se outro aparelho mudou o registro, as edições são mescladas campo a campo (`merge.ts`). Campo mudado nos dois lados fica com a edição local e vai para o histórico como "conflito". Contadores de numeração ficam com o maior valor.
- **Numeração**: o próximo número considera os já existentes (inclusive vindos de outros aparelhos). Repetidos são renumerados na abertura (orçamento já enviado só é avisado).
- **Histórico de alterações** (coleção `audit`): quem criou/alterou/excluiu, campo a campo. Tela em Configuração → Histórico da Gestão (admin).
- **Acesso por área** (Parâmetros da Gestão): comercial, financeiro, operacional, cadastros por usuário administrativo. Controle de menu/tela; o banco continua liberado para admin/administrativo.
- **Obras (custos)**: previsto x realizado por natureza (mão de obra, material, equipamento, deslocamento, terceiros).
- **Compras e Materiais/estoque**: pedido ao fornecedor; ao receber, entra no estoque (custo médio, frete rateado) ou vai direto para a obra; gera contas a pagar. Saída de estoque para obra entra no custo dela.
- **Contratos de manutenção**: conta recorrente a receber, reajuste (índice informado), visitas preventivas na agenda (3 meses à frente), alertas de vencimento/reajuste.
- **Comissões**: vendedor e % no orçamento; calculadas sobre o recebido; fechamento gera conta a pagar.
- **Cobrança PIX**: QR Code estático com valor + copia e cola + mensagem para WhatsApp em Contas a receber.
- **Simples Nacional**: alíquota efetiva estimada (anexo III/IV/V com fator R) pela receita recebida em 12 meses, na tela DRE.
- Plataforma: item de menu de módulo aceita `visible()` (Sidebar e App).
- Sem mudança no SQL: tudo usa a tabela `gestao_records`.

## Gestão — RH e Frota (2026-12-23)

- **Pessoas (RH)** (área de acesso própria "rh"): Funcionários (CLT, pró-labore, estágio, PJ), periculosidade, VT/VR/plano, documentos com validade (ASO, CNH...) e controle de férias por período aquisitivo (vencendo/vencido).
- **Folha mensal** (gerencial): dias, horas extras 50/100%, faltas, proventos/descontos, INSS progressivo, IRRF (com a redução da Lei 15.270/2025), VT 6%, FGTS, patronal (0 no Simples III/V), provisões de férias + 1/3 e 13º, benefícios e custo total. INSS/IRRF podem ser substituídos pelos da contabilidade. Rateio % por obra → custo de mão de obra da obra. Fechar lança em Contas a pagar: líquido por funcionário (dia do salário), FGTS e INSS+IRRF (dia 20); reabrir remove os não pagos. Tabelas editáveis em Parâmetros (padrão: INSS 2025; atualizar quando sair a nova).
- **Frota**: veículos, abastecimentos (consumo km/l), manutenções e despesas (próxima revisão por km/data), vencimentos de licenciamento/seguro/IPVA, custo por km (12 meses ou referência da ficha de precificação). Abastecimento/despesa geram conta a pagar (opcionalmente já paga). Diário de bordo: km × custo/km vai para o deslocamento da obra.
- Sem integração com Treinamentos; sem mudança no SQL.

## Gestão — Compras: importar a nota do fornecedor (2026-12-23)

- Botão **Importar nota** (e **Foto da nota** no celular) em Compras. Aceita:
  - **XML da NF-e**: leitura exata no aparelho (emitente, itens, frete, IPI/ST/outras, descontos, duplicatas).
  - **PDF do DANFE** com texto: leitura no aparelho pelo layout padrão (cabeçalho pela chave de acesso, quadro de totais, itens, duplicatas). Se não fechar o total ou for digitalizado, tenta a IA.
  - **Foto** (ou PDF digitalizado): função `ler-nota-fiscal` (Claude, segredo `ANTHROPIC_API_KEY`, o mesmo da "analisar-norma"). Sem a função, OCR no aparelho (parcial, com aviso).
- Tela de conferência (simplificada em 2026-12-24 a pedido): só fornecedor, CNPJ, número/série, emissão, **valor total**, descrição e chave; a compra é criada com um único item avulso pelo valor total (sem itens da nota), com as parcelas das duplicatas. Avisa nota já lançada e chave com DV inválido.
- **Publicar a função:** `npx supabase functions deploy ler-nota-fiscal` (envia a imagem à API da Anthropic; XML e PDF com texto não saem do aparelho).
- **Contas a pagar** também tem **Importar nota** / **Foto da nota** (2026-12-26): mesma leitura (só cabeçalho, valor total e duplicatas). Lança direto uma conta por duplicata (datas e valores da nota) quando elas fecham o total; senão uma conta pelo total no vencimento informado. Escolhe categoria, conta e obra (opcional); Documento = "NF número-série" e a chave vai nas observações. Avisa se a nota já está em Contas a pagar ou em Compras.

## Gestão — feriados no calendário de Tarefas (2026-12-26)

- O calendário de **Tarefas e follow-ups** mostra os feriados nacionais (inclusive Paixão de Cristo e Consciência Negra, desde 2024) e do DF (21/04 Fundação de Brasília, 30/11 Dia do Evangélico) com o dia em vermelho claro e o nome no dia; Carnaval, Quarta-feira de Cinzas e Corpus Christi aparecem como ponto facultativo (sem cor). Datas móveis calculadas pela Páscoa (`holidays.ts`), sem cadastro.

## Gestão — orçamento da ficha de precificação só com serviço (2026-12-26)

- A ficha de precificação gera o orçamento com **uma linha de serviço pelo valor total da proposta**, mesmo com materiais na ficha (o custo da linha inclui os materiais, para a margem). O bloco **Materiais** só aparece no orçamento/PDF quando materiais forem incluídos no próprio orçamento (botão "Material"); esses itens são mantidos quando a ficha é salva de novo. A verba antiga "Materiais" (versões anteriores) é removida na próxima sincronização da ficha.

## Gestão — condições de pagamento no cadastro do cliente (2026-12-26)

- **Clientes** (no módulo Gestão, ou cliente marcado como Gestão): bloco "Condições de pagamento do cliente" com a forma padrão (à vista, 30/60/90 dias, outro prazo, parcelado) e o texto combinado. Também no cadastro rápido de cliente da Gestão. Gravado no próprio cliente (vai no payload: sem mudança no Supabase).
- **Orçamento**: ao escolher o cliente (ou abrir orçamento novo já com cliente), forma e texto vêm do cadastro; só substitui o que estiver vazio, no texto padrão dos Parâmetros ou vindo do cliente anterior. **Ficha de precificação**: "Cond. PG" recebe a forma + o texto do cliente; o orçamento gerado pela ficha leva a forma de pagamento do cliente.
- O formulário de Clientes agora mantém as observações já gravadas do cliente ao salvar.

## Gestão — novo modelo da proposta simplificada (2026-12-26)

- `pdfSimples.ts` (modelo "ORC v5"): faixa azul no topo, logo + nome, CNPJ, endereço e engenheiro/CREA; "PROPOSTA COMERCIAL" e número à direita; cartões de cliente e datas (emissão, validade, pedido); tabelas Serviços (azul) e Materiais (verde) com subtotal; total em faixa azul; blocos cinza (normas, condições, dados para pagamento, prazo, observações); assinaturas; rodapé com telefone, e-mail, site e Instagram e "Página x de y" em todas as páginas.
- Dados da empresa (nome, CNPJ, endereço, bairro/cidade/UF, telefone, e-mail, site, Instagram, logo e responsável técnico/CREA) vêm de **Configurações e Backup** — os mesmos dos laudos (platformCompany() em host.platform.ts lê getCompanyInfo()). Os Parâmetros da Gestão só completam o que estiver vazio lá.

## Gestão — categorias de serviço com dados da NFS-e (2026-12-26)

- Categoria do serviço na planilha de precificação e no orçamento; segue para a oportunidade e para a obra.
- Cadastro em **Precificação → Categorias e NFS-e** (`serviceCategories.ts`, `views/ServiceCategoriesView.tsx`; salvo em `settings.categoriasServico`, sem cadastro vale a lista padrão). Cada categoria tem código de tributação nacional, NBS, IBS/CBS, discriminação padrão da nota, ISS retido e alíquota. Renomear atualiza orçamentos, planilhas, serviços, oportunidades e obras.
- NFS-e: códigos do orçamento → da categoria → do serviço do catálogo → catálogo da NFS-e. A nota da parcela a receber usa a categoria da obra.

## Clientes (todos os módulos) — logo do cliente (2026-12-26)

- `views/ClientsView.tsx`: bloco "Logo do cliente" no cadastro (enviar, trocar, remover). A imagem é reduzida para até 400 px (JPEG, fundo branco, `compressImage`) e salva em `Client.logoUrl`. Sincroniza pelo payload, sem mudança no Supabase.
- Na lista de clientes, a logo aparece no lugar do ícone. Na Gestão fica disponível como `GClient.logoUrl`.

## Logo do cliente opcional na proposta completa e nos relatórios (2026-12-26)

- Proposta completa: caixa "Exibir a logo do cliente" no bloco "Proposta completa" do orçamento (`Quote.exibirLogoCliente`). A logo vai à direita de "Dados do Cliente" (`pdfCompleta.ts`).
- Relatórios: opção "Exibir a logo do cliente nos relatórios" em Configurações e Backup (`CompanyLabInfo.clientLogoInReports`, desligada por padrão). Helper em `services/clientLogo.ts`. Vale para o laudo de ensaio (grade de identificação), o relatório consolidado e o resumo de lote (bloco de dados do cliente) e o laudo SPDA (capa).
- Cliente sem logo cadastrada: o documento sai como antes.

## Gestão — baixa de várias contas de uma vez (2026-12-26)

- Contas a pagar (e a receber): caixa de seleção nas contas em aberto. O cabeçalho seleciona todas do filtro atual. A barra "Baixar selecionadas" ("Receber selecionadas" em Contas a receber) mostra quantidade e total.
- A janela pede data, forma e conta. Conta vazia mantém a conta de cada lançamento. Cada conta é baixada pelo seu valor, sem juros nem desconto. `settleEntries` em repository.ts grava tudo em um `batch` e pula as que já estão pagas ou canceladas.
- Funil: botão "Novo orçamento"; "Nova oportunidade" virou "Visita técnica".

## Gestão — cadastro de diaristas dentro de Diárias (2026-12-26)

- Diárias de mão de obra: botão "Profissionais diaristas (n ativos)". Abre a lista com busca, novo, editar e excluir.
- A lista e o cadastro viraram o componente `WorkersPanel` (RegistersView.tsx). Cadastros → Profissionais usa o mesmo componente, então não há duplicação.

## Gestão — dados bancários nas propostas simplificada e completa (2026-12-26)

- `quoteBankAccount(q)` em repository.ts escolhe a conta: a escolhida no orçamento; senão a marcada como padrão da proposta; senão a primeira conta ativa com banco/conta ou PIX. Se `ocultarDadosBancarios` estiver marcado, nenhuma conta é usada.
- O orçamento ganhou o campo "Dados bancários na proposta", com as opções Padrão, uma conta específica ou Não exibir. O campo mostra uma prévia dos dados.
- Na proposta simplificada os dados saem no bloco "DADOS PARA PAGAMENTO". Na completa, saem na seção própria "Dados Bancários para Pagamento", depois das condições de pagamento.
- Ajuste no formulário do orçamento:
  - Ficou um único campo "Dados bancários na proposta", junto da forma de pagamento (em PaymentFields). As opções são Padrão, uma conta específica ou Não mostrar.
  - O campo "Vendedor (comissão)" saiu do formulário. Os dados de comissão já gravados continuam.
  - O bloco "Nota fiscal (NFS-e)" foi para o fim do formulário.

## Clientes em ordem alfabética em todos os módulos (2026-12-29)

- `DielectricStorageService.getClients` passou a devolver os clientes ordenados pelo nome fantasia (ou, sem ele, pela razão social). A ordem ignora maiúsculas e acentos, compara os números dentro do nome pelo valor, e usa `localeCompare` em pt-BR.
- Como todas as listas e seletores de clientes (Ensaios, SPDA, Treinamentos e Gestão) leem dessa função, todos ficam em ordem alfabética.
- Teste: `services/__tests__/clientSort.test.ts`.

## Conciliação — selecionar, editar e excluir lançamentos do extrato (2026-12-29)

- **Seleção:** caixa de seleção em cada lançamento. O cabeçalho seleciona todos do filtro atual. A barra mostra a quantidade e o total, com os botões Editar, Ignorar, Excluir e Limpar seleção.
- **Editar:** cada linha tem os botões Editar e Excluir.
  - Um lançamento: data, conta, descrição, tipo (entrada ou saída) e valor.
  - Vários: mover de conta e/ou trocar a descrição.
- **Conciliação:** mudar data, valor ou conta de um lançamento conciliado desfaz a conciliação (estorna a baixa), sempre com confirmação. Editar só a descrição mantém a conciliação.
- **Excluir:** exclusão lógica. Os conciliados têm a conciliação desfeita antes. Reimportar o mesmo extrato traz o lançamento de volta.
- **Código:** `updateBankTxs`, `deleteBankTxs` e `patchUndoesReconcile` em conciliacao/repo.ts. Teste: `__tests__/bankTxEdit.test.ts`.

## Conciliação — ações em "Quem já pagou" (2026-12-29)

- A tabela ganhou a coluna **Ações**:
  - **Abrir o orçamento:** abre o orçamento da obra para editar.
  - **Ver as notas:** aparece nas linhas "Notas sem orçamento" e vai para a aba Notas fiscais, onde a nota pode ser excluída ou ligada a um orçamento.
  - **Editar o cadastro do cliente:** abre o menu Clientes.
  - **Cancelar a obra:** pede confirmação antes.
- `cancelSale` (repository.ts) marca a obra como cancelada e cancela as parcelas a receber que ainda estão em aberto. As já recebidas ficam como estão. Teste: `__tests__/cancelSale.test.ts`.

## Gestão — Operacional, Pessoas (RH) e Comissões ocultos por enquanto (2026-12-29)

- `GESTAO_TELAS_OCULTAS` em `modules/gestao/index.ts` tira estas telas do menu:
  - Obras, Compras, Estoque e Frota;
  - Funcionários e Folha;
  - Comissões.
- Os grupos Operacional e Pessoas (RH) ficam vazios e não aparecem. Os dados e as telas continuam no sistema; para voltar a mostrar, basta tirar o id da lista.
- Contratos de manutenção também ficou oculto (`gestao_contratos` em `GESTAO_TELAS_OCULTAS`).
- Nomes: "NFS-e" virou "Emissor NFS-e" (no menu e no título da tela). "Painel" virou "Dashboard" (no menu e no título; antes "Painel administrativo").

## Catálogo de serviços e categorias movidos para Cadastros (2026-12-29)

- **Precificação:** ficou só com as precificações (planilha).
- **Cadastros:** ganhou as abas "Catálogo de serviços" (a primeira, que abre por padrão) e "Categorias de serviço e NFS-e". A antiga aba "Categorias" de Cadastros virou "Categorias financeiras", para não confundir.
- Textos de ajuda que apontavam para Precificação → Catálogo/Categorias foram atualizados.

## Cadastros dentro de Parâmetros da Gestão (2026-12-29)

- O menu "Cadastros" saiu (`gestao_cadastros` em `GESTAO_TELAS_OCULTAS`).
- **Parâmetros da Gestão** agora tem abas: "Configurações gerais" (o que já havia), seguida das abas de Cadastros: Catálogo de serviços, Categorias de serviço e NFS-e, Profissionais (diaristas), Fornecedores, Contas / caixa e Categorias financeiras.
- `RegistersView` ganhou `embedded`, que mostra só o conteúdo da aba. `openParametros(tab)` abre Parâmetros já numa aba: o card "Saldo em contas" do Dashboard abre em Contas / caixa, e o link do DRE abre em Categorias financeiras.
- Textos de ajuda "Cadastros → …" viraram "Parâmetros da Gestão → …".
- Atenção: Parâmetros da Gestão é só para o perfil admin, então usuários "administrativo" deixam de ver esses cadastros. (Diaristas continuam acessíveis pelo botão em Diárias de mão de obra.)

## Contas a pagar — "Foto da nota" em celular e tablet (2026-12-30)

- O botão "Foto da nota" (abre a câmera traseira e lê a nota) aparecia só em telas com menos de 640 px. Agora aparece em qualquer aparelho de toque (`pointer: coarse`) ou tela estreita. Vale para Contas a pagar e Compras (`ImportNotaButtons`).

## Clientes de outros módulos aparecendo (Ensaios/SPDA) — corrigido (2026-12-31)

- Causa: o módulo ativo da sessão era gravado num efeito do App, que roda depois dos efeitos das telas filhas. Ao abrir o app ou trocar de módulo, telas como Clientes liam a lista com o módulo vazio e mostravam os clientes de todos os módulos (os da Gestão inclusive).
- `App.tsx` agora chama `setSessionModule` já na renderização.
- Lista de ensaios (`TestsListView`): o filtro de empresas só lista os clientes do módulo aberto e os compartilhados.
- Excluir um cliente já valia para todos os módulos (exclusão lógica no mesmo registro).
- App Ensaios de EPI (Android nativo, `app-ensaios-epi`): não baixa mais os clientes de outros módulos (`payload.module` diferente de "ensaios"; sem marca continuam). No sync, os de outros módulos já baixados saem do celular, exceto os com envio pendente ou com equipamento, OS ou laudo no aparelho (no servidor nada muda). Arquivos: `SupabaseService.kt` (`fetchClients`, `isOtherModuleClientJson`), `DielectricRepository.kt` e `AppDatabase.kt` (`countLinks`).

## APP JVM Gestão (Android) — novo (2026-12-31)

- Pasta `android-gestao/`, copiada do `android-spda/`: o mesmo invólucro Android (WebView) com a plataforma dentro, aberta só no módulo Gestão. Pacote `br.com.jvmengenharia.jvmgestao.debug` (instala ao lado do SPDA e do Ensaios), nome "JVM Gestão", ícone próprio, arquivos em Downloads/JVM Gestao. Versão 11.0.0 (versionCode 1).
- Plataforma: alvo `gestao` (`src/appTarget.ts`, `vite build --mode gestao` = `npm run build:app-gestao`, saída em `android-gestao/app/src/main/assets/www`). A tela "sem acesso" agora vale para qualquer app de um módulo.
- Gestão: `fileOut.ts` entrega PDFs, XML da NFS-e, CSV do DRE, backup e anexos pela ponte Android (`AndroidBridge.saveBase64File`) dentro do app; no navegador continua igual.
- Web: o botão "Baixar o aplicativo" aparece também na Gestão (`public/apps/JVM-Gestao.apk`).

## Gestão — aprovação do orçamento por link (cliente assina e aprova)

- Orçamento → botão **Link de aprovação**: gera um link (válido até o fim da validade da proposta) para enviar por WhatsApp, e-mail ou copiar.
- O cliente abre o link sem login (`/?aprovar=TOKEN`, página `src/views/QuoteApprovalPage.tsx`): vê o resumo e o PDF da proposta, informa nome, CPF/CNPJ (com conferência dos dígitos) e e-mail, assina na tela e aprova — ou recusa com o motivo.
- A resposta volta sozinha na sincronização (a cada 90 s): aprovado → orçamento aprovado com a obra criada, assinatura registrada e página "Aprovação da proposta" no PDF; recusado → reprovado com o motivo. Aviso na tela.
- A proposta fica congelada no servidor (resumo + PDF, código SHA-256). Mudar itens, valores ou condições depois de enviar cancela o link (é preciso enviar outro).
- Lista de orçamentos: selos "Link enviado" e "Assinado pelo cliente".
- Banco: tabela `gestao_quote_links` e funções `jvm_gestao_link_*` em `supabase/modules/gestao.sql` (precisa executar no Supabase). Testes: `security-check.mjs` (17 verificações) e `quoteLink.test.ts`.
- Código: `src/modules/gestao/quoteLink.ts`, `views/QuoteLinkDialog.tsx`.
- PDF da proposta (simplificada e completa) com link pendente: botão verde clicável **"Assinar e aprovar online"** acima da assinatura do cliente (e o endereço por extenso). O PDF enviado no link já sai com o botão; ao clicar, a página abre direto no formulário de assinatura (`#assinar`).

## Gestão — enviar a proposta por WhatsApp e e-mail

- Orçamento (lista e tela do orçamento) → botão **Enviar**: prepara o link de aprovação e o PDF (com o botão "Assinar e aprovar online").
- **WhatsApp**: no APP abre a conversa do cliente com o PDF anexado e a mensagem; no navegador do celular, pela lista de compartilhar (com o PDF); no computador abre o WhatsApp Web com a mensagem e o link e baixa o PDF.
- **E-mail pela conta Google da empresa**: Parâmetros da Gestão → **E-mail de envio** (só o administrador): e-mail do Google Workspace/Gmail + **senha de app** (criptografada; nunca volta para a tela) e botão "Enviar teste". O envio sai pelo SMTP do Google (smtp.gmail.com:465) no servidor da Vercel (`nfse-server`, rota `/api/email`): fica em Enviados e a resposta do cliente chega na caixa da empresa. Leva resumo, botão de assinatura e PDF anexado; sem cópia para o remetente (o e-mail já fica em Enviados).
- Banco: `gestao_email_config` e funções `jvm_gestao_email_*` (senha só para o servidor, service_role). Envio só de link pendente da própria empresa (`jvm_gestao_link_email`, limite de 40/hora, registro em `gestao_quote_emails`). Modelo do e-mail: `supabase/functions/_shared/propostaEmail.ts`.
- Servidor: `nfse-server\publicar.bat` gera `api/nfse.mjs` e `api/email.mjs` e publica na Vercel (opcional `SITE_URL`, padrão https://jvmlab.com.br).
- Histórico "Últimos envios" no orçamento (`enviosProposta`).
- **Telas no celular (APP)**: itens do orçamento (serviços e materiais) e custos do serviço no catálogo viram cartões com os campos empilhados abaixo de 768 px (sem rolar para o lado); no computador continua a tabela. Rodapé dos cartões de cliente e a lista "Vencidos e próximos 7 dias" do Dashboard não empurram mais a tela para o lado. Conferido em 375 px: nenhuma tela da Gestão rola a página para o lado.
- **Tarefas — PDF do calendário**: botão "PDF do mês" (na vista Calendário) gera o mês mostrado em A5 deitado (210 × 148 mm; `formato: 'a4'` continua disponível no código), igual à tela: dias da semana, fim de semana em amarelo, feriados, plantões em vermelho e compromissos coloridos (hora, título, cliente, orçamento e equipe; "+N mais" quando não cabe). Respeita o filtro de responsável (`calendarPdf.ts`).
- **Funil comercial — ordenar por data e ver por mês**: seletor "Ordem" (previsão de fechamento / data mais recentes / mais antigos, guardado no aparelho) e seletor "Mês". A data do cartão é a emissão do orçamento principal (ou o cadastro da oportunidade sem orçamento) e aparece no cartão. Com um mês escolhido, o quadro mostra tudo daquele mês, inclusive concluídos e reprovados com mais de 60 dias.
- **Status "enviado" só com envio confirmado**: gerar o link ou o PDF não muda mais o status. E-mail: marca quando o Google aceita a mensagem. WhatsApp: ao voltar do WhatsApp o sistema pergunta "A proposta foi enviada pelo WhatsApp?" (Sim, enviei / Não enviei) e só marca com o "Sim".
- **Representantes do cliente**: no cadastro do cliente (Gestão), lista de representantes com nome, cargo, e-mail e telefone (campo `representantes`, vai junto no cadastro sincronizado — sem mudança no banco). Em **Enviar**, a seção "Enviar para" lista o responsável do cadastro e os representantes; ao escolher, o telefone, o e-mail e a saudação da mensagem mudam para a pessoa. O histórico de envios guarda o nome.
