# Servidor LS Fire — instalação (Pricer + Serviço de campo)

Um servidor Node.js serve, no mesmo endereço:

| Endereço | O quê | Quem acessa |
|---|---|---|
| `/login` | tela de entrada | todos |
| `/` | LS Pricer (arquivo único, `app/pricer.html`) | só quem tem nível no Pricer. O servidor não entrega o arquivo a quem não tem |
| `/servico/` | Serviço de campo (PWA: instala no celular, funciona offline) | quem tem perfil de serviço. A "casca" do app abre sem login, e os dados exigem login |
| `/chamado` | abrir chamado de serviço (cliente ou LS Fire) e acompanhar pelo link do e-mail | qualquer pessoa com o link, **sem login** (com limite de envios por IP) |
| `/api/...` | banco do Pricer, sincronização do serviço, usuários, backup | conforme o perfil (`SEGURANCA.md`) |

O banco fica em arquivos JSON na pasta `data/`, sem banco de dados externo e sem módulos nativos. As dependências são o `express` e o `nodemailer` (e-mail dos chamados).

## 1. Conteúdo

```
servidor/
├── server.js            servidor (rotas, login, permissões)
├── lib/                 usuários e sessões, regras de acesso, banco do Pricer
├── app/pricer.html      o Pricer (gerado por tools/montar.sh; não fica público)
├── public/              login.html, lsf-shim.js (o Pricer usando o banco do servidor), ícones
│   └── servico/         Serviço de campo compilado (gerado por tools/montar.sh)
├── servico-web/         código-fonte do Serviço de campo (React + Vite)
├── data/                banco, usuários, sessões, anexos e backups (criada no uso; NÃO vai para o git)
├── test/                testes (npm test; e2e e migração com Playwright)
├── tools/montar.sh      monta o pacote a partir do repositório
└── exemplos/            Caddyfile (HTTPS) e lsfire.service (systemd)
```

## 2. Pré-requisitos

- **Node.js 20+** (de preferência 22): confira com `node -v`. A biblioteca de e-mail dos chamados não roda no 18.
- **Python 3**, só para montar o pacote a partir do repositório (gera o Pricer).
- Um **subdomínio público**, ex.: `app.lsfire.com.br`. Os celulares dos técnicos acessam pela rede móvel.
- **HTTPS obrigatório:** o app só instala no celular e funciona offline em HTTPS, e o cookie de login só vai por HTTPS.

## 3. Montar e subir

```bash
# no repositório (uma vez por versão nova)
bash servidor/tools/montar.sh          # gera app/pricer.html e public/servico/, instala o express

# copie a pasta servidor/ para o servidor, ex. /opt/lsfire/servidor (sem a pasta data/ de testes)
cd /opt/lsfire/servidor
cp .env.example .env                   # ajuste porta, ADMIN_TOKEN e backup
node server.js                         # teste rápido; depois use o systemd (passo 5)
```

No primeiro início, o console mostra:

```
PRIMEIRO ACESSO → login: admin   senha: <sorteada>
```

A senha também fica em `data/SENHA-INICIAL.txt`, com permissão só do dono. Entre com ela: o sistema pede uma senha nova na hora. **Depois, apague o arquivo.** Para escolher a senha inicial, defina `ADMIN_SENHA_INICIAL` no `.env` antes do primeiro início.

## 4. HTTPS (Caddy)

`exemplos/Caddyfile`:

```
app.lsfire.com.br {
    reverse_proxy 127.0.0.1:8080
}
```

O Caddy emite e renova o certificado sozinho. Com outro proxy (nginx, IIS), repasse os cabeçalhos `X-Forwarded-Proto` e `X-Forwarded-For` e use `COOKIE_SECURE=1`. Se o proxy estiver em outra máquina, defina `TRUST_PROXY` com o IP dele.

O Pricer (~9 MB) vai comprimido (~2,5 MB) e o navegador guarda a cópia: nas visitas seguintes, só confere se mudou. Não precisa configurar compressão no proxy.

## 5. Rodar como serviço

`exemplos/lsfire.service`: copie para `/etc/systemd/system/`, ajuste a pasta e o usuário e rode `systemctl daemon-reload && systemctl enable --now lsfire`. Use um usuário próprio (ex.: `lsfire`) dono da pasta `data/`.

## 6. Variáveis (`.env`)

