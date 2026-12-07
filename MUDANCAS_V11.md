# JVM 11 — módulo Gestão dentro da plataforma

Cópia do SPDA 10 (a pasta SPDA 10 não foi alterada), com o módulo **Gestão** (antes no app
independente `gestao/`, porta 3030) integrado à plataforma.

## O que entrou

- `src/modules/gestao/`: o mesmo módulo da fase local. Inclui orçamentos (com pedido de compra
  e anexo), precificação (planilha e catálogo), contas a receber e a pagar, recorrentes,
  conciliação (NFS-e e extrato OFX/CSV), DRE e diárias com transporte e refeição.
- Menu: escolha do módulo **Gestão** depois do login, com **Painel** no topo e o bloco Gestão
  (Orçamentos, Precificação, Contas a receber, Contas a pagar, Conciliação, Resultado (DRE),
  Diárias de mão de obra e Cadastros). **Parâmetros da Gestão** (dados da empresa nos PDFs,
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

## Ainda não sincroniza

- Os **anexos** (pedidos de compra) continuam só no navegador onde foram anexados. Para
  levá-los a outro computador, use o backup (.json), que leva os anexos.

## Rodar

- `npm run dev` ou `executar.bat` abrem a plataforma em http://localhost:3040. A porta é
  diferente da do SPDA 10 (3020), para as duas rodarem juntas.
- Testes: `npm test` (470 testes). Build: `npm run build`.
