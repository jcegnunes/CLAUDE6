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

**Implantação (uma vez)**
1. SQL Editor do Supabase: execute de novo `supabase/modules/gestao.sql` (cria
   `gestao_nfse_config` e as funções `jvm_gestao_nfse_*`).
2. Terminal, na pasta JVM 11: `npx supabase functions deploy nfse-nacional`
   (leva junto `supabase/functions/_shared/nfse`). Não precisa de segredos novos: usa os
   automáticos `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY`.
3. Parâmetros da Gestão: confira o CNPJ da empresa, preencha o bloco NFS-e e cadastre ao
   menos um serviço; envie o certificado A1 e clique em **Testar conexão**.
4. Emita uma nota de teste em homologação. Se a Sefin recusar a assinatura, troque
   "Assinatura" para RSA-SHA256 e teste de novo.
5. Para produção: Parâmetros → Ambiente "Produção", confira série e próximo número, salve.

**Pontos a confirmar no primeiro teste**
- Se o servidor de funções do Supabase permite a conexão com certificado (TLS mútuo,
  `Deno.createHttpClient`). Se não permitir, o "Testar conexão" avisa e será preciso um
  pequeno servidor intermediário.
- SHA-1 x SHA-256 na assinatura (as bibliotecas divergem).
- A produção restrita usa o leiaute novo (XSD 24/11/2026, com `finNFSe`/`indDest`); a
  produção usa o XSD v1.01 de 09/02/2026. Quando a produção mudar, defina o segredo
  `NFSE_LAYOUT_PROD=20261124` na função.
- O DANFSe é gerado no aparelho (a API oficial foi desativada); o documento fiscal é o XML.

## Ainda não sincroniza

- Os **anexos** (pedidos de compra) continuam só no navegador onde foram anexados. Para
  levá-los a outro computador, use o backup (.json), que leva os anexos.

## Rodar

- `npm run dev` ou `executar.bat` abrem a plataforma em http://localhost:3040. A porta é
  diferente da do SPDA 10 (3020), para as duas rodarem juntas.
- Testes: `npm test` (492 testes). Build: `npm run build`.
