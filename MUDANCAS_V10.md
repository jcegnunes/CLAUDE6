# SPDA 10 — plataforma JVM Dielectric com o módulo SPDA

Pasta criada em 17/11/2026 como **cópia da v7.5** (`jvm-dielectric-lab_v7.5_antes-SPDA_com-selecao-certificados`,
sem a pasta `.git`) com o SPDA do projeto `jvm-spda_v8.0` (versionCode 28) integrado como **módulo**, igual ao Treinamentos.
Os projetos v7.5 e v8.0 **não foram alterados**.

## Como usar
- `executar.bat` ou `npm run dev` → http://localhost:3020 (porta própria, para rodar junto com as outras versões).
- Login normal da plataforma. Depois do login, escolha o módulo **SPDA** (ou troque pelo menu).
- Ligar/desligar por empresa: **Configurações & Backup → Módulos do sistema**. Liberar por usuário: cadastro do usuário.

## O que entrou
- `src/modules/spda/` — o módulo inteiro (regras NBR 5419:2026, checklist, ensaios, laudo, relatório técnico,
  fotos, croqui, OCR, dashboard), sem a casca `standalone/` do app independente.
- `src/modules/spda/host.platform.ts` — clientes, instrumentos, OS, usuário logado e dados da empresa vêm da plataforma.
- `src/modules/spda/index.ts` — manifesto: menu **SPDA** com Dashboard, Inspeções e laudos, Edificações, Captação,
  Descida, Aterramento, DPS, Relatório e Instrumentos (tela comum); Clientes & OS no topo.
- `src/modules/spda/backup.ts` — as inspeções entram no backup completo da plataforma.
- Registro: `src/modules/registry.ts`, `src/modules/storageKeys.ts`, `src/modules/backup.ts`.
- Atalhos do módulo ("Cadastrar cliente", "Ordens de serviço", "Instrumentos") abrem as telas da plataforma.
- Dependências novas: `html-to-image` (PDF do laudo) e `tesseract.js` (leitura do display pela câmera).
- Versão 10.0.0.

## Limitações desta primeira versão
- **Inspeções SPDA ficam só no aparelho/navegador** (IndexedDB), como no app v8: não vão para o Supabase e
  não aparecem em outro computador. Use o backup completo. Sincronizar exige uma tabela nova no Supabase
  (`supabase/modules/spda.sql`), a fazer depois.
- "Gerar OS" a partir da inspeção grava a OS no cadastro da plataforma (sincronizado com o Supabase).
- "Cores do sistema" do app SPDA não foi trazido (a plataforma tem o próprio visual).
- O APK do SPDA continua no projeto `jvm-spda_v8.0`; o app Android da plataforma não foi alterado.

## Verificação
- `npx tsc --noEmit` sem erros; `npx vitest run`: 363 testes passando (inclui os do SPDA).

---

# 10.0.0 — APP JVM SPDA e sincronização do SPDA com a plataforma (17/11/2026)

Dois aplicativos independentes, cada um com o seu módulo, sincronizando com a mesma plataforma (Supabase):
- **APP de Ensaios de EPI** — o app existente (projeto `jvm-ensaios`), sem alteração.
- **APP JVM SPDA** — novo, em `android-spda/`: login da plataforma e só o módulo SPDA.

## Banco (executar uma vez no SQL Editor do Supabase, depois do schema.sql)
- `supabase/modules/spda.sql` (idempotente): tabela `spda_inspections` (registro completo em `payload`),
  controle de conflito entre aparelhos, bloqueio dos dados demo e acesso por empresa + módulo SPDA.
- OS e instrumentos passam a valer para os módulos Ensaios **ou** SPDA (também no `schema.sql`), para quem
  só tem o SPDA conseguir gerar a OS e usar os instrumentos.
- `recriar_banco.sql` regerado (`npm run build:sql`, que agora aceita o arquivo com quebras de linha do Windows).
- `npm run test:db` (PGlite local, nada no Supabase): todos os testes passam, com os novos do SPDA.

## Sincronização das inspeções (`src/modules/spda/sync.ts`)
- Cada gravação/exclusão entra numa fila no aparelho; envio automático (2 s depois, a cada 90 s e ao voltar a internet).
- Fotos e croquis vão para o bucket `jvm-evidencias/<empresa>/spda/<inspeção>/`; no servidor a inspeção guarda o
  endereço, no aparelho a foto continua dentro da inspeção (laudo funciona sem internet). Cada foto é enviada uma vez.
- Recebimento incremental, sem sobrescrever edição pendente; exclusão vira `deleted_at`.
- Conflito (mesma inspeção alterada em dois aparelhos): aviso com "Manter a deste aparelho" / "Usar a da plataforma".
- Barra de situação no topo das telas do SPDA (sincronizado, aguardando envio, sem internet, erro, Sincronizar).
- As inspeções que já estavam no navegador (chave antiga) continuam; passam a ser enviadas quando forem editadas.

## APP JVM SPDA
- `npm run build:app-spda` (= `vite build --mode spda`): mesma plataforma, só login + módulo SPDA, sem PWA,
  caminhos relativos, saída em `android-spda/app/src/main/assets/www`. `src/appTarget.ts` diz qual app está rodando.
- `android-spda/`: casca Android do app SPDA v8 (câmera, fotos em Download/JVM_SPDA, PDF), pacote novo
  `br.com.jvmengenharia.jvmspda`, versão 10.0.0 (versionCode 1). `compilar-apk.bat` → `JVM-SPDA.apk`.
- Usuário sem o módulo SPDA: aviso "Sem acesso ao módulo SPDA" e botão Sair.

## Verificação
- `npx tsc --noEmit` sem erros; `npx vitest run`: 370 testes; `npm run test:db`: todos passam.
- Não testado com login real nem no celular.

---

# 10.0.1 — SPDA no visual do APP de Ensaios de EPI (17/11/2026) — APK versionCode 2

Plataforma web (módulo SPDA) e APP JVM SPDA:
- Caixas de preenchimento no padrão do app de EPI (Material): altas (48 px), contorno cinza `#94A3B8`, foco
  azul-marinho `#0A2540`, nome do campo na borda da caixa, texto 16 px no celular (sem zoom ao tocar).
- Botões principais laranja `#F97316` (44 px de altura); secundários com contorno azul-marinho; confirmações iguais.
- Etapa ativa do passo a passo em azul-marinho. Laudos e relatórios impressos não mudam.

Só no APP JVM SPDA:
- Barra superior azul-marinho com "JVM SPDA" centralizado, logotipo em quadrado laranja, ☰ (menu) e Sincronizar.
- Barra inferior branca: Painel, Inspeções, **Nova inspeção** (laranja, abre o diálogo de nova inspeção), Relatório e Menu.
- Menu sempre em gaveta (também no tablet); fundo `#F1F5F9`.
- `npm run dev -- --mode spda` (porta 3021 na configuração "spda-10-app") abre o modo app no navegador.

Arquivos: `src/modules/spda/views/ui.tsx`, `dialogs.tsx`, `GuidedFlow.tsx`, `navigation.ts`, `SpdaModuleView.tsx`,
`src/components/SpdaAppBars.tsx` (novo), `src/App.tsx`, `src/index.css`.
APK anterior (versionCode 1) guardado como `android-spda/JVM-SPDA_anterior.apk`.

## 10.0.2 (APK versionCode 3) — ajustes conferidos no navegador (modo app, celular)
- Telas do SPDA sem o selo "DEMO" e sem o aviso "dados somente neste aparelho" (agora sincroniza com a plataforma).
- Nome do campo na borda da caixa também nos quadros cinza (fundo do nome acompanha o quadro).
- Rodapé do menu do app mostra "JVM SPDA • ABNT NBR 5419:2026".
- Pendente de decisão: laudo, relatório técnico e relatório por subsistema ainda trazem "VERSÃO DE DEMONSTRAÇÃO".

## 10.0.3 (APK versionCode 4) — botões de PDF e Word dos laudos e relatórios, no padrão do app de EPI
Em todos os documentos (laudo, relatório técnico, por subsistema, fotográfico, continuidade e demais):
**Visualizar PDF**, **Compartilhar PDF**, **Exportar Word (.doc)** e **Compartilhar Word** (botões grandes, 2 × 2).
- **APP JVM SPDA:** o PDF é gerado pelo motor de impressão do Android direto em arquivo (sem a janela de
  impressão) — PDF **vetorial**, texto nítido e selecionável, A4 com margens, igual em qualidade ao PDF do app de
  Ensaios de EPI. Visualizar = salva em Download/JVM_SPDA e abre no leitor de PDF; Compartilhar = WhatsApp, e-mail…
  (`android/print/SpdaPdfWriter.java` + `AndroidBridge.createPdf`).
- **Plataforma web:** Visualizar PDF abre a visualização de impressão do navegador ("Salvar como PDF" gera o PDF
  vetorial); Compartilhar PDF/Word usa o compartilhar do aparelho quando o navegador permite e, senão, baixa o arquivo
  (o PDF baixado na web continua sendo de imagens, agora em resolução maior: 3×, JPEG 95 %).
- Correção: o compartilhamento de arquivos (FileProvider) do APP usava o identificador do app demo antigo — falhava
  ao compartilhar e impedia instalar ao lado do demo. Agora segue o pacote do app.
- Impressão de todos os relatórios em A4 com as margens do modelo (11/13/9/13 mm).

## 10.0.4 (APK versionCode 5) — fotos sem o nome do executor
- Legendas das fotos sem o nome de quem tirou a foto: relatório fotográfico, laudo (registro fotográfico) e foto
  ampliada na tela. Ficam a legenda e a data/hora. O nome continua gravado no registro (não é exibido).

## 10.0.5 (APK versionCode 6) — Ordens de Serviço no módulo SPDA
- Na tela **Ordens de Serviço** aberta pelo módulo SPDA (plataforma web e APP JVM SPDA) não aparece a lista de
  EPI/EPC do cliente: nem na abertura/edição da OS ("Item 4 • Equipamentos do Cliente para Ensaio"), nem nos detalhes
  da OS, nem a contagem de equipamentos na lista. No módulo Ensaios de EPI continua igual.
- Descrição padrão da OS no módulo SPDA (nova OS pela tela de OS e "Gerar nova OS" a partir da inspeção):
  "Inspeção visual e ensaios de continuidade e de resistência de aterramento dos subsistemas que compõem o SPDA."
  (`src/modules/spda/osText.ts`). OS já existentes não mudam.