| Variável | Padrão | Para quê |
|---|---|---|
| `PORT` | 8080 | porta interna (atrás do Caddy) |
| `HOST` | 127.0.0.1 | endereço em que o servidor escuta. O padrão só atende a própria máquina (o Caddy repassa). Proxy em outra máquina: `0.0.0.0`, com a porta fechada no firewall para o resto da rede |
| `ADMIN_SENHA_INICIAL` | sorteada | senha do primeiro `admin` |
| `SESSAO_DIAS` | 30 | dias que o login vale sem uso. O técnico fica offline por dias |
| `SESSAO_MAX_DIAS` | 90 | prazo máximo de uma sessão, mesmo usada todo dia |
| `ADMIN_TOKEN` | vazio (desligado) | exportar e fazer backup por script, no cabeçalho `X-Admin-Token` (ex.: `curl -H "X-Admin-Token: $TOKEN" https://…/api/export`). Precisa ter 32 caracteres ou mais (`openssl rand -hex 32`); o valor de exemplo e tokens curtos ficam desligados. O administrador logado não precisa |
| `BACKUP_INTERVAL_HORAS` / `BACKUP_MANTER` | 6 / 30 | backup automático em `data/backups/` |
| `RATE_LIMIT_MAX` | 600 | requisições por minuto por IP na API. O login tem limite próprio |
| `COOKIE_SECURE` | segue o protocolo | `1` = cookie só por HTTPS (produção) |
| `TRUST_PROXY` | só o proxy desta máquina | de quem aceitar o `X-Forwarded-For`. Com o Caddy na mesma máquina, deixe vazio. Proxy em outra máquina: o IP dele. `0` = não aceitar de ninguém |
| `DATA_DIR` | `./data` | onde ficam os dados |
| `EXIGIR_2FA_ADMIN` | 1 | administrador entra sempre com senha + código do celular (duas etapas). `0` tira a obrigação: só para teste ou emergência |
| `URL_PUBLICA` | o endereço do pedido | endereço público do sistema (ex.: `https://app.lsfire.com.br`). Vai nos links dos e-mails dos chamados. Defina sempre em produção |
| `SMTP_HOST` | vazio (e-mail desligado) | servidor de envio de e-mail dos chamados. Sem ele, os avisos ficam só dentro do app e o cliente vê o link de acompanhamento na tela |
| `SMTP_PORT` / `SMTP_SECURE` | 587 / automático | porta do SMTP. `SMTP_SECURE=1` para SSL direto (porta 465); na 587 o envio usa STARTTLS |
| `SMTP_USER` / `SMTP_PASS` | vazio | conta que envia. A senha fica só no `.env` (permissão 600), nunca no código |
| `SMTP_FROM` | o `SMTP_USER` | remetente, ex.: `LS Fire Chamados <chamados@lsfire.com.br>` |
| `CHAMADOS_EMAIL` | gestores e coordenadores com e-mail | quem recebe os avisos de chamado novo, mensagem do cliente e prazo vencido (lista separada por vírgula). Sem ela, vão para os usuários ativos com perfil Gestor ou Coordenador no serviço (e administradores) que têm e-mail no cadastro |

## 7. Primeiros passos no sistema (administrador)

1. Entre como `admin`, troque a senha e **ative a verificação em duas etapas**, obrigatória para administrador:
   - leia o QR code com um aplicativo autenticador no celular (Microsoft Authenticator, Google Authenticator…);
   - digite o código que aparece;
   - guarde os 10 códigos de recuperação fora do celular (cofre de senhas ou papel em local seguro).
2. **Configurações → Backup e restauração → Trazer os dados do claude.ai.** Envie o backup completo baixado no Pricer do claude.ai: cadastro, propostas etc. (detalhes em `LEIA-PRIMEIRO.md`).
3. **Configurações → Usuários e permissões → Novo usuário** para cada pessoa:
   - nível no Pricer e perfil no Serviço de campo;
   - se for técnico, o técnico do cadastro do Serviço de campo.

   A senha é provisória: a pessoa troca no primeiro acesso.
4. No Serviço de campo, cadastre os técnicos e depois ligue cada login de técnico ao técnico certo, no passo 3.
5. Defina de novo os responsáveis por área e os aprovadores, na mesma tela de usuários e permissões.

## 8. Backup

- **Automático:** a cada 6 horas, em `data/backups/backup-<data>/`, com o banco do Pricer, os dados do serviço, os usuários, os contadores, a auditoria arquivada e os anexos (`assets/`, com links físicos para não duplicar espaço). Mantém os 30 mais recentes e, além deles, o último de cada um dos 14 dias anteriores. A cópia nova é conferida antes de apagar as antigas. Também roda antes e depois de cada importação.
- **Manual:** `POST /api/backup`, como administrador ou com o `ADMIN_TOKEN`.
- **Exportação:** `GET /api/export`, um JSON com o serviço, o Pricer e os usuários. Os usuários vão sem as senhas.
- **Importante:** o backup fica na mesma máquina. Copie a pasta `data/` (ou `data/backups/`) para fora dela, num NAS ou na nuvem, todos os dias.
- **Os anexos do Pricer** ficam em `data/assets/` e entram no backup automático e na cópia da pasta `data/`.
- **Registro de acessos:** `data/acessos.jsonl` (entradas, senhas erradas, bloqueios, duas etapas e ações de administrador) entra no backup. Os avisos de bloqueio da CSP ficam em `data/csp.jsonl`.
- **Chamados:** as fotos enviadas pelo link ficam em `data/chamados-fotos/`, os links dos contratos em `data/chamados-links.json` e o registro de cada e-mail (enviado ou não) em `data/emails.jsonl`. Todos entram no backup automático.
- **Arquivo de dados corrompido:** se um JSON de `data/` estiver cortado (ex.: queda de energia), o servidor não sobe e diz qual arquivo é, em vez de começar vazio e gravar por cima. Restaure aquele arquivo do backup mais recente e inicie de novo.

