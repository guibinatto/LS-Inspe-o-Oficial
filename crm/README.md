# CRM Comercial — LS Fire

CRM web de página única que lê **ao vivo** os dados do Ploomes (negócios, funil, clientes,
cotações, pedidos, tarefas e histórico) e apresenta tudo numa interface no estilo
"launchpad corporativo" (shell bar, tiles, list reports e object pages).

## Como usar

1. Abra `crm/index.html` no navegador (ou publique a pasta em qualquer hospedagem estática).
2. Cole a **User-Key** (chave de integração) de um usuário do Ploomes e clique em **Conectar**.
3. Em **Configurações**, escolha "Meu usuário" para ver a sua carteira no Início e nas Tarefas.

## Telas

| Tela | O que faz |
|---|---|
| Início | Tiles com indicadores: pipeline comercial, novos, parados há +15 dias, perdidos, cotações e pedidos do mês, tarefas atrasadas |
| Negócios | Lista com filtros (status, fase, etapa, responsável, origem), ordenação e exportação CSV |
| Funil de vendas | Quadro kanban por etapa; arrastar um card move o negócio de etapa no Ploomes |
| Negócio | Etapas do funil, dados, histórico (interações + tarefas), cotações (com PDF) e pedidos |
| Clientes | Empresas e pessoas com filtros por status, relação, segmento, UF e responsável |
| Cotações / Pedidos | Listas com período, validade, etapa, valores e link para o PDF |
| Tarefas | Pendentes, atrasadas, hoje, próximos 7 dias e concluídas; concluir direto da lista |
| Análises | Funil por etapa, pipeline por responsável, pedidos e negócios por mês, motivos de perda, origens |

## Segurança e dados

- **Nenhum dado de cliente e nenhuma chave ficam neste repositório.** A chave e o cache dos
  dados ficam só no navegador de quem usa (localStorage + IndexedDB). "Desconectar" apaga tudo.
- O navegador fala **diretamente** com `api2.ploomes.com`; não há servidor intermediário.
- Ações de escrita (mover etapa, registrar interação, criar e concluir tarefa) só funcionam se
  o usuário dono da chave tiver essa permissão no Ploomes. Com uma chave somente leitura, o CRM
  funciona para consulta e mostra um aviso nas ações de escrita.
- Use um usuário de integração dedicado e troque a chave no Ploomes se ela vazar.
