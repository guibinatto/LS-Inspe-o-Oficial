# Servidor LS Fire — segurança

Este documento diz o que o servidor garante e o que ainda é limite. Leia antes de colocar dados reais de clientes.

## Princípio

Esconder botão na tela não é segurança. **Toda regra de acesso abaixo é conferida no servidor**, em cada requisição. A tela só esconde o que a pessoa já não pode fazer.

## Login e sessão

- **Senha:** `scrypt` (Node `crypto`), com salt aleatório por usuário. A comparação é em tempo constante. Nenhuma senha fica em texto, nem no disco nem nos logs.
- **Senha provisória:** a primeira senha, ou uma redefinida pelo administrador, precisa ser trocada antes de qualquer outra coisa. Até lá, a API responde 403.
- **Regras de senha:** mínimo de 8 caracteres, com letras e números. Também precisa ser diferente da atual.
- **Bloqueio:**
  - 5 senhas erradas seguidas, vindas do mesmo endereço, travam aquele login por 15 minutos **só para aquele endereço**. Assim, quem erra de propósito a senha de outra pessoa não a tranca para fora;
  - 25 erros somando todos os endereços travam o login para todos por 15 minutos (ataque espalhado);
  - o login também tem limite de 20 tentativas por minuto por IP.
- **Endereço de quem chama (`TRUST_PROXY`):** o limite por IP só funciona se o endereço for o verdadeiro. Por padrão, o servidor só aceita o cabeçalho `X-Forwarded-For` quando quem repassa é o proxy da mesma máquina (o Caddy do `INSTALACAO-TI.md`). Exposto direto, o cabeçalho é ignorado e não serve para burlar o limite. Proxy em outra máquina: `TRUST_PROXY=<ip do proxy>`.
- **Sessão:** um token aleatório de 32 bytes num cookie `HttpOnly` e `SameSite=Lax`, com `Secure` em HTTPS. No disco fica só o SHA-256 do token. O padrão é 30 dias sem uso (`SESSAO_DIAS`) e no máximo 90 dias no total (`SESSAO_MAX_DIAS`). Sessões vencidas são limpas a cada 6 horas.
- **Desativar o usuário ou redefinir a senha** (administrador) encerra todas as sessões dele na hora. **Trocar a própria senha** encerra as outras sessões e mantém só a atual. Senha atual errada 5 vezes seguidas na troca trava a troca por 15 minutos.
- **Senha inicial:** o arquivo `data/SENHA-INICIAL.txt` é apagado sozinho quando o administrador troca a senha.
- **CSRF:** toda gravação na API exige o cabeçalho `X-LSF: 1`, que outro site não consegue mandar.
- **Cabeçalhos:**
  - `X-Frame-Options: SAMEORIGIN`: só o próprio Pricer põe o serviço numa moldura;
  - `X-Content-Type-Options: nosniff`;
  - `Referrer-Policy: same-origin`;
  - `Permissions-Policy` (sem microfone nem pagamento) e `Strict-Transport-Security` em HTTPS.
- **Anexos (`/_blob`):** imagens comuns e PDF abrem no navegador. Todo o resto (SVG, XML, texto, planilhas) vai como download e, se aberto, numa caixa isolada sem script (`Content-Security-Policy: sandbox`). Assim um anexo nunca roda código no endereço do servidor.
- **Erros:** a resposta é curta (`{"error": …}`), sem pilha de chamadas nem caminhos do servidor. O detalhe fica só no log.
- **Rede:** por padrão o servidor só atende `127.0.0.1` (o Caddy repassa). Para aceitar conexões de outras máquinas (proxy em outro servidor) é preciso `HOST=0.0.0.0` explícito.
- **Token de exportação:** só no cabeçalho `X-Admin-Token` (não na URL, que fica em logs), comparado em tempo constante. O valor de exemplo e tokens com menos de 32 caracteres ficam desligados.

## Verificação em duas etapas

Depois da senha certa, o login pede um código de 6 dígitos de um aplicativo autenticador no celular (Microsoft Authenticator, Google Authenticator ou outro). O código muda a cada 30 segundos (padrão TOTP, RFC 6238).

- **Quem usa:**
  - **administrador: obrigatória.** Na primeira entrada (ou se ainda não tiver), o sistema só deixa ativar antes de usar qualquer outra coisa;
  - demais usuários: opcional, em **Sua conta → Verificação em duas etapas** no Pricer.