## 10.0.6 (APK versionCode 7) — o módulo SPDA só vê as OS do SPDA
- A OS ganhou o campo `module` (gravado no registro e sincronizado no `payload`, sem mudar o banco).
  OS abertas pelo módulo SPDA (tela de OS ou "Gerar nova OS" na inspeção) ficam com `module = 'spda'`.
- No módulo SPDA (plataforma web e APP JVM SPDA) só aparecem as OS do SPDA: tela Ordens de Serviço, escolha da OS
  na nova inspeção, dados da inspeção e Dashboard. As OS dos Ensaios de EPI não aparecem.
- OS antigas sem marca: contam como do SPDA só se a descrição for de SPDA (as geradas pelas inspeções antes desta
  versão); ao serem editadas pelo módulo SPDA passam a ficar marcadas. As demais são dos Ensaios de EPI.
- O módulo Ensaios de EPI continua vendo todas as OS (inclusive as do SPDA).

## 10.0.7 (só plataforma web) — os Ensaios de EPI não veem as OS do SPDA
- No módulo Ensaios de EPI as OS do SPDA não aparecem: tela Ordens de Serviço, Dashboard dos ensaios, Emissão de
  Relatório, Novo Ensaio (escolha da OS) e modo de campo Android da plataforma (`withoutSpdaOrders` em osText.ts).
- Laudos/PDFs, backup e sincronização continuam com todas as OS (só procuram a OS pelo id).
- O app nativo de Ensaios de EPI (projeto jvm-ensaios) não foi alterado: ele continua listando todas as OS que baixa.
- O APK do SPDA não precisa de nova versão (o módulo de ensaios não existe nele).

## App de Ensaios de EPI (Android nativo) — sem as OS do SPDA (17/11/2026)
- Nova pasta `app-ensaios-epi/`: cópia do projeto `jvm-ensaios-v6.1` (o original não foi alterado).
- O app não baixa as OS do módulo SPDA e esconde as que já tinha baixado. Nada é apagado (nem no Supabase nem no
  celular). APK `app-ensaios-epi/JVM-Ensaios-EPI.apk` (6.1.261117.2204), mesmo pacote e mesma chave do app atual:
  instala por cima mantendo os dados. Ver `app-ensaios-epi/LEIA-ME.txt`.

## 10.0.7 (APK versionCode 8) — botões da OS no módulo SPDA
- Na tela Ordens de Serviço do módulo SPDA, **Executar Ensaios** (no cartão e nos detalhes da OS) abre a inspeção
  SPDA dessa OS no passo a passo; se a OS ainda não tem inspeção, abre a Nova inspeção já com a OS escolhida.
  Antes abria o ensaio de EPI.
- **Relatório** abre a tela Relatórios do SPDA com a inspeção dessa OS escolhida (antes: emissão de relatório de EPI).
- No módulo Ensaios de EPI os botões continuam iguais. Conferido no navegador com a OS-2611-0383 / SPDA-2026-0001.

## 10.0.8 (APK versionCode 9) — Salvar no fim da inspeção
- Na última etapa do passo a passo (Conclusão e laudo), o botão "Encerrar passo a passo" virou **Salvar**
  (no rodapé e na barra de etapas). Ao salvar: grava a inspeção, encerra o passo a passo e abre o
  **relatório simplificado dos ensaios** (todas as edificações e subsistemas com medição), com os botões
  Visualizar/Compartilhar PDF e Word.

## 10.0.9 (APK versionCode 10) — campos ao tocar e lançamento do aterramento no celular
- Caixas com o nome na borda (altura, comprimento, largura, pavimentos…): ao tocar na caixa, a borda mais grossa
  não passa mais por cima do nome do campo.
- Resistência de aterramento: a tabela larga (com colunas escondidas na lateral do celular) virou um cartão por
  ponto, com os campos em grade que quebra na tela: Ponto · Método · Passo das leituras; Dist. E → C · S1 · S (62 %) · S2
  (com a posição de cada leitura); Adotado (com leitura pela câmera) · Projeto · Situação; gráfico do patamar,
  fotos, observações e botões. No computador os campos ficam lado a lado.

## 10.0.10 (APK versionCode 11) — leitura pela câmera em S1, S e S2
- Resistência de aterramento (queda de potencial): o ícone da câmera (ler o valor no visor do instrumento) fica ao lado
  de cada leitura — S1, S (62 %) e S2 — e grava o valor lido na própria caixa (com a foto, se tirada).
- O valor Adotado não tem mais o ícone da câmera (é preenchido à mão ou, se vazio, vale a leitura S a 62 %).

## 10.0.11 (APK versionCode 12) — "Sem acesso ao módulo SPDA" com o motivo
- A tela de bloqueio do APP JVM SPDA diz o motivo exato e onde liberar:
  módulo desligado para a empresa (Configurações & Backup → Módulos do sistema); perfil sem acesso (cliente);
  ou o cadastro do usuário libera só outros módulos (ex.: "Ensaios de EPI + Treinamentos" — marcado antes de o
  SPDA existir) → Configurações & Backup → Usuários, marcar SPDA. Depois: Sair e entrar de novo.

## 10.0.12 (APK versionCode 13) — "Criar conta" com aprovação do master
- **Tela de login** (plataforma web e APP JVM SPDA): botão **Criar conta**. A pessoa informa nome, e-mail (login),
  telefone, empresa, CNPJ, nome de usuário (opcional) e senha. O pedido fica **aguardando aprovação** e não dá acesso.
- **Configurações & Backup → Pedidos de conta** (só o administrador **master**): Pendentes / Aprovados / Recusados,
  com Aprovar e Recusar (observação opcional). Aprovar cria o usuário **administrador** da nova empresa, sem empresa
  vinculada: no primeiro acesso ele preenche "Cadastre sua empresa". Depois ele cria os usuários da empresa dele.
- Banco: `supabase/modules/cadastro.sql` (executar uma vez no SQL Editor, depois do schema.sql). Tabela
  `account_requests` sem acesso direto; funções `jvm_request_account` (sem login), `jvm_list_account_requests` e
  `jvm_decide_account_request` (só master). Senha guardada já criptografada (bcrypt); um pedido pendente por e-mail;
  no máximo 30 pedidos por hora. O cadastro público do Supabase Auth continua desligado.
- `npm run test:db`: 16 testes novos do cadastro (todos passam). `recriar_banco.sql` regerado.

## 10.0.13 (APK versionCode 14) — módulo Gestão de Acessos (só o administrador master)
Novo módulo da plataforma, como o SPDA e o Treinamentos, que só aparece para o **master** (não aparece para
nenhum cliente, não entra em "Módulos do sistema" nem no cadastro de usuários):
- **Pedidos de conta**: os pedidos do "Criar conta" (aprovar / recusar). Saiu de Configurações & Backup.
- **Empresas e validade**: todas as empresas, com os módulos liberados (Ensaios de EPI, Treinamentos, SPDA) e a
  **validade do acesso** (data, +1 mês, +1 ano, sem vencimento). Avisos de "vence em 30 dias" e "vencida".
- **Usuários e bloqueio**: usuários de todas as empresas (filtro por empresa, busca, só bloqueados): bloquear ou
  desbloquear o acesso (encerra as sessões), perfil e módulos liberados.

Banco — `supabase/modules/acessos.sql` (executar uma vez no SQL Editor, depois do schema.sql):
- `companies.access_expires_at`. Empresa vencida: o login é recusado com "O acesso da empresa venceu em dd/mm/aaaa"
  (plataforma e apps) e o banco não mostra nem grava dados dela. Master nunca é bloqueado. Os dados são mantidos.
- Módulo desligado para a empresa passa a valer também no banco (não só no menu). "Ensaios de EPI" também pode ser
  desligado por empresa.
- Funções do master: `jvm_master_companies`, `jvm_master_set_company`, `jvm_master_users`, `jvm_master_set_user`.
- As funções de acesso (`jvm_my_company`, `jvm_can_use_module`, `jvm_me`) foram atualizadas igualmente no
  `schema.sql` desta versão. `npm run test:db`: todos passam (com os novos de validade, módulos e usuários).

## 10.0.14 (APK versionCode 15) — "Criar conta": módulos de interesse, empresa e CNPJ opcionais
- O pedido de conta informa os **módulos de interesse** (SPDA, Ensaios de EPI, Treinamentos — pelo menos um;
  no APP JVM SPDA o SPDA já vem marcado). **Empresa** e **CNPJ/CPF** passaram a ser **opcionais**: a conta é
  liberada para o e-mail de quem pediu (pessoa física, profissional autônomo…).
- Pedidos de conta (Gestão de Acessos): mostra os módulos de interesse de cada pedido.
- Aprovado, o usuário fica com os módulos pedidos; no primeiro acesso, a empresa que ele cadastrar começa **só com
  esses módulos ligados** (o master muda depois em Gestão de Acessos → Empresas e validade).
- "Cadastre sua empresa" (1º acesso): CNPJ ou CPF opcional; razão social pode ser o nome da pessoa. A empresa sem
  CNPJ é reconhecida como cadastrada pela razão social (antes a tela voltava sempre).
- Banco: **executar de novo `supabase/modules/cadastro.sql`** no SQL Editor (troca a função `jvm_request_account`:
  módulos em lista, empresa opcional; acrescenta a coluna `modules`). Testes do banco: todos passam.

## 10.0.15 (APK versionCode 16) — excluir empresa e usuário (Gestão de Acessos)
- **Empresas e validade** e **Usuários e bloqueio** ganharam o botão **Excluir**, com confirmação na própria tela
  ("Confirmar exclusão" / "Cancelar").
- Exclusão lógica: a empresa/usuário some das listas e o acesso é bloqueado na hora (sessões encerradas), mas os
  dados ficam guardados no banco. Excluir a empresa exclui também todos os usuários dela.
- Travas: não exclui você mesmo, outro administrador master, nem a empresa de um master (ou a sua).
  O e-mail de usuário excluído continua reservado (para reaproveitar o e-mail, prefira Bloquear).
- Banco: **executar de novo `supabase/modules/acessos.sql`** (funções `jvm_master_delete_user` e
  `jvm_master_delete_company`). Testes do banco: todos passam (10 novos).

