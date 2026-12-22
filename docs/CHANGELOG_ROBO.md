# Changelog — Robô Unimed

> Registro cronológico de todas as alterações no robô. Toda mudança DEVE ser registrada aqui com data, arquivos afetados e descrição.

---

## 22/12/2026

### Casacaresc: checagem de 4h voltava "não encontrada" para todas as guias
**Arquivos:** `robo-casacaresc/robo.py`, `servidor-local/src/casacaresc-guia.ts` (+ teste),
`servidor-local/src/casacaresc-verificador.ts`, `docs/DOCUMENTACAO_ROBO.md`
- Na primeira rodada com os números certos, as 22 guias em análise voltaram `NAO_ENCONTRADA`. Na página real da
  Pesquisa de Guias, o robô tomava a linha do formulário de filtros como cabeçalho da tabela e nunca achava a
  coluna "Nº Guia Prestador". Agora o cabeçalho é a linha em que uma célula diz "Guia Prestador" e outra
  "Situação". Testado na página real salva: a guia aparece com situação, nº da operadora e data.
- A espera depois de Pesquisar não para mais na mensagem "Não existem registros", que aparece antes da busca terminar.
- O filtro de data usa o dia do pedido em Brasília menos 1, não o dia em UTC: pedido depois das 21h caía no dia seguinte.
- A linha da pesquisa não tem link para abrir a guia. Sem a data da autorização, a guia ativa passa a usar a data
  da solicitação da linha, não o dia da checagem, com recado "Conferir no portal".

### Casacaresc: número da guia lido do caminho do recibo
**Arquivos:** `robo-casacaresc/robo.py`, `docs/DOCUMENTACAO_ROBO.md`
- Os prints de 18/11 e 21/12 mostraram que o recibo não tem o rótulo "Nº Guia no Prestador": o número está no
  caminho do topo ("Guias > 53356906 > Recibo de Autorização"). Sem essa leitura, toda guia autorizada cairia em
  `NUMERO_NAO_LIDO`. O número da operadora vem de "Nº Solicitação".
- Testado só com o texto dos prints, **não no portal**.

### Execução: data no plano diferente da agenda (até 30 dias)
**Arquivos:** `servidor-local/src/data-plano.ts` (novo), `servidor-local/src/data-plano.test.ts` (novo),
`servidor-local/src/index.ts`, `servidor-local/src/executor-sessao.ts`, `servidor-local/package.json`,
`docs/FLUXOS_NEGOCIO.md` (invariante 2, com ok da gestão), `docs/DOCUMENTACAO_ROBO.md`
- Pedido da gestão: o psicólogo às vezes atende em outro dia e não muda a agenda, e a equipe executava à
  mão. Agora o CRM manda `data_realizacao_plano` e o robô grava essa data no portal, com o horário da
  agenda. O CRM continua com a data da agenda em `data_execucao` e guarda a troca à parte.
- Limite de 30 dias da agenda e nunca depois de hoje, conferido no banco do CRM ao criar o job.
- GEAP: o robô não muda, porque o CRM já manda as datas trocadas em `datas_execucao`.
- `/health` anuncia `recursos: ["data_plano"]`; o CRM recusa a data trocada se o PC ainda roda o servidor antigo.
- Testes: `npm test` 19/19; `tsc --noEmit` sem erro. **Não testado no portal.** Paciente local com QR Code:
  a documentação diz que o portal pode gravar a data da leitura do QR; conferir na primeira execução.

### Casacaresc: número da guia no CRM passa a ser o "Nº Guia no Prestador"
**Arquivos:** `robo-casacaresc/robo.py`, `servidor-local/src/casacaresc-guia.ts` (novo),
`servidor-local/src/casacaresc-guia.test.ts` (novo), `servidor-local/src/executor.ts`,
`servidor-local/src/casacaresc-verificador.ts`, `servidor-local/package.json`, `docs/DOCUMENTACAO_ROBO.md`
- Regra definida pelo responsável: o `codigo_guia` é o Nº Guia no Prestador (8 dígitos, topo à direita da guia
  impressa). O Nº da guia na operadora e a senha vão só na observação da guia.
- `ler_recibo` não usa mais número reserva ("Número da Guia" ou `id=` da URL). Esse reserva gravou 16 guias
  com número errado, que a checagem de 4h não achava.
- Autorizada sem número lido: a guia entra `em_analise` com recado e o job leva `NUMERO_NAO_LIDO`. Antes, o
  banco recusava a guia `ativa` sem número (`GUIA_DB_ERRO`) e ela sumia do CRM: 13 jobs de 17 a 26/11.
- A checagem de 4h não troca mais o número pelo da operadora quando a guia é autorizada.
- Testes: `npm test` 15/15; `tsc --noEmit` sem erro. **Não testado no portal:** falta o print do recibo.

## 21/12/2026

### Unimed: código ABA novo preenche "Ds. Genérico" e "Vl. Genérico"
**Arquivos:** `unimed-mvp-final/src/item_generico.ts` (novo), `procedimento.ts`, `finalizar.ts`, `types.ts`,
`autorizacao.ts`, `docs/FLUXOS_NEGOCIO.md`, `docs/DOCUMENTACAO_ROBO.md`
- Os 3 primeiros pedidos com `2250005286`, em 21/12, foram recusados no fim pelo portal: "O valor do campo Descrição
  do item genérico é obrigatório." O código novo é item genérico no SGU e pede dois campos que o antigo não pedia.
  Nenhuma guia foi criada.
- O robô agora preenche `TerapiaABA` e `0,01`, valores definidos pelo responsável a partir de uma guia feita à mão.
  Faz isso depois do Atualizar e de novo antes de Finalizar.
- Código genérico sem valores cadastrados → `ITEM_GENERICO_SEM_REGRA`. Falha ao digitar →
  `ITEM_GENERICO_NAO_PREENCHIDO`. Nos dois casos, antes de Finalizar.
- Testado em tela simulada (8 casos), **não no portal**. Ainda não se sabe se a execução da guia pede esses campos.


### Pasta principal organizada em subpastas
**Arquivos:** todos os scripts e documentos da raiz, `servidor-local/src/senha-versao.ts`, comentários que citam
documentos, `docs/DOCUMENTACAO_ROBO.md`, `docs/LEIA-ME.txt`, `.claude/CLAUDE.md`
- Pedido do responsável: na pasta principal ficam só `iniciar.bat` e `trocar-senha.bat`.
- `docs/`: documentação. `ferramentas/`: `instalar.bat`, `configurar-geap`, `configurar-scsaude`,
  `observar-scsaude`, `disparar-pendentes.ps1`. `sistema/`: `iniciar-servidor.bat`, `trocar-senha.ps1`,
  `SENHA_VERSAO.txt`, `.senha-versao`. `CLAUDE.md` foi para `.claude/CLAUDE.md`.
- `servidor-local/`, `unimed-mvp-final/` e `robo-casacaresc/` não saíram do lugar. O `node_modules` e o `.env`
  de cada PC não estão no git e ficariam para trás numa pasta velha, e o `ROBO_CAMINHO` do `.env` aponta para
  `unimed-mvp-final`.
- `iniciar.bat`: só a última linha mudou; os bytes anteriores são idênticos (ver comentário no arquivo).
- `.senha-versao` migra sozinho da raiz para `sistema\` no primeiro início, sem pedir a senha de novo.
- Atalhos que apontavam para o `iniciar-servidor.bat` da raiz param de funcionar. É de propósito: esse
  arquivo não atualiza o robô.

## 19/12/2026

### Robô não abre mais com a versão velha sem avisar
**Arquivos:** `iniciar-servidor.bat`, `servidor-local/src/versao.ts`, `servidor-local/src/index.ts`,
`servidor-local/src/executor.ts`, `DOCUMENTACAO_ROBO.md`
- Em 18/12/2026 um PC foi reaberto à tarde e continuou recusando o código ABA novo: o `git pull` do
  `iniciar.bat` não atualizou a pasta, e o `iniciar.bat` segue em frente quando o pull falha.
- O `iniciar-servidor.bat` agora confere com o GitHub se a pasta tem a versão atual. Se não tem, ou se a pasta
  não é clone git, não abre e diz o que fazer. Se o GitHub não responde, avisa e abre.
- O commit em uso aparece na janela do servidor, no `/health` e no `worker_id` dos jobs de autorização
  (`local-<pid>@<commit>`).
- O `iniciar.bat` não foi tocado: ele precisa continuar mínimo (ver comentário nele).
- Testado com clones temporários: pasta atualizada, atrasada, atrasada com arquivo alterado, cópia sem git,
  GitHub fora do ar e branch à frente da main. O `.bat` completo rodou até o `npm run dev`.
- **Limite:** um PC que já não consegue atualizar só recebe a trava depois de consertado à mão.

## 18/12/2026

### Checagem de 4h confere as guias aprovadas sem senha
**Arquivos:** `servidor-local/src/verificador.ts`, `DOCUMENTACAO_ROBO.md`
- Rede de segurança para as guias fantasmas: os jobs Unimed aprovados sem senha dos últimos 7 dias são procurados
  em Consulta Solicitações. Não achou → `GUIA_NAO_ENCONTRADA_NA_VERIFICACAO`. Em análise ou negada no portal →
  `SITUACAO_DIVERGENTE_NA_VERIFICACAO`. Achou → completa a senha.
- Só avisa (job e log); não muda status de job nem de guia.
- Na primeira rodada deve conferir 10 guias, entre elas as duas do caso de 17 e 18/12, que sabemos não existir. Se elas
  saírem como "não encontrada", é a validação real da checagem.

### Unimed: execução não usa mais outra guia do paciente
**Arquivos:** `unimed-mvp-final/src/execucao/buscar_e_abrir_guia.ts`, `unimed-mvp-final/src/executar_sessao.ts`,
`DOCUMENTACAO_ROBO.md`, `FLUXOS_NEGOCIO.md`
- Quando a guia escolhida no CRM não estava em Exames em aberto, o robô executava a primeira da lista: a sessão ia
  para uma guia na Unimed e era debitada de outra no CRM. Isso aconteceu de 34 a 69 vezes por semana em out–dez/2026.
- Agora falha com `GUIA_NAO_ENCONTRADA`, e a mensagem lista as guias que o portal mostra para o paciente. Sem número
  da guia, falha com `GUIA_NAO_INFORMADA`. Nos dois casos para antes do QR Code e nada é executado. Decisão do
  responsável em 18/12/2026.
- O número precisa ser igual ao da lista, não só estar contido nele. A espera pela tabela agora é real: antes, uma
  tabela lenta virava "não achei".
- **Efeito esperado:** as execuções que antes caíam em outra guia passam a aparecer como erro para a equipe resolver.
- Testado em tela simulada (guia na lista, fora da lista, sem número, tabela atrasada, número parecido), **não no
  portal**.

### Unimed: guia que o portal não confirmou ia para o CRM como aprovada
**Arquivos:** `unimed-mvp-final/src/{finalizar,autorizacao,types}.ts`, `DOCUMENTACAO_ROBO.md`
- Caso: uma paciente com duas guias pedidas em 17 e 18/12. As duas estão no CRM, mas não
  existem na Unimed. Os dois jobs estão como sucesso/APROVADO e **sem senha**.
- Causa: quando a tela "Operação realizada com sucesso" não aparecia em 5s, o robô lia o número no campo
  `#NR_GUIA` do formulário (ou num regex solto) e declarava APROVADO. Esse campo é só uma **reserva** que o SGU faz
  ao abrir o formulário. As recusas que não estão na lista de padrões de erro passavam direto, por exemplo
  "EXCEDEU O LIMITE DE SESSÕES DE PSICOTERAPIA" e os contatos do beneficiário (conferido no dump de 03/09).
- Agora só é sucesso com a tela de sucesso, esperada até 40s. Sem ela, o job falha com `GUIA_NAO_CONFIRMADA`:
  nada vai para o CRM, e a mensagem traz a faixa vermelha e manda conferir em Consulta Solicitações antes de repetir.
- Se a leitura da situação falhar na tela de sucesso, a guia fica EM_ANALISE, como já dizia esta documentação.
  Antes ficava APROVADO.
- A sequência de passos no portal não muda. Testado com a tela real de recusa (dump de 03/09), **não com uma guia
  nova no portal**.