- **Ativação:** QR code ou chave para o aplicativo, confirmada com um código. São entregues 10 **códigos de recuperação** de uso único. No disco fica só o SHA-256 deles.
- **Proteções:**
  - senha certa não abre sessão: o servidor entrega um desafio que vale 5 minutos, só no mesmo endereço, e aceita 5 tentativas de código;
  - código errado conta no mesmo bloqueio da senha errada (5 por endereço, 25 no total, 15 minutos);
  - um código já usado não vale de novo;
  - o segredo do aplicativo nunca sai do servidor: não vai na lista de usuários, na exportação nem no registro.
- **Perdeu o celular:**
  - entre com um código de recuperação;
  - ou peça a outro administrador (Usuários → Editar → "Desligar a verificação em duas etapas"); as sessões da pessoa caem e ela configura de novo;
  - se o único administrador perdeu o celular e os códigos, o TI roda `node tools/redefinir-2fa.mjs <login>` na máquina do servidor, com o serviço parado.
- O administrador não desliga as próprias duas etapas. `EXIGIR_2FA_ADMIN=0` tira a obrigação, mas só serve para teste ou emergência.
- **Onde ainda não vale:** quem usa só o Serviço de campo (técnico, cliente) ativa pela mesma tela de entrada (`/login?ativar2fa=1`), mas o app de campo ainda não tem a tela "Sua conta" para gerar novos códigos ou desativar.

## Registro de acessos

Cada evento vira uma linha em `data/acessos.jsonl` (permissão 600). Passando de 5 MB, o arquivo é guardado com a data e um novo começa; ficam os 24 mais recentes. O registro entra no backup.

- **O que entra:**
  - entradas, senhas erradas (com o login digitado), usuário desativado tentando entrar, bloqueios e saídas;
  - troca de senha (e senha atual errada na troca);
  - duas etapas: código pedido, certo ou errado, código de recuperação usado, ativar, desativar, novos códigos, desligada pelo administrador, redefinida pelo TI;
  - ações de administrador: usuário criado ou alterado (o que mudou, nunca a senha), backup manual, exportação, importação, link de chamado trocado;
  - quem não é administrador tentando uma rota de administrador.
- **O que cada linha tem:** data e hora, endereço IP, navegador e, nas ações de administrador, quem fez.
- **O que nunca entra:** senha, código, segredo ou token.
- **Onde ver:** Pricer → Configurações → Usuários e permissões → **Registro de acessos**, só para administrador. Tem filtros (tipo, login, data) e botão **Baixar CSV**. Pela API: `GET /api/admin/acessos`.

## Política de conteúdo (CSP)

Todas as páginas saem com o cabeçalho `Content-Security-Policy`. É a segunda trava contra script malicioso (XSS): mesmo que algum dado com `<script>` passasse pelo tratamento da tela, o navegador não o rodaria.

- **Scripts:**
  - só os do próprio endereço e os que ficam dentro da página, identificados pela impressão digital (SHA-256) que o servidor calcula de cada um;
  - nada de `unsafe-inline` ou `unsafe-eval` para script, nem de `onclick` escrito no HTML;
  - no Pricer, também os dois CDNs das bibliotecas carregadas sob demanda: `cdnjs.cloudflare.com` (PDF, Excel, leitura de PDF) e `cdn.jsdelivr.net` (leitura de imagem);
  - WebAssembly do leitor de imagem (`wasm-unsafe-eval`).
- **Conexões:** só o próprio servidor e, no Pricer, a consulta de CNPJ (`brasilapi.com.br`, `publica.cnpj.ws`) e os dois CDNs.
- **Outras regras:**
  - estilos podem ficar na página (`style-src 'unsafe-inline'`): é o que o app usa, e estilo não roda código;
  - `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` e `frame-ancestors 'self'` (nenhum outro site põe o sistema numa moldura);
  - as respostas da API saem com `default-src 'none'`.
- **Avisos:** o navegador avisa cada bloqueio em `/api/csp` e o servidor grava em `data/csp.jsonl` (até 500 por dia). Arquivo vazio = nada bloqueado. Se aparecer algo depois de uma atualização, é sinal de que uma função nova precisa entrar na política.
- **Proxy:** não acrescente outra CSP no Caddy ou no nginx; o navegador aplicaria as duas e bloquearia o que só uma delas permite.

