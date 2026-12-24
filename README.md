# VYRON · Personal OS

Organize. Evolua. Conquiste.

A primeira etapa reúne o dashboard, as tarefas e a agenda. A aplicação usa HTML, CSS e JavaScript nativo. Os dados pertencem ao navegador e ao endereço que você usa para abrir o VYRON.

## Rodar no computador

Abra um terminal na pasta do projeto. Com Python 3 instalado, execute:

```sh
python3 -m http.server 8000 --directory dist
```

Abra http://localhost:8000. A versão aberta nesse endereço tem seu próprio banco local.

## Ler o código

| Arquivo | Responsabilidade |
|---|---|
| `dist/index.html` | Estrutura da aplicação e formulários. |
| `dist/style.css` | Cores, tipografia, layout responsivo e estados de interação. |
| `dist/login.html` e `dist/auth.css` | Tela responsiva de acesso. |
| `dist/js/login.js` | Entrada, cadastro, recuperação de senha e retorno pelo link do e-mail. |
| `dist/js/auth-config.js` e `dist/js/auth-client.js` | Configuração pública e carregamento do cliente Supabase. |
| `dist/js/app-entry.js` | Verificação da sessão antes de abrir o Dashboard e tratamento da saída. |
| `dist/js/app.js` | Navegação e eventos, incluindo envio de formulários. |
| `dist/js/sync-data.js` e `dist/js/db.js` | Banco da conta e leitura de dados antigos do navegador. |
| `dist/js/views.js` | Telas, lista de tarefas, indicadores e calendário. |
| `dist/js/dates.js` | Datas locais e intervalos de dia, semana e mês. |
| `dist/js/icons.js` | Ícones da interface. |

Ao salvar uma tarefa, `app.js` lê o formulário e valida o título. Depois chama `saveTask` para gravar no banco da conta. Após confirmar a gravação, a aplicação consulta a lista novamente e atualiza a tela. Os indicadores vêm dessa mesma lista.

## Ativar o login por e-mail

1. Em um projeto Supabase, habilite o provedor de e-mail em **Authentication**. Preencha a URL do projeto e a chave pública `sb_publishable_` em `dist/js/auth-config.js`. Use somente a chave pública nesse arquivo.
2. Em **Authentication → URL Configuration**, configure **Site URL** com o endereço do VYRON. Adicione `https://vyron-personal-os.ark-group-9015.chatgpt.site/login.html` e `https://vyron-personal-os.ark-group-9015.chatgpt.site/login.html?modo=nova-senha` em **Redirect URLs**. Se testar localmente, adicione os dois caminhos correspondentes ao endereço local.
3. Para enviar confirmação e recuperação a endereços fora da equipe do Supabase, configure um remetente SMTP no projeto. Abra o link de confirmação ou recuperação no mesmo navegador em que fez o pedido. A confirmação usa o fluxo PKCE do Supabase.
4. Para validar, abra o Dashboard sem sessão, entre, recarregue a página e clique em **Sair**. Confirme que o acesso direto ao Dashboard leva de volta à tela de entrada. Repita com uma segunda conta no mesmo navegador.

Com a configuração vazia, o painel informa que o login aguarda ativação, e o Dashboard continua em modo local. A permissão de acesso à hospedagem do ChatGPT Sites continua sendo aplicada antes do acesso ao VYRON.

## Dados da primeira etapa

Com o login ativo, Dashboard, Tarefas e Agenda leem a mesma lista de tarefas no Supabase. Nome de perfil e tema também acompanham a conta. As preferências de avisos são próprias de cada dispositivo.

Abra o VYRON atualizado com a mesma conta em cada navegador ou aplicativo onde já existam tarefas. A primeira sincronização importa os registros locais daquela conta, com prazo, conclusão e anexos existentes. Registros com o mesmo identificador preservam a versão da nuvem. Antes de abrir a versão atualizada em todos os aparelhos, mantenha instalados os aplicativos e os dados dos navegadores onde estão as tarefas antigas.

Aplique a migração `20261203000100_sync_tasks_and_preferences.sql` antes de publicar o aplicativo. Sem login configurado, tarefas e perfil continuam no IndexedDB e o tema é local.

## Financeiro

