# LS Pricer REV22

Evolução da REV21 com o mesmo motor de cálculo, sem nenhuma diferença nos valores calculados.

## Conteúdo do pacote

| Item | Onde |
|---|---|
| App completo (arquivo único, abre no navegador) | `pricer/dist/ls-pricer.html` |
| Código-fonte | `pricer/*.js`, `pricer/index.html`, `pricer/tools/` |
| Gerar o arquivo único a partir do código | `python3 pricer/tools/build.py` |
| Regressão de cálculo | `pricer/tools/regressao/` |
| App compartilhado da equipe | artifact no claude.ai (mesmo endereço da REV21) |

## Relatórios

1. [Alterações](01-alteracoes.md): arquivos, commits, dados novos.
2. [Matriz de funcionalidades REV21 × REV22](02-matriz-funcionalidades.md).
3. [Novas funcionalidades e bugs corrigidos](03-novas-funcionalidades-e-bugs.md).
4. [Testes executados e resultados](04-testes.md).
5. [Regressão de cálculo](05-regressao-calculo.md).
6. [Implantação, migração e rollback](06-implantacao-migracao-rollback.md).
7. [Limitações conhecidas](07-limitacoes.md).
8. [Cadastros, padronização, estruturas e kits](08-cadastro.md): o que foi reaproveitado, cada requisito dos complementos e o que não foi feito, com o motivo.
9. [Navegação e interface](09-interface.md): menu lateral, abas da proposta, modernização visual, preenchimento inteligente, capturas antes e depois.
10. [Configurador assistido do item](10-configurador.md): alterações, funções reaproveitadas, comparação com a tela anterior, uso e manutenção.
11. [Celular e tablet](11-celular-e-tablet.md): auditoria, mudanças, resultado por resolução, testes no celular e limitações.
12. [Folha de dados: pontos de trabalho, NFPA 20, potências e NPSH](12-folha-de-dados-nfpa20.md).
13. [Arquitetura ERP/CPQ — auditoria](13-erp-auditoria.md): o que já existia, o que era parcial e o que faltava em relação ao complemento.
14. [Arquitetura ERP/CPQ — implementação](14-erp-implementacao.md): menu por módulos, numeração e máscaras, ficha do produto em abas, descrições, visões da estrutura, busca universal, testes, compatibilidade, permissões, atualização e reversão, e o que não foi feito.
15. [Padrão SAP Business One — implementação](15-sap-implementacao.md): auditoria do prompt, menu Comercial/Cadastros/Engenharia, abas da proposta com Formação de preço, listas (Modelo A) e fichas (Modelo B), design system, **equivalência financeira antes × depois** e o que não foi feito.
16. [Simulação de uso de ponta a ponta](16-simulacao-de-uso.md): cadastros, estruturas, proposta SEQ e SPV até o PDF, esforço por tarefa, coerência dos números, problemas corrigidos e pontos para decisão.
17. [Ajustes técnicos](17-ajustes-tecnicos.md): NCM 8413.70.80 para bomba de até 18 m³/h, recalque de 5" para 450 gpm, perda de potência do diesel por altitude e temperatura (NFPA 20) e folha de desempenho no padrão Peerless.
18. [Importar proposta antiga](18-importar-proposta-antiga.md): planilha LS PRICER antiga + PDFs da técnica e da comercial viram proposta no app (preço mantido ou recalculado); parcelas por marco, volumes, opções de fornecimento e desvios da especificação no documento comercial; técnica e comercial em dois PDFs; a proposta 10.262 da Ipiranga.
19. [Usabilidade do vendedor](19-usabilidade-vendedor.md): avaliação como vendedor básico e avançado (proposta do zero, negociação, margens, descontos) e o que mudou para ter menos cliques: proposta nova repete a última, atalhos de validade, uma só área "Negociar" com atalhos de um clique, margem do topo leva à negociação, conferência sem lista repetida.
20. [Proposta de serviço e versão interativa](20-proposta-servico-e-interativa.md): PDF de serviço sem textos de fabricação, seção "Execução do serviço" (equipe, segurança/NRs, sistema fora de operação, responsabilidades, entregáveis, garantia, dados fiscais, propostas relacionadas), termos e condições em anexo; versão interativa em HTML com o PDF oficial dentro e o SHA-256 dele.
21. [Serviço com peças em duas propostas](21-separar-mo-e-pecas.md): na SPV com equipe e peças, o botão "Separar em 2 propostas" cria a proposta de peças (PAR) com número próprio, ligada à de mão de obra, como no Ploomes (10.339 + 10.342); valores iguais aos de antes, "Propostas relacionadas" preenchida, aviso com Abrir nas duas.
22. [Servidor LS Fire: Pricer + Serviço de campo](22-servidor-e-servico-de-campo.md): o app de manutenção de campo vira módulo do Pricer num servidor da empresa, com login próprio e permissões garantidas pelo servidor (Service e Assistência Técnica sem acesso ao Pricer, técnico sem valores), contrato a partir da proposta ganha, orçamento a partir do relatório e migração do backup do claude.ai. Instalação e segurança em `servidor/`.
23. [Auditoria do app inteiro](23-auditoria-do-app.md): revisão de segurança do servidor (5 problemas provados e corrigidos, 70 testes), contraste WCAG AA nos dois temas (207 → 0 no Pricer), Pricer comprimido e com cache no servidor (9,5 → 2,6 MB), Serviço de campo depois do Comercial no menu; cálculo sem diferença.
24. [Submenus do Serviço de campo](22-servidor-e-servico-de-campo.md#menu-do-serviço-de-campo): no menu do Pricer, Serviço de campo vira grupo com Agenda, Visitas, Atendimentos, Relatórios, Aprovação, Contratos, Técnicos e Auditoria, conforme o perfil; o submenu abre a tela certa do módulo e acompanha a troca feita dentro dele.
25. [Relatórios gerenciais: custo previsto × realizado](25-relatorios-gerenciais.md): Gestão → Relatórios gerenciais, por família, vendedor, cliente, mês ou divisão; indicadores, gráficos, componentes com maior desvio, tipo de custo e Excel; base escolhida (com custo real lançado, 100% conferidas ou todas).
26. [Técnico e inspetor](22-servidor-e-servico-de-campo.md#técnico-e-inspetor): o inspetor do relatório é escolhido na lista de técnicos (licença preenchida junto); o técnico logado já vem escolhido ao agendar e no relatório; "Outro" para inspetor de fora; corrigido o relatório avulso que pegava o primeiro técnico da lista.
27. Menu por temas: cada tema é um item com a seta (Comercial, Serviço de campo, Cadastros, Engenharia de produto, Fiscal, Financeiro, Gestão, Administração, Ajuda), e as telas dele ficam embaixo como abas.
    - "Proposta aberta" é a primeira aba de Comercial, "Pendências" e "Margens" ficam em Gestão, e assim por diante.
    - Os temas começam abertos e a escolha de abrir ou fechar fica guardada.
    - Ao ir para uma tela de um tema fechado, o tema abre.
    - O tema da tela atual fica destacado, e o tema fechado mostra a soma dos avisos das abas.
    - No menu recolhido e no tablet continuam só os ícones das telas principais.
28. Temas Fiscal e Financeiro: o que era desses setores saiu de Administração.
    - **Fiscal:** Impostos e NCM; Cenários tributários (reforma).
    - **Financeiro:** Política de preço, descontos e comissões; Aprovação de descontos; Ganhas e custo real.
    - **Cadastros:** recebeu "Validade e alertas de custos", junto dos outros itens de custo.
    - **Administração:** ficou só com o sistema: usuários, numeração, auditoria, backup, modelo da proposta e planilha.
    - **Usuários e permissões:** ganhou o quadro "Como incluir uma pessoa no sistema", que muda conforme o lugar: claude.ai, servidor ou arquivo local.
29. Cidade base do técnico e estimativa do deslocamento.
    - **Onde se informa a base:** "Cidade base" e "UF" em Cadastros → Serviços e equipe (técnicos e diárias). No Serviço de campo, também no cadastro do técnico.
    - **Na SPV:** aparece a distância estimada de cada técnico até a cidade do serviço, a partir da base dele ou, sem base, da sede. A conta é a linha reta (municípios do IBGE, sem internet) × o fator de rota, que fica no cadastro e vale 1,3 por padrão.
    - **Preencher a distância:** o botão "Usar … km" preenche a distância só ida. A fórmula do deslocamento não mudou e nada muda sem o clique.
    - **Equipe de bases diferentes:** a conta usa uma viagem pela maior distância, e a tela avisa.
30. Mesmo padrão visual do Serviço de campo em todo o Pricer.
    - **Faixa de abas no alto da página:** as abas são as do tema no menu (Comercial, Gestão, Financeiro…). Em Cadastros, a fileira de áreas sobe para a faixa; em Configurações, a fileira de abas do sistema.
    - **Números em cartões separados:** como no painel do serviço.
    - **Cartões e respiro da página:** cantos de 12 px e as mesmas margens do módulo.
    - **Fórmulas:** nenhuma mudou.
31. Segundo passo da padronização com o Serviço de campo.
    - **Campos de digitação:** brancos com borda cinza, como no módulo, em vez do fundo amarelo. Os campos automáticos continuam verdes e o valor alterado à mão continua com a borda laranja.
    - **Títulos das seções:** em laranja, como os do módulo.
    - **Largura da página:** ocupa a tela até 1.920 px, sem a faixa vazia nas laterais.
    - **Propostas SPV e FACTS sem cabeçalho repetido:** saíram o botão "← Início", o segundo título, o segundo Rev./Revisar e o segundo quadro de preço. Ficou só o cabeçalho da proposta.
    - **Tipo da proposta:** passou para o subtítulo, ao lado do cliente (ex.: "Ipiranga · Peças e sobressalentes"; na FACTS, "Teste automático de bombas · N conjunto(s)").
    - **Indicadores na SPV:** mostram o "Lucro líquido" com o mesmo número e o mesmo mínimo de antes. No contrato recorrente, aparecem o preço do contrato e o valor mensal.
    - **Indicadores na FACTS:** "Margem líquida", e o valor total passa a dizer "sem IPI", junto com o valor por conjunto. Antes dizia "com IPI" por engano: o número mostrado sempre foi sem IPI.
    - **Aba de usuários com o nome certo:** em Configurações, a aba que era "Responsáveis, e-mails e logo" passou a se chamar "Usuários e permissões", o mesmo nome do menu. No servidor, a lista de usuários usa a largura toda e o botão Editar não fica mais cortado.
    - **Fórmulas:** nenhuma mudou.
32. Auditoria de software (13/11/2026): servidor, código do Pricer, módulo Serviço de campo, aparência e usabilidade. O relatório completo foi publicado à parte.
    - **Servidor:** anexo que não é imagem nem PDF vai como download e sem script; token de exportação só no cabeçalho e forte; arquivo de dados corrompido não vira vazio; gravação garantida ao reiniciar; aprovação só em nome próprio e com a hora atual; histórico só cresce; relatório aprovado não muda; cópia velha de um aparelho não desfaz a edição de outra pessoa; Express 4.22.3. Testes em `servidor/test/seguranca_test.mjs`.
    - **Pricer:** abrir outra proposta com alterações não salvas pergunta antes (Salvar e abrir, Descartar e abrir, Continuar nesta); datas sem horário não voltam um dia; uma tela com dado malformado mostra um aviso em vez de ficar em branco; "Limpar este item" e "Importar" marcam a proposta como alterada; FACTS avisa quando a margem alvo não tem preço possível; quantidade 0 digitada fica 0 (antes virava 1).
    - **Aparência:** botões secundários legíveis dentro dos cartões; números da proposta sem cobrir o título no tablet; Serviço de campo sem os botões da proposta no topo; bordas das abas esmaecem quando há mais abas escondidas; menu sem "Guia de uso" e "Indicadores", que repetiam outras telas ("Margens" passou a "Margens e indicadores").
    - **Fórmulas:** nenhuma mudou. Regressões: motor 0 diferença em 6.216 valores, SPV/FACTS 0 em 24, memorial financeiro 0 em 137.
33. Rascunhos por aba e por proposta, trava na gravação, menu enxuto e confirmações (recomendações 2 e 4 da auditoria).
    - **Duas abas do navegador:** cada aba guarda a sua proposta. Recarregar a aba volta à proposta dela, mesmo que outra aba tenha aberto outra.
    - **Alteração não salva de outra proposta:** fica guardada à parte, por até 30 dias. A tela inicial mostra "Alterações não salvas em outra proposta", com Abrir e descartar.
    - **Mesma proposta em duas abas:** se ela for alterada nas duas ao mesmo tempo, aparece um aviso.
    - **Duas pessoas salvando a mesma proposta (banco compartilhado ou servidor):** a gravação fica travada. Uma espera a outra, e a segunda vê "Outra pessoa salvou esta proposta", com a comparação, em vez de apagar a primeira sem aviso. Teste: `servidor/test/trava_test.mjs`.
    - **Menu enxuto:** cada tema mostra os itens principais (o menu completo do administrador passou de 62 para cerca de 30 itens). Os demais ficam nas abas do topo, na pesquisa do menu e no "+ N mais" do fim de cada tema; a escolha fica guardada. O item da tela aberta aparece sempre.
    - **Um item marcado por vez:** o atalho específico vale mais que a tela geral (ex.: "Produtos e insumos" em vez de "Todos os cadastros").
    - **Título igual ao menu:** Cadastros, Engenharia, Fiscal, Financeiro, Configurações, Margens e Ajuda mostram como título o nome do item escolhido, com o tema em cima (ex.: FISCAL › Impostos e NCM).
    - **Salvar sem cliente:** salvar pela primeira vez uma proposta sem cliente pergunta antes ("Salvar assim mesmo como rascunho?"). As gravações automáticas não perguntam.
    - **PDF com campos faltando:** gerar o documento sem cliente, CNPJ, aos cuidados de, condição de pagamento ou prazo pergunta antes e lista o que falta.
    - **Fórmulas:** nenhuma mudou.
34. Novo Início, tela cheia, arquivo menor e áreas conferidas no servidor (recomendações 3 e 5 da auditoria).
    - **Início é um painel do app todo:** um cartão por módulo, com números que abrem a lista certa:
      - Comercial: em aberto, aguardando aprovação, enviadas e ganhas no mês, mais o valor em negociação;
      - Serviço de campo (para quem tem acesso): visitas de hoje, atrasadas, relatórios para aprovar e contratos;
      - Gestão e cadastros: esperando por você, pendências, preços vencidos e pedidos de cadastro.

      Também mostra o "Continuar", o "Esperando por você", os botões de nova proposta e as propostas recentes.
    - **A antiga tela inicial virou "Propostas"** (Comercial › Propostas; no celular, em Mais › Propostas, e a barra de baixo fica com Início, Proposta, Pendências e Cadastros): busca, filtros, lista e os botões de nova proposta, como antes.
    - **Tela cheia:**
      - a página usa toda a largura em qualquer tela (antes parava em 1.920 px) e se reorganiza em tablet e celular;
      - em monitores muito grandes (a partir de 2.200 px) tudo cresce junto, para não ficar com letras miúdas;
      - no Serviço de campo, as telas de relatório e formulário também ocupam a largura toda.
    - **Arquivo menor:** o app foi de 9,4 MB para 5,2 MB.
      - Os itens 02 a 10 da planilha REV21 são cópias do item 01. No arquivo vai só o que muda, e os itens são remontados ao abrir.
      - O build confere que a planilha remontada é idêntica à original antes de gravar. Se não for, usa a completa.
      - Para gerar com a planilha completa: `LSP_MODELO_COMPLETO=1 python3 tools/build.py`.
    - **Responsáveis por área conferidos no servidor:** quando há alguém definido em alguma área (Configurações › Usuários e permissões › Responsáveis por área), cada parte do cadastro só é gravada por quem é daquela área, e o custo real só por Custos ou Engenharia. O administrador grava tudo. Testes em `servidor/test/seguranca_test.mjs`.
    - **Fórmulas:** nenhuma mudou.
35. Chamados no Serviço de campo.
    - **Quem abre:** o cliente ou a própria LS Fire, por um link e **sem login**:
      - `/chamado` é o link geral;
      - o link do contrato (Contratos › abrir o contrato › Link para chamados) já chega com o cliente e o contrato.

      A equipe também abre pelo app (Chamados › Novo chamado, ou o botão +).
    - **O que o chamado tem:** tipo (emergência, corretiva, garantia, orçamento, dúvida), "sistema de combate a incêndio fora de operação" (crítico), equipamento, descrição, até 4 fotos e o contato de quem pediu.
    - **Prazo:** 24 horas para a primeira resposta. A tela mostra quanto falta e quais estão vencidos. Vencido, a equipe recebe aviso no app e por e-mail.
    - **Andamento:** Aberto → Em análise → Visita agendada → Em atendimento → Resolvido → Fechado (ou Cancelado).
      - **Agendar visita** abre a nova visita já com o texto do chamado e liga os dois.
      - Cada resposta pode ser para o cliente (vai por e-mail e aparece no link de acompanhamento) ou interna.
    - **Avisos:** dentro do app (sino) e por e-mail.
      - A equipe é avisada de chamado novo, mensagem do cliente e prazo vencido.
      - O cliente recebe a confirmação com o link de acompanhamento e cada atualização, e responde pelo próprio link.
      - O e-mail precisa do SMTP configurado no servidor (`servidor/INSTALACAO-TI.md`, seção 11). Sem ele, os avisos ficam só no app e o cliente vê o link na tela.
    - **Início do Pricer:** o cartão Serviço de campo mostra os chamados em aberto e os com prazo vencido.
    - **Segurança:** as regras estão em `servidor/SEGURANCA.md` (seção Chamados) e são conferidas em `servidor/test/chamados_test.mjs` (67 verificações) e `chamados_e2e_test.mjs` (navegador).
    - **No claude.ai:** a equipe abre e acompanha chamados (coleção `svc_chamados`), mas não há link público nem e-mail, porque isso precisa do servidor.
    - **Fórmulas:** nenhuma mudou.
36. Visual corporativo LS Fire (o app parecia "feito por IA").
    - **Letra:** Arial, o padrão da marca, no lugar da Barlow. Acabaram as maiúsculas com letras espaçadas no menu, nas abas e nos títulos. O app não carrega mais fonte da internet.
    - **Cores:** cinzas neutros (marca: #404040). O laranja fica só no que pede ação ou atenção; os títulos de seção usam a cor do texto.
    - **Formas:** cantos retos (3–4 px), sem sombra e sem cartão dentro de cartão. SEQ e SPV viraram etiquetas discretas.
    - **Ícones:** só no menu lateral e nos botões, não em cada aba e título.
    - **Início:** sem "Bom dia" e sem as setas e frases decorativas; os números do painel ficam em grade.
    - **Onde:** Pricer, Serviço de campo, tela de entrada e página de chamados.
    - **PDF da proposta e relatório impresso do serviço:** mudou só a letra, que passou a ser Arial (antes era Barlow quando havia internet). A diagramação é a mesma.
    - **Conferido:** acessibilidade sem violações (claro e escuro), nenhuma palavra cortada de 320 a 1024 px e cálculos idênticos.
37. Segurança do servidor: verificação em duas etapas, registro de acessos e política de conteúdo (CSP).
    - **Duas etapas:** depois da senha, um código de 6 dígitos do aplicativo autenticador do celular.
      - Obrigatória para administrador; opcional para os demais (Sua conta → Verificação em duas etapas).
      - QR code na ativação e 10 códigos de recuperação de uso único.
      - Código errado conta no bloqueio da senha.
      - Quem perdeu o celular: outro administrador desliga, ou o TI roda `tools/redefinir-2fa.mjs`.
    - **Registro de acessos:** entradas, senhas erradas, bloqueios, saídas, duas etapas e ações de administrador, com data, endereço e navegador, sem nenhuma senha nem código.
      - Fica em Configurações › Usuários e permissões › Registro de acessos, com filtros e CSV.
      - No servidor, em `data/acessos.jsonl`.
    - **CSP:** o navegador só roda o código do próprio app. Os scripts da página entram pela impressão digital, as bibliotecas vêm só dos dois CDNs conhecidos e nenhum `onclick` escrito no HTML roda. Bloqueios são avisados ao servidor (`data/csp.jsonl`).
      - Teste: um script injetado, um `onerror` e um script de outro site ficam bloqueados.
      - PDF, Excel, leitura de PDF, leitura de imagem, Serviço de campo e chamados funcionam sem nenhum bloqueio.
    - **Só no servidor:** no claude.ai e no arquivo local nada disso muda.
    - **Testes:** `servidor/test/acesso_test.mjs` (73) e `csp_e2e_test.mjs` (navegador). Detalhes em `servidor/SEGURANCA.md`.
17. Manual de utilização: `pricer/docs/manual/` (DOCX, PDF, guia rápido, capturas e relatório de cobertura).