## Quem pode o quê

### LS Pricer

| Nível | Lê | Grava |
|---|---|---|
| Sem acesso | **nada**: o servidor não entrega o Pricer (vai para `/servico/`) e a API do banco responde 403 | nada |
| Consulta | tudo do Pricer | nada |
| Comercial | tudo | propostas, documentos, baixas, pedidos, histórico, aprovações, revisões, pendências, modelos de item, a própria assinatura e anexos |
| Editor | tudo | também o cadastro (insumos, kits, tabelas) e as configurações |
| Administrador | tudo | tudo, mais os responsáveis por área, os usuários, o backup e a importação |

As áreas responsáveis (Custos, Engenharia, Fiscal…) e os aprovadores de desconto continuam conferidos pelo app, como no claude.ai.

### Serviço de campo

| Perfil | Valores de contrato | Contratos | Técnicos | Agenda e visitas | Relatórios | Aprovar relatório | Excluir |
|---|---|---|---|---|---|---|---|
| Administrador (o do Pricer) | vê | cria e altera | cria e altera | sim | sim | sim | sim |
| Gestor | vê | cria e altera | cria e altera | sim | sim | sim | não |
| Coordenador | vê | não | cria e altera | sim | sim | sim | não |
| Supervisor | vê | não | não | sim | sim | sim | não |
| Técnico | **não recebe** | não | não | sim | cria e corrige os pendentes ou devolvidos | **não** | não |
| Cliente | **não recebe** | só o dele, leitura | não | só leitura | só os do contrato dele | não | não |

**Valores** (o que o Técnico e o Cliente não recebem):
- **Contratos:** vale uma lista do que eles **podem** ver (cliente, endereço, contato, técnico, datas, duração, visitas, equipamentos, proposta de origem). Qualquer outro campo, inclusive um que alguém acrescente no futuro, fica escondido. Dentro dos equipamentos sai também tudo o que tiver nome de dinheiro (total, taxa, mão de obra, parcela…).
- **Outros registros** (visitas, relatórios): sai qualquer campo cujo nome contenha *valor*, *preço*, *custo*, *margem*, *desconto*, *mensalidade*, *honorário* ou *imposto*, ou comece por *BDI*, *faturamento* ou *reajuste*, em qualquer nível. "Total" e "taxa" ficam de fora aqui de propósito: o relatório do técnico grava contagens como `stats.total`.
- Quando o técnico grava um registro, o servidor devolve esses campos do jeito que estavam guardados.

**Aprovação** (para quem não aprova: Técnico):
- relatório criado entra sempre **pendente**, sem nenhum dado de aprovação vindo do aparelho;
- ao alterar, a aprovação fica como o servidor tem, qualquer que seja o texto enviado ("Aprovado", "aprovado ", etc.). A única mudança aceita é o **reenvio de um relatório devolvido**: o servidor o volta a pendente e guarda a devolução no histórico;
- a cópia do relatório dentro da visita segue a mesma regra, e a visita não vira "concluída" (isso só acontece na aprovação);
- depois de aprovado, o relatório não muda mais.

**Avisos e auditoria:**
- quem não pode excluir registros só marca um aviso como lido; não apaga nem altera avisos dos outros;
- no registro de auditoria, o autor é sempre quem está logado: o servidor grava o nome e o login da sessão, não o que o aparelho manda.

**Sincronização:** o servidor junta registro a registro, pelo `id`, sem sobrescrever a lista inteira:
- o que o perfil não pode criar, alterar ou excluir é ignorado;
- o que o perfil não enxerga fica como está;
- um registro só é excluído se o aparelho já o conhecia (existia antes da última sincronização dele) e se o perfil pode excluir. Assim, um celular que ficou dias offline não apaga o que outros criaram.

**Ligações com o Pricer:**
- Criar contrato a partir da proposta exige nível Comercial no Pricer **e** perfil Gestor (ou Administrador).
- Ler o relatório para orçamento exige nível Comercial no Pricer e perfil de serviço.
- O Técnico, sem Pricer, não usa nenhum dos dois.

## Arquivos