A aba **Financeiro** tem três telas. **Visão geral** consolida o dinheiro disponível e o saldo da carteira. **Financeiro pessoal** reúne contas, entradas, saídas e transferências. **Investimentos** reúne aplicações, aportes, retiradas, avaliações informadas e simulações prefixadas.

### Ativação e desenvolvimento

1. Use o mesmo projeto Supabase configurado em `dist/js/auth-config.js`.
2. Em uma instalação nova, aplique em ordem os dois arquivos de `supabase/migrations/`. No painel do projeto atual, a aplicação foi feita pelo **SQL Editor**. Se usar o CLI em um banco já atualizado manualmente, concilie o histórico antes de fazer `db push`.
3. Abra o VYRON e entre com a sua conta. Em **Financeiro pessoal**, crie uma conta antes de cadastrar lançamentos. Selecionar uma conta de origem no primeiro aporte desconta o valor de seu saldo.
4. Para verificar o módulo, execute `node --test tests/finance.test.mjs`. Em uma base com as migrações aplicadas, `tests/finance-rls.sql` testa gravação, leitura e isolamento com duas identidades de teste, em uma transação revertida ao final.

O código de apresentação fica em `dist/js/finance-view.js`, `dist/js/finance-forms.js` e `dist/finance.css`. `dist/js/finance.js` coordena os formulários, a navegação e o carregamento da área. `dist/js/finance-data.js` usa a sessão Supabase já aberta pelo login. `dist/js/finance-model.js` calcula os indicadores em centavos.

### Como os indicadores são calculados

- O saldo disponível soma saldos iniciais e movimentações concluídas. Lançamentos pendentes aparecem em indicadores próprios. Transferências debitam uma conta e creditam outra. Aportes e retiradas movem valores entre as contas e a carteira.
- O saldo de um investimento usa a última avaliação manual de fim de dia e os movimentos posteriores. Antes da primeira avaliação, o sistema usa o valor inicial e os movimentos registrados. No dia da avaliação, o saldo informado precisa incluir todos os movimentos daquele dia.
- O rendimento acumulado é o saldo mais as retiradas menos os aportes. O rendimento mensal compara esse resultado ao do fim do mês anterior. A rentabilidade simples divide o ganho acumulado pelos aportes brutos. O resultado realizado é o valor que você informa ao registrar uma retirada.
- A simulação converte a taxa anual efetiva para o intervalo de capitalização e usa uma base de 365 dias. O resultado líquido aparece quando você informa a alíquota total sobre o ganho. Avaliações da carteira são manuais.

## Arquivos e instalação

Em **Arquivos**, escolha a categoria e envie um ou vários arquivos pelo botão ou arrastando-os para a área de envio. O Supabase aceita PDF, DOCX, XLSX, PPTX, TXT, PNG, JPEG e WEBP. O limite inicial é de 6 MiB por arquivo e a tela consulta o limite real do bucket. Para um envio interrompido, selecione o mesmo arquivo novamente. A assinatura SHA-256 evita criar duas cópias do mesmo conteúdo na mesma conta.

Use **Anexos** em uma tarefa salva, nota, registro de estudo, diário ou item financeiro. O vínculo aponta para o arquivo na biblioteca. Excluir o arquivo remove seus vínculos. As tarefas, os arquivos e seus vínculos são privados na conta do Supabase.

Aplique `20261202000300_file_library.sql` depois das migrações do Financeiro. Ela cria o bucket privado `vyron-files`, as tabelas de arquivos, categorias, registros pessoais e anexos e as políticas por usuário. O conteúdo fica no Storage. O banco guarda os metadados. Execute `node --test tests/*.test.mjs` para conferir formatos, assinaturas, ícones e regressões conhecidas.

- **Android:** abra o VYRON no Chrome, toque em **Instalar VYRON** ou use a opção de instalação no menu do navegador.
- **iPhone/iPad:** no Safari, toque em **Compartilhar → Adicionar à Tela de Início → Adicionar**.
- **Windows e Linux:** no Chrome ou Edge, use **Instalar VYRON** na barra de endereço ou no menu.
- **macOS:** no Chrome ou Edge, use a instalação do navegador. No Safari compatível, use **Arquivo → Adicionar ao Dock**.