## 10.0.16 (APK versionCode 17) — módulos só pelo master e Configurações por módulo
- **Módulos do sistema** (Configurações & Backup): para quem não é master, mostra só os módulos **liberados** para a
  empresa e para o usuário, sem caixa de marcar ("Para liberar outros, fale com o administrador da plataforma").
  Só o master liga/desliga (aqui na própria empresa ou em Gestão de Acessos para as demais).
- Banco (`acessos.sql`): só o master muda os módulos de uma empresa — o administrador da empresa não consegue ligar
  módulos nem por versões antigas do app (a gravação mantém os módulos que estavam). A empresa criada no 1º acesso de
  uma conta aprovada começa só com os módulos liberados.
- **Configurações & Backup por módulo**: "Parâmetros de Emissão de Certificados & Laudos" (NR-10), "Gerador de APK" e
  "Impressora Niimbot" só aparecem no módulo Ensaios de EPI. Dados da empresa, RT, usuários, portal e backup continuam
  em todos.
- **Parâmetros do SPDA** (Configuração do Sistema, com o SPDA aberto): prefixo da numeração das inspeções/laudos
  (padrão SPDA- → SPDA-2026-0001) e validade padrão do laudo (12/24/36 meses) para as inspeções novas. Ficam nos dados
  da empresa e sincronizam.
- Banco: **executar de novo `supabase/modules/acessos.sql`**. Testes: app 378, banco todos passam.

## 10.0.17 (APK versionCode 18) — login direto na plataforma e cadastro como pessoa física
- **Sem a tela "Cadastre sua empresa"** depois do login:
  - conta aprovada pelo "Criar conta": a aprovação **já cria a empresa** no banco com os dados do pedido (empresa/CNPJ
    ou, sem empresa, **pessoa física** no nome da pessoa com o CPF) e só os módulos pedidos ligados;
  - usuário antigo ainda sem empresa: o app cria sozinho um cadastro mínimo (pessoa física, no nome dele).
  Endereço, responsável técnico e logotipo são completados depois em Configurações & Backup.
- **Configurações & Backup → Dados da empresa**: "Tipo de cadastro: Pessoa jurídica (CNPJ) / Pessoa física (CPF)".
  Pessoa física: "Nome completo", campo CPF (sem a busca da Receita) e "Registro profissional (CREA/CFT)".
- Banco: **executar de novo `supabase/modules/cadastro.sql`** (a aprovação passa a criar a empresa). Testes do banco:
  todos passam (empresa criada na aprovação, pessoa jurídica, pessoa física sem documento e com CPF).

## 10.0.18 (APK versionCode 19) — Configurações em branco para empresa nova; telas do master
- **Empresa nova abre em branco** em Configurações & Backup (sem logotipo, RT, endereço… da empresa usada antes no
  mesmo aparelho). Antes, ao entrar com outra empresa, a plataforma partia dos dados da anterior. Agora os dados ficam
  marcados com a empresa dona (`ownerCompanyId`); ao trocar, começam em branco e os da empresa chegam do banco.
  Só a conexão com o banco é mantida.
- **Portal Público de Validação & Sincronização**, **Backup & Registros Fotográficos** e **Recarregar Dados do Banco**
  só aparecem para o administrador master.
- Teste novo: troca de empresa no aparelho (dados em branco; mesma empresa mantém os dados). 380 testes passando.

## 10.0.19 (APK versionCode 20) — o SPDA abre no Painel do SPDA
- Ao entrar na plataforma com o módulo SPDA, abria o painel dos **Ensaios de EPI** (com botões de EPI): o login, a troca
  de usuário e a empresa nova pediam a tela "dashboard", que é a dos ensaios. Agora:
  - a tela inicial de cada módulo é o painel dele (SPDA → **Painel do SPDA**; Treinamentos → painel dos treinamentos);
  - se algo pedir o painel dos Ensaios de EPI com outro módulo aberto, vai para o painel desse módulo.

## 10.0.20 (APK versionCode 21) — botão Sair no APP JVM SPDA
- Barra superior do APP: ícone **Sair** (à direita do Sincronizar). Abre um quadro com o nome do usuário e a empresa,
  aviso se houver alterações aguardando envio, e os botões **Cancelar** / **Sair do sistema** (logoff; volta à tela
  de login).

## 10.0.21 (plataforma web) — baixar o aplicativo de cada módulo
- Menu lateral da plataforma: botão laranja **Baixar o aplicativo**, conforme o módulo aberto:
  - **SPDA** → APP JVM SPDA (`apps/JVM-SPDA.apk`);
  - **Ensaios de EPI** → APP JVM Ensaios de EPI (`apps/JVM-Ensaios-EPI.apk`; instala por cima do app atual, mantendo os dados).
  Abre um quadro com **QR Code** (apontar a câmera do celular), o botão de download do .apk e o passo a passo de instalação.
  Não aparece dentro do próprio APP.
- Os APKs ficam em `public/apps/` e vão para o site ao publicar com `publicar.bat`. Os dois `compilar-apk.bat`
  (android-spda e app-ensaios-epi) copiam o APK novo para lá automaticamente.
- O APK do SPDA não leva essa pasta dentro dele (o build do app apaga `www/apps`); o modo offline (PWA) não guarda os APKs
  e não intercepta os links `/apps/`. `public/_headers`: `/apps/*` com tipo de arquivo de APK e download.
- Teste novo (APKs presentes e endereços). 384 testes passando.

## 10.0.22 (APK versionCode 22) — Sair do sistema pelo nome do usuário (igual ao app de EPI)
- Barra superior do APP JVM SPDA: no lugar do ícone Sair, o **nome do usuário** com as iniciais num círculo laranja.
  Ao tocar, abre o quadro com nome completo, perfil e empresa, e a opção **Sair do Sistema** (vermelha).
  Tocar em Sair do Sistema pede a confirmação (Cancelar / Sair), com aviso se houver alterações aguardando envio.
  Tocar fora do quadro fecha.

## 10.0.23 (plataforma web) — menu do usuário sem "Instalar App Android"
- Ao clicar no nome do usuário (barra superior da plataforma), a opção **Instalar App Android** foi retirada:
  o aplicativo do módulo é baixado pelo botão **Baixar o aplicativo** do menu lateral.

## 10.0.24 (APK versionCode 23 + plataforma web) — login vence a cada 7 dias; login offline no APP
- **Novo login a cada 7 dias** (APP JVM SPDA e plataforma web): passados 7 dias do último login com senha, o sistema
  volta à tela de login com o aviso "Por segurança, a cada 7 dias é preciso entrar novamente com usuário e senha."
  Vale ao abrir e também com o sistema aberto (confere a cada minuto e ao voltar para a tela).
  Trocar de empresa ou de perfil não renova o prazo; só digitar a senha de novo (online ou offline).
  Os dados no aparelho que ainda não foram enviados continuam lá.
- **Login offline**: sem internet, entra quem já entrou com internet neste aparelho nos últimos 30 dias (senha conferida
  pela prova PBKDF2 guardada no aparelho). Novo: com sinal fraco (conectado mas o banco não responde), quem tem
  acesso offline no aparelho entra offline depois de 15 s, em vez de ficar preso esperando.
- Testes novos (`authSession.test.ts`): prazo de 7 dias, troca de empresa, login offline, sinal fraco. 389 testes passando.

## 10.0.25 (APK versionCode 24 + plataforma web) — usuário bloqueado sai na hora
- Com internet, o sistema aberto confere no banco (jvm_me) a cada minuto, ao voltar para a tela e ao reconectar,
  se o usuário continua ativo:
  - **bloqueado ou excluído** → sai na hora ("Acesso bloqueado: Usuário inativo…") e a **senha offline dele é apagada
    neste aparelho** (não entra mais nem sem internet);
  - **acesso da empresa vencido** → sai com o aviso da validade;
  - sem internet ou erro de rede → não faz nada (o trabalho de campo continua).
- Ao tentar entrar com internet e o banco responder "inativo", a senha offline daquele login também é apagada.
- Limite que continua: um celular que nunca se conecta não fica sabendo do bloqueio; nele vale o prazo do login offline
  (30 dias desde o último login com internet) e o banco recusa qualquer envio desse usuário.
- Testes novos (bloqueio com o sistema aberto, login recusado, validade vencida, sem internet). 393 testes passando.

## 10.0.26 (APK versionCode 25) — miliohmímetro INBRAT INMD 1 Pro pelo Bluetooth
- Protocolo levantado do registro HCI de um ensaio feito com o Inbrat Connect: `android-spda/PROTOCOLO_INBRAT_INMD1PRO.md`
  (nome do ensaio → partida → resultado em ~6 s com resistência em mΩ e corrente em A). Conferido com o visor: 352,2 mΩ.
- **Cadastro do instrumento** (Instrumentos → editar): seção **Comunicação Bluetooth** → "INBRAT INMD 1 Pro" →
  **Parear** (busca 10 s; o aparelho aparece como "IN433A", marcado INBRAT). Grava nome e endereço do aparelho no
  instrumento (vai para o Supabase dentro do payload; nada muda no banco). Na plataforma web mostra o pareado e permite
  remover; o pareamento é pelo APP.
- **Ensaio de continuidade** (Captação/Descida/Aterramento/DPS/Ensaios, ao editar): botão azul **Bluetooth** ao lado
  do valor medido. Conecta, dá a partida, mostra o valor (mΩ), a corrente e o nº do ensaio no instrumento; **Usar valor**
  grava a resistência e a corrente no ensaio e registra a origem ("Lido pelo Bluetooth: INBRAT … nº … ensaio nº …").
  Fora de escala (pontas abertas, 3000 mΩ) ou erro: avisa e não grava. Digitar o valor à mão apaga a marca de origem.
  Usa o instrumento pareado com o mesmo nº de série do instrumento de continuidade da inspeção (ou o primeiro pareado).
- Android: `InbratBle.java` (busca e medição BLE) + ponte `bleScan/bleMeasure/bleCancel` no MainActivity; pede as
  permissões de Bluetooth (dispositivos próximos) e localização na primeira vez.
- Testes novos com os bytes reais do ensaio (352,244 mΩ / 1,143 A; 3000 mΩ = fora de escala). 399 testes passando.