- `data/usuarios.json` e `data/sessoes.json` são gravados com permissão `600`. O serviço do systemd usa `UMask=0077`.
- **Anexos do Pricer:** só tipos permitidos (imagem, PDF, Excel, CSV, texto, XML), até 20 MB. Ficam em `data/assets/` e só quem tem nível no Pricer baixa (`/_blob/<id>`). SVG é servido sem permissão de script.
- **O arquivo do Pricer** (`app/pricer.html`) fica fora da pasta pública e só sai para quem tem nível no Pricer. Ele contém a base de custos da planilha.

## Limites conhecidos

- **Celular offline:** o Serviço de campo guarda os dados no aparelho para funcionar sem internet. Quem tem o celular desbloqueado e o app aberto vê o que aquele perfil vê. A proteção do aparelho é a tela de bloqueio do próprio celular. O bloqueio por inatividade com senha local do app antigo foi retirado, porque sem internet não há como conferir a senha no servidor.
- **Conflito entre aparelhos:** se dois aparelhos alteram o **mesmo** registro offline, vale o que sincronizar por último. Registros diferentes não se atrapalham.
- **Banco em arquivo:** é adequado para a equipe atual (dezenas de usuários). Para centenas de usuários simultâneos, vale migrar para um banco de dados.
- **Backup:** fica na mesma máquina até o TI copiar para fora (ver `INSTALACAO-TI.md`).
- **Sem criptografia no disco:** `usuarios.json` guarda o segredo das duas etapas (precisa dele para conferir o código) e os dados ficam em JSON. A proteção é a permissão 600, o usuário próprio do serviço e, recomendado, o disco criptografado do servidor.
- **Revisão de segurança:** em novembro de 2026 foram feitas duas revisões do código do servidor com testes de ataque. A primeira (valores com outros nomes, aprovação forjada, burla do limite por IP, avisos e auditoria, poluição de protótipo) virou testes em `npm test`. A segunda corrigiu, entre outros: anexo XML que rodava script e permitia criar administrador, token de exemplo aceito, arquivo corrompido substituído por um vazio, gravação perdida ao reiniciar, decisões de aprovação em nome de outra pessoa ou com data antiga, histórico apagável, relatório aprovado alterável pela cópia da visita, auditoria empurrada para fora, numeração envenenada e dependências vulneráveis (Express 4.22.3, 0 alertas no `npm audit`). Cada ataque virou um teste em `test/seguranca_test.mjs` (50 verificações, com as regras por área). Isso não substitui uma auditoria externa. Antes de abrir o acesso a clientes externos (perfil Cliente), vale uma revisão de segurança feita por especialista.

## Regras do banco do Pricer conferidas no servidor

- **Histórico:** só recebe registros novos, em nome de quem está gravando. O que já foi gravado não muda nem é apagado (só o administrador).
- **Aprovações de desconto:** cada decisão (Diretoria, Financeiro) só pode ser escrita pela própria pessoa que decide, com a hora atual (tolerância de 12 horas para relógio errado). O pedido de aprovação não pode ser apagado. O app continua conferindo a assinatura e a lista de aprovadores.
- **Responsáveis por área:** com alguém definido em qualquer área do cadastro (Configurações → Usuários e permissões → Responsáveis por área), o servidor só deixa gravar cada parte do cadastro (insumos, kits, tabelas de custos, engenharia, fiscal, precificação, serviços e cadastro geral) quem é daquela área. Tabela sem área conhecida fica para a área Sistema. O custo real da obra (baixa) só Custos ou Engenharia lançam. O administrador grava tudo. Sem ninguém definido, vale só o nível (Editor grava o cadastro).
- **Atenção:** com a lista de aprovadores vazia, qualquer pessoa com nível Comercial consegue aprovar em nome próprio. Defina os aprovadores em Configurações → Usuários e permissões logo depois da instalação.

## Serviço de campo

- **Relatório aprovado:** nem o relatório avulso nem a cópia dentro da visita mudam mais pelo técnico.
- **Cliente:** só vê relatórios aprovados (pendente e devolvido ainda podem mudar).
- **Auditoria e avisos:** cada sincronização de quem não é administrador cria no máximo 300 registros de auditoria e 100 avisos. Os registros de auditoria mais antigos saem da lista ativa (3.000) e vão para `data/auditoria-arquivo.jsonl`, sem se perder.
- **Numeração:** o maior número já usado só conta se for um inteiro dentro da faixa daquela numeração.