- Não está resolvido: o que o portal mostrou nesse caso. O print `sucesso_<número>.png` está no PC que rodou
  o job, em `C:\Robo-Unimed\unimed-mvp-final\screenshots\`.

## 16/12/2026

### Unimed: código novo da Terapia ABA (2250005286) e fim do antigo em 31/12
**Arquivos:** `unimed-mvp-final/src/utils/codigoAba.ts` (novo, + teste), `unimed-mvp-final/src/{types,validacao,procedimento}.ts`,
`unimed-mvp-final/src/execucao/preparar_execucao.ts`, `servidor-local/src/codigoAba.ts` (novo, + teste),
`servidor-local/src/{executor,executor-sessao,types}.ts`, os dois `package.json`, `DOCUMENTACAO_ROBO.md`, `FLUXOS_NEGOCIO.md`
- Em dezembro de 2026 o robô pede e executa com os dois códigos. De 01/01/2027 em diante recusa o antigo
  (`2250005103`), no pedido e na execução, com `CODIGO_ABA_ANTIGO` e a explicação para a colaboradora.
- Na execução ele confere duas vezes: pelo código da guia no CRM, antes do portal, e pelo código na tela da guia aberta.
- Se o portal não reconhecer o código novo, para sem gerar guia. Antes só avisava no log.
- A guia da Unimed passa a ser gravada com o código autorizado. SC Saúde e Casacaresc não mudam.
- **Ordem:** SQL 436 no banco → merge no CRM → merge aqui → fechar e abrir o `iniciar.bat` em cada PC. Com o robô
  novo e sem a 436, a guia é autorizada na Unimed e não entra no CRM.
- Testado em tela simulada, **não no portal**: falta uma guia real com o código novo e conferir no log o campo
  `código do procedimento na guia aberta` (só aparece a partir de 01/01).

### Unimed: renovação de janeiro abre em 21/12
**Arquivos:** `unimed-mvp-final/src/utils/ciclo.ts` (novo, + teste), `unimed-mvp-final/src/{autorizacao,finalizar}.ts`,
`servidor-local/src/ciclo.ts` (novo, + teste), `servidor-local/src/executor.ts`, os dois `package.json`,
`DOCUMENTACAO_ROBO.md`, `FLUXOS_NEGOCIO.md`
- Pedido da gestão, só para dezembro de 2026: de 21/12 em diante a renovação da Unimed já sai como guia de janeiro,
  com data de hoje. Sem isso, a guia pedida de 21 a 24/12 nasceria como de dezembro, emitida em 01/12 e vencendo em 07/01.
- A regra "últimos 7 dias" estava repetida em três pontos do robô e um do servidor. Agora é uma função em cada pacote.
- SC Saúde, Casacaresc, GEAP e primeira guia não mudam. A sequência de passos no portal é a mesma.
- **Cada PC precisa fechar e abrir o robô pelo `iniciar.bat` antes de 21/12.** Andar junto com o PR do CRM.

## 08/12/2026

### Checagem da Casacaresc em segundo plano
**Arquivos:** `robo-casacaresc/robo.py`, `DOCUMENTACAO_ROBO.md`
- A checagem de 4 em 4 horas das guias em análise abria o navegador no meio da tela de quem usava o PC. Agora abre escondida, como a checagem da Unimed. A autorização continua visível (conferência humana).

### Campo GEAP_SENHA pronto nos .env
**Arquivos:** `iniciar-servidor.bat`, `DOCUMENTACAO_ROBO.md`
- O `git pull` não mexe no `.env`, então os PCs antigos não tinham a linha da GEAP. Agora o início do servidor acrescenta `GEAP_SENHA=""` em `servidor-local\.env` e `unimed-mvp-final\.env` quando falta (nunca sobrescreve). A senha continua fora do GitHub.

### GEAP liberado para todos os PCs (merge da branch `feat/robo-geap-execucao`)
**Arquivos:** `configurar-geap.bat`, `configurar-geap.ps1` (novos), `DOCUMENTACAO_ROBO.md`

O robô GEAP já fez a execução de ponta a ponta (guia, lote, envio, recibo Aceito, anexo). O código chega em
todos os PCs pelo git pull; só entra no portal onde a senha foi gravada com o `configurar-geap.bat` (grava
`GEAP_SENHA` entre aspas, por causa do "#", em UTF-8 sem BOM, nos dois `.env`). Sem a senha o PC segue igual e
o trabalho GEAP para no login com aviso. Os interruptores `VERIFICACAO_AUTOMATICA` e `SOMENTE_GEAP` vêm
desligados por padrão: nada muda nos robôs Unimed, SC Saúde e Casacaresc da recepção.

## 04/12/2026

### GEAP: anexo em PDF parava esperando a miniatura
**Arquivos:** `unimed-mvp-final/src/geap/{faturamento,seletores}.ts`

O sexto teste real (guia em foto) concluiu de ponta a ponta. No trabalho seguinte a guia era PDF: o arquivo
subiu (cartão com o sinal verde), mas o Dropzone não faz miniatura de PDF e renomeia o arquivo, e o robô parou
em "a miniatura não apareceu" antes do Processar (nada foi gravado). Agora a confirmação é o cartão do arquivo
com `dz-success` (sem `dz-error`); se o portal recusar, a mensagem de erro do Dropzone vai junto.

### GEAP: sexto teste real — recibo Aceito; anexo parou em "Conta"
**Arquivos:** `unimed-mvp-final/src/geap/{faturamento,seletores}.ts`

O recibo saiu Aceito. No Anexo Conta Médica o robô escolheu referência e NR, mas não achou a conta. Os campos
agora são achados pelos ids (`#dropReferencia`, `#dropNr`, `#dropConta`, `#dropTipoAnexo`, `#txtAnexoDesc`) e,
no NR e na conta, o robô espera a opção certa chegar na lista antes de escolher. Conferido no portal só
preenchendo as listas (sem anexar e sem Processar): 12/2026, NR = protocolo, conta = nº da guia, AUTORIZAÇÃO PRÉVIA.

### GEAP: sexto teste real — lote ENVIADO (protocolo gravado); recibo não achava o "Executar"
**Arquivos:** `unimed-mvp-final/src/geap/{faturamento,seletores}.ts`

Com a correção do envio, o lote foi enviado e o protocolo gravado. Na 2ª via de recibo o protocolo foi achado
(paginando) e marcado, mas o botão `<button id="btnExecutar">` (texto + ícone) não era reconhecido pelo nome.
Agora o robô usa o id e espera o botão aparecer. Testado de verdade (a 2ª via só mostra o recibo): "Aceito",
sem erros.

### GEAP: sexto teste real (retomada) — lote gerado; enviar_lote leu a tabela cedo demais
**Arquivos:** `unimed-mvp-final/src/geap/{faturamento,seletores}.ts`

A retomada achou a guia ("Digitação Concluída"), pulou o Finalizar e gerou o lote. No envio, o "Executar" da
aba Pesquisar Remessas recarrega o quadro inteiro e a tabela foi lida no meio do carregamento (página vazia):
"O lote não apareceu como Liberado para Emissão". Agora o robô preenche o "Nº Lote" da pesquisa, confere que
achou o "Executar" e espera a linha do lote aparecer (até o tempo de navegação). Conferido só olhando no
portal: lote achado "Liberado para Emissão" com o botão Enviar, sem clicar.

### GEAP: retomada — o robô conclui de onde parou, sem criar guia nova
**Arquivos:** `unimed-mvp-final/src/geap/{retomada,executar,tipos,seletores,regras.test}.ts`, `servidor-local/src/geap-executor.ts`

A gestão pede a retomada no CRM (coluna `retomar`, migration 424 do CRM). O servidor só aceita job com número de
guia quando `retomar` é verdadeiro, e zera a coluna ao pegar o job. O robô acha a guia existente na "Pesquisa
Guia" (uma situação por vez, porque o filtro não tem "todas"), finaliza se ainda estiver "Em Digitação", pula
se já estiver "Digitação Concluída" e para sem mexer em qualquer outra situação. Depois gera o lote só se não
houver lote, envia só se não houver protocolo, e faz recibo e anexo. Conferido só olhando no portal: a guia do
quinto teste foi achada como "Digitação Concluída". Novo teste `situacaoDaLinha`.

### GEAP: quinto teste real — guia salva e FINALIZADA; gerar lote parou no Intercâmbio
**Arquivos:** `unimed-mvp-final/src/geap/{faturamento,seletores,tabelas}.ts`

A guia passou por Salvar e Finalizar (apareceu na Nova Remessa do Lote de Faturamento). O `gerar_lote` parou em
"Não achei a opção certa em Intercâmbio": é um par de botões de opção (`chkIntercambio_0` = Não, já marcado), não
select. Agora o robô só garante o "Não". E o leitor de tabelas recusava cabeçalho com a caixa "selecionar tudo"
(a Nova Remessa tem): passa a aceitar caixa de marcar no cabeçalho. Conferido contra o HTML real (offline): acha a
linha da guia e marca só a caixa dela.

---

## 03/12/2026

### GEAP: quarto teste real — guia SALVA, Finalizar quebrou no servidor do portal
**Arquivos:** `unimed-mvp-final/src/geap/{guia,regras,executar}.ts`, `unimed-mvp-final/src/geap/regras.test.ts`, `DOCUMENTACAO_ROBO.md`

O robô clicou em Salvar (guia criada na GEAP, "Em Digitação"; número gravado no job na hora) e, no Finalizar, o
portal respondeu "Server Error ... Input string was not in a correct format" em
`ContratadoExecutanteUC.GetBind` (Convert.ToInt32). A barra envia o formulário inteiro (`AcaoToolBar(n)`: 3 Salvar,
5 Executar, 7 Finalizar). Olhando a guia salva (só leitura, pela aba Pesquisa Guia), os campos do Executante estão
cheios e numéricos (códigos ocultos e CNES) — o valor vazio é do estado que o servidor guarda entre envios; o
campo 29 fica desligado (não é enviado). Sem testar Finalizar: o robô espera a página assentar e confere os campos
numéricos do Executante antes de clicar (vazio = não clica, diz qual); grava print/HTML de depois de salvar
(`geap-<job>-apos-salvar`); a página "Server Error" vira mensagem curta com o ponto que quebrou
(`resumirErroServidor`, testada).

---

### GEAP: terceiro teste real — "__name is not defined" dentro do navegador (tsx)
**Arquivos:** `unimed-mvp-final/src/geap/executar.ts`, `unimed-mvp-final/package.json`, `DOCUMENTACAO_ROBO.md`

"Tentar de novo" parou de novo em `salvar_guia` sem clicar (**guia NÃO criada**, nº vazio). O ensaio achava o
ícone porque rodava com ts-node; o servidor abre o robô com **tsx** (esbuild), que embrulha funções com nome em
`__name(...)` — ajudante que não existe dentro do navegador. Toda função mandada por `evaluate()` com função
interna nomeada quebrava ("ReferenceError: __name is not defined"; reproduzido com tsx). Corrigido com
`context.addInitScript` que define um `__name` neutro em toda página e iframe. O `npm run geap:ensaio` passa a
rodar com o tsx do servidor (igual ao job real). Confirmado: Salvar e Finalizar achados sob tsx, nada clicado.

---

### GEAP: segundo teste real parou em salvar_guia — padrões da barra estavam quebrados
**Arquivos:** `unimed-mvp-final/src/geap/{seletores,portal,guia,executar}.ts`, `unimed-mvp-final/src/geap/regras.test.ts`, `DOCUMENTACAO_ROBO.md`

O segundo job real preencheu e conferiu a guia e parou em `salvar_guia` com "Não achei o ícone de salvar": **a guia
NÃO foi salva** (o robô para antes de clicar quando não acha o ícone; o "Nº Guia no Prestador" estava vazio no
HTML do erro). Causa: os padrões `BARRA.salvar/finalizar/executar` em `seletores.ts` tinham o caractere de controle
backspace (^H) no lugar de `\b` (escape errado num script, commit 5a089dc) e nunca casavam — o Finalizar e o
Executar do lote parariam igual. Corrigido, com teste que confere os títulos reais e que não há caractere de
controle. Também: a barra é procurada de novo pelo nome do iframe (e nos outros iframes) se o portal a trocar;
sem a mensagem de sucesso no salvar/finalizar, o texto do painel de inconsistências e o último aviso do portal
entram no erro; o ensaio diz se acharia Salvar e Finalizar (sem clicar) e, com `GEAP_DEBUG_ICONES=true`, lista
os ícones de cada iframe. Confirmado no ensaio: Salvar e Finalizar achados, nada clicado.

---

### GEAP: primeiro teste real parou no campo 4 — data no futuro barrada antes do portal
**Arquivos:** `unimed-mvp-final/src/geap/{regras,portal,executar}.ts`, `unimed-mvp-final/src/geap/regras.test.ts`, `DOCUMENTACAO_ROBO.md`