## 10.0.27 (APK versionCode 26 + plataforma web) — app abrindo em branco
- **Causa principal:** o `index.html` carregava a fonte do Google Fonts no `<head>` antes do app. O WebView só executa
  o app depois de baixar esse estilo: com internet ruim (sinal fraco, Wi-Fi sem resposta) o download ficava pendurado
  e o app ficava em branco (sem internet nenhuma falhava rápido e abria). Agora a fonte é carregada pelo `main.tsx`
  depois que o app abre (`src/utils/bootWatchdog.ts`); sem ela, usa a fonte do sistema.
- **Tela de carregamento** no lugar do branco (logo + "Carregando…"). Se o app não abrir em 20 s: aviso e botão
  **Reiniciar o app** (no APP reinicia o processo inteiro — o mesmo efeito de reiniciar o celular; na web recarrega).
- **Armazenamento do celular travado** (ex.: o Android encerrou o app no meio de uma gravação — o relatório de bug de
  20/11 mostra o app encerrado por "one-time permission revoked"): abrir o banco com limite de 10 s e ler os dados com
  limite de 30 s. Se travar, o app NÃO abre vazio (abriria sem os dados e as gravações apagariam o que está guardado):
  mostra o aviso com **Reiniciar o app**. IndexedDB indisponível de verdade continua usando o localStorage.
- Android: `RestartActivity` (processo separado que encerra o principal e abre o app de novo), ponte `restartApp()`,
  e `onRenderProcessGone`: se o WebView cair (falta de memória), reinicia o app em vez de ficar em branco.
- Testes novos (banco que não abre, leitura que não termina, tela de carregamento, fonte). 404 testes passando.

## 10.0.28 (APK versionCode 27 + plataforma web + SQL) — licença do APP em um único celular
- **Executar uma vez no Supabase:** `supabase/modules/aparelhos.sql` (tabela `jvm_user_devices` e as funções
  `jvm_device_check`, `jvm_master_devices`, `jvm_master_release_device`). Já entra no `recriar_banco.sql`.
  Sem o script o app funciona normalmente, sem o limite.
- **APP JVM SPDA:** o 1º login de cada usuário registra o celular (ID fixo do Android — `ANDROID_ID` com hash —, que não
  muda ao reinstalar o app; muda só com restauração de fábrica). Login em outro celular: recusado com a mensagem
  "Esta licença do aplicativo já está em uso em outro celular (modelo), desde dd/mm/aaaa. Para usar este celular, peça ao
  administrador para liberar o aparelho." e o acesso offline daquele usuário é apagado nesse celular.
- **Troca de celular:** Acessos → Usuários → "Celular do APP JVM SPDA" → **Liberar aparelho** (só o master, com
  confirmação na tela). O próximo login no APP registra o celular novo; o antigo é desconectado na conferência
  seguinte (a cada minuto com internet).
- Sem limite: administrador master e a plataforma web. A licença é por aplicativo (`spda`).
- Limites: APKs anteriores a esta versão não mandam o ID do celular (não são limitados) — distribuir só esta versão
  em diante; celular sem internet não é conferido (vale o prazo do login offline).
- Testes: banco (PGlite: registra, recusa outro celular, usuário não apaga o próprio registro, admin de empresa não
  libera, master vê/libera, master sem limite) e login (recusa, desconexão do antigo, web sem limite). 409 testes.

## 10.0.29 (plataforma web + SQL) — novos acessos só com liberação do master
- **Executar uma vez no Supabase:** `supabase/modules/liberacao.sql` (coluna `users.awaiting_master`, gatilho
  `jvm_aa_master_approval` e `jvm_master_users` com "aguardando liberação"). Já entra no `recriar_banco.sql`.
- Regra no banco (vale para qualquer caminho: tela, troca de senha, sincronização): quando quem NÃO é master
  cadastra um usuário com acesso, dá acesso a quem não tinha login ou reativa um usuário inativo, o usuário fica
  **inativo e aguardando o master** (login bloqueado). Usuários que já existem não mudam.
- Corrigido: "Trocar senha" pelo admin da empresa reativava o usuário (podia desbloquear quem o master bloqueou).
- Admin da empresa continua podendo **bloquear**. Na tela dele: "Inativo — liberação pelo master", botão
  "Pedir reativação" e avisos de que o acesso depende do master.
- Master (Acessos → Usuários): aviso "N usuário(s) aguardando a sua liberação", filtro "Só aguardando liberação",
  selo **Aguardando liberação**; libera com **Desbloquear acesso** + **Salvar**.
- Testes de banco (PGlite): nasce inativo e com login bloqueado, empresa não ativa pela tabela nem pela senha,
  dar acesso também aguarda, master vê e libera, empresa bloqueia e reativação volta a aguardar.

## 10.0.30 (SQL + plataforma web) — usuário excluído libera o e-mail para novo cadastro
- **Executar uma vez no Supabase:** `supabase/modules/liberar_email.sql` (coluna `users.deleted_email` e gatilho
  `jvm_release_email`). Já entra no `recriar_banco.sql`. No fim, libera também os e-mails de quem já tinha sido excluído.
- Ao excluir um usuário (master, empresa ou sincronização), o registro continua no banco (histórico: laudos, ensaios e
  certificados mantêm o nome), mas o e-mail vira `excluido.<id>@sem-email.local` (o original fica em `deleted_email`),
  o nome de usuário é apagado e a conta de login antiga troca de e-mail junto e continua bloqueada.
- "Criar conta", o cadastro pela empresa e a aprovação do master aceitam o mesmo e-mail de novo: é criado um usuário
  **novo**, com conta de login nova (não herda perfil, assinatura nem empresa do antigo) e segue a liberação pelo master.
- Textos de exclusão atualizados (antes diziam que o e-mail ficava reservado).
- Testes de banco: e-mail liberado, conta antiga bloqueada com o endereço interno, novo cadastro com o mesmo e-mail
  cria usuário e login novos, pedido de conta com e-mail de excluído aceito, registro excluído não volta a ocupar o e-mail.

## 10.0.31 (APK versionCode 28 + plataforma web) — nível de proteção (NP) pode ficar sem valor
- No cadastro de edificações (APP e plataforma), o campo **Nível de proteção (NP)** agora aceita **"Sem nível definido"**
  e nova edificação já nasce sem NP (antes vinha "Nível III" por padrão).
- Sem NP: não há mínimo de descidas a calcular e os parâmetros da NBR (esfera rolante, malha, espaçamento) aparecem como
  "a definir" em vez de quebrar a tela. O resumo da inspeção usa o NP mais restritivo entre as edificações **que têm NP**;
  se nenhuma tiver, fica "Não definido". Relatórios, laudo técnico e descrições dos subsistemas tratam o NP vazio.
- Testes novos (nova edificação sem NP, sem cálculo de descidas, resumo ignora edificação sem NP). 412 testes passando.