## Chamados (link público, sem login)

Esta é a única parte do sistema que aceita gravação sem login. O que está protegido e como:

- **O que o link público faz:** abre um chamado, mostra o andamento e recebe mensagens, e só isso. Não lê nem grava mais nada.
- **Abuso:**
  - no máximo 5 chamados abertos a cada 15 minutos por IP e 120 no total (30 tentativas por IP);
  - mensagens limitadas por IP e por chamado;
  - campo escondido contra robôs;
  - o cabeçalho do app é exigido, então outro site não consegue enviar pelo navegador de quem visita.
- **Fotos:** só JPG, PNG ou WEBP, conferidos pelo conteúdo e não pelo nome. Até 5 MB cada, no máximo 4. Ficam em `data/chamados-fotos/` e só a equipe (com login) as vê; o cliente logado vê só as do contrato dele.
- **Acompanhamento:** só abre com o número do chamado mais um código aleatório de 32 caracteres, que vai no e-mail e aparece na tela de quem abriu. Ele não mostra telefone, e-mail nem anotações internas. A página não manda o endereço com o código para outros sites (`Referrer-Policy: no-referrer`).
- **Link do contrato:** é um código aleatório guardado só no servidor; o aparelho nunca o recebe. Mostra só o nome do cliente e o endereço (sem valores). Só quem gerencia contratos cria o link, e **Gerar link novo** invalida o anterior.
- **O que vem do aparelho da equipe e o servidor não aceita mudar:** número, origem, texto e fotos da abertura, hora de abertura, prazo, hora da primeira resposta e aviso de prazo. O histórico só recebe registros novos, assinados por quem está logado e com a hora do servidor; o aparelho não escreve em nome do cliente nem apaga registros. O cliente logado não grava chamados e não recebe as anotações internas.
- **E-mail:** a senha do SMTP fica só no `.env`. O envio não lê arquivos nem endereços da internet (`disableFileAccess`, `disableUrlAccess`). Cada tentativa fica em `data/emails.jsonl`. O `nodemailer` está na versão 10.2.1 (0 alertas no `npm audit` em 28/11/2026).

Os chamados são conferidos em `test/chamados_test.mjs` (67 verificações) e no navegador em `test/chamados_e2e_test.mjs`. Isso não substitui uma revisão externa de segurança, recomendada antes de divulgar o link amplamente.

## Testes de duas etapas, registro e CSP

- **`test/acesso_test.mjs` (73 verificações):**
  - administrador obrigado a ativar;
  - QR code e chave;
  - código reaproveitado, de outro endereço ou errado;
  - recuperação de uso único;
  - força bruta (desafio invalidado e login travado);
  - opcional para os demais;
  - administrador desligando para outra pessoa;
  - segredo fora das respostas e da exportação;
  - todos os tipos de evento no registro, com filtros, sem senha e com permissão 600;
  - CSP em todas as páginas, com a impressão digital de cada script do Pricer;
  - comando de emergência do TI.
- **`test/csp_e2e_test.mjs` (navegador):**
  - ativação das duas etapas pela tela e entrada com o código;
  - no Pricer: PDF da proposta, memorial em PDF e em Excel, leitura de PDF e de imagem (OCR com WebAssembly);
  - Serviço de campo e chamado público;
  - nenhum bloqueio de CSP, contado de três jeitos.

## Testes de segurança incluídos

`npm test` (70 verificações) confere, entre outros:
- o técnico não recebe o Pricer nem lê ou grava o banco dele, mesmo chamando a API direto;
- o técnico não recebe valores, nem com outros nomes (mensalidade, total do contrato, honorário, BDI, total do equipamento);
- o técnico não aprova relatório nem escrevendo "Aprovado " com maiúscula ou espaço, não conclui a visita e não forja o aprovador; o reenvio do devolvido volta a pendente com histórico;
- o técnico não apaga avisos dos outros e não assina a auditoria em nome de outra pessoa;
- caminhos do banco com `__proto__`/`constructor` são recusados;
- o cliente só vê o dele;
- o Comercial não altera cadastro;
- CSRF, senha provisória, bloqueio por senha errada e fim da sessão ao desativar;
- nenhuma senha nem token em texto no disco.