Primeiro job real parou em `criar_guia`: "4 - Data da Autorização não ficou preenchido". Reproduzido no ensaio
(nada salvo): o portal responde "Data inválida. A data não deve ser superior ao dia de hoje." e apaga o campo —
a guia veio do CRM com data da autorização em 2027 (leitura errada da foto). Com a data trocada só no ensaio, o
campo 5 foi recusado com "Senha cancelada." (senha da guia cancelada na GEAP ou lida errada). Mudanças: o robô
barra antes de abrir o navegador data da autorização, da solicitação ou de sessão depois de hoje (Brasília), com
mensagem do que conferir; quando o portal recusa um campo com aviso, o texto do aviso entra na mensagem de erro
("O portal avisou: ..."); prefixo "Dados da guia com problema". Nada muda no servidor: o robô é aberto de novo a
cada job, então o código novo vale no próximo job sem reiniciar.

---

### Servidor: chaves para PC de teste (VERIFICACAO_AUTOMATICA e SOMENTE_GEAP)
**Arquivos:** `servidor-local/src/{config,index,senha-versao}.ts`, `servidor-local/.env.example`, `DOCUMENTACAO_ROBO.md`

Para o primeiro teste real da GEAP num PC sem a senha real da Unimed. `VERIFICACAO_AUTOMATICA=false` não
inicia o cron de 4h (que entra no portal da Unimed) e o log avisa na subida. `SOMENTE_GEAP=true` pula a
checagem da versão da senha da Unimed (que fechava o servidor por falta do `.senha-versao` neste PC) e
recusa com 403 as rotas dos robôs Unimed, SC Saúde e Casacaresc. Padrões (`true` e `false`) deixam os PCs
da recepção exatamente como estavam. O auto-reset de jobs travados continua (só mexe no banco). `/health`
mostra `verificacao_automatica` e `somente_geap`.

---

### GEAP: colunas do erro com os nomes do banco (erro_passo, erro_mensagem)
**Arquivos:** `servidor-local/src/geap-executor.ts`, `DOCUMENTACAO_ROBO.md`

O servidor gravava `passo_erro` e `mensagem_erro`, que não existem em `geap_execucao_jobs` (o CRM criou
`erro_passo` e `erro_mensagem`): o UPDATE de "pegar o job" era recusado e o job nunca rodava. Trocado em todos
os lugares. Conferido com a seção 5 do contrato do CRM: o servidor também deixou de gravar `tentativa` (o
gatilho do CRM soma sozinho) e passou a gravar `pego_em`.

### GEAP: ensaio no portal real preencheu a guia inteira (total 198,00)
**Arquivos:** `unimed-mvp-final/src/geap/{portal,seletores,guia,faturamento,executar,login,config,tabelas}.ts`,
`unimed-mvp-final/src/geap/regras.test.ts`, `servidor-local/src/config.ts`, `DOCUMENTACAO_ROBO.md`

Ensaio com uma guia real (típica, 3 datas) parou antes do disquete com todos os campos certos e o 65 - Total
Geral = 198,00. Ajustes que o portal pediu: telas de Digitação TISS em iframe (`principal2`) com a barra em
outro iframe (`toolbarMvcToAsp`); abertura pelo link do menu (`data-href`); ids reais dos campos e das linhas
de execução; CBO conferido pelo campo do nome; quantidade "1" que o portal formata como "1,00"; login que fica
em "Entrando..."; senha com "#" precisa de aspas no .env (robô recusa e servidor avisa); Edge quando o Chromium
do Playwright não está instalado; dump grava o HTML de cada iframe. Passos 3 a 8 ainda sem teste no portal.

### GEAP: robô de execução de guias SP/SADT (em teste, branch feat/robo-geap-execucao)
**Arquivos:** `unimed-mvp-final/src/geap/*` (novo), `unimed-mvp-final/src/index.ts` (comando `geap-executar`),
`unimed-mvp-final/package.json` (`geap:ensaio`, `test:geap`), `unimed-mvp-final/ensaio/payload.exemplo.json`,
`servidor-local/src/{geap-executor,geap-regras,geap-regras.test}.ts` (novos), `servidor-local/src/{index,config}.ts`,
`servidor-local/package.json` (`test`), `.env.example` dos dois, `.gitignore`, `DOCUMENTACAO_ROBO.md`

Novo `POST /geap/executar {jobIds}` para a tabela `geap_execucao_jobs` do CRM. O robô digita a guia com uma
linha por sessão, salva, finaliza, gera e envia o lote, confere o recibo e anexa a foto da guia. Trava
anti-duplicação (job com número de guia não roda), números gravados na hora, um job por vez. `GEAP_SENHA`
opcional: só o robô GEAP exige. Modo ensaio para antes do disquete. Robôs Unimed, SC Saúde e Casacaresc sem
mudança. Detalhes na seção 11 da documentação.

---

## 19/11/2026

### Casacaresc: guia aprovada depois sai com os dados certos; PC sem senha nao trava a checagem
**Arquivos:** `robo-casacaresc/robo.py`, `servidor-local/src/{casacaresc-verificador,casacaresc-job,verificador}.ts`,
`DOCUMENTACAO_ROBO.md`

Caso real: uma guia autorizada ficou parada em analise porque a checagem de 4h rodava num PC
sem a senha do portal Casacaresc, que gravava erro e nao consultava nada. Agora esse PC pula a checagem
(`SEM_SENHA`, nada gravado). Quando a guia aparece Autorizada, o robo abre a guia e le data da
autorizacao, validade e quantidade; o servidor grava na guia (antes so trocava status e numero) e a
guia vira `ativa`, o que tira o paciente da Renovacao. O botao manual devolve a situacao. Detalhes na
secao 10.1.

---

### Casacaresc: resumo do TEA/ABA dava RESUMO_DIVERGENTE
**Arquivos:** `robo-casacaresc/robo.py`, `DOCUMENTACAO_ROBO.md`

Pedido TEA/ABA (`2250005286`) parava no resumo com "procedimento nao aparece no resumo": a conferencia
procurava a linha do item pelo texto "psicoterapia"/"sess", que so existe na sessao tipica. Agora acha a
linha pelo codigo do procedimento (so linhas sem tabela dentro); o texto fica como reserva. A
quantidade continua sendo conferida na mesma linha. Nada foi autorizado no pedido que falhou.

---

## 18/11/2026

### Casacaresc: codigo do TEA/ABA corrigido para 2250005286
**Arquivos:** `servidor-local/src/casacaresc-job.ts`, `DOCUMENTACAO_ROBO.md`

O codigo da sessao atipica (TEA/ABA) estava `225000286` (faltava um digito). O certo no portal da
Casacaresc e `2250005286`. Sessao tipica (`50000470`) nao muda.

---

## 17/11/2026 (noite, 13)

### Casacaresc: guia em analise e checagem de 4 em 4 horas
**Arquivos:** `robo-casacaresc/robo.py`, `servidor-local/src/{casacaresc-verificador,verificador,executor,types}.ts`,
`.gitignore`, `DOCUMENTACAO_ROBO.md`

Pedido da operacao: guia Casacaresc em analise e conferida a cada 4h, sem prazo, ate Autorizada ou
Negada, e o CRM bloqueia novo pedido enquanto isso. O robo consulta a Pesquisa de Guias pelo No Guia
Prestador (desde a data da solicitacao) e le Situacao + No Guia Operadora; isso vale tambem logo
depois de autorizar. Detalhes na secao 10.1 da documentacao.

---

## 17/11/2026 (noite, 12)

### Casacaresc: espera o portal processar a guia
**Arquivos:** `robo-casacaresc/robo.py`

Primeira autorizacao automatica (Andreia) mostrou o motivo de nao ter numero no CRM: depois do
Autorizar o portal responde "Guia enviada para processamento... aguarde nesta pagina para ver o
resultado" e o robo lia a tela nesse instante. Agora espera ate `PROCESSAMENTO_MIN` (5) minutos o
aviso sumir. Le o "No Guia Prestador" (formato do resumo). Sem palavra clara de desfecho, ou ainda
processando, a guia vai como EM_ANALISE (nunca mais "aprovada" por palpite).

---

## 17/11/2026 (noite, 11)

### Verificacao de guias em analise ignora a Casacaresc
**Arquivos:** `servidor-local/src/verificador.ts`

O cron de 4h consulta guias em analise no portal da Unimed. Guia Casacaresc em analise fica de fora:
consultar no portal errado daria "nao encontrada". Unimed e SC Saude sem mudanca.

---

## 17/11/2026 (noite, 10)

### Casacaresc: robo autoriza sozinho e grava a guia no CRM
**Arquivos:** `robo-casacaresc/robo.py`, `servidor-local/src/{executor,types}.ts`, `DOCUMENTACAO_ROBO.md`

Pedido da operacao depois do primeiro teste bem-sucedido: tirar a conferencia humana. O robo clica em
Autorizar quando o resumo bate com o pedido (diferenca = NAO autoriza, `RESUMO_DIVERGENTE`), le o
recibo (numero, senha, data da autorizacao, validade, quantidade autorizada) e o servidor grava a
guia no CRM com esses dados; o que nao for lido cai no padrao (hoje / +60 dias / quantidade pedida) e
vira recado na guia. Depois do clique nunca devolve falha, para ninguem pedir de novo e duplicar.

---

## 17/11/2026 (noite, 9)

### Casacaresc: quantidade nao era trocada no procedimento
**Arquivos:** `robo-casacaresc/robo.py`

Teste real parou no passo do procedimento ("Locator.wait_for: Timeout") sem trocar a quantidade: o
item escolhido ("50000470 | Sessao de ...") nao e um texto solto como o robo procurava. Agora um script
na pagina acha o item pelo texto OU pelo valor do campo, marca o primeiro campo visivel depois dele
(a quantidade) e o robo preenche e confere que o valor ficou certo. No erro, alem do print, o robo
salva o HTML da pagina em `resultados/prints/` (so no PC, fora do git) para diagnostico.

---

## 17/11/2026 (noite, 8)

### Casacaresc: CBO escolhido pelo codigo 251510
**Arquivos:** `robo-casacaresc/robo.py`, `robo-casacaresc/.env.exemplo`

Primeiro teste real parou em "Nao achei o CBO de psicologo clinico": o nome com acento vinha
corrompido do `.env` (PowerShell 5 le o arquivo como ANSI). Agora o robo procura a opcao pelo codigo
`251510` e espera ate 20s as opcoes carregarem depois de escolher o psicologo. Solicitante: so digita
o nome e aperta Enter (sem lupa); se o Enter ja abrir o modal de busca, segue nele. O print do erro
passou a ser tirado antes de fechar o navegador (antes saia `screenshot_path: null`).

---

## 17/11/2026 (noite, 7)

### Casacaresc: Python instalado de verdade nos PCs que nao tem
**Arquivos:** `robo-casacaresc/preparar.bat`

O fix anterior nao instalava: `where python` achava o atalho da Microsoft Store (WindowsApps), que
existe mas nao roda nada, e o preparo achava que ja havia Python. Agora cada candidato (`py -3`,
`python`, pastas padrao) e testado rodando `import sys`. Sem Python, instala por winget e, se nao
der, baixa o instalador oficial (3.12.8, escopo do usuario, sem admin). Mostra o progresso na tela.

---

## 17/11/2026 (noite, 6)

### Casacaresc: "spawn py ENOENT" no primeiro pedido real
**Arquivos:** `robo-casacaresc/preparar.bat`, `servidor-local/src/{casacaresc-job,executor}.ts`, `DOCUMENTACAO_ROBO.md`

O PC nao tinha Python e o servidor tentou chamar `py` do PATH. Agora o `preparar.bat` instala o
Python sozinho (winget, escopo do usuario) quando falta e grava o caminho em `.python-path`; o
servidor nunca mais chama `py` do PATH e, sem Python, recusa o job com `PYTHON_AUSENTE` e a instrucao
de reabrir o `iniciar.bat`.

---

## 17/11/2026 (noite, 5)

### Inicio mostra os planos atendidos
**Arquivos:** `iniciar-servidor.bat`, `robo-casacaresc/preparar.bat`

O `iniciar.bat` passou a abrir com o cabecalho "Planos atendidos: Unimed, SC Saude, Casacaresc" (e no
titulo da janela). As mensagens do preparo falam em "plano Casacaresc", nao em "robo Casacaresc",
para ninguem achar que o robo Unimed foi trocado. So texto, sem mudanca de comportamento.

---

## 17/11/2026 (noite, 4)

### Casacaresc: guia vale 60 dias a partir da autorização
**Arquivos:** `servidor-local/src/executor.ts`, `DOCUMENTACAO_ROBO.md`

Regra da operação: a guia Casacaresc vale 60 dias corridos. O servidor grava `data_emissao` = dia da
autorização e `data_validade` = +60 dias, em vez do ciclo mensal da Unimed. Unimed e SC Saúde sem mudança.

---

## 17/11/2026 (noite, 3)

### Casacaresc ligado ao CRM: o robô só recebe dados do CRM
**Arquivos:** `robo-casacaresc/*`, `servidor-local/src/{operadora,config,executor,casacaresc-job}.ts`,
`iniciar-servidor.bat`, `DOCUMENTACAO_ROBO.md`, `.gitignore`