**Para restaurar:** pare o serviço, copie os arquivos de um `backup-<data>/` para `data/` e inicie de novo.

## 9. Atualizar a versão

1. No repositório: `bash servidor/tools/montar.sh`.
2. Copie `server.js`, `lib/`, `app/`, `public/` e `package*.json` para o servidor. **Não sobrescreva `data/` nem `.env`.**
3. `systemctl restart lsfire`.

Os celulares pegam a versão nova do Serviço de campo sozinhos, na próxima abertura com internet.

## 10. Testes

```bash
cd servidor
npm test                      # 70 + 50 + 67 + 73 verificações: login, permissões, sincronização, os ataques da auditoria, os chamados e as duas etapas, o registro e a CSP (sobe servidores temporários)
node test/acesso_test.mjs     # 73 verificações: duas etapas (obrigatória para administrador), registro de acessos, CSP e o comando de emergência do TI
node test/csp_e2e_test.mjs    # navegador: ativa as duas etapas pela tela e usa o Pricer (PDF, Excel, leitura de PDF e imagem), o serviço e o chamado sem nenhum bloqueio de CSP
node test/seguranca_test.mjs  # 50 verificações: os ataques da auditoria de nov/2026 (anexo com script, token de exemplo, aprovação forjada, histórico apagado, arquivo corrompido…)
node test/chamados_test.mjs   # 67 verificações: chamado pelo link sem login, link do contrato, acompanhamento, regras da equipe, prazo de 24 h e e-mails (com um servidor de e-mail falso)
node test/chamados_e2e_test.mjs # navegador: cliente abre pelo celular, gestora responde e agenda a visita, cliente acompanha (precisa do Playwright)
node test/trava_test.mjs      # navegador: duas pessoas salvando a mesma proposta ao mesmo tempo (precisa do Playwright)
node test/e2e_test.mjs        # navegador: Pricer + Serviço de campo, gestor e técnico (precisa do Playwright)
node test/migracao_test.mjs   # navegador: backup do Pricer → servidor, mesmo total no exemplo Cocamar
```

## 11. Chamados (link sem login e e-mail)

- **Link geral:** `https://<endereço>/chamado`. Pode ir no site, na assinatura de e-mail, no adesivo da casa de bombas. Qualquer pessoa abre um chamado.
- **Link do contrato:** no Serviço de campo, abra o contrato → **Link para chamados**. O chamado já chega com o cliente e o contrato. **Gerar link novo** invalida o anterior.
- **Prazo:** 24 horas para a primeira resposta (mudar a situação ou mandar mensagem ao cliente). Vencido, a equipe recebe aviso no app e por e-mail, uma vez.
- **E-mail:** configure as variáveis `SMTP_*`, `URL_PUBLICA` e, se quiser, `CHAMADOS_EMAIL` (seção 6) e reinicie. Com Microsoft 365, o servidor costuma ser `smtp.office365.com`, porta 587, e a caixa que envia precisa ter o envio autenticado por SMTP (SMTP AUTH) liberado pelo TI. Confira as tentativas em `data/emails.jsonl`.
- **Proteções do link público:** no máximo 5 chamados a cada 15 minutos por endereço IP (e 120 no total), fotos só JPG/PNG/WEBP até 5 MB (4 por chamado), campo escondido contra robôs. O acompanhamento só abre com o código que vai no e-mail; ele não mostra telefone nem e-mail.

## 12. Duas etapas, registro de acessos e CSP

- **Administrador perdeu o celular:**
  - entra com um dos códigos de recuperação;
  - ou outro administrador desliga em Configurações → Usuários e permissões → Editar → "Desligar a verificação em duas etapas", e a pessoa configura de novo no próximo acesso.
- **O único administrador perdeu o celular e os códigos:** na máquina do servidor, `systemctl stop lsfire`, `node tools/redefinir-2fa.mjs admin` (com `DATA_DIR=` se os dados não estiverem em `./data`) e `systemctl start lsfire`. Fica no registro.
- **Relógio:** o código depende da hora. Mantenha o relógio do servidor sincronizado (NTP; no Ubuntu, `timedatectl` mostra "System clock synchronized: yes").
- **Registro de acessos:** Configurações → Usuários e permissões → Registro de acessos, ou o arquivo `data/acessos.jsonl`.
- **CSP:** o servidor já manda a política. Não acrescente outra no proxy. Depois de cada atualização, confira se `data/csp.jsonl` continua vazio.
