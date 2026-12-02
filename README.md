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
| `dist/js/db.js` | Leitura e gravação no IndexedDB. |
| `dist/js/views.js` | Telas, lista de tarefas, indicadores e calendário. |
| `dist/js/dates.js` | Datas locais e intervalos de dia, semana e mês. |
| `dist/js/icons.js` | Ícones da interface. |

Ao salvar uma tarefa, `app.js` lê o formulário e valida o título. Depois chama `saveTask` para gravar no IndexedDB. Após a confirmação da transação, a aplicação consulta a lista novamente e atualiza a tela. Os indicadores vêm dessa mesma lista.

## Ativar o login por e-mail

1. Em um projeto Supabase, habilite o provedor de e-mail em **Authentication**. Preencha a URL do projeto e a chave pública `sb_publishable_` em `dist/js/auth-config.js`. Use somente a chave pública nesse arquivo.
2. Em **Authentication → URL Configuration**, configure **Site URL** com o endereço do VYRON. Adicione `https://vyron-personal-os.ark-group-9015.chatgpt.site/login.html` e `https://vyron-personal-os.ark-group-9015.chatgpt.site/login.html?modo=nova-senha` em **Redirect URLs**. Se testar localmente, adicione os dois caminhos correspondentes ao endereço local.
3. Para enviar confirmação e recuperação a endereços fora da equipe do Supabase, configure um remetente SMTP no projeto. Abra o link de confirmação ou recuperação no mesmo navegador em que fez o pedido. A confirmação usa o fluxo PKCE do Supabase.
4. Para validar, abra o Dashboard sem sessão, entre, recarregue a página e clique em **Sair**. Confirme que o acesso direto ao Dashboard leva de volta à tela de entrada. Repita com uma segunda conta no mesmo navegador.

Com a configuração vazia, o painel informa que o login aguarda ativação, e o Dashboard continua em modo local. A permissão de acesso à hospedagem do ChatGPT Sites continua sendo aplicada antes do acesso ao VYRON.

## Dados da primeira etapa

O perfil, as tarefas e suas datas de conclusão ficam no IndexedDB. Os dados persistem ao recarregar a página no mesmo perfil do navegador. O VYRON começa com uma base vazia. Sincronização entre aparelhos e os demais módulos pertencem às próximas etapas.

Após ativar o login, cada conta usa seu próprio banco local no navegador. Os registros do modo anterior ficam no banco local original e serão acessíveis pelo modo anterior até uma etapa de importação. O login autentica a conta no Supabase, enquanto as tarefas continuam no navegador.