Pedido da operação: nada de planilha, os dados entram só pelo CRM. O servidor reconhece o plano
Casacaresc e dispara o robô Python; o robô preenche, para no resumo e espera uma pessoa clicar em
Autorizar; o resultado volta pro CRM pelo mesmo caminho da Unimed/SC Saúde.

Corrige também um risco: um job de plano Casacaresc caía no default `unimed` e ia pro portal errado.
Vale em todo PC que abrir o `iniciar.bat` (sem flag de habilitação, decisão do responsável). A senha
do portal é pedida uma vez por PC pelo `robo-casacaresc/preparar.bat`. Detalhes na seção 10 da
DOCUMENTACAO_ROBO.md.

---

## 17/11/2026 (noite, 2)

### CASACARESC: robo nao clica mais em Autorizar
**Arquivos:** `robo-casacaresc/robo.py`, `robo-casacaresc/.env.exemplo`, `robo-casacaresc/LEIA-ME.txt`

Pedido da operacao: conferencia humana obrigatoria. O robo preenche a guia, para no resumo e espera
a pessoa conferir e clicar em Autorizar no portal; ENTER segue pro proximo paciente, P pula.
Divergencias do resumo sao avisadas na tela. `MODO_TESTE` foi removido.

---

## 17/11/2026 (noite)

### Novo robo: autorizacao de guias SP/SADT da CASACARESC
**Arquivos:** `robo-casacaresc/*` (novo), `.gitignore`, `LEIA-ME.txt`

Robo separado (Python + Playwright, roda no Edge) que pede autorizacao de psicoterapia no portal
Benner Conecta da CASACARESC a partir de uma planilha local (`pacientes.xlsx`). Fica neste
repositorio para pegar carona na atualizacao automatica: o `iniciar.bat` da raiz e o
`robo-casacaresc/iniciar.bat` fazem `git pull` do repositorio inteiro, entao abrir qualquer um dos
robos atualiza todos. Nao mexe em nada do robo Unimed/SC Saude.

Dados de pacientes (`pacientes.xlsx`, `resultados/`) e o login do navegador (`perfil_navegador/`)
ficam fora do git: repositorio publico.

---

## 17/11/2026 (tarde)

### Guia do SC Saúde que vai para análise agora chega ao CRM para conferência
**Arquivos:** `unimed-mvp-final/src/scsaude/{finalizar,tipos}.ts`,
`unimed-mvp-final/src/index.ts`, `servidor-local/src/{executor,types}.ts`

Pedido da operação: se uma guia do SC Saúde ficar em análise, ela tem que ser entregue para
alguém conferir depois — o robô não consulta guia em análise naquele portal.

Três buracos no caminho, todos fechados:

**1. O caminho que roda de verdade não detectava análise.** A conferência manual é o padrão
(`conferenciaManual`), e o laço de espera dela só procurava "Guia Capturada" e "Guia Negada".
Uma guia que fosse para auditoria deixava o robô girando até estourar os minutos e devolvia
`CONFERENCIA_NAO_CONCLUIDA` — a guia existia na operadora e o CRM não ficava sabendo. O ramo de
análise que existia estava só no caminho automático, que **não é o que roda**.

**2. Análise era tratada como erro.** O ramo automático devolvia `sucesso: false` com
`GUIA_EM_ANALISE`. Mas análise é o caminho NORMAL do ABA (`13107208`, SCSAUDE_PORTAL.md 13.1):
isso encheria o CRM de alarme falso em todo pedido atípico. Agora é sucesso com
`situacao: EM_ANALISE` — o mesmo estado que a Unimed já produz, que faz a guia nascer com
`status = em_analise` e o job com `sucesso_em_analise`.

**3. O resultado do SC Saúde não casava com o contrato que o servidor lê.** O adaptador fala a
língua do portal dele (`senha`, `comprovante_path`, situação `AUTORIZADA`); o `executor.ts` lê
`senha_autorizacao`, `screenshot_comprovante_path`, situação `APROVADO` — ele nasceu para a
Unimed. **A senha e o comprovante se perdiam em silêncio.** Entrou um tradutor explícito na
saída do comando `scsaude`.

**Como a situação é reconhecida, sem cair em armadilha:** o texto "Em análise" sozinho não
serve — ele está no filtro de situação, visível antes de qualquer envio. O marcador é o botão
*Solicitar Autorização* ter sumido **e** a tela mostrar um estado de análise. Enquanto o botão
estiver lá, a pessoa ainda está conferindo.

**Os quatro estados que não são espera** (aguardando justificativa, aguardando documentação,
aguardando retorno, perícia) entram como `EM_ANALISE` mas com recado dizendo o que fazer —
tratar tudo como "em análise" faria a clínica esperar por algo que nunca chega sozinho.

O número da guia é lido por rótulo e **pode vir nulo**: essa tela nunca rodou de verdade, só
foi vista em modo somente-leitura. Sem número, o recado manda procurar pelo beneficiário. Não
se inventou seletor.

**Verificado:** `npm run verifica-scsaude` roda o classificador contra oito telas sintéticas,
montadas do que o mapeamento registrou — formulário antes de enviar, a armadilha do filtro,
guia em análise, os três "aguardando", perícia, capturada e negada. Oito de oito.

De quebra, o servidor parou de mandar "ATUALIZE aquela máquina" quando um job do SC Saúde dá
certo: aquele aviso é sobre o ciclo mensal da Unimed, que não existe no SC Saúde.

**O que NÃO foi feito:** o robô não acompanha a guia depois. Ninguém volta ao portal para ver
se a auditoria decidiu — a entrega é para uma pessoa, e o CRM precisa de uma tela que liste as
guias em `em_analise`.

---

## 17/11/2026

### O robô lia um atributo do HTML e chamava de erro da tela
**Arquivo:** `unimed-mvp-final/src/finalizar.ts`

O dump de uma guia que falhou 4 vezes seguidas (17/11, beneficiário de carteira 0027) mostrou o
campo `NM_PROFISSIONAL` **preenchido** — e mesmo assim o robô gravou "O valor do campo Nome do
profissional solicitante é obrigatório".

A causa: os padrões de erro rodavam contra `page.content()`, o HTML cru. O SGU carrega em cada
campo obrigatório um atributo com o texto do erro que ele mostraria se o campo estivesse vazio:

```html
<input name="NM_PROFISSIONAL" value="GIOVANNA ..."
       msg-required="O valor do campo Nome do profissional solicitante é obrigatório.">
```

Esse atributo está lá **sempre**. Então `/valor do campo .* obrigat/` casava sempre, e qualquer
falha nessa tela virava "campo obrigatório" — com um pedaço de HTML no lugar da mensagem. É
exatamente o que está gravado nos 24 jobs:
`" name="NM_PROFISSIONAL" id="NM_PROFISSIONAL" readonly="" maxlength="255"...`.

O erro real daquela guia estava na faixa vermelha, que o robô nunca leu: **"Erro na comunicação
com o servidor de validação. Ocorreu uma exceção na comunicação com o Autorizador."**

Agora lemos `td.MagnetoErrorDataTD` — o marcador que o próprio JS do portal usa
(`$('.MagnetoErrorDataTD').is(":visible")`) — e, sem faixa, o `innerText` da página. Nunca o
HTML cru. Medido contra a tela real:

```
page.content()     -> casa "campo obrigatorio": true    (com o campo PREENCHIDO)
faixa / innerText  -> casa "campo obrigatorio": false
faixa / innerText  -> casa "Autorizador":       true
```

A mensagem que vai para o banco passou a ser a faixa inteira: exatamente o que a colaboradora
lê na tela.

### E a hipótese do intercâmbio também caiu
A colaboradora avisou que carteiras com aquela numeração são autorizadas normalmente. Confere:
o prefixo 0027 tem **53 guias aprovadas em 60 dias**, a mais recente na véspera. O médico
solicitante também não é o eixo — 4 aprovações com o mesmo CRM.

Então a causa do `AUTORIZADOR_INDISPONIVEL` segue **desconhecida**. O que os dados mostram é
que falhas opacas iguais a essa já se resolveram sozinhas: a mesma paciente falhou em 10/11 e
duas vezes em 12/11, e passou na terceira tentativa, 14:19 do mesmo dia. A mensagem do robô foi
ajustada para dizer isso — vale repetir, conferindo antes se a guia já existe — em vez de
afirmar causa.

### Sobre o commit anterior de hoje: a premissa estava errada
Eu tinha atribuído as 24 falhas à ordem das garantias (`garantirSolicitantePreenchido` rodando
antes de `garantirProfissionalExecutante`). Não era isso — eram essas classificações falsas. A
repetição das garantias antes do clique **fica**, porque são idempotentes e custam quase nada,
mas como precaução, não como conserto de bug medido. O comentário no código foi corrigido.


### Protíamos o campo do médico e, logo depois, fazíamos o que o desprotege
**Arquivo:** `unimed-mvp-final/src/finalizar.ts`

O erro mais frequente do robô nos últimos dias era o portal recusando com **"O valor do campo
Nome do profissional solicitante é obrigatório"** — **24 casos em 7 dias**, o mais recente
hoje às 14:43. Mais 14 casos do nosso próprio aviso "SGU apagou o medico".

A proteção de 25/09 (`garantirSolicitantePreenchido`) estava no lugar e funcionando. O
problema era *onde* ela rodava:

```
garantirSolicitantePreenchido()      <- re-preenche o médico
garantirIndicacaoClinicaPreenchida()
garantirProfissionalExecutante()     <- preenche data, troca o psicólogo -> SGU recarrega o
                                        bloco de cima e apaga o médico
clica "Finalizar e Gerar guia"       <- campo vazio
```

Mexer no executante é justamente o tipo de interação que dispara o recarregamento que limpa
`NM_PROFISSIONAL`. Ou seja: a proteção acontecia e, uma linha depois, era desfeita por nós
mesmos.

As duas garantias passaram a ser repetidas **imediatamente antes do clique**, já com o dedo no
botão. Ambas saem na hora quando o campo já está certo, então o custo é próximo de zero e a
janela entre proteger e clicar fecha.

### `AUTORIZADOR_INDISPONIVEL`: reconhecido, mas sem diagnóstico inventado
**Arquivo:** `unimed-mvp-final/src/finalizar.ts`

Uma colaboradora mandou print da tela "Erro na comunicação com o servidor de validação —
Ocorreu uma exceção na comunicação com o Autorizador. Favor entrar em contato com o
administrador do sistema."