O service worker oferece uma tela offline e recursos estáticos. Dados financeiros, arquivos e resultados autenticados são buscados pela sessão do VYRON e ficam fora do cache offline. Por isso, a abertura a frio sem internet mostra uma tela de reconexão.

## Evolution Update

O VYRON continua sendo um aplicativo estático em HTML, CSS e JavaScript, com o Supabase para login, banco e arquivos privados.

- **Tarefas, Agenda e Planejamento.** O Kanban usa a tabela de tarefas existente. Mover um cartão para Concluídas registra a conclusão para o Dashboard, a Agenda e os relatórios. Em telas de toque, use o seletor Mover. Planejamento reúne a semana, compromissos, metas com etapas, rotinas e histórico de sessões de foco.
- **Evolução e conhecimento.** Abra Evolução para relatórios mensais, XP, conquistas e Vision Board. As imagens vêm da Biblioteca e usam links temporários. Conhecimento reúne cursos, livros, flashcards, trilhas e páginas relacionadas. O Diário mantém os registros anteriores e ganha busca e campo de reflexão.
- **Central.** Mostra prazos dos próximos sete dias, atividade e lixeira. A lixeira permite recuperar novos itens, tarefas e registros pessoais excluídos após a atualização. Arquivos têm lixeira própria. O backup automático diário roda na primeira abertura online e guarda tarefas, notas, diário e planejamento. A restauração inclui dados faltantes, mantém os atuais e preserva exclusões já registradas. O backup diário não inclui finanças nem arquivos binários. A exportação de planejamento oferece JSON, CSV e PDF pelo menu de impressão.
- **Financeiro.** O PIN é verificado pelo banco. O Supabase guarda o hash bcrypt com salt em um esquema privado e aplica o limite de tentativas e a validade por sessão. A interface anterior incluía um PIN financeiro. Após o cadastro, as políticas do banco também bloqueiam acesso direto às tabelas financeiras sem desbloqueio. O planejamento inclui cartões sem dados de pagamento, assinaturas, compras, contas recorrentes, bens, dívidas, metas e cenários de juros compostos. A simulação é uma estimativa.
- **Atalhos.** Ctrl/Cmd + K abre busca. Ctrl/Cmd + Shift + T cria tarefa, + N cria nota rápida, + A abre a Agenda, + D abre o Dashboard e + S abre Configurações. Abra Personalizar widgets no Dashboard para escolher os cartões que aparecem.
- **VYRON AI.** A interface informa que a integração está indisponível. Para conectar um provedor, a próxima implementação deve usar uma Edge Function autenticada, verificar acesso aos registros pelo usuário, solicitar autorização específica para os dados enviados e armazenar a chave apenas nas variáveis privadas do servidor.

### Implantação

Aplique no Supabase as migrações `20261207000100_evolution_workspace.sql` e `20261207000200_evolution_finance.sql`, nessa ordem, antes da publicação do site. A primeira cria uma cópia privada dos registros das tabelas alteradas antes da mudança. As migrações acrescentam colunas, funções e políticas e mantêm os identificadores existentes. A primeira salva os itens pessoais, a lixeira e os backups. A segunda protege as tabelas do Financeiro quando o usuário cadastra o PIN.

O arquivo `dist/js/app.js` liga os módulos à navegação e à sincronização. `evolution-data.js` centraliza as operações com registros pessoais e `evolution-model.js` calcula os resumos. `finance.js` exibe Finanças usando a sessão da conta.


## Caderno e navegação unificada

Caderno reúne Notas, Estudos e Diário. Os antigos endereços levam à aba correspondente. A busca, os favoritos, as etiquetas e o intervalo de datas operam dentro da aba. Em Tarefas, o Kanban e a lista usam os mesmos filtros de prioridade e prazo. Planejamento semanal inclui compromissos, metas e hábitos. Evolução e Central ficam no Dashboard.

A migração `20261228000100_notebook_preferences.sql` faz uma cópia privada dos registros pessoais antes de adicionar favoritos e etiquetas. A migração `20261228000200_remove_finance_pin.sql` guarda uma cópia privada dos registros financeiros antes de remover as políticas, funções e tabelas exclusivas do PIN. O login do VYRON e as políticas de acesso por conta continuam ativos.