## 10.0.32 (APK versionCode 29) — fotos e arquivos na pasta "JVM SPDA"
- No APP, a pasta de downloads passou a se chamar **JVM SPDA** (antes `JVM_SPDA`, com sublinhado), igual ao nome do app.
- Confirmado o que já existia: no APP, cada foto tirada ou anexada é gravada também em
  **Download/JVM SPDA/<OS>/<edificação>/<subsistema>/**, com o nome "legenda_AAAAMMDD-HHMMSS.jpg" (sem OS: nº da inspeção).
  Os PDFs e documentos continuam em Download/JVM SPDA. Na plataforma web (navegador) não há essa gravação automática.

## 10.0.33 (plataforma web) — versão do app no botão "Baixar o aplicativo"
- No menu lateral, o botão "Baixar o aplicativo" e o quadro de download agora mostram a **versão** do aplicativo
  (ex.: "Android · versão 10.0.32").
- A versão fica num arquivo ao lado do APK (`public/apps/JVM-SPDA.version.txt` e `JVM-Ensaios-EPI.version.txt`), que os
  dois `compilar-apk.bat` gravam automaticamente a cada compilação (lendo do output-metadata.json do Android). O modal lê
  esse arquivo; se não houver, o botão apenas não mostra a versão. `public/_headers`: `/apps/*.txt` servido como texto.
- Teste atualizado (arquivos de versão presentes em public/apps). 412 testes passando.

## 10.0.34 (plataforma web) — checklist ao editar o laudo e assinaturas por cadastro (EPI)
- **Editar laudo de EPI:** o checklist do laudo voltou a aparecer. Se o laudo veio sem o checklist salvo (laudos antigos
  ou sincronizados sem itens), carrega o checklist padrão do tipo de equipamento para edição, mantendo as respostas
  já salvas quando existirem.
- **Laudo e relatórios (técnico consolidado e resumo de lote):** o nome e a **assinatura** do Analista Executor e do
  Responsável Técnico são buscados no cadastro (Usuários / Configurações) ignorando maiúsculas e espaços no nome, e a
  imagem da assinatura é embutida no PDF. O laudo já casava por id; agora o nome também casa de forma tolerante, então a
  assinatura cadastrada aparece mesmo com pequena diferença de digitação. RT sem correspondência usa a assinatura do
  Responsável Técnico do menu Configurações.

## 10.0.35 (plataforma web) — assinaturas na tela da Ordem de Serviço
- Na tela de detalhes da OS, abaixo do escopo/ART, agora aparecem **Analista Executor** e **Responsável Técnico** com o
  **nome e a imagem da assinatura** do cadastro (Usuários / Configurações): o executor pela técnico da OS (id ou nome),
  o RT pelo responsável da OS, ou o Responsável Técnico do menu Configurações. Sem assinatura cadastrada, mostra
  "Assinatura não cadastrada". É só exibição na tela (sem PDF da OS).

## 10.0.36 (plataforma web + APP Ensaios de EPI) — cópias da etiqueta digitáveis
- **Plataforma web (etiqueta Niimbot):** no quadro de impressão, nova caixa **"Cópias por etiqueta"** (digitável, 1 a 99,
  com − e +). A impressão direta no driver térmico sai com cada etiqueta repetida esse número de vezes; o botão mostra o
  total de etiquetas.
- **APP de Ensaios de EPI:** o seletor de cópias (antes fixo em 1/2/3) virou uma **caixa para digitar** a quantidade
  (1 a 99), com − e +. APK recompilado (versão 6.1.261125.1646).
- Correção: os dois `compilar-apk.bat` passaram a gravar o arquivo de versão do APK via PowerShell direto (o modo
  anterior gravava texto inválido no arquivo da versão do app de EPI).

## 10.0.37 (plataforma web) — remover a faixa "App Android JVM" do menu lateral
- Saiu do menu lateral a faixa antiga "App Android JVM — Modo Campo & PWA" (botões "Abrir Modo Android" e
  "Gerar APK / Instalar App"). O download do aplicativo fica no botão **Baixar o aplicativo** (que mostra a versão).

## 10.0.38 (APK versionCode 30 + plataforma web) — painel do SPDA com gráficos
- O Painel do SPDA (APP e plataforma) ganhou gráficos no padrão do painel de Ensaios de EPI:
  - **Evolução mensal das inspeções** (barras empilhadas dos últimos 6 meses: aprovadas, com restrições, reprovadas);
  - **Conformidade das inspeções** (rosca com a distribuição dos pareceres e o % de aprovadas).
  Os cards de KPI e os painéis (parecer, não conformidades, próximas inspeções, calibração, OS, recentes) continuam.

## 10.0.39 (APP Ensaios de EPI) — medir a corrente de fuga pelo alicate Fluke 369 FC (Bluetooth)
- Protocolo decodificado do Fluke Connect (app-ensaios-epi/PROTOCOLO_FLUKE_369FC.md): o 369 FC transmite a leitura
  ao vivo; valor na característica b698290f (bytes 0-1), corrente (mA) = inteiro × 10^(byte5 − 14). Cobre as faixas
  A (0x0e) e mA (0x0d) automaticamente. Conferido com 1,130 A, 0,440 A, 0,889 A AC e 160,8 mA.
- No app, no campo **Corrente de Fuga**, botão **Medir pelo Bluetooth (Fluke 369 FC)**: conecta no alicate, mostra a
  leitura ao vivo e, ao tocar em **Usar valor**, preenche o campo na unidade dele (mA ou µA). Leitura instável é
  sinalizada e o "Usar valor" só habilita com a leitura estável.
- Arquivos: `FlukeLeakageManager.kt` (BLE: busca "369FC", conecta, lê e decodifica) e `FlukeMeasureButton.kt` (botão +
  quadro, com permissão de Bluetooth). Usa as permissões BLE já declaradas no app.

## 10.0.40 (APP Ensaios de EPI) — Fluke 369 FC: reconexão automática
- O "Medir pelo Bluetooth" às vezes mostrava "A conexão com o alicate caiu": agora o app tenta reconectar sozinho
  (até 2 vezes, comum no erro 133 do Android) e dá um aviso mais claro quando não consegue, pedindo para fechar o app
  Fluke Connect (que fica conectado ao alicate — só uma conexão por vez) e reiniciar o Bluetooth.

## 10.0.41 (APP Ensaios de EPI) — Fluke 369 FC: handshake igual ao Fluke Connect
- A conexão caía logo após conectar. Agora, após conectar, o app faz o mesmo "aperto de mão" do app Fluke Connect:
  pede um pacote maior (MTU), acerta a hora do aparelho (b698290e) e só então liga a leitura (notificação de b698290f),
  em sequência. Isso evita o aparelho derrubar a conexão.
- Dica de uso: o 369 FC aceita só UMA conexão por vez — feche o app Fluke Connect e "esqueça" o 369 FC no Bluetooth do
  Android antes de usar o Medir pelo Bluetooth.

## 10.0.42 (APP Ensaios de EPI) — Fluke 369 FC: escolher o alicate na lista
- Causa de "não conecta": o 369 FC quase não anuncia o nome na busca, então filtrar só pelo nome falhava.
- Agora o "Medir pelo Bluetooth" mostra a **lista de aparelhos Bluetooth encontrados**: quando o nome "369FC" aparece
  (ou o UUID de serviço da Fluke), conecta sozinho; senão, é só **tocar no alicate na lista** (mostra nome, endereço e
  sinal) para conectar. Mantém o handshake (MTU, hora, notificação) e a reconexão automática.

## 10.0.43 (APP Ensaios de EPI) — Fluke: a janela de escolher o alicate não fecha sozinha
- A janela de seleção abria e fechava antes de dar para escolher: a permissão de Bluetooth aparecia por cima e fechava
  a janela. Agora a permissão é pedida ANTES de abrir a janela, e a janela não fecha ao tocar fora (só no Fechar).

## 10.0.44 (APP Ensaios de EPI) — medir temperatura e umidade pelo UNI-T UT333BT (Bluetooth)
- Protocolo decodificado (app-ensaios-epi/PROTOCOLO_UNIT_UT333BT.md): o UT333BT manda a leitura em texto na
  característica 0xFF02 quando o app o "cutuca" (escreve 0x5E em 0xFF01); "%RH" = umidade, senão temperatura em °C.
- Nos campos **Temperatura/Umidade** do ensaio, botão **Medir temperatura/umidade pelo Bluetooth (UT333BT)**:
  conecta, mostra os dois valores ao vivo e preenche os campos ao tocar em **Usar**. Tem lista para escolher o aparelho
  (se o nome não vier) e a mesma correção da janela (permissão antes, não fecha ao tocar fora).

## 10.0.45 (APP Ensaios de EPI) — UT333BT: corrige o valor lido
- O app mostrava 0,0 °C e 4,0 % porque pegava o dígito de "código" do pacote (um "0"/"4" no início) em vez do número.
  Agora lê o número com casa decimal (ex.: 28,0 °C e 69,4 %), que é o valor real.

## 10.0.46 (APK SPDA versionCode 31 + plataforma) — instrumentos sempre disponíveis no SPDA
- Os **instrumentos de medição** (ensaio de continuidade e resistência de aterramento) só apareciam no editor livre
  (editar inspeção), não no **passo a passo** da nova inspeção — por isso a tela "não ficava sempre disponível".
- Agora a seção **Instrumentos de medição** aparece também na etapa **Dados** do passo a passo, abaixo das edificações.
  Ali dá para escolher o instrumento cadastrado (continuidade e aterramento) em qualquer inspeção.

## 10.0.47 (APK SPDA versionCode 32) — parear o INMD 1 Pro mesmo sem o nome na busca
- O botão "Medir pelo Bluetooth" na continuidade não aparecia porque o instrumento não ficava pareado: a busca do
  INMD 1 Pro descartava aparelhos sem nome (o INMD quase não anuncia o nome), então ele não entrava na lista de
  pareamento (mesmo problema do Fluke).
- Agora a busca (Instrumentos → editar → Comunicação Bluetooth → Parear) mostra TODOS os aparelhos, marcando os que
  parecem INBRAT; sem nome, é só escolher o de sinal mais forte. Pareado o instrumento, o botão de medir aparece no
  ensaio de continuidade (ao editar a medição).

## 10.0.48 (APK SPDA versionCode 33 + plataforma) — cadastro de instrumentos não fecha sozinho
- A tela de cadastro de instrumentos fechava sozinha no meio do preenchimento: a tela de Instrumentos era remontada a
  cada evento de dados (sincronização/gravação), apagando o que estava sendo digitado. Corrigido (a chave da tela não
  depende mais do contador de dados), como já era feito em outras telas.
- Certificado de calibração em PDF: confirmado **opcional** (o anexo não é exigido). Continuam obrigatórios os campos
  marcados com * (modelo, nº de série, nº do certificado, datas de calibração).

## 10.0.49 (APK SPDA versionCode 34 + plataforma) — validade da calibração aceita qualquer período
- A "Data de Validade da Calibração" deixou de ser obrigatória e não tem limite de data: aceita qualquer período
  (inclusive em branco). Os demais campos marcados com * continuam obrigatórios.

## 10.0.95 (APK SPDA versionCode 80) — passo a passo da inspeção de aterramento só com Dados e Aterramento
- Quando a OS marca a inspeção como **só aterramento** (`spdaInspectionType = aterramento`), o **passo a passo**
  passa a ter apenas as etapas **Dados** (da edificação) → **Aterramento** → **Conclusão e laudo**, ocultando
  **Captação**, **Descida** e **DPS**.
- Na inspeção de **SPDA completo**, o passo a passo continua com todas as etapas.
- A barra e o rodapé de etapas se ajustam automaticamente (numeração "etapa X de Y" conforme o tipo); o tipo é
  resolvido pela OS vinculada (ou, na falta, pelo que está gravado na inspeção).

## 10.0.94 (APK SPDA versionCode 79) — opção "Outro" em cada subsistema (descrição livre + foto/croqui)
- Em **Descida** e **Aterramento** foi incluída a opção **"Outro"**, igual à que já existia em **Captação**:
  ao marcar, aparece um **campo de descrição livre** para o tipo existente e o **registro fotográfico/croqui**
  (inserir imagem do subsistema existente), por tipo selecionado.
- Assim, os três subsistemas de tipo selecionável (captação, descida, aterramento) têm a opção "Outro" com
  descrição aberta + foto; a descrição e as fotos saem no laudo e no relatório técnico.
- A opção "Outro" tem ilustração própria (SVG com "?") nos cards e no relatório.
- Observação: **equipotencialização/DPS** não tem seleção de tipo (é levantado pelos ensaios de continuidade),
  por isso não recebeu o card "Outro".

## 10.0.93 (APK SPDA versionCode 78) — aterramento: tipo "apenas uma haste de aterramento"
- No subsistema de **aterramento**, foi incluído um novo tipo selecionável: **"Apenas uma haste de aterramento (haste única)"**,
  ao lado dos tipos já existentes (anel em cobre com/sem hastes, hastes em linha e malha estrutural).
- O novo tipo tem **ilustração própria** (SVG) — uma única haste cravada, ligada à descida — e **texto descritivo** no laudo
  (eletrodo em haste única, arranjo A — NBR 5419-3:2026, 5.5.2.1), citando o comprimento mínimo da Figura 3 da norma.
- Vale para inspeções de **SPDA completo** e de **aterramento**.

## 10.0.92 (APK SPDA versionCode 77) — capítulo 5: rodapé no pé da página e figura-resumo centralizada
- Na folha da **figura-resumo** (equipotencialização/DPS + figura), o **rodapé** voltou a ficar no **pé da página**,
  igual às demais folhas (antes ficava logo abaixo da figura, no meio da página).
- A **figura-resumo** passou a ficar **centralizada verticalmente** entre a caixa de texto de equipotencialização/DPS
  e o rodapé.
- Ajuste técnico: essa folha agora é uma folha própria do relatório (não mais a continuação da folha dos três
  primeiros subsistemas), o que mantém o rodapé no pé da página; o conteúdo é distribuído com layout flexível.
- Vale apenas para inspeções de **SPDA completo**.

## 10.0.91 (APK SPDA versionCode 76) — capítulo 5: espaçamento dos subsistemas e figura junto do DPS
- No **relatório técnico completo**, capítulo 5:
  - **Captação, descida e aterramento** ganharam mais espaçamento entre si, ocupando melhor a 1ª folha.
  - A **figura-resumo** passou a ficar na **mesma folha** do texto de **equipotencialização e DPS** (antes a figura
    saía numa folha isolada e o DPS caía sozinho na folha anterior).
  - O texto de introdução do capítulo foi enxugado para abrir espaço aos três primeiros subsistemas.
- Os espaçamentos foram calibrados para a largura do PDF (A4), de modo que os três primeiros subsistemas preencham
  a primeira folha sem partir a caixa do DPS, que sai inteira com a figura na folha seguinte.
- Vale apenas para inspeções de **SPDA completo**.

## 10.0.90 (APK SPDA versionCode 75) — correção de quebra de página no capítulo 5 (DPS e figura-resumo)
- No **relatório técnico completo**, corrigido o corte entre páginas que partia ao meio a caixa do subsistema
  **"Equipotencialização e DPS"** e a **figura-resumo** dos subsistemas:
  - Cada bloco de subsistema (captação, descida, aterramento, equipotencialização/DPS) agora sai **inteiro** numa
    folha — a moldura não é mais partida quando cai na virada de página.
  - A **figura-resumo** passou a ocupar uma **folha própria**, com título centralizado, dimensionada e posicionada
    para caber por completo em uma única página (sem corte).
- Com isso o capítulo 5 ganhou uma folha a mais; a numeração das folhas no rodapé acompanha automaticamente.
- Vale apenas para inspeções de **SPDA completo** (a figura-resumo só aparece nesse caso).

## 10.0.89 (APK SPDA versionCode 74) — figura-resumo dos subsistemas ao final do capítulo 5 do relatório técnico
- No **relatório técnico**, ao final do capítulo 5 ("Os subsistemas do SPDA e os ensaios realizados"), logo após a
  descrição detalhada de cada subsistema, foi inserida uma **figura-resumo esquemática** no estilo de infográfico:
  uma edificação com a **captação** (malha/captor na cobertura), as **descidas** no perímetro, a **equipotencialização**
  (barra/BEP) e o **aterramento** (anel e hastes enterrados), com a descarga atmosférica e quatro rótulos explicando
  a função de cada subsistema. A figura consolida visualmente o conteúdo do capítulo antes dos capítulos de inspeção.
- A figura aparece apenas em inspeções de **SPDA completo**; em inspeções somente de **aterramento** o capítulo segue
  sem a figura, mantendo apenas o bloco do subsistema de aterramento.
- Desenhada em SVG (vetorial), renderiza com nitidez na tela, na impressão e no PDF.

## 10.0.88 (APK SPDA versionCode 73) — novo capítulo 5 "Os subsistemas do SPDA e os ensaios realizados" no relatório técnico
- No **relatório técnico** foi incluído um novo capítulo, logo após a Caracterização da edificação e **antes** da
  "Descrição dos subsistemas evidenciados na inspeção", explicando de forma geral os subsistemas do SPDA — captação,
  descida, aterramento e equipotencialização/DPS — com a função de cada um, os **principais materiais** empregados e as
  **inspeções e ensaios realizados**, que serão detalhados nos capítulos seguintes (semelhante ao infográfico dos subsistemas).
- Com isso os capítulos do relatório técnico foram renumerados: 5 = Os subsistemas do SPDA e os ensaios realizados (novo);
  6 = Descrição dos subsistemas evidenciados; 7 = Metodologia; 8 = Folhas de ensaio; 9 = Não conformidades; 10 = Conclusão;
  11 = Responsabilidade técnica e anexos. O sumário, os cabeçalhos e as referências internas foram ajustados.
- No modo "só aterramento" o capítulo mostra apenas o subsistema de aterramento. Conteúdo fixo (não editável), baseado na ABNT NBR 5419-3:2026 e NBR 15749.

## 10.0.87 (APK SPDA versionCode 72) — módulo SPDA com apenas o cliente BUNGE ALIMENTOS SIA
- Cada cliente agora tem um campo **"Módulo do cliente"** no cadastro (Ensaios de EPI, SPDA, Treinamentos ou
  Compartilhado). No módulo **SPDA** aparecem somente os clientes marcados como "SPDA" (e os "Compartilhado") —
  tanto no Cadastro de Empresas e Clientes quanto no seletor de cliente da Ordem de Serviço e da inspeção.
- Os clientes dos ensaios de EPI (NACIONAL GAS, JVM ENGENHARIA, BUNGE ALIMENTOS - LUZIÂNIA, MCDONALD'S,
  SECRETARIA DE ESTADO e SENAI) foram marcados como "Ensaios de EPI" e deixam de aparecer no módulo SPDA.
- Resultado: o módulo SPDA lista somente **BUNGE ALIMENTOS SIA**. As OS já existentes continuam exibindo o
  cliente que já tinham.

## 10.0.86 (APK SPDA versionCode 71) — botão "Cadastrar Cliente" também no formulário da OS
- O botão **"Cadastrar Cliente"** agora aparece também **dentro do formulário "Abrir Nova Ordem de Serviço"**,
  no Item 1 (Cliente Cadastrado), ao lado do contador de clientes — para cadastrar um cliente novo direto
  dali quando ele ainda não estiver na lista (abre a tela de Cadastro de Empresas e Clientes).

## 10.0.85 (APK SPDA versionCode 70) — botão "Cadastrar Cliente" na tela de Ordens de Serviço
- Adicionado o botão **"Cadastrar Cliente"** no topo da tela de **Ordens de Serviço**, ao lado de
  "Nova Ordem de Serviço", para cadastrar um cliente novo (caso ainda não esteja cadastrado) sem sair
  do fluxo da OS — abre a tela de Cadastro de Empresas e Clientes.

## 10.0.84 (APK SPDA versionCode 69) — preencher a OS antes da inspeção + instrumentos lembrados
- **Gerar nova OS**: no diálogo de nova inspeção, "Gerar nova OS" agora **abre a tela de Ordens de Serviço**
  para preencher a OS (cliente, ART, instrumentos; numeração oficial OS-SPDA-AAAA-NNNN) **antes** de iniciar.
  Ao **salvar a OS**, a inspeção é **iniciada automaticamente** vinculada a ela (não cria mais a OS em branco
  pulando direto para a inspeção). Cancelar a OS não cria inspeção.
- **Instrumentos lembrados**: toda OS nova de SPDA já vem pré-preenchida com os **instrumentos da última OS
  que teve instrumentos preenchidos** (modelo, nº de série, certificado), reaproveitando-os como padrão das
  próximas inspeções. Sem histórico, usa os instrumentos padrão.

## 10.0.83 (APK SPDA versionCode 68) — novo menu "Nova Inspeção"
- Adicionado o item **"Nova Inspeção"** no menu SPDA, logo antes de **"Inspeções e laudos"**.
- Ao tocar nele, abre a tela de Inspeções e laudos já com o diálogo **"Nova inspeção — Ordem de Serviço"**,
  permitindo iniciar uma nova inspeção direto do menu (mesmo atalho da barra inferior).

## 10.0.82 (APK SPDA versionCode 67) — ocultados os menus "Dados relatório" e "Parâmetros do SPDA"
- Os menus **"Dados relatório"** (menu SPDA) e **"Parâmetros do SPDA"** (Configuração do Sistema) foram
  **ocultados**, pois os campos foram realocados para o menu **Relatório**.
- As telas (`SpdaDataScreen` / `SpdaSettingsScreen`) continuam no código, caso seja preciso reativar.

## 10.0.81 (APK SPDA versionCode 66) — fotos voltam às subpastas limpas <OS>/<edificação>/<subsistema>
- Revertido o nome comprido da pasta-folha (10.0.80): as fotos voltam a ser gravadas em
  **Download/JVM SPDA/<OS>/<edificação>/<subsistema>/**, cada nível como subpasta própria, como era antes.
- A galeria do celular continua mostrando os álbuns pelo nome da última pasta (o subsistema); para ver a
  árvore por OS e edificação, use o **gerenciador de arquivos** (Arquivos → Download → JVM SPDA).

## 10.0.80 (APK SPDA versionCode 65) — álbum das fotos identificável pela OS e edificação na galeria
- As fotos continuam gravadas nas subpastas **Download/JVM SPDA/<OS>/<edificação>/**, mas a **pasta-folha**
  passou a ter o nome completo **"<OS> · <edificação> · <subsistema>"** (ex.: `OS123 · Bloco A · Aterramento`).
- Motivo: a **galeria do celular** mostra só o nome da **última pasta** (não a hierarquia), então antes os
  álbuns apareciam só como "Aterramento", "Captação"… (sem a OS/edificação, e com duplicados numerados). Agora
  cada álbum já traz a OS e a edificação no nome, e os álbuns da mesma OS ficam agrupados (ordem alfabética).
- No **gerenciador de arquivos** a árvore `<OS>/<edificação>/<subsistema>` continua navegável como antes.

## 10.0.79 (APK SPDA versionCode 64) — carimbo visível da assinatura digital ICP acima do nome do RT (laudo de SPDA)
- No laudo e no relatório técnico de SPDA, o bloco do Responsável Técnico agora mostra o **carimbo visível da
  assinatura digital ICP-Brasil acima do nome do RT**, igual ao do **certificado de treinamento**: selo + nome do
  titular à esquerda e, à direita, "Assinado digitalmente por… / ND / Razão / Localização / Data". Aparece quando há
  um certificado `'rt'` válido cadastrado; sem certificado, mantém a assinatura em imagem como antes.
- Substitui a antiga nota "Assinado digitalmente · ICP-Brasil" que ficava abaixo do nome.
- **Resolução do carimbo melhorada:** o texto do carimbo foi ampliado (nome 6.5→7.5px, dados 4.6→5.4px) e a caixa
  alargada (74→82mm), para sair mais nítido no PDF (que rasteriza cada página a ~288 DPI).

## 10.0.78 (APK SPDA versionCode 63) — assinatura digital ICP-Brasil do RT nos laudos de SPDA e EPI
- Em **Configurações**, na assinatura do Responsável Técnico, agora é possível cadastrar o **certificado
  digital ICP-Brasil** (A1 .pfx/.p12 ou em nuvem — BirdID, VIDaaS, SafeID…), reusando o mesmo componente e o
  mesmo certificado `'rt'` do módulo Treinamentos (guardado criptografado no Supabase). Nenhuma mudança de banco.
- Ao **Compartilhar/Exportar PDF** de laudos/relatórios de **SPDA** e de laudos/certificados de **EPI**, o PDF é
  **assinado digitalmente (PAdES/ICP-Brasil)** com o certificado do RT, e ganha o selo visível "Assinado
  digitalmente · ICP-Brasil" no bloco do RT.
- Reaproveita o motor de assinatura do Treinamentos: `planRtSignature` + `signPdf` (novo `planOwnerSignatures`
  genérico; `planSignatures` do Treinamentos passou a usá-lo, sem mudar comportamento — 120 testes ok).
- **Limitações:** assinar exige **internet** (o certificado é buscado no servidor na hora de assinar); offline o
  PDF sai só com a assinatura em imagem + aviso. No **APK SPDA**, o "Compartilhar PDF" assinado usa o caminho
  baseado em imagem; o "Visualizar PDF" nativo (vetorial) é só pré-visualização, sem assinatura digital.
- Por ora só o **Responsável Técnico** (assinatura por usuário e o app nativo Kotlin de EPI ficam para depois).

## 10.0.77 (APK SPDA versionCode 62) — títulos dos documentos no menu Relatório
- Os campos **Título do laudo**, **Título do relatório técnico**, **Sigla do relatório** e **Termo do carimbo**
  saíram da aba **Dados do relatório** e foram para o menu **Relatório**, numa seção "Títulos dos documentos"
  logo **antes do item "1. Resumo executivo"**.
- Cada campo agora tem o botão **"Restaurar texto padrão"** (igual aos demais campos do relatório): em branco,
  mostra o texto padrão (que acompanha o modo SPDA/aterramento); editado, volta ao padrão com um clique.

## 10.0.76 (APK SPDA versionCode 61) — espaço para assinatura digital
- Em todos os relatórios (técnico, laudo, folhas de ensaio, fotográfico e verificação), o bloco de assinatura
  ganhou um espaço de ~22 mm acima da linha, para caber uma **assinatura digital/manual** sobre a linha. Quando
  há imagem de assinatura do RT cadastrada, ela aparece dentro desse espaço (altura máx. ~20 mm).

## 10.0.75 (APK SPDA versionCode 60) — modo "só aterramento" nos relatórios (Stage 2)
- Quando a OS é do tipo **"Só aterramento"**, o relatório técnico e o laudo passam a **focar só no sistema de
  aterramento**: ocultam os subsistemas de Captação, Descida e Equipotencialização/DPS (seções de descrição,
  folhas de ensaio e fotos) e mostram apenas o aterramento.
- **Textos e referências ajustados**: capa, cabeçalho, subtítulos, selo do parecer (padrão **ATERRAMENTO**),
  resumo, objetivo/escopo, metodologia, conclusão e parecer do laudo deixam de citar "SPDA"/NBR 5419:2026
  (partes) e passam a falar de "sistema de aterramento" (ABNT NBR 5419-3 e ABNT NBR 15749). A medição de
  resistência deixa de ser "informativa" e vira o ensaio principal da seção.
- O termo do selo (ex.: "ATERRAMENTO APROVADO") respeita o campo editável "Termo do carimbo" quando preenchido.
- No tipo SPDA completo, nada muda.

## 10.0.74 (APK SPDA versionCode 59) — instrumentos e tipo de inspeção na OS (Stage 1)
- Na tela de **Ordens de Serviço** (SPDA), a OS agora tem o seletor **"Tipo de inspeção"** (SPDA completo / Só
  aterramento) e o **editor de instrumentos** (continuidade e resistência de aterramento), com "usar instrumento
  cadastrado". Esses campos **saíram da aba Dados** da inspeção.
- A inspeção **herda** o tipo e os instrumentos da OS vinculada (os relatórios já leem a partir da OS).
- Sincroniza no `payload` da OS (sem alterar o Supabase).
- **Falta a Stage 2:** quando o tipo for "Só aterramento", os relatórios passam a focar só no aterramento
  (texto/títulos/referências e ocultar Captação/Descida/DPS) — próxima entrega.

## 10.0.73 (APK SPDA versionCode 58) — cada módulo com sua lista de clientes, OS e instrumentos
- **Clientes e instrumentos** agora pertencem ao módulo onde são cadastrados (campo `module`: ensaios / spda /
  treinamentos). Cada módulo mostra **só os seus** + os antigos (sem marca), que continuam visíveis em todos.
  - Um cliente/instrumento criado no SPDA **não aparece** no Ensaios de EPI nem no Treinamentos, e vice-versa.
- **Ordens de serviço** já eram separadas (OS do SPDA só no SPDA; OS de EPI só no EPI) — mantido.
- Telas ajustadas: cadastro de Clientes e de Instrumentos, telas de EPI (dashboard, ensaio, emissão, equipamentos,
  campo), SPDA e Treinamentos. Buscas por ID (resolver nome de um cliente já vinculado) continuam vendo todos.
- **Sincronização:** o campo `module` viaja no `payload` que já é sincronizado — **não precisa** alterar o Supabase.
- Vale para a plataforma web e os apps. (A web precisa de `publicar.bat`+Pull; o app de EPI, se usado, precisa ser
  recompilado à parte.)

## 10.0.72 (APK SPDA versionCode 57) — Compartilhar PDF mais leve (relatórios longos)
- Em relatórios longos (mais de 16 folhas), o **"Compartilhar PDF"** passou a usar resolução **2×** em vez de 3×,
  para o navegador **não ficar sem memória** (causa provável do erro ao compartilhar o relatório completo com muitas
  fotos). Continua nítido na impressão; relatórios curtos seguem em 3×.
- Verificado: o relatório técnico de 39 folhas gera o PDF completo sem erro.
- (As mensagens de "Google Fonts" no console durante a geração são inofensivas — não interrompem o PDF.)

## 10.0.71 (APK SPDA versionCode 56) — Compartilhar PDF não aborta mais em erro de folha
- O **"Compartilhar PDF"** não falha mais o arquivo inteiro quando uma folha dá erro ao ser gerada:
  - cada folha é **tentada até 3×** (falhas de carregamento/memória costumam ser transitórias);
  - uma **imagem que o navegador bloqueie** é trocada por um pixel transparente (não derruba a folha);
  - se ainda assim uma folha falhar, entra uma **folha de aviso** no lugar (com o nº da folha e o motivo) e o PDF
    **continua até o fim**.

## 10.0.70 (APK SPDA versionCode 55) — uma assinatura quando executor = responsável técnico
- Quando o **executor dos ensaios** e o **responsável técnico** são a **mesma pessoa** (mesmo nome), o relatório
  técnico e o laudo mostram **apenas uma assinatura** (a do RT), centralizada, com a função combinada
  ("Execução da inspeção e dos ensaios · Responsável técnico"). Com pessoas diferentes, continuam as duas assinaturas.

## 10.0.69 (APK SPDA versionCode 54) — rodapé mais baixo e carimbo final editável
- Os **dados da empresa no rodapé** ficaram um pouco **mais baixos** (mais próximos da margem inferior da folha).
- Novo campo na aba **Dados → "Título dos documentos": "Termo do carimbo final"** — permite trocar o **"SPDA"** do
  carimbo final (ex.: "ATERRAMENTO APROVADO"); em branco, usa "SPDA". É independente da sigla do número (RT/Inspeção).

## 10.0.68 (APK SPDA versionCode 53) — relatório fotográfico após cada ensaio + correções de paginação
- O **relatório fotográfico de cada ensaio sai logo após o respectivo ensaio**: ensaio de continuidade → fotos de
  continuidade; ensaio de resistência de aterramento → fotos de resistência.
- As fotos passaram a **páginas de 4 (2×2)**, cada folha com **cabeçalho próprio** e o **título do grupo junto das
  fotos** (o título "Resistência de aterramento" não fica mais separado das fotos).
- A folha do **ensaio de resistência de aterramento** ficou mais compacta (croqui e curvas menores) para o **rodapé
  não cair na página seguinte**.

## 10.0.67 (APK SPDA versionCode 52) — cabeçalho em todas as páginas da descrição dos subsistemas
- A descrição dos subsistemas (seção 5) era **uma folha única e longa**; ao gerar o PDF por "Compartilhar PDF" ela
  era fatiada em várias páginas e o **cabeçalho só aparecia na primeira**.
- Agora **cada edificação/container é uma folha própria** (com seu cabeçalho Documento/Rev./Folha), então o
  cabeçalho sai em **todas as páginas** e o bloco do container nunca é cortado. A numeração "Foto 5.x" continua
  contínua entre as folhas.
- Vale para o "Compartilhar PDF", o "Visualizar PDF/Imprimir" e o PDF nativo do app.

## 10.0.66 (APK SPDA versionCode 51) — título do container junto do seu conteúdo
- Na descrição dos subsistemas (seção 5), **o bloco inteiro de cada container (título + texto + figuras + fotos)
  não quebra mais entre páginas**: antes o título (ex.: "5.2 Container N°2", "5.4 Container N° 4, 5 e 6") ficava
  sozinho no fim de uma página e o conteúdo caía na página seguinte.
- Verificado no relatório real: cada container ocupa ~120 mm (cabe folgado em uma página), então passa a ir
  sempre junto.

## 10.0.65 (APK SPDA versionCode 50) — remover cabeçalho/rodapé do navegador mantendo as margens
- A linha de **data/título** no topo e a **URL (jvmlab.com.br)** no pé eram o cabeçalho/rodapé automático do
  navegador, que reaparecem quando a página tem margem no topo/base.
- Solução: a margem do topo/base da página virou **0** (tira o cabeçalho/rodapé do navegador) e as margens do
  conteúdo passaram a vir de um **thead/tfoot** que o navegador **repete em todas as folhas** — inclusive nas
  páginas de continuação de uma seção longa. Assim o texto **não cola mais no topo** e a data/URL **não aparecem**.
- Vale para o PDF nativo do app e para o "Visualizar PDF" da web.

## 10.0.64 (APK SPDA versionCode 49) — correções de paginação do relatório técnico e fotográfico
- **Margem superior:** restaurada a margem da página (margem 0 estava deixando o texto colado no topo nas páginas
  de continuação de seções longas, como a descrição dos subsistemas). Como efeito, no **navegador (Visualizar PDF
  na web)** a linha de data/título volta a aparecer dependendo da opção "Cabeçalhos e rodapés" da impressão; no
  **app** (PDF nativo) não aparece.
- **Descrição dos subsistemas:** cada bloco de container (texto + figuras + fotos) não quebra mais entre páginas —
  o texto do container 7 vai junto com as fotos dele.
- **Folha de resistência de aterramento:** o rodapé não se separa mais do conteúdo (fica na mesma página).
- **Relatório fotográfico:** passou para **4 fotos por página** (2 × 2, fotos maiores) e o **título de cada grupo
  fica sempre na mesma página das fotos** (antes o título de "Resistência de aterramento" saía na página das fotos
  de continuidade).

## 10.0.63 (APK SPDA versionCode 48) — capa sem razão social e título centralizado no cabeçalho
- **Capa:** removida a linha da razão social ("JVM ENGENHARIA LTDA"); ficam logo, nome, CNPJ e endereço.
- **Cabeçalho das demais páginas:** o título do relatório fica **centralizado** no espaço entre a logo (à esquerda)
  e o quadro Documento/Rev./Folha (à direita).

## 10.0.62 (APK SPDA versionCode 47) — ícones no rodapé da empresa
- No rodapé do relatório técnico, cada dado da empresa agora tem seu **ícone**: 🌐 site · 📷 Instagram · ✉️ e-mail ·
  📱 telefone/WhatsApp.
- Aumentado o **espaçamento** entre uma informação e outra (os itens quebram para a linha de baixo quando não cabem).

## 10.0.61 (APK SPDA versionCode 46) — capa e cabeçalho do relatório técnico
- **Capa:** a logo passou a ficar **centralizada**, com os **dados da empresa centralizados logo abaixo** (nome,
  razão social, CNPJ e endereço cadastrados em Configurações).
- **Cabeçalho das demais páginas:** mantém a logo e, no lugar dos dados da empresa (nome/CNPJ), passa a mostrar o
  **título do relatório** (o "Título do relatório técnico" da aba Dados, ou "Relatório técnico de inspeção e ensaios
  do SPDA" quando em branco). O quadro Documento/Rev./Folha continua à direita.
- Vale para o app e para a web.

## 10.0.60 (APK SPDA versionCode 45) — rodapé do relatório com site e redes da empresa
- No **rodapé das páginas** do relatório técnico, no lugar do endereço de hospedagem (jvmlab.com.br, que o navegador
  imprimia automaticamente), agora aparecem os **dados cadastrados da empresa** (Configurações): **site, Instagram,
  telefone/WhatsApp e e-mail**, na ordem em que estiverem preenchidos (os vazios são omitidos).
- O endereço automático do navegador já tinha sido removido na 10.0.59 (margem de página 0); este rodapé próprio
  substitui aquela linha pelos dados da empresa.
- Vale para o app e para a web.

## 10.0.59 (APK SPDA versionCode 44) — relatório técnico: cabeçalho mais limpo e sigla editável
- **Capa e páginas seguintes:** removida a linha superior automática do navegador (data e título) ao imprimir/gerar
  PDF do relatório técnico — a margem da página passou a ser 0 e as margens do conteúdo ficam no recuo de cada folha
  (mesma área útil de antes). No app Android o PDF nativo já não trazia essa linha.
- **Capa:** removida a barra azul superior.
- **Cabeçalho das páginas seguintes:** removido o texto central ("Relatório técnico de inspeção e ensaios do SPDA"
  e a lista de edificações); ficam só o logo/empresa e o quadro Documento/Rev./Folha.
- **Sigla editável:** na aba Dados ("Título dos documentos"), novo campo **"Sigla do relatório"** — troca a sigla
  "SPDA" do número que aparece nos campos **RT** e **Inspeção** do relatório (ex.: ATM → ATM-2026-0001). Em branco,
  mantém "SPDA".
- Vale para o app e para a web.

## 10.0.58 (APK SPDA versionCode 43) — opção "circuito aberto" no ensaio de continuidade
- Em cada medição de **continuidade** (todos os subsistemas — captação, descida, aterramento, DPS/EQ), no app e na
  web, foi adicionada a caixa **"Circuito aberto (sem continuidade)"**.
- Ao marcar: o ensaio é **reprovado** automaticamente (vira não conformidade no laudo), independentemente do valor
  medido; o campo "Valor medido (mΩ)" fica desabilitado e limpo.
- Nos relatórios, laudo, folha de tabulação e legendas das fotos, o resultado aparece como **"circuito aberto"** no
  lugar do valor em mΩ.
- Campo opcional (`openCircuit`): sem marcar, tudo continua como antes.

## 10.0.57 (APK SPDA versionCode 42) — menu "Dados relatório" antes de "Relatório"
- A **tela de Dados** (a mesma que aparece fora do passo a passo: cliente, edificações, características do SPDA,
  instrumentos, responsável e documentação geral da OS) agora é um item de menu próprio, **"Dados relatório"**,
  posicionado **logo antes de "Relatório"**.
- Funciona como as telas de subsistema: escolhe-se a OS/inspeção no seletor e editam-se os dados que saem no
  laudo e no relatório técnico (gravação automática no aparelho). Reaproveita a aba Dados (GeneralTab) — nada muda
  dentro do passo a passo da inspeção.
- Vale para o app e para a plataforma web.

## 10.0.56 (APK SPDA versionCode 41) — nomenclatura das etapas da câmera em tempo real no SPDA
- Na **câmera em tempo real** dos ensaios de SPDA/aterramento, as etapas/categorias de registro agora têm
  nomenclatura própria do SPDA (antes mostravam as do ensaio dielétrico de EPI — "Cuba / Tensão", "Furo" etc.):
  - 📟 Leitura do instrumento (mΩ / Ω) · ⚡ Durante a medição (ponto de ensaio) · 🏷️ Identificação / localização do ponto ·
    🛡️ Inspeção visual (antes do ensaio) · ✅ Conclusão (após o ensaio) · 🧰 Instrumento / equipamento de ensaio ·
    ⚠️ Não conformidade / defeito.
  - Título do cabeçalho: "Câmera do ensaio de SPDA / aterramento"; alvo do visor: "Enquadre o ponto de medição / instrumento".
- As chaves internas das categorias foram mantidas (compatível com backup/exportação); só mudou o rótulo exibido.
- A câmera do ensaio de EPI continua com as etapas e o título originais (prop opcional; padrão = EPI).

## 10.0.55 (APK SPDA versionCode 40) — editar (girar/marcar/texto) todas as fotos da inspeção
- O editor de fotos (girar 90°, seta, círculo, retângulo, texto, desfazer/refazer), igual ao dos ensaios de EPI,
  agora também está nas fotos que ainda não tinham edição:
  - **Inspeção visual (checklist)**: cada foto de item ganhou o botão **girar/marcar** (lápis) ao lado do remover.
  - **Imagem aérea da edificação** (aba Dados): botão **"Girar / marcar"** sobre a imagem (em modo de edição).
- As fotos dos ensaios de continuidade/aterramento e dos registros de NC/melhoria já tinham o editor (sem mudança).
- Reutiliza o mesmo componente da plataforma (`PhotoEditorModal`); vale para o app e para a web.

## 10.0.54 (APK SPDA versionCode 39) — título editável e sem aviso de demonstração
- Na aba **Dados** da inspeção foi criada a seção **"Título dos documentos"**, com dois campos **opcionais**:
  **"Título do laudo"** (cabeçalho do laudo) e **"Título do relatório técnico"** (capa do relatório).
  Em branco, cada documento mantém o título padrão de antes.
- O aviso **"VERSÃO DE DEMONSTRAÇÃO"** foi **removido** do laudo, do relatório técnico e do relatório
  simplificado por subsistema.
- Vale para o app e para a plataforma web (código compartilhado).

## 10.0.53 (APK SPDA versionCode 38) — ação de correção e item da norma nas não conformidades/melhorias
- No registro de **não conformidades e melhorias** (telas dos subsistemas / registro fotográfico) foram
  acrescentados dois campos **opcionais**: **"Ação de correção"** (nas melhorias, "Ação recomendada") e
  **"Item da norma"** (ex.: NBR 5419-3:2026, 5.4.3).
- Esses campos **só aparecem no relatório técnico e no laudo quando preenchidos** (não ocupam espaço quando vazios):
  - Laudo (Não conformidades e Recomendações) e relatório técnico (por subsistema e nos quadros finais) mostram a
    ação de correção abaixo da descrição e o item da norma como referência.
  - No quadro "Não conformidades e recomendações" do relatório técnico, a ação de correção informada **substitui**
    o texto automático de ação recomendada daquela NC.
- Sem preencher, tudo continua como antes.

## 10.0.52 (APK SPDA versionCode 37) — repetir os instrumentos da última inspeção como padrão
- A inspeção nova já vem com os **mesmos instrumentos definidos na última inspeção** da empresa
  (continuidade e aterramento: descrição, modelo, nº de série, certificado e datas de calibração),
  para não precisar digitar de novo a cada ensaio. Dá para trocar normalmente na seção
  "Instrumentos de medição". Sem inspeção anterior preenchida, continua com os instrumentos genéricos.

## 10.0.51 (APK SPDA versionCode 36) — parear o Bluetooth durante o ensaio, sem voltar ao cadastro
- No botão "Medir pelo Bluetooth" (ao lado do valor medido da continuidade), agora dá para **buscar e escolher
  o aparelho ali mesmo**, durante o ensaio, sem precisar voltar ao cadastro de instrumentos para parear.
- O botão aparece sempre (no APP JVM SPDA), mesmo quando nenhum instrumento foi pareado no cadastro: ao abrir,
  ele já inicia a busca. O aparelho pareado na hora fica lembrado enquanto o app estiver aberto, e o seletor
  também lista os instrumentos já pareados no cadastro e a opção "Parear outro aparelho…".

## 10.0.50 (APK SPDA versionCode 35) — botão "Próxima etapa" cortado pelo menu inferior (tablet)
- No passo a passo, o botão de avançar ficava coberto pelo menu inferior em tablets (e aparelhos com faixa de gestos):
  o espaçamento inferior do conteúdo não considerava a faixa de gestos. Agora soma a safe-area, deixando o botão
  sempre acima do menu.