**O que é certo:** o Autorizador é o serviço externo que o SGU *chama* para validar a guia.
Essa tela diz que a chamada estourou — não é erro de preenchimento nosso. O robô não
reconhecia o padrão: caía nos padrões genéricos e virava `FINALIZACAO_FALHOU` ("portal
rejeitou a finalização"), que manda a pessoa conferir cadastro, médico e CID à toa. Agora o
padrão é o **primeiro** da lista, justamente para vencer os genéricos.

**O que eu afirmei errado, e corrijo aqui:** escrevi que era "o Autorizador da Unimed fora do
ar" e que bastava repetir mais tarde. A colaboradora conferiu e **o portal estava funcionando
normalmente**. As duas coisas não se contradizem — uma chamada de validação pode estourar para
uma guia com o resto do portal de pé —, mas eu tinha exatamente uma evidência (o print) e
nenhum job no banco com essa mensagem. Era diagnóstico inventado.

A mensagem do robô passou a dizer só o que se sabe: a validação externa falhou, não é
preenchimento, pode ser específico desta guia. E **não** manda esperar: manda conferir se a
guia já foi criada antes de repetir (numa exceção do Autorizador o SGU pode deixar a guia
reservada, e repetir às cegas duplica), e abrir chamado se repetir igual.
---

## 29/10/2026

### `isVisible()` não espera — e eu tinha usado como se esperasse
**Arquivos:** `unimed-mvp-final/src/execucao/buscar_e_abrir_guia.ts`,
`unimed-mvp-final/src/scsaude/{portal,login,beneficiario,anexo,finalizar}.ts`

A checagem que entrou ontem (`EXAMES_EM_ABERTO_NAO_ABRIU`) passou a derrubar execuções que
teriam funcionado. A colaboradora disse que o portal estava normal, e estava: **o erro era
meu**.

O log entregou: a sessão inteira durou **6,4 segundos**, com ~2,6s entre a navegação e a
falha. A checagem dizia esperar 15 segundos. Os 15 segundos nunca aconteceram.

**`locator.isVisible()` do Playwright não espera.** Ele checa na hora e devolve `false` se o
elemento ainda não renderizou; o `timeout` que se passa a ele não o faz tentar de novo.
Medido com uma página que renderiza em 2s:

```
isVisible({ timeout: 5000 })  ->  false  em   66ms
waitFor({ visible, 5000 })    ->  true   em 2526ms
```

Quem espera é `waitFor({ state: "visible" })`.

Corrigido no ponto que quebrou e **nos oito pontos do adaptador do SC Saúde onde cometi o
mesmo engano** — esse código nunca rodou contra o portal, então o erro estava lá esperando.
O pior deles era a lista de sugestões do typeahead: ela chega por AJAX e nunca está presente
no instante do último caractere, então **todo typeahead do adaptador falharia sempre** —
médico, contratado e procedimento.

Criado o helper `apareceu(locator, timeout)` em `scsaude/portal.ts`, com a explicação do
porquê. Verificado: espera 2,3s quando o elemento aparece em 2s, e devolve `false` depois do
tempo cheio quando não aparece.

**Os `isVisible()` que sobraram são legítimos** e não foram tocados: são sondagens de "está
aí agora?" sobre tela já renderizada, com timeouts curtos, em código que roda em produção há
meses.

---

## 28/10/2026

### Execução falhava num clique que tinha funcionado
**Arquivos:** `unimed-mvp-final/src/execucao/buscar_e_abrir_guia.ts`

Uma colaboradora reportou `ERRO_DESCONHECIDO` na execução. O log dizia tudo:

```
locator.click: Timeout 5000ms exceeded.
  - performing click action
  - click action done              <- o clique FUNCIONOU
  - waiting for scheduled navigations to finish   <- travou aqui
```

O `click()` do Playwright espera, por padrão, a navegação que ele mesmo dispara — e esse
wait corre dentro do timeout do clique. O clique em *Exames em aberto* tinha **5000ms fixos**,
destoando dos 30s que todos os outros cliques do arquivo usam. Quando o portal demorava mais
que isso, o clique funcionava e mesmo assim lançava timeout.

Pior: a linha seguinte **já** esperava a navegação, com `waitForLoadState` e `.catch()` que
tolera demora. A espera do clique era redundante — e era a única que derrubava o robô.

Agora o clique usa `noWaitAfter: true` e o timeout normal. Quem espera a navegação é a linha
que sempre esperou. O mesmo tratamento foi aplicado aos outros quatro cliques do arquivo, que
tinham o mesmo padrão e só não estouravam por usarem 30s.

Também foi acrescentada uma confirmação de que a tela abriu, com erro próprio
`EXAMES_EM_ABERTO_NAO_ABRIU` e mensagem dizendo que nada foi alterado e que dá para repetir —
em vez do `ERRO_DESCONHECIDO` que não apontava para lugar nenhum.

**Frequência:** rara no geral — 0 ou 1 por dia em ~170 execuções. Mas hoje foram 2 em 6, o
que encaixa com lentidão do portal. O conserto tira a sensibilidade à velocidade do servidor
nesse ponto.

---

## 27/10/2026

### SC Saúde: o robô preenche, a pessoa confere e emite
**Arquivos:** `unimed-mvp-final/src/scsaude/{tipos,config,finalizar,autorizacao}.ts`,
`servidor-local/src/{config,executor}.ts`, `SCSAUDE_PORTAL.md`

Pedido da operação: o robô faz todo o processo mas **não clica em emitir**. Emitir autorização
é irreversível — um dado errado só aparece quando a guia já existe no portal da operadora, e aí
o conserto é manual e caro.

Agora o robô acha o paciente, o médico e o contratado, digita, anexa o pedido — e **para**. A
janela fica aberta com uma mensagem explicando o que fazer. Quem confere decide enviar.

Depois que a pessoa clica, **o robô volta a trabalhar**: espera a tela de Guia Capturada e anota
número, senha e validade. O CRM não fica sem o registro só porque a emissão passou por um
humano.

Detalhes que importam:

- **Manual é o padrão.** Só desliga quem escrever `SCSAUDE_CONFERENCIA_MANUAL=false` de forma
  explícita. O padrão seguro é o que exige gente olhando.
- **`headless` é ignorado em modo manual** — sem janela não há como conferir nem clicar.
- **A janela não é fechada** enquanto o desfecho não está decidido. Fechá-la tiraria a guia
  preenchida da frente da pessoa.
- **O timeout do servidor subiu para 25 minutos** só para o SC Saúde (`SCSAUDE_TIMEOUT_MS`).
  Com os 3 minutos da Unimed, o servidor mataria o robô no meio da conferência.
- Fechar a janela devolve `CONFERENCIA_CANCELADA`, deixando claro que **nada foi enviado** e o
  pedido pode ser refeito sem risco de duplicidade.

### Situações da guia: eram seis, são nove

Lidas direto do filtro do portal. Quatro não estavam mapeadas, e **três delas são pedidos de
ação**, não espera: *Aguardando justificativa técnica do solicitante*, *Aguardando documentação
do prestador* e *Aguardando retorno do prestador*. Também existe *Perícia*. Tratar tudo como
"em análise" faria o robô esperar por algo que nunca vem sozinho.

Mapeadas também as duas telas de lista — `/atendimentos/encaminhados` e `/solicitacoes` — com
seus filtros. Aviso registrado: o `<select>` de situação tem id gerado pelo JSF
(`j_idt257`/`j_idt270`), que **não é estável**; selecionar pela opção, nunca pelo id.

---

## 19/10/2026

### Roteamento por operadora no servidor, com gate por máquina
**Arquivos:** `servidor-local/src/operadora.ts` (novo), `servidor-local/src/scsaude-job.ts`
(novo), `servidor-local/src/executor.ts`, `servidor-local/src/config.ts`, os dois
`.env.example`

O servidor passou a escolher o portal pelo **plano do paciente** (`plano_saude_nome_snapshot`),
e a chamar o robô no subcomando certo: `autorizar` para Unimed, `scsaude` para SC Saúde.
Quem opera abre o mesmo `iniciar.bat` e não escolhe nada.

A comparação do plano é sem acento e sem caixa, porque os nomes no CRM variam ("SC Saúde",
"SC SAUDE", "Plano SC Saúde Servidor"). Plano desconhecido cai em `unimed`, que é o caminho
que o robô sempre fez.

**Gate `SCSAUDE_HABILITADO`.** O `iniciar.bat` puxa da main automaticamente, então manter o
código numa branch não protegeria ninguém — no instante do merge, todas as máquinas recebem.
O isolamento é em tempo de execução: job de SC Saúde em máquina sem a variável é recusado com
`SCSAUDE_NAO_HABILITADO` e uma mensagem que diz o que fazer, em vez de rodar sem credencial e
falhar lá dentro com erro de login.

`scsaude-job.ts` monta o input do portal a partir do job. O que muda em relação à Unimed:

- **CPF em vez de carteirinha** — é por ele que o SC Saúde localiza o beneficiário. Job de
  paciente sem CPF falha com `CPF_AUSENTE` antes de abrir navegador, dizendo o nome de quem
  precisa de correção no cadastro.
- **Outros códigos de procedimento**: `10101118` típica, `13107208` atípica. Psicopedagogia e
  avaliação neuro não existem no SC Saúde e falham com `PROCEDIMENTO_SEM_EQUIVALENTE`.
- **Contratado solicitante vai vazio**, porque a tabela `medicos` não guarda onde o médico
  atende. O adaptador cai no fallback "consultório", que o SOP já prevê como caminho normal
  para médico de fora.

Os erros de preparo chegam ao CRM com o código próprio (`CPF_AUSENTE`, `CID_SEM_DESCRICAO`,
`PEDIDO_MEDICO_AUSENTE`) em vez de caírem todos em `ERRO_PRE_EXECUCAO`.

**Risco verificado:** o subcomando passou a ir explícito também para a Unimed, que roda ~190
vezes por dia. Conferido que `autorizar --input` e `--input` sozinho produzem o mesmo
resultado — `autorizar` já era o comando padrão no yargs.

### Adaptador de autorização do SC Saúde (primeira versão, atrás de gate)
**Arquivos:** `unimed-mvp-final/src/scsaude/` (novo), `unimed-mvp-final/src/index.ts`

Primeiro código de SC Saúde no robô. Cobre o caminho completo de autorização, que está
mapeado de ponta a ponta em `SCSAUDE_PORTAL.md`: login → beneficiário por CPF → formulário
→ anexo do pedido → Solicitar Autorização → Alertas → Resultado → Guia Capturada, lendo
número da guia, senha e validade.

**Módulo separado, robô único.** Decidido em 19/10 com a operação: `src/scsaude/` não
compartilha fluxo com o da Unimed — os portais não se parecem (JSF com popups e QR Code de
um lado, REST com typeahead do outro) e manter juntos significaria que uma troca de tela num
portal arrisca o outro. Foi exatamente esse tipo de acoplamento que gerou as quebras de
outubro. Mas é **um robô só**: `index.ts` ganhou o subcomando `scsaude` ao lado de
`autorizar`, `executar-sessao` e `verificar`. Quem usa abre o mesmo `iniciar.bat` de sempre
e não escolhe nada — quem decide é o plano do paciente, no CRM.

O código da Unimed **não foi movido** para `src/unimed/`. Seria mais simétrico, mas renomear
imports em 19 arquivos logo depois de três incidentes em produção é risco sem ganho de
funcionamento.

Dois padrões que se repetem no portal inteiro ficaram em `portal.ts`, porque tê-los copiados
em cada módulo é como as cópias divergem:

- `typeahead()` — todo campo cujo `name` termina em `:value` exige digitar tecla a tecla e
  clicar na sugestão. `fill()` grava o valor sem disparar a busca, o campo oculto fica vazio
  e o portal ignora a escolha, **sem erro nenhum**.
- `fecharInformativos()` — o portal abre modais que engolem o clique seguinte, de forma
  intermitente: no mesmo fluxo um paciente disparou e outro não.

Decisões de comportamento:

- **Alerta não é falha.** Nos dois casos reais de 16/10 a guia saiu autorizada com
  `SCAUT_0152` presente. Os códigos são registrados no resultado e o fluxo segue.
- **Guia em análise não vira sucesso nem erro genérico.** Devolve `GUIA_EM_ANALISE` com print,
  porque a captura posterior ainda não está automatizada.
- **Estado lido pelo texto da tela, nunca pela URL.** É a lição de 14/10, quando a Unimed
  mudou um endereço e o robô parou de reconhecer a confirmação.
- A validação roda **antes de abrir o navegador** e devolve a lista do que falta no cadastro.

**Nada disso está ligado em produção.** Falta o roteamento no servidor e o gate
`SCSAUDE_HABILITADO`; sem eles nenhum job chega neste código. A execução de sessão no SC
Saúde entrou no escopo em 19/10 mas continua sem mapa (`SCSAUDE_PORTAL.md`, seção 10).

---

## 14/10/2026

### Guia nasce com o psicólogo para quem foi autorizada
**Arquivos:** `servidor-local/src/executor.ts`, `DOCUMENTACAO_ROBO.md`

O insert da guia passa a gravar `psicologo_executante_id: job.psicologo_executante_id`. A fila de
autorização do CRM já pedia uma guia por (paciente, tipo, psicólogo), mas a guia não guardava de
quem era, e a distribuição ignorava o psicólogo: a sessão da psicóloga B consumia a guia
autorizada para A, e como o robô não mexe no "Profissional Executante" na execução, a Unimed
registrava a sessão no nome de A (invariante 7 do SOP). Medido no CRM: 333 sessões em 123 guias.

A regra de preferência mora no CRM (migration 338). O CRM também grava o dono pelo job quando o
job recebe `guia_id` — por isso um PC com o robô antigo continua certo; com esta versão a guia já
nasce com dono e é distribuída certo desde o primeiro gatilho. **Depende da coluna
`guias.psicologo_executante_id`** (já em produção desde 14/10/2026); sem ela o insert falharia.

**Atualizar o PC da recepção:** `git pull` na pasta do robô e reiniciar o servidor.

### Execução parou de confirmar o envio — 100% de falha num dia
**Arquivos:** `unimed-mvp-final/src/execucao/confirmar_finalizacao.ts` (novo),
`unimed-mvp-final/src/execucao/finalizar.ts`, `unimed-mvp-final/src/executar_sessao.ts`,
`DOCUMENTACAO_ROBO.md`

Em 14/10 as 6 execuções do dia falharam com `FINALIZACAO_EXECUCAO_FALHOU` — contra 2 a 6%
de erro nos dias anteriores. A colaboradora disse que o portal estava normal, e estava
mesmo: o problema era do robô.

Depois de **Finalizar Parcial** o portal abre uma página perguntando se a pessoa confirma
a realização parcial da guia e o envio das informações à Unimed. **Sem clicar em Confirmar
ali, nada é enviado.** Os dois fluxos de execução achavam essa página testando
`url.includes("finalizar_msg")`. O endereço mudou, o teste parou de casar, e o robô passou
a fotografar a página de confirmação sem nunca clicar nela — depois esperava 30 segundos
por uma tela de sucesso que não viria.

A duração denunciava: 60-87s nas falhas contra 16-49s nos sucessos do dia anterior. Os
~30s a mais são o laço de 3 tentativas de 5s procurando a tela de sucesso, mais as esperas.

Agora a página é identificada pelo **texto da pergunta**, com o endereço antigo mantido
como sinal adicional. O texto é o que a operadora precisa preservar, porque é o que a
pessoa lê antes de autorizar o envio; o endereço é detalhe interno e muda sem aviso.

Outras três mudanças no mesmo caminho:

1. `clicarConfirmar()` **nunca clica em Cancelar**. A lista de seletores termina em opções
   genéricas e, num formulário com Confirmar e Cancelar lado a lado, uma delas podia pegar
   o Cancelar — descartando a execução em silêncio.
2. A detecção da tela de sucesso virou tolerante a acento.
3. A mensagem de erro passou a dizer **se a confirmação chegou a ser clicada**, que é o que
   decide se repetir é seguro. Antes dizia só "pode não ter sido gravada", e na dúvida
   alguém repetia — com risco de gravar a sessão duas vezes.

Nenhuma das 6 execuções de 14/10 chegou a ser enviada: as sessões continuam em aberto no
portal e podem ser repetidas sem risco de duplicidade.

---

## 30/09/2026

### Indicação clínica passa a levar só o CID e sua descrição
**Arquivos:** `servidor-local/src/executor.ts`, `FLUXOS_NEGOCIO.md`, `DOCUMENTACAO_ROBO.md`

O campo estava saindo assim:

```
CID F43. Encaminhamento para psicoterapia. Quantidade solicitada: 5 sessões.
```

E passa a sair assim:

```
CID F43 Reações ao stress grave e transtornos de adaptação
```

A descrição vem da tabela `cids`, consultada **pelo código** do job — e não de
`pacientes.cid_descricao_snapshot`, porque o `cid_snapshot` do job é de quando o job foi criado:
em ~12% dos jobs ele diverge do CID atual do paciente, e em ~25% o paciente nem tem CID
preenchido embora o job tenha. Buscar pelo código garante que código e descrição falam do mesmo
diagnóstico. Cobertura medida nos jobs de setembro: 946 de 977 (97%).

**Sem descrição, o job falha** com `CID_SEM_DESCRICAO`, antes de abrir o navegador — decisão da
clínica. São ~3% dos casos: código que não existe no CID-10 (`F41.7`, `F41.32`) e código válido
ainda ausente da tabela `cids` (`Z50.4`, `H83.0`). Nos dois casos alguém precisa corrigir o
cadastro, e é preferível travar o job a mandar indicação clínica incompleta.

Erros do servidor no formato `CODIGO: detalhe` agora viram o próprio código no CRM, em vez de
cair todos em `ERRO_PRE_EXECUCAO`.

**O que isto revoga:** em 22/09 a frequência passou a ir na indicação clínica
(`Atendimento 2x por semana (qua, sex)`) justamente para sustentar pedidos de 9 ou 13 sessões
diante da operadora. Essa justificativa sai da guia. O cálculo da quantidade não muda — as
colunas `sessoes_por_semana`, `dias_semana` e `cobertura_ate` continuam sendo usadas para isso.
**Se a Unimed voltar a cortar pedidos acima de 5 sessões, é esta mudança que se olha primeiro.**

### Glosa: a indicação clínica saía em branco nas guias
**Arquivos:** `unimed-mvp-final/src/indicacao_clinica.ts` (novo),
`unimed-mvp-final/src/autorizacao.ts`, `unimed-mvp-final/src/finalizar.ts`,
`FLUXOS_NEGOCIO.md`, `DOCUMENTACAO_ROBO.md`

A Unimed passou a exigir o campo **Indicação clínica** para o tipo de atendimento
"03 - Outras Terapias" — *"O valor do campo Indicação clínica é obrigatório para esse tipo de
atendimento"*. Enquanto era opcional, guia sem o campo passava; agora veio **glosa**.

O robô já montava o texto (sempre começando pelo CID do paciente, em `executor.ts`) e o escrevia
no portal. O problema era o que acontecia depois — e são três defeitos da mesma família do
`FINALIZACAO_FALHOU` corrigido em 25/09:

1. **Ordem errada.** A indicação era preenchida e só então o *Tipo de atendimento* era mudado.
   Mudar esse campo recarrega parte do formulário — comportamento já conhecido e tratado em
   `preparar_execucao.ts` — o que apagava a indicação logo em seguida. Agora o tipo vem antes.
2. **Falha silenciosa.** O preenchimento estava dentro de um `try/catch` que só logava
   `"campo Indicação clínica não encontrado"` e seguia em frente. Agora
   `preencherIndicacaoClinica()` relê o campo depois de gravar e **falha** se ficar vazio.
3. **Sem rede de proteção.** O clique em Atualizar na linha do procedimento (etapa 7) apaga
   campos do topo do formulário — é exatamente o que fazia com o médico solicitante. Agora
   `garantirIndicacaoClinicaPreenchida()` roda antes de finalizar, ao lado de
   `garantirSolicitantePreenchido()`, e re-preenche se o portal tiver esvaziado.

O texto continua vindo pronto do CRM: o robô não monta nem completa indicação clínica.

**Em aberto:** as guias geradas antes desta correção podem ter saído sem o campo e ficam
expostas a glosa. Não dá para saber quais pelo CRM — a informação só existe no portal.

---

## 29/09/2026

### SC Saúde: observador do portal, entregue por commit
**Arquivos:** `observar-scsaude.bat`, `unimed-mvp-final/observar-scsaude.ts`, `SCSAUDE_PORTAL.md`

O mapeamento do SC Saúde parou no formulário preenchido. As telas que faltam — alertas,
"Guia Autorizada", "Guia em Análise" e a captura de uma guia em análise — **só aparecem
depois de enviar uma solicitação real**, e quem envia é a colaboradora que opera o portal,
em outra cidade.

O observador abre um Chrome no portal e registra cada tela nova (HTML, imagem, inventário
de campos) e cada chamada `/rest/`. **Não clica, não preenche, não envia.** Também **não faz
login**: quem entra é a pessoa, então a senha do SC Saúde não precisa viajar no repositório.

Sobre o receio de a novidade cair na máquina de todo mundo: **commitar não ativa nada**. Nem
o `iniciar.bat` nem o servidor chamam estes dois arquivos — nas outras máquinas eles chegam
pelo `git pull` e ficam parados no disco. É diferente do futuro adaptador, que o robô vai
rodar sozinho e por isso vai precisar do gate `SCSAUDE_HABILITADO` no `.env` de uma máquina
só (`SCSAUDE_PORTAL.md`, seção 8).

Cada execução grava numa subpasta com data e hora dentro de `recon-scsaude-manual/`, para
duas execuções não se misturarem. Essa pasta tem nome, CPF e carteirinha de paciente real e
continua coberta pelo `recon-*/` do `.gitignore` — **este repositório é público**.

---

## 25/09/2026

### Fix: `FINALIZACAO_FALHOU` — o robô detectava o campo do médico vazio e finalizava mesmo assim
**Arquivos:** `unimed-mvp-final/src/finalizar.ts`, `DOCUMENTACAO_ROBO.md`

O SGU **apaga** o "Nome do profissional solicitante" quando se clica Atualizar na linha do
procedimento (etapa 7) — depois de o médico já ter sido preenchido na etapa 6. Com o campo
vazio o portal recusa a finalização (`O valor do campo Nome do profissional solicitante é
obrigatório`) e a guia não é salva.

O robô já detectava isso e logava `campo NM_PROFISSIONAL foi limpo pelo SGU — precisaria
re-preencher o médico`. E então clicava em Finalizar assim mesmo. Ou seja: reconhecia a
falha e seguia para ela.

Era a causa do erro mais frequente do robô — **312 `FINALIZACAO_FALHOU` entre 25/05 e
02/09**, mapeados na investigação de 03/09 e nunca atacados até agora.

Agora `garantirSolicitantePreenchido()` roda antes de finalizar:

- lê `#NM_PROFISSIONAL`, com fallback para `NM_SOLIC`, tratando "só espaços" como vazio
- se estiver vazio, chama `preencherMedicoSolicitante()` de novo — é o mesmo caminho da
  etapa 6, então nada de novo é inventado
- se ainda assim ficar vazio, lança `FINALIZACAO_FALHOU` com mensagem legível (nome e CRM do
  médico) em vez de deixar o portal responder com HTML no meio do erro

**Não altera a sequência do SOP.** O médico continua sendo preenchido na etapa 6; isto é o
conserto de um campo que o portal apagou sozinho depois.

`lerSolicitante` testada com Playwright em 5 casos: campo preenchido, campo apagado, campo só
com espaços, campo ausente da tela e o seletor alternativo `NM_SOLIC`.

---

## 22/09/2026

### Feat: quantidade por frequência do paciente, e guia gravada com o AUTORIZADO
**Arquivos:** `servidor-local/src/executor.ts`, `servidor-local/src/types.ts`, `unimed-mvp-final/src/finalizar.ts`, `unimed-mvp-final/src/autorizacao.ts`, `unimed-mvp-final/src/types.ts`, `FLUXOS_NEGOCIO.md`, `DOCUMENTACAO_ROBO.md`

O CRM passou a calcular quantas sessões pedir em vez de mandar sempre 5 (migration 314).
Quem atende 2× por semana recebia autorização para metade das sessões que usa.

**1. Indicação clínica com a frequência.** Quando `sessoes_por_semana > 1`, o texto passa a
justificar o número maior diante da operadora:

```
CID F41.1. Encaminhamento para psicoterapia. Atendimento 2x por semana (qua, sex).
Quantidade solicitada: 9 sessões, cobertura até 07/10/2026.
```

Jobs anteriores à migration vêm com os campos `null` e mantêm o texto antigo. O prefixo
`CID ` (exigido por `validacao.ts`) é preservado nos dois casos. O campo do portal tem
`maxlength="500"` e o texto novo usa ~141 caracteres — sem risco de truncar.

**2. `guias.sessoes_autorizadas` passa a receber o que a Unimed AUTORIZOU.** Antes gravava
`job.procedimento_quantidade`, assumindo concessão integral. Com pedidos de 9–13 a
autorização parcial fica provável, e uma guia inflada faz o CRM liberar sessão contra saldo
que não existe na operadora.

- Nova função `lerQuantidades()` em `finalizar.ts`, com duas estratégias: campos de
  formulário (`QT_AUTORIZADA_1`) e, quando a tela é somente leitura, as células da tabela
  localizadas pela **posição do cabeçalho** "Qt. Autoriz." — nunca por índice fixo, porque a
  tabela do SGU tem colunas variáveis
- Quando não encontra (guia "em análise"), devolve `null` e o servidor grava a quantidade
  pedida — **mas registra em log**, para essa ausência não virar um silêncio permanente
- Autorização parcial: grava o autorizado, anota a diferença em `guias.observacoes` e em
  `unimed_aprovacao_jobs.erro_mensagem`, e avisa no console. O job segue como `sucesso` — a
  guia existe, só é menor

**3. Dois jobs do mesmo paciente no mesmo lote:** verificado, já funcionava. Nada agrupa por
`paciente_id`, cada job cria a sua guia, e a recuperação de `guia_id` casa por `codigo_guia`
(único por autorização) + `paciente_id`. Nenhuma alteração necessária.

De quebra, o tipo de retorno de `finalizarGuia` foi corrigido — ele já devolvia
`senha_autorizacao` e `situacao` sem declará-los, o que gerava 3 dos erros de tipo
pré-existentes do robô. Restam 9, todos anteriores e fora deste caminho.

`lerQuantidades` testada contra DOM real (Playwright) em 5 casos: campos de formulário,
tabela somente leitura com autorização parcial, tabela com colunas em ordem diferente, tela
sem quantidade e tabela de outro assunto que não pode confundir.

---

## 16/09/2026

### Fix: token repetido é recusado antes de abrir o portal
**Arquivos:** `servidor-local/src/executor-sessao.ts`, `servidor-local/src/index.ts`
- A Unimed aceita token repetido, e o robô executava no portal antes de o CRM recusar a gravação. Em 30 dias: 10 tokens disparados mais de uma vez, um disparo duplo da mesma sessão com dois sucessos no portal (Rodrigo Spinato, 01/09), 24 jobs `pendente` com token já usado
- Agora o job só nasce se passar pelo gatilho `trg_job_robo_token` do CRM (migration 306); o servidor devolve a recusa como **409** com a mensagem limpa
- O executor confere o token de novo pela RPC `token_execucao_em_uso` **logo antes de abrir o portal**; recusado → `falhou` / `TOKEN_REPETIDO`. Sem resposta da RPC também não abre (`TOKEN_NAO_VALIDADO`) — na dúvida, não executa

---

## 03/09/2026

### Feat: comprovante da guia passa a ser anexado no CRM
**Arquivos:** `servidor-local/src/executor.ts`
- O robô já tirava o print do comprovante, mas o arquivo ficava **só no disco da máquina que rodou o job**. O servidor guardava o caminho local em `unimed_aprovacao_jobs.comprovante_path`, um campo de diagnóstico que a tela de guias não lê
- A coluna PROTOCOLO do CRM mostra `guias.protocolo_path`, que o robô nunca preenchia. Resultado: **só 20% das guias do robô tinham protocolo** (423 de 2.116), contra 87% das manuais — a diferença era a equipe subindo à mão depois
- Agora o servidor sobe o PNG para o bucket `documentos` em `guias/<guia_id>/protocolo_<timestamp>.png` e grava o caminho em `guias.protocolo_path`
- Falha no upload **não derruba o job**: a guia já existe na Unimed e no CRM, então vira aviso no console
- Testado contra o Storage real: upload, download, URL assinada e remoção
- Ficam de fora as ~1.693 guias antigas sem protocolo; os prints delas ainda estão nos discos das máquinas e precisariam de um script rodando em cada uma


### Fix: valor padrão silencioso deixou 673 guias com validade um mês curta
**Arquivos:** `servidor-local/src/executor.ts`
- Renovação criada nos **últimos 7 dias** de um mês pertence ao mês seguinte. O robô aplica essa regra desde 10/08 e devolve `mes_utilizacao` e `data_emissao_sgu`
- O servidor tinha `resultado.mes_utilizacao || primeiroDiaDoMesAtual`. Em máquinas com robô desatualizado o campo não vinha, e o padrão jogava a guia para o **mês corrente** — validade um mês mais curta, sem nenhum aviso
- Levantamento: das renovações criadas nos últimos 7 dias do mês depois de 10/08, **658 ficaram no mês errado e nenhuma no mês certo**. Somando todo o histórico, **673 guias** entre 29/06 e 31/08
- Agora o servidor detecta a ausência do campo, **registra erro no console apontando a máquina desatualizada**, e calcula pelo mesmo critério do robô (`calcularCicloMensal`) em vez de assumir o mês atual
- Dados corrigidos: 660 guias tiveram `mes_utilizacao` e `data_validade` recalculadas. As outras 13 são guias negadas, sem validade — nada a corrigir. Backup em `_backup_validade_20260903`
- É o mesmo vício da verificação de guias: quando o dado não chega, inventar um plausível esconde a falha por meses


### Fix: robô não iniciava em pasta com acento no caminho
**Arquivos:** `servidor-local/src/executor.ts`, `servidor-local/src/executor-sessao.ts`, `servidor-local/src/verificador.ts`
- O caminho do `tsx` era montado com `new URL(...).pathname`, que faz **percent-encoding**: numa pasta como `C:\Users\João\...` o caminho virava `Jo%C3%A3o`, que não existe
- O robô morria antes de carregar, com `Cannot find module ...cli.mjs` e saída 1 — reportado como `ROBO_FALHOU`, sem pista da causa. **29 jobs falharam em sequência** por isso
- Corrigido com `fileURLToPath()` nos três arquivos que disparam o robô
- Só afeta máquinas cujo caminho tem caractere não-ASCII. Onde a pasta é `C:\Robo-Unimed` o robô sempre funcionou — foi por isso que o problema pareceu aleatório
- O `verificador.ts` também deixou de usar `npx tsx` (que só funcionava se o tsx estivesse no cache do npx; a pasta do robô não o tem) e passou a usar `node` + o tsx do servidor, igual ao executor
- Removido `shell: true` do verificador: era necessário para o `npx`, mas com o `node` direto o cmd reinterpreta aspas e quebra caminhos com espaço

### Nota operacional: `ROBO_CAMINHO` corrompido por codificação
- Um `.env` escrito à mão pelo Bloco de Notas gravou `ROBO_CAMINHO=C:\Users\Jo?o\...`, com o "ã" corrompido
- A pasta não existia, e o Windows relata isso como `ENOENT` **no executável do Node** — o erro dizia "spawn node.exe ENOENT" com o Node instalado e funcionando
- Ao criar `.env` à mão, salve em UTF-8. Melhor ainda: mantenha o robô num caminho sem acentos


### Fix: job podia ficar sem `guia_id`, deixando a guia sem tipo de atendimento
**Arquivos:** `servidor-local/src/executor.ts`
- Contexto: o CRM passou a controlar guias por tipo de atendimento, e o gatilho `trg_marcar_guia_robo` grava `guias.tipo_procedimento` **no UPDATE que preenche `unimed_aprovacao_jobs.guia_id`**. Sem esse UPDATE a guia herda o tipo default (psicoterapia) e uma sessão de ABA, psicopedagogia ou neuro não pode consumi-la
- O insert da guia usa `.select("id").maybeSingle()`, que pode voltar sem linha mesmo tendo gravado. Nesse caso o job recebia `guia_id: null` sem registrar erro nenhum
- Auditoria encontrou **28 jobs** concluídos nessa situação (26/06 a 21/08), **6 deles com guia existente no CRM** — essas guias nunca passaram pelo gatilho
- Agora, se o insert não devolve o id, o servidor recupera pelo `codigo_guia` + `paciente_id`. Se ainda assim não achar, grava erro no console dizendo qual procedimento ficou sem tipagem
- Nenhuma alteração no fluxo do portal, no login, nos seletores ou na execução de sessão

---

## 26/08/2026

### Feat: a guia executada passa a ser a escolhida no CRM, e fica registrada
**Arquivos:** `servidor-local/src/index.ts`, `servidor-local/src/executor-sessao.ts`, `unimed-mvp-final/src/execucao/buscar_e_abrir_guia.ts`, `unimed-mvp-final/src/execucao/tipos.ts`, `unimed-mvp-final/src/executar_sessao.ts`, migration `execucao_job_registra_guia_escolhida`
- O CRM passou a deixar a colaboradora **ver e escolher** qual guia executar. O payload ganhou `guia.id` além do `guia.codigo`
- O servidor grava essa guia em `agendamentos.guia_id` junto com o `status_execucao`. **Antes não gravava:** ele relia a guia já vinculada ao agendamento (ou a que o gatilho escolhia sozinho) e creditava `sessoes_executadas` nela — a guia aberta no portal e a debitada no CRM podiam divergir sem registro
- `unimed_execucao_jobs.guia_id` (coluna nova) guarda a escolha, com índice para consultar o histórico por guia
- O crédito de `sessoes_executadas` continua saindo do `agendamentos.guia_id` **relido depois** do update: o gatilho do banco pode recusar a guia enviada, e creditar a pedida deixaria o saldo errado. Divergência entre as duas vira `console.warn`

### Fix: fallback silencioso quando a guia pedida não está em exames em aberto
**Arquivos:** `unimed-mvp-final/src/execucao/buscar_e_abrir_guia.ts`, `unimed-mvp-final/src/executar_sessao.ts`, `servidor-local/src/executor-sessao.ts`
- Se o código pedido não aparece na lista, o robô abre a **primeira** (mais recente). Isso existia desde sempre e só saía num `logger.info`
- Agora `buscarEAbrirGuia` devolve `{ codigoConfere, codigoPedido }`, o resultado carrega os campos e o servidor grava o aviso em `erro_mensagem` mesmo com job em `sucesso`
- Não interrompe a execução: a sessão foi executada de fato. O que muda é que deixa rastro

## 21/08/2026

### Fix: scripts .bat com quebra de linha LF corrompiam a própria execução
**Arquivos:** `.gitattributes` (novo), `iniciar.bat`, `iniciar-servidor.bat`, `instalar.bat`, `trocar-senha.bat`, `trocar-senha.ps1`
- Os scripts foram criados com quebras **LF**. O `cmd.exe` navega por posição em bytes ao processar `GOTO` e assume CRLF, então passava a comer o primeiro caractere de cada linha — `setlocal` virava `tlocal`, `rem` virava `em`
- O sintoma parece corrupção do arquivo e não tem relação aparente com a causa
- Todos convertidos para CRLF e `.gitattributes` força `eol=crlf` em `.bat`, `.cmd` e `.ps1` no checkout

### Setup: pré-checagem não pegava node_modules oca, e git quebrado pelo OneDrive
**Arquivos:** `iniciar-servidor.bat`
- A checagem olhava se a **pasta** `node_modules` existia. Ao copiar de dentro do OneDrive, a pasta vem mas os arquivos chegam vazios (eram atalhos de nuvem) — passava batido e quebrava depois, com `Cannot find module '...tsx/dist/cli.mjs'`
- Agora verifica o **arquivo** que é realmente carregado: `tsx/dist/cli.mjs` e `playwright/index.js`, e a mensagem manda apagar `node_modules` antes de reinstalar
- O OneDrive também deixa `desktop.ini` dentro de `.git`, o que quebra o `git pull` com `fatal: bad object refs/desktop.ini` — a máquina para de receber atualizações em silêncio. O `iniciar-servidor.bat` agora limpa esses arquivos sozinho antes de subir

### Setup: janela do iniciar fechando sozinha sem mostrar o erro
**Arquivos:** `iniciar-servidor.bat`, `LEIA-ME.txt`
- Se o servidor falhava na largada, o `.bat` chegava ao fim e a janela fechava antes de dar tempo de ler qualquer coisa — a funcionária só via um piscar
- Adicionado `pause` no fim de **todos** os caminhos, inclusive o de saída normal do `npm run dev`
- Pré-checagem antes de subir: Node instalado, `node_modules` do servidor, `node_modules/playwright` do robô e `servidor-local/.env` existente — cada falta com mensagem dizendo o que fazer
- A checagem do Playwright cobre o caso real que apareceu: o servidor subia normalmente e só o robô morria com `MODULE_NOT_FOUND` ao executar a guia
- `LEIA-ME.txt` documenta os três sintomas: janela fechando (abrir de novo na primeira vez após atualização), `MODULE_NOT_FOUND`, e o risco de manter a pasta dentro do OneDrive

### Fix: verificação de guias em análise nunca funcionou — 118 guias paradas
**Arquivos:** `unimed-mvp-final/src/verificar_status.ts`, `servidor-local/src/verificador.ts`, `DOCUMENTACAO_ROBO.md`

Investigação partiu de uma guia (Bruna Fontes, `50142824072`) autorizada no portal
desde 29/07 e ainda marcada como "em análise" no CRM. Os dados mostraram que o
problema era geral: **118 guias presas em `sucesso_em_analise`**, a mais antiga de
07/07, e **nenhuma transição de status feita pelo verificador em toda a história do
banco** — zero aprovações tardias, zero `NEGADA_PELA_UNIMED`.

Cinco defeitos empilhados, todos confirmados contra o portal real:

1. **Navegava por URL fixa**, sem o `dynaHash` da sessão. O portal responde a tela de
   login com HTTP 200 — como `page.goto()` não lança erro, o `catch` que levaria à
   estratégia correta (clicar no menu) nunca executava. Resultado: página sem tabela,
   `NAO_ENCONTRADA` para tudo.
2. **Lia as telas erradas.** "Exames em aberto" e "Exames finalizados" só listam guias
   já autorizadas e não têm coluna de situação. A tela certa é
   **Utilitários → Consulta Solicitações**, a única que mostra os três estados.
3. **Filtro com nome inexistente** (`nr_guia`, `nrGuia`, `NR_GUIA`). O campo real é
   `s_nr_guia`.
4. **`html.includes(numeroGuia)` como prova de que achou** — sempre verdadeiro, porque
   o número volta ecoado no campo do formulário.
5. **Fallback silencioso para `EM_ANALISE`** em texto não reconhecido, incluindo
   "Executado". Como a guia já estava em análise, falha e "sem novidade" ficavam
   indistinguíveis — foi o que escondeu tudo por 45 dias.

Correção: navega pelo `href` do menu (que já traz o `dynaHash`), filtra por
`s_nr_guia`, localiza a linha pela célula exata do número e lê a situação da célula 0.
Texto desconhecido agora vira `ERRO` com o texto lido, nunca `EM_ANALISE`.

No servidor: `EM_ANALISE` carimba `updated_at` (para saber quando foi checada pela
última vez), e `NAO_ENCONTRADA`/`ERRO` gravam `erro_codigo` no job em vez de morrer no
log. Prazo do cron passou de 15 para 45 dias (`VERIFICACAO_PRAZO_DIAS`) — havia guias
ainda "Em estudo" na Unimed depois de 40 dias, e com 15 elas sumiam do radar.

Validado contra guias reais de cada estado: `50142824072` Executado → APROVADO (senha
8166862), `50143762989` Em estudo → EM_ANALISE, `50143768031` e `50143780192` Negado →
NEGADA, e uma guia inexistente → NAO_ENCONTRADA.

Efeito colateral corrigido: a senha de autorização era capturada por regex solta de
6-8 dígitos e às vezes pegava a célula errada (a da Bruna estava gravada como
`50142824`, os 8 primeiros dígitos do número da guia; a real é `8166862`).

---

## 17/08/2026

### Setup: robô pede a senha nova sozinho quando ela é trocada
**Arquivos:** `SENHA_VERSAO.txt` (novo), `iniciar-servidor.bat` (novo), `servidor-local/src/senha-versao.ts` (novo), `iniciar.bat`, `trocar-senha.ps1`, `servidor-local/src/index.ts`, `LEIA-ME.txt`, `.gitignore`
- Trocar a senha exigia avisar cada funcionário e passar PC por PC
- `SENHA_VERSAO.txt` é versionado e muda a cada troca; `.senha-versao` fica só no PC (gitignored) e guarda a versão já aplicada ali. Se diferem, o robô pede a senha antes de iniciar — uma vez por PC
- `trocar-senha.ps1` grava o marcador ao concluir, então o pedido não se repete
- **`iniciar.bat` foi reduzido ao mínimo** e delega para `iniciar-servidor.bat`: o `cmd.exe` lê o `.bat` linha a linha enquanto executa, então o `git pull` reescrevendo o próprio arquivo em execução fazia o resto virar lixo. O arquivo chamado só é aberto depois do pull terminar
- Guarda equivalente no servidor (`verificarVersaoSenha()` em `index.ts`): cobre a primeira execução após o pull, quando o `.bat` antigo ainda estava rodando. Sem ela o servidor subiria com a senha velha e só falharia no login, no meio de um atendimento
- Nenhuma senha entra no repositório — `SENHA_VERSAO.txt` guarda só uma data

### Setup: script para trocar a senha da Unimed nos PCs da equipe
**Arquivos:** `trocar-senha.bat` (novo), `trocar-senha.ps1` (novo), `LEIA-ME.txt`
- Trocar a senha exigia abrir os dois `.env` no Bloco de Notas em cada PC — inviável para a recepção
- `trocar-senha.bat` pede a senha nova (mascarada, com confirmação) e atualiza `UNIMED_SENHA` nos dois `.env`, criando a linha se não existir
- Escreve UTF-8 **sem BOM**: com BOM o `dotenv` não reconhece a primeira variável do arquivo
- Se nenhum `.env` existe, avisa que o PC não foi configurado e manda rodar o `instalar.bat`
- Lembra na tela que é preciso reiniciar o servidor, que é o passo mais esquecido
- Testado no Windows PowerShell 5.1, que é o que o `.bat` invoca

### Setup: instalador passa a criar o `.env` pedindo as credenciais
**Arquivos:** `instalar.bat`, `LEIA-ME.txt`, `CLAUDE.md`
- Colaborador novo não conseguia rodar o robô sem receber uma cópia manual do `.env`
- `instalar.bat` agora pede usuário/senha da Unimed e a service role key do Supabase (entrada mascarada) e monta `servidor-local/.env` e `unimed-mvp-final/.env`
- `ROBO_CAMINHO` é detectado a partir da pasta do script, em vez do caminho fixo da máquina do desenvolvedor anterior
- Corrigido nome errado da variável na instrução do instalador: era `SUPABASE_SERVICE_KEY`, o servidor exige `SUPABASE_SERVICE_ROLE_KEY` (`servidor-local/src/config.ts`) — quem seguisse a instrução antiga tinha o servidor abortando no boot
- Se o `.env` já existe, o instalador não sobrescreve
- Documentado que o repositório é **público** e que credenciais nunca entram no controle de versão, com o procedimento de troca de senha (inclui reiniciar o servidor, já que a config é lida só no boot)

---

## 14/08/2026

### Fix: guia de paciente intercâmbio não executava por campo obrigatório em branco
**Arquivos:** `unimed-mvp-final/src/execucao/preparar_execucao.ts`, `FLUXOS_NEGOCIO.md`, `DOCUMENTACAO_ROBO.md`
- `prepararExecucao()` assumia que *Tipo de atendimento* vinha pré-preenchido pelo portal — verdade para paciente LOCAL, falso para INTERCÂMBIO, onde o campo aparece como "Selecione"
- Sendo campo obrigatório, o portal recusava a execução da guia
- Agora o robô sempre garante "03 - Outras Terapias", em vez de confiar no pré-preenchimento
- O `<select>` é procurado por `DM_TP_ATEND_SADT` / `DM_TIPO_ATENDIMENTO` e, se não achar, por qualquer `<select>` que tenha uma opção "Outras Terapias" — o SGU usa nomes diferentes entre as telas de autorização e execução
- Seleção é conferida depois de aplicada; novos erros `TIPO_ATENDIMENTO_NAO_ENCONTRADO`, `TIPO_ATENDIMENTO_SEM_OPCAO` e `TIPO_ATENDIMENTO_NAO_PREENCHIDO`
- Tipo de atendimento é selecionado ANTES do regime, porque o portal recarrega parte do formulário ao mudar aquele campo

---

## 12/08/2026

### Doc: fluxos de negócio registrados como fonte da verdade
**Arquivos:** `FLUXOS_NEGOCIO.md` (novo), `CLAUDE.md` (novo), `DOCUMENTACAO_ROBO.md`
- SOP da operação (execução local com token, execução intercâmbio sem token, autorização retroativa) documentado passo a passo
- Corrigida a seção "FLUXO SÉRIE" da documentação, que ainda dizia "Gravar e Finalizar" (`#Button_Submit`) — o código usa `#Button_Parcial` desde 04/08

### Fix: sessão gravada no dia anterior ao realizado (erro de fuso horário)
**Arquivos:** `unimed-mvp-final/src/executar_sessao.ts`
- `new Date("2026-08-12T00:00:00+00:00")` era convertido para 11/08 21:00 no fuso de Brasília (UTC-3), e o robô gravava `dt_serie_N` no **dia errado**
- Ocorria sempre que o CRM mandava `data_execucao` como timestamp UTC (coluna `timestamptz` do Supabase) em vez de data pura
- Nova função `formatarDataSerie()`: datas de calendário (`YYYY-MM-DD` ou meia-noite UTC) são lidas literalmente da string; só instantes com hora real passam por conversão de fuso
- A data recebida do CRM agora aparece no log junto com a data formatada

### Fix: robô reportava sucesso sem o portal ter gravado a execução (fluxo série)
**Arquivos:** `unimed-mvp-final/src/executar_sessao.ts`, `DOCUMENTACAO_ROBO.md`
- Se a tela de sucesso não aparecesse mas o botão "Confirmar" tivesse sido clicado, o robô apenas logava um warning e retornava `sucesso: true`
- O servidor então marcava o agendamento como **executado no CRM** e incrementava `sessoes_executadas`, enquanto na Unimed a guia continuava em aberto
- Agora: 3 tentativas de 5s procurando a tela de sucesso (mesmo padrão do fluxo normal) e, se não encontrar, lança `FINALIZACAO_EXECUCAO_FALHOU`
- A mensagem de erro do portal (ex: "devem existir itens executados") é capturada e incluída no erro, mais screenshot de diagnóstico

---

## 04/08/2026

### Fix: CRM não marcava agendamento como executado após sucesso no portal
**Arquivos:** `servidor-local/src/executor-sessao.ts`
- Job era marcado como `sucesso` ANTES de atualizar o agendamento — se o update falhasse, agendamento ficava preso em `aguardando_execucao`
- Invertida a ordem: agora atualiza agendamento primeiro, com retry (2 tentativas)
- Se falhar após 2 tentativas, job vai como `sucesso_parcial` com mensagem de erro
- `data_execucao` agora usa `dados.data_execucao` (data do agendamento) em vez de `new Date()` (data atual)

### Fix: validação de CRM aceitava apenas 4+ dígitos
**Arquivos:** `unimed-mvp-final/src/validacao.ts`
- Regex `/^\d{4,}$/` rejeitava CRMs válidos com menos de 4 dígitos (ex: "942")
- Alterado para `/^\d+$/` — aceita qualquer quantidade de dígitos

---

## 20/07/2026

### Fix: fluxo série no robô de execução
**Arquivos:** `unimed-mvp-final/src/executar_sessao.ts`, `unimed-mvp-final/src/execucao/abrir_popup_cartao.ts`
- Guias com procedimento em série não tinham botão "Adicionar Execução Cartão" — o robô detecta `is_serie_1 = '1'` e segue fluxo diferente
- Preenche `dt_serie_N` (próximo campo vazio) com data/hora da sessão antes de clicar "Gravar e Finalizar"
- Detecta e clica "Confirmar" na página `finalizar_msg.do`
- Não chama `finalizarParcial` (o "Gravar e Finalizar" já faz tudo no fluxo série)

### Fix: falso positivo "Não há itens disponíveis para execução"
**Arquivos:** `unimed-mvp-final/src/execucao/abrir_popup_cartao.ts`
- `textContent("body")` pegava texto de elementos ocultos (`display:none`)
- Trocado por `page.evaluate()` que verifica `el.style.display !== 'none'` e `el.offsetParent !== null`
- Removido seletor `:visible:has-text(...)` que dava match no `<body>` (Playwright busca descendentes)

### Fix: atualizar CRM após execução bem-sucedida
**Arquivos:** `servidor-local/src/executor-sessao.ts`
- Ao receber `sucesso: true` do robô, agora atualiza `agendamentos.status_execucao = 'executado'`
- Incrementa `guias.sessoes_executadas + 1`
- Sessão sai da aba "Aguardando Execução" e vai para "Executadas"

### Fix: esconder badge "Executado" na aba Aguardando Execução
**Arquivos:** `CRM-ClinicaLN/src/pages/guias/AguardandoExecucao.jsx`
- Badge de sucesso confundia quando o paciente voltava para a próxima sessão
- Agora só mostra badges de erro/pendente/executando

### Criação da documentação do robô
**Arquivos:** `DOCUMENTACAO_ROBO.md`, `CHANGELOG_ROBO.md`
- Documentação completa de arquitetura, fluxos, códigos de erro, configuração
- Changelog para registro cronológico de alterações

---

## 22/06/2026

### Fix: fluxo INTERCAMBIO — 5 campos da carteirinha
**Arquivos:** `unimed-mvp-final/src/beneficiario.ts`
- Formulário de intercâmbio tem 5 campos: `CD_UNIMED`, `CD_CARTAO`, `CD_BENEF`, `CD_DEPEN`, `NR_DV`
- Mapeamento: 0-4 | 4-8 | 8-14 | 14-16 | 16+
- Preenchimento por `name` (robusto) em vez de por índice

### Fix: INTERCAMBIO deve clicar "Autorizar solicitação"
**Arquivos:** `unimed-mvp-final/src/beneficiario.ts`
- O robô clicava "Solicitação já autorizada" (exige senha) em vez de "Autorizar solicitação"
- Seletor diferente por tipo: LOCAL usa `a:has-text("manualmente")`, INTERCAMBIO usa `a:has-text("Autorizar solicita")`

### Fix: campos obrigatórios do formulário de autorização
**Arquivos:** `unimed-mvp-final/src/autorizacao.ts`
- `DT_SOLICITACAO` com formato `dd/MM/yyyy HH:mm` (portal exige hora)
- Celular removido (campo não obrigatório, máscara causava erro)
- Liminar judicial: seleciona "Não"

### Fix: profissional executante dinâmico
**Arquivos:** `unimed-mvp-final/src/finalizar.ts`
- Busca dinâmica do `<select>` com "LUCIANO" nas opções (sem hardcode de ID do select)
- Aguarda `#Botao_Finalizar` ficar visível após selecionar executante

### Fix: primeira_guia_fila — trigger broadcast quebrado
**Aplicado via:** Supabase migration
- `broadcast_table_change()` usava `NEW.id` mas tabela `primeira_guia_fila` tem PK `paciente_id`
- Trigger removido da tabela
- 20+ pacientes inseridos retroativamente

### Fix: planos regionais Unimed
**Aplicado via:** Supabase SQL
- 414 pacientes com `plano_saude_nome_snapshot = 'Unimed'` atualizados para a regional correta
- Derivado dos 4 primeiros dígitos da carteirinha via `fin_planos_precos`

### Botão "Reprocessar OCR" na PrimeiraGuia
**Arquivos:** `CRM-ClinicaLN/src/pages/PrimeiraGuia.jsx`
- Botão no dropdown "Solicitar Guia" para pacientes com pedido médico mas OCR `sem_pedido`
