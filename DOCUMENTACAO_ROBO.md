# Documentação Completa — Robô Unimed

> **Última atualização:** 12/08/2026  
> **REGRA:** Toda alteração no robô DEVE atualizar este documento. Antes de modificar qualquer arquivo do robô, leia este documento inteiro para entender o funcionamento completo.
>
> **Este documento descreve *como* o robô está implementado.** O processo de negócio (*o que* precisa
> ser feito no portal, na ordem exata definida pela operação) está em **`FLUXOS_NEGOCIO.md`** — leia-o
> antes deste. Em caso de conflito entre os dois, o `FLUXOS_NEGOCIO.md` vence.

---

## 1. Arquitetura Geral

O sistema é dividido em dois projetos Node.js independentes:

### `servidor-local/` — Servidor HTTP (localhost:9876)
- Roda na máquina do operador
- Recebe requisições do CRM (Vercel)
- Cria jobs no Supabase
- Spawna o robô como **subprocesso** (cada job = 1 processo Chrome isolado)
- Parsea o resultado do stdout do subprocesso

### `unimed-mvp-final/` — Robô (Playwright)
- Automação de browser via Playwright
- Roda como subprocesso do servidor
- Recebe input via JSON (stdin ou argumento)
- Retorna resultado via stdout (marcador `=== RESULTADO ===`)
- Cada execução abre e fecha seu próprio Chrome

### Fluxo de dados
```
CRM (Vercel) → POST localhost:9876/executar ou /executar-sessao
  → servidor-local cria job no Supabase
  → spawna: npx tsx unimed-mvp-final/src/index.ts [comando] [args]
  → subprocesso abre Chrome, executa automação
  → subprocesso imprime JSON após "=== RESULTADO ==="
  → servidor-local parsea resultado, atualiza Supabase
```

### Tabelas Supabase
- `unimed_aprovacao_jobs` — jobs de autorização de guia
- `unimed_execucao_jobs` — jobs de execução de sessão
- `guias` — guias criadas após autorização bem-sucedida
- `pacientes` — dados do paciente (telefone, email)
- Bucket `documentos` — PDFs dos pedidos médicos

---

## 2. Robô de Autorização — Fluxo Completo

**Comando:** `npx tsx src/index.ts autorizar` (default)

### Etapa 0: Validação de Input (`validacao.ts`)
Antes de abrir o browser, valida:
- `paciente.nome` ≥ 3 caracteres
- `carteirinha_raw`: se começa com `0025` → tipo deve ser `LOCAL`; senão → `INTERCAMBIO`. Deve ter exatamente 17 dígitos
- `medico_solicitante`: nome ≥ 3 chars, `uf_crm` = 2 letras maiúsculas, `numero_crm` = apenas dígitos (sem mínimo)
- `cid`: formato `/^[A-Z]\d{2}(\.\d{1,2})?$/`
- `indicacao_clinica_formatada`: `CID <código> <descrição>` — deve começar com `"CID "`
- `procedimento.codigo`: um de `50000470`, `2250005103`, `2250005278`, `2250005367`
- Quantidade: inteiro 1–60
- `especialidade_pedido`: deve ser `"PSICOLOGIA"`
- PDF: arquivo deve existir, extensão válida (.pdf/.jpg/.png/.doc/.xls), máximo 5 MB

### Token repetido é recusado ANTES do portal (16/09/2026)

A Unimed **aceita token repetido**. O CRM sempre recusou gravar token repetido
em `agendamentos` (`check_token_execucao`), mas o robô executa no portal
primeiro e grava depois — quando a gravação era recusada, o portal já tinha
executado. Medição de 30 dias: 10 tokens disparados mais de uma vez, um disparo
duplo da mesma sessão com dois sucessos no portal, 24 jobs `pendente` na fila
com token já usado em outra sessão.

Uma regra, três camadas — todas em `token_execucao_em_uso(token, sessão)` no
CRM (migration 306), que devolve o motivo em texto ou NULL:

1. **Gatilho `trg_job_robo_token`** (BEFORE INSERT em `unimed_execucao_jobs`):
   o job não nasce com token fora do formato, igual a código de guia do
   paciente, já gravado em outra sessão (manual ou robô) ou já em job
   pendente/executando/sucesso de outra sessão; também recusa segundo job para
   sessão com job pendente/executando (o disparo duplo) e sessão já executada.
   O servidor devolve isso como **409** com a mensagem limpa (`index.ts`).
2. **Tela do CRM** (`ExecucaoRoboModal`): valida pela mesma RPC **no
   Confirmar**, esperando a resposta.
3. **Servidor** (`executor-sessao.ts`): confere de novo logo antes de abrir o
   portal; recusado → job `falhou` com `erro_codigo = TOKEN_REPETIDO`. Se a
   validação falhar por rede/RPC, também não abre (`TOKEN_NAO_VALIDADO`) —
   na dúvida, não executa.

### Etapa 1: Login (`login.ts`)
- Navega para `https://rda.unimedsc.com.br/cmagnet/Login.do`
- Seletores do campo usuário (em ordem): `input[name="cd_usuario"]`, `input[name="usuario"]`, `input[name="login"]`, `input[id="cd_usuario"]`, `input[type="text"]:visible`
- Seletores do campo senha: `input[name="senha"]`, `input[name="password"]`, `input[type="password"]`
- Seletores do botão entrar: `input[type="submit"]`, `button[type="submit"]`, `button:has-text("Entrar")`, `input[value*="Entrar" i]`; fallback: tecla `Enter`
- Sucesso: URL não contém mais `Login.do` OU `text=Exames` aparece

### Etapa 2: Navegação até o formulário (`beneficiario.ts` → `abrirFormularioGuia`)

1. **Menu Exames:** Clica `text=Exames` → `text=Exames em aberto`
2. **Novo Exame:** Clica `button:has-text("Novo Exame")` ou `a:has-text("Novo Exame")` ou `text=+ Novo Exame`
3. **Modal "Passe o cartão":** Faz polling em TODAS as páginas/frames por `text=/Passe o|Se tiver problemas|virtual.*QR/i`
4. **Clica "Se tiver problemas com o cartão, clique aqui":** `a:has-text("clique aqui")` (primeiro)
5. **Modal de tipo:** Faz polling por `text=/Problemas com o|Localize o|Cadastre o/i`

### Etapa 3: Beneficiário — Dois fluxos

#### LOCAL (carteirinha começa com 0025)
- Clica `a:has-text("Localize")`
- Divide carteirinha (17 dígitos): posições 0-4 | 4-8 | 8-14 | 14-16
- Preenche por índice nos 4 primeiros `input[type="text"]:visible`
- Clica `button:has-text("Localizar")` ou `input[value="Localizar"]`
- Aguarda nome do paciente aparecer na tela

#### INTERCAMBIO (carteirinha NÃO começa com 0025)
- Clica `a:has-text("Cadastre")`
- **5 campos** no formulário de verificação:
  - `CD_UNIMED` ← dígitos 0-4 (ex: "0865")
  - `CD_CARTAO` ← dígitos 4-8 (ex: "0004")
  - `CD_BENEF` ← dígitos 8-14 (ex: "475488")
  - `CD_DEPEN` ← dígitos 14-16 (ex: "01")
  - `NR_DV` ← dígito 16+ (ex: "5")
- Clica `button:has-text("Verificar")` ou `input[value="Verificar"]`
- Aguarda cenário A (cadastro novo → clica Atualizar) ou cenário B (já existe)

### Etapa 4: Tipo de digitação
- Faz polling por `a:has-text("SADT")` (link "Digitação de guia SP/SADT")
- Clica o link
- **Diferença por tipo:**
  - LOCAL: clica `a:has-text("manualmente")` (sem validação — "Solicitação já autorizada")
  - INTERCAMBIO: clica `a:has-text("Autorizar solicita")` ou `a:has-text("realizar valida")` ("Autorizar solicitação" — com validação)
- Faz polling pelo formulário grande (`text=/Dados da Guia|Dados do|Nome do Contratado/i`)

### Etapa 5: Campos básicos do formulário (`autorizacao.ts` → `preencherCamposBasicos`)
- `#DT_EMISSAO_GUIA` → hoje (dd/MM/yyyy) + Tab
- `#DT_SOLICITACAO` → hoje com hora (`dd/MM/yyyy 00:00`) + Tab
- `select[name="FG_ATENDIMENTO_RN"]` → valor `"N"` (Não)
- Celular: **não preenche** (evita erro de validação de máscara)
- Email `#ds_email`: preenche apenas se for email real (sem placeholders)
- **Nome do Contratado** (sub-fluxo):
  - Clica `#link_busca_contrt` (lupa)
  - Faz polling por modal "Localizar prestador" em todas as janelas
  - Preenche código `300788` no campo "Código na Operadora"
  - Clica Localizar
  - Clica `a:has-text("CLINICA LUCIANO NOCETI")`
- `#DM_CARATER_SOLIC` → valor `"1"` (Eletivo)
- `select[name="DM_TP_ATEND_SADT"]` → valor `"03"` (Outras Terapias)
- `#DS_INDIC_CLINICA` → texto da indicação clínica (montado no servidor, `executor.ts`; campo tem
  `maxlength="500"`), via `indicacao_clinica.ts`

> **A ordem destes dois importa.** O portal recarrega parte do formulário ao mudar o *Tipo de
> atendimento*, então ele vem primeiro — com a ordem invertida a indicação clínica era preenchida e
> apagada em seguida. Mesmo comportamento já tratado em `preparar_execucao.ts`.

> **Indicação clínica é obrigatória** desde 30/09/2026 para "Outras Terapias" (*"O valor do campo
> Indicação clínica é obrigatório para esse tipo de atendimento"*). Antes era opcional, e o robô
> apenas avisava quando não conseguia preencher — guias saíram sem o campo e vieram glosadas. Agora
> `preencherIndicacaoClinica()` confere o valor depois de gravar e **falha** se ficar vazio.
- `select[name="DM_TP_ACIDENTE"]` → valor `"9"` (Não acidente)
- `select[name="FG_LIMINAR_JUDICIAL"]` → valor `"N"` ou primeira opção com "Não"

### Etapa 6: Médico solicitante (`medico.ts`)
- Clica `#link_busca_solic` → abre popup "Localizar prestador"
- Preenche: Conselho = CRM, Número = CRM do médico, Cadastro = "Prestador da Rede Unimed"
- Clica Localizar

**Caminho A:** Encontrado como cooperado → seleciona na lista por nome (5 estratégias de fallback)

**Caminho B:** Não encontrado → fecha popup, reabre, busca como "Prestador Externo":
- **B1:** Encontrado como externo → seleciona
- **B2:** Não encontrado → clica "Inserir novo" → preenche formulário de cadastro:
  - Nome, Pessoa Física, Conselho CRM, Número, UF
  - CBO: abre popup de busca, preenche "2251", clica "Médico clínico" (225125)
  - Clica Cadastrar

### Etapa 7: Procedimento (`procedimento.ts`)
- `#CD_ITEM_1` → digita código do procedimento (ex: `50000470`)
- Tab (dispara lookup assíncrono do SGU)
- `#NR_QTD_1` → preenche quantidade
- Clica `#BtnAtualizar` para validar a linha
- Aguarda descrição esperada (ex: "SESSAO DE PSICOTERAPIA")

**A quantidade vem pronta do CRM e o robô não a recalcula.** Desde 22/09/2026 ela varia
(5, 9, 13…) em vez de ser sempre 5: o CRM conta as sessões que exigem guia até o fim da
validade, por (paciente, tipo de procedimento, psicólogo executante). Quem atende 2× por
semana recebia autorização para metade das sessões que usava.

### Etapa 8: Anexo do pedido médico (`anexo.ts`)
- Clica `#item_anexos_1` (ícone de anexo na linha do procedimento)
- Faz polling por modal de anexo em todas as janelas (URL contendo "anexo"/"upload" + `input[type="file"]`)
- Injeta arquivo via `fileInput.setInputFiles(path)` — sem diálogo do OS
- Clica "Anexar" se existir
- Verifica "Total de registros: 1"
- Clica "Finalizar" para fechar modal

### Etapa 9: Profissional executante (`finalizar.ts` → `garantirProfissionalExecutante`)
- `page.evaluate()` busca dinamicamente o `<select>` que contém opção com "LUCIANO" no texto
- Seleciona a opção pelo `value` encontrado
- Aguarda `#Botao_Finalizar` ficar visível (fica oculto até selecionar executante)

### Etapa 10: Finalização (`finalizar.ts`)
- **Antes de tudo, `garantirSolicitantePreenchido()`** — o SGU apaga o "Nome do profissional
  solicitante" quando se clica Atualizar na linha do procedimento (etapa 7), depois de o médico já
  ter sido preenchido na etapa 6. Com o campo vazio o portal recusa a finalização e a guia não é
  salva. A função lê `#NM_PROFISSIONAL` (com fallback para `NM_SOLIC`) e, se estiver vazio, chama
  `preencherMedicoSolicitante()` de novo. Se mesmo assim ficar vazio, lança `FINALIZACAO_FALHOU`
  com mensagem legível em vez de deixar o portal responder com HTML no meio do erro
- **Depois, `garantirIndicacaoClinicaPreenchida()`** — mesmo problema no campo vizinho. Lê
  `#DS_INDIC_CLINICA` e, se o portal tiver esvaziado, preenche de novo com o texto do CRM. Se o
  campo não existir na tela, apenas avisa e segue (quem valida a obrigatoriedade é o portal); se
  existir e continuar vazio depois de re-preencher, lança `FINALIZACAO_FALHOU`
- Clica `#Botao_Finalizar` ou `input[name="Botao_Finalizar"]` ou `input[value="Finalizar"]`
- **Detecção de erros:** busca no HTML padrões de erro de validação
- **Captura do número da guia** (4 estratégias em ordem):
  1. Aguarda "Operação realizada com sucesso" → lê `#linkNrGuia`
  2. Lê `#NR_GUIA` (input)
  3. Regex no HTML: `/Nº\s*Guia[:\s]*(\d{8,})/i`
  4. `waitForFunction` com polling
- **Detecção de situação:** NEGADA, EM_ANALISE, EM_EXECUCAO (default: EM_ANALISE)
- **Captura de senha:** regex no HTML da tela de sucesso
- **Captura da quantidade autorizada** (`lerQuantidades`) — ver abaixo
- Salva `dump-sucesso.html` + `dump-sucesso.png`

#### Quantas sessões a Unimed autorizou (`finalizar.ts` → `lerQuantidades`)

A Unimed pode liberar **menos** sessões do que foi pedido. Enquanto o pedido era sempre 5
isso quase não aparecia; com pedidos de 9–13 passa a ser provável, e gravar o pedido como
se fosse o autorizado faz o CRM liberar sessão contra saldo que não existe na operadora.

Duas formas de leitura, porque a tela varia:

1. **Campos de formulário** — `input[name="QT_SOLIC_1"]` e `QT_AUTORIZADA_1`, como no fluxo
   de execução.
2. **Células da tabela**, quando a tela é somente leitura. A coluna é localizada pela
   **posição do cabeçalho** "Qt. Autoriz." / "Qt. Solic.", nunca por índice fixo — a tabela
   do SGU tem colunas variáveis (`Tabela | Código | Descrição | Un. Med. | Qt. Solic. |
   Qt. Autoriz. | Fabricante`).

Devolve `null` quando não encontra — esperado em guia "em análise", que ainda não tem
quantidade autorizada. Nesse caso o servidor grava a quantidade **pedida**, e o cron de
verificação revisita a guia depois. A ausência é registrada em log: se passar a acontecer
sempre, o CRM volta silenciosamente a gravar o pedido como autorizado.

No servidor (`executor.ts`), quando o autorizado é menor que o pedido:

- `guias.sessoes_autorizadas` recebe o **autorizado**;
- `guias.observacoes` e `unimed_aprovacao_jobs.erro_mensagem` registram a diferença (o job
  continua como `sucesso` — a guia existe, só é menor);
- o console avisa com `⚠️ AUTORIZAÇÃO PARCIAL`.

**Dono da guia (desde 14/10/2026).** O insert da guia grava `psicologo_executante_id` do job — o
psicólogo para quem a guia foi pedida, o mesmo do "Profissional Executante" no portal. No CRM
(migration 338) a distribuição prefere a guia do psicólogo da sessão: própria → sem dono → de
outro. Sem o dono, a sessão de outra psicóloga consumia a guia e a Unimed registrava a sessão no
nome errado (invariante 7). O CRM tem um reforço no banco (`trg_marcar_guia_robo` grava o dono
quando o job recebe `guia_id`), então um PC com o robô antigo continua correto; esta mudança faz
a guia já **nascer** com dono. Depende da coluna `guias.psicologo_executante_id`, que já existe
em produção — sem ela o insert falharia.

---

## 3. Robô de Execução de Sessão — Fluxo Completo

**Comando:** `npx tsx src/index.ts executar-sessao`  
**Sempre visível** (headless=false) — operador precisa apresentar QR Code da webcam.

### Payload de entrada (`POST /executar-sessao`)

```
{ sessao_id, guia: { id, codigo, paciente_tipo }, paciente: { nome_completo, carteirinha },
  data_execucao, qrcode_valor }
```

- **`guia.codigo`** — o robô digita no filtro do portal para achar a guia.
- **`guia.id`** (desde 26/08/2026) — a guia escolhida no CRM. O servidor grava em `agendamentos.guia_id` ao concluir e no job (`unimed_execucao_jobs.guia_id`). **Antes só o código ia:** o servidor terminava, relia `agendamentos.guia_id` — o que já estava lá, ou o que o gatilho `trg_vincular_guia_ao_executar` preenchia sozinho — e creditava `sessoes_executadas` naquela guia. A guia aberta no portal e a debitada no CRM podiam ser diferentes.
- **`qrcode_valor`** — gravado em `agendamentos.token_execucao` e no job. **Estava sendo descartado pelo CRM**: a função `dispararExecucaoSessao` recebia o campo e não o punha no payload. Medição de 26/08/2026: 3.391 jobs desde 09/06 com **zero** `qrcode_valor`, e 2.287 execuções do robô com **1** token gravado. A checagem de "QR Code já utilizado" no modal consulta essa coluna — nunca achou nada. Corrigido no CRM.

**Crédito de `sessoes_executadas`:** a fonte da verdade continua sendo o `agendamentos.guia_id` **relido depois** do update, não o `guia.id` recebido — o gatilho do banco pode recusar ou substituir a guia enviada, e creditar a que a tela pediu quando o banco gravou outra deixaria o saldo errado. Quando os dois diferem, o servidor registra o aviso no log.

### Etapa 1: Login
Mesmo `fazerLogin()` da autorização.

### Etapas 2-3: Buscar e abrir guia (`execucao/buscar_e_abrir_guia.ts`)
1. Clica menu Exames → "Exames em aberto"
2. Limpa filtros de data
3. Preenche nome do paciente em `input[name="s_nm_benef"]`
4. Clica Filtrar
5. Verifica contagem de exames encontrados
6. Clica na guia pelo código (ou primeira da lista)
7. Aguarda URL conter `/sadt/execucao.do`
8. Devolve `{ codigoConfere, codigoPedido }`

**Qual guia é executada (revisado em 26/08/2026).** O código vem do CRM em `guia.codigo` e o robô clica no link que casa com ele. Se aquele código **não estiver em "exames em aberto"**, ele cai num fallback e abre a **primeira da lista** — a mais recente.

Isso era só uma linha de log. A partir de 26/08/2026 o CRM deixa a colaboradora **escolher** qual guia executar, então executar outra deixou de ser detalhe: `buscarEAbrirGuia` devolve `codigoConfere: false`, `executar_sessao.ts` repassa no resultado, e o servidor grava o aviso em `unimed_execucao_jobs.erro_mensagem` mesmo quando o job dá `sucesso`. Sem isso a pessoa escolhia a guia A, o robô executava a B e nada na tela dizia.

### Etapas 4-5: Preparar execução (`execucao/preparar_execucao.ts`)
- Lê quantidade solicitada/autorizada dos campos `QT_SOLIC_1` e `QT_AUTORIZADA_1`
- Se `qtAutorizadas === 0` → erro `SEM_SESSOES_DISPONIVEIS`
- Seleciona **tipo de atendimento** → "03 - Outras Terapias". Em paciente LOCAL o portal já traz o
  campo preenchido; em **INTERCÂMBIO ele vem em branco e é obrigatório** — sem ele o portal recusa a
  execução. O robô sempre garante o valor em vez de confiar no pré-preenchimento.
  - Procura o `<select>` por `DM_TP_ATEND_SADT` / `DM_TIPO_ATENDIMENTO` e, se não achar, por
    qualquer `<select>` que tenha uma opção "Outras Terapias" (o SGU usa nomes diferentes entre as
    telas de autorização e de execução)
  - Confere o valor depois de selecionar; se não gravar → `TIPO_ATENDIMENTO_NAO_PREENCHIDO`
- Seleciona regime: `select#DM_REGIME_ATEND` → "01 - Ambulatorial"
  - Vem **depois** do tipo de atendimento: o portal recarrega parte do formulário ao mudar aquele
    campo, o que limparia o regime se fosse selecionado antes

### Etapa 6: Abrir popup cartão (`execucao/abrir_popup_cartao.ts`)
Salva dump HTML + screenshot para diagnóstico.

**Verificações de bloqueio (apenas elementos VISÍVEIS):**
- `#trLembreteSemItens` visível (display !== none) → erro `SEM_ITENS_EXECUCAO`
- Texto "não possui itens liberados" visível → erro `SEM_ITENS_EXECUCAO`

**Busca do botão** (em ordem):
```
a#adicionar_execucao_carteirinha
a[id*='adicionar_execucao']
a:has-text('Adicionar Execução')
a:has-text('Execução Cartão')
a:has-text('Execução Carteirinha')
input[value*='Adicionar Execução']
button:has-text('Adicionar Execução')
a:has-text('Executar')
```

**Se botão não encontrado:**
- Verifica `input[id="is_serie_1"]` valor `'1'` + `#Button_Submit` visível → retorna `{ page, serie: true }`
- Verifica Qtde = 0 na tabela → erro `SESSOES_ESGOTADAS`
- Senão → erro `POPUP_NAO_ABRIU`

### Dois fluxos a partir daqui:

#### FLUXO NORMAL (não-série)
1. Clica botão → captura popup via `context.waitForEvent("page")`
2. Injeta `window.confirm = () => true` no popup
3. **QR Code** (`execucao/aguardar_qrcode.ts`):
   - Clica `a#qr-code` no popup
   - Aguarda URL conter `/qrcode.do`
   - `Promise.race` com timeout de 180s:
     - Popup fecha → sucesso (operador escaneou, portal validou)
     - `text=/Erro!/i` aparece → erro `QR_CODE_INVALIDO`
     - Timeout → erro `TIMEOUT_QR_CODE`
4. Aguarda dialog de confirmação (15s)
5. **Finalizar Parcial** (`execucao/finalizar.ts`):
   - Clica `input#Button_Parcial`
   - Trata página intermediária `finalizar_msg.do` (clica Confirmar/OK)
   - Aguarda tela de sucesso
   - Captura screenshot comprovante

#### FLUXO SÉRIE (guia com procedimento em série)
O formulário de série tem 10 campos `dt_serie_1` a `dt_serie_10` na seção "Data e Assinatura de Procedimentos em Série". Cada campo aceita `dd/MM/yyyy HH:mm`. O campo 1 começa habilitado; os demais ficam `disabled` até o anterior ser preenchido.

1. **Encontra o próximo `dt_serie_N` vazio** (1 a 10)
2. **Habilita o campo** se estiver disabled (`el.disabled = false`)
3. **Preenche com data/hora** da sessão (formato `dd/MM/yyyy HH:mm`) + dispara evento `change`
4. Clica `input#Button_Parcial` ("Finalizar Parcial")
5. Detecta nova página `finalizar_msg.do` (popup de confirmação HTML, não dialog JS)
6. Clica `input[value="Confirmar"]` na `finalizar_msg.do`
7. Procura a tela de sucesso com **3 tentativas de 5s**. Se não encontrar, lança
   `FINALIZACAO_EXECUCAO_FALHOU` — **nunca** retorna sucesso sem confirmação do portal, porque o
   servidor marca o agendamento como executado no CRM em cima desse retorno
8. Captura screenshot comprovante

> **Nunca** clicar em `#Button_Submit` ("Gravar e Finalizar") — regra da operação, ver `FLUXOS_NEGOCIO.md`.
> A confirmação da sessão acontece na página `finalizar_msg.do` após o "Finalizar Parcial".

**Nota:** O JS do portal (`verificarSubmit`) lê o último `dt_serie` preenchido e envia junto com o submit. Sem preencher ao menos um `dt_serie`, o portal retorna "Para gravar a guia, devem existir itens executados".

---

## 4. Verificação de Status (Cron)

### Agendamento
- Primeira execução: 5 minutos após iniciar o servidor
- Intervalo: a cada 4 horas
- Prazo: guias em análise há até **45 dias** (`VERIFICACAO_PRAZO_DIAS` no `.env`)
- Endpoint manual: `POST /verificar-em-analise` (com `{ forcar: true }` para ignorar o prazo)

### Tela usada: Utilitários → Consulta Solicitações

`/cmagnet/utilitarios/consulta_guias/index.do`

É a **única** tela que mostra os três estados. "Exames em aberto" e "Exames
finalizados" não servem: só listam guias já autorizadas e **não têm coluna de
situação**.

Layout da linha (confirmado em 21/08/2026 contra guias reais):

| Índice | Coluna |
|---|---|
| 0 | **Situação** |
| 1 | Data de entrada |
| 2 | Nº Guia |
| 3 | Beneficiário |
| 4 | Origem |
| 5 | Senha de autorização |
| 6 | Contratado |
| 7 | Profissional solicitante |

### Fluxo (`verificar_status.ts`)
1. Login no portal
2. Para cada número de guia:
   - Abre Consulta Solicitações pelo **`href` do link do menu** — nunca montando
     a URL. O portal exige o `dynaHash` da sessão e, sem ele, devolve a tela de
     login com **HTTP 200**, sem lançar erro
   - Filtra pelo campo **`s_nr_guia`**
   - Localiza a linha cuja célula é exatamente o número da guia
3. Interpreta a célula 0:
   - `"executado|autorizado|liberado|em execução"` → `APROVADO`
   - `"em estudo|em análise|aguardando|pendente"` → `EM_ANALISE`
   - `"negado|recusado|não autorizado|cancelado|indeferido"` → `NEGADA`
   - qualquer outro texto → **`ERRO`** com o texto lido
4. Atualiza Supabase:
   - APROVADO → job `status="sucesso"`, guia `status="ativa"`, grava a senha
   - NEGADA → job `status="falhou"`, guia `status="negada"`
   - EM_ANALISE → carimba `updated_at` (registro de quando foi checada)
   - NAO_ENCONTRADA / ERRO → grava `erro_codigo` no job

### Armadilhas (aprendidas na marra)

- **Nunca usar `html.includes(numeroGuia)` para saber se achou.** O número volta
  ecoado no campo do formulário, então isso é sempre verdadeiro — inclusive com
  zero resultados.
- **Nunca devolver `EM_ANALISE` como fallback** de texto não reconhecido. A guia
  já está nesse estado, então a falha fica indistinguível de "sem novidade". Foi
  assim que a verificação passou 45 dias quebrada sem ninguém notar.

---

## 5. Códigos de Erro

### Validação
| Código | Causa |
|---|---|
| `VALIDACAO_INPUT` | Falha genérica de validação |
| `PDF_NAO_ENCONTRADO` | Arquivo não existe no path |
| `PDF_MUITO_GRANDE` | Arquivo > 5 MB |
| `PDF_FORMATO_INVALIDO` | Extensão não permitida |
| `ESPECIALIDADE_INVALIDA` | Diferente de "PSICOLOGIA" |
| `CARTEIRINHA_INVALIDA` | Quantidade de dígitos errada ou tipo incompatível com prefixo |
| `MEDICO_DADOS_INVALIDOS` | Nome curto, UF errada, CRM não numérico |
| `CID_INVALIDO` | Formato não bate com regex |

### Login
| Código | Causa |
|---|---|
| `LOGIN_FALHOU` | Campo não encontrado ou sem redirect |
| `LOGIN_TIMEOUT` | Timeout durante login |

### Navegação
| Código | Causa |
|---|---|
| `MENU_NAO_ENCONTRADO` | Botão "+ Novo Exame" não achado |
| `MODAL_NOVO_EXAME_NAO_ABRIU` | Modal "Passe o cartão" ou link "clique aqui" não apareceu |
| `SESSAO_EXPIRADA` | Redirect para Login.do no meio do fluxo |

### Beneficiário
| Código | Causa |
|---|---|
| `BENEFICIARIO_NAO_LOCALIZADO` | Paciente não encontrado, ou link SADT ausente |
| `BENEFICIARIO_RESTRICAO` | SGU mostra restrição administrativa |
| `INTERCAMBIO_VERIFICACAO_FALHOU` | Tela pós-Verificar não apareceu |

### Médico
| Código | Causa |
|---|---|
| `MEDICO_NAO_LOCALIZADO` | Popup de busca não abriu |
| `MEDICO_CADASTRO_FALHOU` | Formulário de cadastro externo não encontrado |
| `CBO_NAO_ENCONTRADO` | Popup de CBO não abriu (tem fallback via JS) |

### Formulário
| Código | Causa |
|---|---|
| `CAMPO_OBRIGATORIO_REJEITADO` | Modal ou campo obrigatório não encontrado |
| `EXAMES_EM_ABERTO_NAO_ABRIU` | Cliquei em Exames em aberto e a tela de filtro não apareceu — em geral lentidão do portal; nada foi alterado |
| `INDICACAO_CLINICA_AUSENTE` | Indicação clínica vazia ou campo ausente — obrigatória para "Outras Terapias" |
| `CID_SEM_DESCRICAO` | CID do job não está na tabela `cids`, então não há descrição para montar a indicação clínica (falha no servidor, antes do robô) |
| `PROCEDIMENTO_INVALIDO` | Código inválido |

### Anexo
| Código | Causa |
|---|---|
| `PDF_UPLOAD_FALHOU` | Modal de anexo não abriu |

### Finalização
| Código | Causa |
|---|---|
| `FINALIZACAO_FALHOU` | Portal rejeitou com erro de validação |
| `GUIA_NEGADA` | (SC Saúde) A operadora negou a solicitação |
| `AUTORIZADOR_INDISPONIVEL` | O SGU não conseguiu falar com o **Autorizador** — o serviço externo que ele chama para validar a guia. Não é erro de preenchimento, e **não significa portal fora do ar**: em 17/11/2026 a colaboradora viu essa tela com o portal normal. **Causa desconhecida.** Descartados com dados: portal fora do ar (outras guias passaram nos mesmos minutos), intercâmbio (a operadora da carteira tem 53 aprovações em 60 dias) e o médico solicitante (4 aprovações com o mesmo CRM). Falhas opacas assim já se resolveram na 2ª ou 3ª tentativa para o mesmo paciente. Conferir se a guia já foi criada antes de repetir (risco de duplicar); se insistir, fazer a guia à mão — se a faixa aparecer para a pessoa também, é chamado na Unimed |
| `GUIA_NAO_GERADA` | Número da guia não capturado |

### Execução de Sessão
| Código | Causa |
|---|---|
| `SEM_SESSOES_DISPONIVEIS` | qtAutorizadas = 0 |
| `SEM_ITENS_EXECUCAO` | Mensagem visível de bloqueio no portal |
| `SESSOES_ESGOTADAS` | Qtde = 0 na tabela de procedimentos |
| `POPUP_NAO_ABRIU` | Botão "Adicionar Execução Cartão" não encontrado |
| `QR_CODE_INVALIDO` | Erro biométrico do portal |
| `TIMEOUT_QR_CODE` | QR Code não escaneado em 3 minutos |
| `FINALIZACAO_EXECUCAO_FALHOU` | Tela de sucesso não apareceu após "Finalizar Parcial" — execução NÃO gravada no portal |
| `DATA_EXECUCAO_INVALIDA` | `data_execucao` recebida do CRM não permite determinar o dia da sessão |
| `TIPO_ATENDIMENTO_NAO_ENCONTRADO` | Campo obrigatório *Tipo de atendimento* não existe na tela de execução |
| `TIPO_ATENDIMENTO_SEM_OPCAO` | O campo existe mas não oferece a opção "Outras Terapias" |
| `TIPO_ATENDIMENTO_NAO_PREENCHIDO` | Seleção de "Outras Terapias" não foi aceita pelo portal |

### Servidor
| Código | Causa |
|---|---|
| `TIMEOUT` | Subprocesso matado após timeout |
| `SUBPROCESSO_ERRO` | Falha ao spawnar processo |
| `RESULTADO_NAO_PARSEAVEL` | Saiu com código 0 mas stdout sem JSON válido |
| `ROBO_FALHOU` | Saiu com código não-zero sem JSON |
| `ERRO_PRE_EXECUCAO` | Erro antes de iniciar o robô (ex: download de PDF) |
| `GUIA_DB_ERRO` | Guia obtida mas falhou ao inserir no banco |

---

## 6. Configuração

### `unimed-mvp-final/.env`
| Variável | Default | Descrição |
|---|---|---|
| `UNIMED_USUARIO` | — | Login do portal (ex: `300788`) |
| `UNIMED_SENHA` | — | Senha do portal |
| `UNIMED_URL` | `https://rda.unimedsc.com.br/cmagnet/Login.do` | URL de login |
| `HEADLESS` | `false` | Browser invisível |
| `SCREENSHOT_DIR` | `./screenshots` | Diretório de screenshots |
| `LOG_LEVEL` | `info` | Nível de log |
| `DEBUG` | `false` | Modo debug (delay de 10s no final) |
| `NAVEGACAO_TIMEOUT` | `30000` | Timeout de navegação (ms) |
| `CLICK_TIMEOUT` | `10000` | Timeout de clique (ms) |

### `servidor-local/.env`
| Variável | Default | Descrição |
|---|---|---|
| `SUPABASE_URL` | — | URL do Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | — | Service role key (bypass RLS) |
| `UNIMED_USUARIO` | — | Login do portal |
| `UNIMED_SENHA` | — | Senha do portal |
| `ROBO_CAMINHO` | — | Path absoluto para `unimed-mvp-final/` |
| `ROBO_TIMEOUT_MS` | `180000` | Timeout do subprocesso (ms) |
| `ROBO_HEADLESS` | `false` | Browser invisível |
| `PORT` | `9876` | Porta do servidor |
| `CORS_ORIGINS` | `*` | Origens permitidas |

---

## 7. Como o CRM dispara jobs

### Autorização
1. CRM cria linha em `unimed_aprovacao_jobs` com `status='pendente'`
2. CRM chama `POST localhost:9876/executar` com `{ jobIds: [id1, id2, ...] }`
3. Servidor valida, responde 202, executa sequencialmente (3s entre jobs)

**Dois jobs do mesmo paciente no mesmo lote são suportados** — tipos de procedimento
diferentes (psicoterapia e ABA) ou psicólogos diferentes. Nada agrupa ou descarta job por
`paciente_id`, e cada job cria a **sua** guia. A única busca de guia existente
(`executor.ts`, recuperação de `guia_id`) casa por `codigo_guia` + `paciente_id`, e o
`codigo_guia` é único por autorização — não há como uma guia de ABA ser reaproveitada para
psicoterapia.

#### Como a indicação clínica é montada (`executor.ts`)

```
CID <código> <descrição>
CID F41.1 Transtorno de ansiedade generalizada
```

O código é o `cid_snapshot` do job. A descrição vem de `buscarDescricaoCid()`, que consulta a
tabela **`cids`** pelo código.

**Por que não usar `pacientes.cid_descricao_snapshot`:** o `cid_snapshot` do job é de quando o
job foi criado. Em ~12% dos jobs ele diverge do CID atual do paciente, e em ~25% o paciente nem
tem CID preenchido embora o job tenha. Buscar pelo código garante que descrição e código falam
do mesmo diagnóstico.

**Sem descrição o job falha** com `CID_SEM_DESCRICAO`, antes de abrir o navegador. Acontece com
código que não existe no CID-10 (`F41.7`, `F41.32`) e com código válido ainda ausente da tabela
`cids` (`Z50.4`, `H83.0`) — nos dois casos alguém precisa corrigir o cadastro. Decisão da
clínica em 30/09/2026: preferível travar o job a mandar indicação clínica incompleta.

Até 30/09/2026 o texto também trazia `Encaminhamento para psicoterapia`, a quantidade de sessões
e, com `sessoes_por_semana > 1`, os dias de atendimento — que era o que sustentava pedidos de 9
ou 13 sessões diante da operadora. A clínica definiu que o campo leva apenas o diagnóstico; as
colunas `sessoes_por_semana`, `dias_semana` e `cobertura_ate` continuam existindo e sendo usadas
para **calcular a quantidade**, só não entram mais no texto.

### Execução de sessão
1. CRM chama `POST localhost:9876/executar-sessao` com dados completos
2. Servidor cria linha em `unimed_execucao_jobs`, responde 202
3. Executa em background (1 por vez — operador precisa estar presente)
4. **Pós-sucesso (executor-sessao.ts):**
   - Atualiza `agendamentos.status_execucao → 'executado'` com retry (2 tentativas)
   - Usa `dados.data_execucao` (data do agendamento original, não a data atual)
   - Só marca o job como `sucesso` se o agendamento foi atualizado; caso contrário marca `sucesso_parcial`
   - Incrementa `guias.sessoes_executadas`
5. **Data no portal Unimed:** no fluxo série, o robô preenche `dt_serie_N` com a data do agendamento. No fluxo normal (QR code), a Unimed registra a data da leitura do QR (comportamento do portal, não controlável)

### Health check
- CRM faz polling em `GET localhost:9876/health`
- Retorna `{ ok: true }` se servidor está rodando

---

## 8. Problemas conhecidos e workarounds

1. **Campo `NM_PROFISSIONAL` limpo pelo portal** — Após clicar "Atualizar procedimento", o SGU limpa o campo do médico solicitante. **Resolvido em 25/09/2026:** o robô re-preenche antes de finalizar (`garantirSolicitantePreenchido`). Antes disso ele apenas logava um warning e clicava em Finalizar mesmo assim, o que fazia o portal recusar — era a causa do `FINALIZACAO_FALHOU`, o erro mais frequente do robô (312 ocorrências entre 25/05 e 02/09). Em 17/11/2026 as garantias passaram a ser repetidas imediatamente antes do clique em Finalizar, como precaução barata (são idempotentes). **Atenção:** as 24 ocorrências de "Nome do profissional solicitante é obrigatório" que eu atribuí a isso eram outra coisa — erro de classificação do próprio robô (item 2). Não há caso medido que a repetição tenha corrigido.

2. **Detector de erro lia atributo do HTML, não a tela** — Até 17/11/2026 os padrões de erro
   da finalização rodavam contra `page.content()` (HTML cru). O SGU põe em **cada campo
   obrigatório** um atributo com o texto do erro que ele mostraria se o campo estivesse vazio:
   `msg-required="O valor do campo Nome do profissional solicitante é obrigatório."` — presente
   sempre, preenchido ou não. Então o padrão `/valor do campo .* obrigat/` casava **sempre**, e
   qualquer falha nessa tela era reportada como "campo obrigatório", com um pedaço de HTML no
   lugar da mensagem. Em 17/11 isso mascarou 4 tentativas seguidas de uma guia cujo erro real,
   na faixa vermelha, era exceção na comunicação com o Autorizador. **Hoje lemos a faixa
   `td.MagnetoErrorDataTD`** (o próprio JS do portal a usa como marcador de erro) e, sem faixa,
   o `innerText` da página — nunca o HTML cru, que carrega atributos.

3. **`isVisible()` não espera** — `locator.isVisible({ timeout: N })` **não** espera N
   milissegundos: checa na hora e devolve `false` se o elemento ainda não renderizou. Medido
   numa página que renderiza em 2s: `isVisible` devolveu `false` em 66ms; `waitFor` achou em
   2526ms. Usar `waitFor({ state: 'visible', timeout })` sempre que a intenção for esperar —
   no adaptador do SC Saúde há o helper `apareceu()` para isso. **Derrubou execuções em
   28-29/10/2026** e teria quebrado todos os typeaheads do SC Saúde. `isVisible()` só é certo
   para "está aí AGORA?" sobre tela já renderizada.

4. **Clique que funciona e mesmo assim dá timeout** — O `click()` do Playwright espera, por
   padrão, a navegação que ele dispara, e essa espera corre dentro do timeout do clique. Com
   o portal lento, o log mostra `click action done` seguido de
   `waiting for scheduled navigations to finish` e estoura. **Resolvido em 28/10/2026** em
   `buscar_e_abrir_guia.ts`: os cliques que navegam usam `noWaitAfter: true`, e quem espera é
   o `waitForLoadState`/`waitForURL` que já vinha depois. Regra para o resto do robô: **se há
   uma espera explícita depois do clique, o clique não deve esperar de novo.**
5. **Confirmação do envio não era clicada** — Depois de *Finalizar Parcial* o portal abre uma
   página pedindo confirmação do envio à Unimed. Sem esse clique **nada é enviado**. Os dois
   fluxos de execução achavam a página por `url.includes("finalizar_msg")`; em 14/10/2026 o
   endereço mudou e o robô falhou em 100% das execuções do dia, fotografando a página sem
   clicar. **Resolvido em 14/10/2026:** `confirmar_finalizacao.ts` identifica a página pelo
   TEXTO da pergunta (endereço antigo mantido como sinal extra) e `clicarConfirmar()` nunca
   clica em Cancelar. Mesma família dos itens 1 e 3: casamento estreito que quebra calado.

6. **Indicação clínica ficava em branco** — O campo `DS_INDIC_CLINICA` era opcional e o robô só
   logava um warning quando não conseguia preenchê-lo. Em 30/09/2026 a Unimed passou a exigi-lo
   para "Outras Terapias" e uma guia foi **glosada** por sair sem ele. **Resolvido em
   30/09/2026:** o *Tipo de atendimento* passou a ser selecionado antes (ele recarrega o bloco e
   apagava a indicação), o preenchimento confere o valor gravado e falha se ficar vazio, e
   `garantirIndicacaoClinicaPreenchida()` re-preenche antes de finalizar. Mesma família do item 1.

7. **Seleção de médico por nome é frágil** — Se o nome no SGU difere do CRM (iniciais, prefixo DR.), o robô tenta 5 estratégias de fallback. Último recurso: primeiro link "Pessoa Física" na tabela.

8. **Override de `window.confirm()`** — O popup de QR Code precisa de `addInitScript` para auto-aceitar `confirm()`. Backup: handler de dialog registrado.

9. **Situação default = EM_ANALISE** — Se o HTML da finalização não bater com nenhum padrão, o robô reporta EM_ANALISE (conservador). Pode gerar ciclos desnecessários de verificação.

10. **Detecção de série é frágil** — Depende de `input[id="is_serie_1"]` com `value='1'`. Se o SGU mudar esse hidden field, o fluxo série não será detectado.

---

## 9. Mapa de Arquivos

### `unimed-mvp-final/src/`
| Arquivo | Função |
|---|---|
| `index.ts` | Entry point — roteia para autorizar/executar/verificar |
| `autorizacao.ts` | Orquestrador de autorização + campos básicos |
| `executar_sessao.ts` | Orquestrador de execução de sessão |
| `beneficiario.ts` | Navegação + cadastro beneficiário (LOCAL/INTERCAMBIO) |
| `medico.ts` | Busca/cadastro de médico solicitante |
| `procedimento.ts` | Preenchimento do procedimento |
| `anexo.ts` | Upload do pedido médico |
| `finalizar.ts` | Finalização da guia + captura do número |
| `login.ts` | Login no portal |
| `validacao.ts` | Validação do input |
| `types.ts` | Tipos TypeScript |
| `verificar_status.ts` | Verificação de status de guias |

### `unimed-mvp-final/src/execucao/`
| Arquivo | Função |
|---|---|
| `buscar_e_abrir_guia.ts` | Menu → filtro → abre guia |
| `preparar_execucao.ts` | Lê sessões + seleciona regime |
| `abrir_popup_cartao.ts` | Detecta série / abre popup do cartão |
| `aguardar_qrcode.ts` | Espera operador escanear QR Code |
| `finalizar.ts` | Clica Finalizar Parcial + confirmações |
| `tipos.ts` | Tipos + classe RoboError |

### `servidor-local/src/`
| Arquivo | Função |
|---|---|
| `index.ts` | Servidor HTTP + cron |
| `executor.ts` | Converte job → input do robô (autorização) |
| `executor-sessao.ts` | Converte job → input do robô (execução) |
| `verificador.ts` | Lógica do cron de verificação |
| `types.ts` | Tipos do servidor |
| `config.ts` | Leitura de .env |
| `supabase.ts` | Cliente Supabase |

## 10. Robô Casacaresc (portal Benner Conecta)

Robô **Python + Playwright** em `robo-casacaresc/`, disparado pelo mesmo servidor local.

- **Roteamento:** `operadoraDoJob` devolve `casacaresc` quando o plano do job casa com
  `/casa\s*caresc/` (sem acento, sem caixa). Antes disso esses pacientes caíam no default Unimed.
- **Preparo do job:** `servidor-local/src/casacaresc-job.ts`. Categoria `tipico` → `50000470`,
  `aba` → `2250005286`; outras recusam com `PROCEDIMENTO_SEM_EQUIVALENTE`. Carteirinha do snapshot
  (fallback no cadastro). Solicitante = `psicologo_executante_nome` (o psicólogo, com CRP).
  Quantidade = `procedimento_quantidade` calculada pelo CRM.
- **Execução:** `python robo.py --input <json>`, cwd `robo-casacaresc/`, timeout
  `CASACARESC_TIMEOUT_MS` (25 min). O Python vem de `robo-casacaresc/.python-path`, gravado pelo
  `preparar.bat` (que instala o Python via winget quando falta). Sem Python o job falha com `PYTHON_AUSENTE`.
- **Fluxo no portal:** login → Nova Guia Eletiva SP/SADT → carteirinha + lupa → solicitante
  (psicólogo, via "Selecionar outro..." se preciso) → CBO pelo código 251510 (Psicólogo clínico) → procedimento +
  quantidade → executante LUCIANO NOCETI E VIEIRA - MATRIZ → sem anexo → resumo.
- **Autoriza sozinho (desde 17/11/2026, decisão da operação):** no resumo o robô confere
  profissional, CBO, executante, carteirinha e quantidade. A linha do item é achada pelo código do
  procedimento (o TEA/ABA `2250005286` não tem "psicoterapia" no nome); o texto da descrição é só
  reserva. Se tudo bater, clica em Autorizar. Se não
  bater, NÃO autoriza e falha com `RESUMO_DIVERGENTE`. Se o portal não sair do resumo em 90s, falha com
  `AUTORIZAR_SEM_RESPOSTA` (conferir no portal antes de pedir de novo). O recibo pode abrir na mesma aba
  ou em aba nova; as duas são tratadas.
- **Leitura do recibo:** número da guia (atribuído pela operadora; senão número da guia, guia no
  prestador, senha ou `id` da URL), senha, data da autorização, validade da senha e Qtde. Aut. do item.
  Print + HTML do recibo ficam em `resultados/prints/` e o print sobe como protocolo da guia. Depois do
  clique em Autorizar o robô NUNCA devolve falha: o que não leu vai como `observacao` (evita pedir de
  novo e duplicar a guia).
- **Resultado:** mesmo contrato `=== RESULTADO ===` do robô TypeScript. Sem número legível na tela,
  devolve sucesso com `observacao` pedindo conferência do comprovante.
- **Guia no CRM:** `codigo_guia` = número lido, `sessoes_autorizadas` = Qtde. Aut. lida (senão a pedida),
  `data_emissao` = data da autorização lida (senão hoje), `data_validade` = validade lida (senão +60 dias).
- **Preparo por PC:** `iniciar-servidor.bat` chama `robo-casacaresc/preparar.bat` (pip install e
  senha uma vez, em `robo-casacaresc/.env`). Nunca bloqueia o servidor. Sem `.env`, o job falha com
  `CASACARESC_SEM_SENHA`.

### 10.1 Guia em análise e checagem de 4 em 4 horas (17/11/2026)

- Depois do Autorizar o portal mostra "Guia enviada para processamento"; o robô espera até
  `PROCESSAMENTO_MIN` (5) minutos e lê o **Nº Guia Prestador** no resumo.
- Em seguida consulta **Pesquisa de Guias** (`/Guias/PesquisaGuia/PesquisaGuias`): filtra pelo Nº Guia
  Prestador a partir da data da solicitação, clica Pesquisar e lê a linha (Situação e Nº Guia
  Operadora). Situação: "Autorizada" → APROVADO; "Negada/Indeferida/Cancelada" → NEGADA; o resto
  (ex.: "Em análise") → EM_ANALISE.
- No CRM: `codigo_guia` = Nº Guia Operadora (senão o do prestador); `numero_guia_unimed` do job = Nº Guia
  Prestador (chave da checagem). EM_ANALISE gera job `sucesso_em_analise` e guia `em_analise`; o CRM
  tira o paciente da Renovação, mostra a guia no Acompanhamento e bloqueia novo pedido enquanto isso.
- **Checagem:** `servidor-local/src/casacaresc-verificador.ts`, chamada no início de
  `verificarJobsEmAnalise` (cron de 4h e botão "verificar todas") e por `verificarUmaGuia` quando o job é
  Casacaresc (botão "Verificar no portal" do Acompanhamento, no CRM). Sem prazo: segue até Autorizada ou
  Negada (guia `negada`, job `negado`). Roda `robo.py --verificar lista.json` com perfil de navegador
  próprio (`perfil_verificacao/`) para não colidir com uma autorização em andamento.
- **Autorizada depois (19/11/2026):** o robô abre a guia pelo link de ver da linha (número da guia ou
  visualizar/detalhe; nunca clica em botão da linha) e lê data da autorização, validade e Qtde. Aut. com
  o mesmo `ler_recibo` da autorização. A guia vira `ativa` com: `codigo_guia` = Nº Guia Operadora,
  `data_emissao` = data da autorização (sem leitura: dia da checagem), `mes_utilizacao` = mês dela,
  `data_validade` = a lida ou +60 dias, `sessoes_autorizadas` = a lida (sem leitura: a pedida). O que
  não foi lido vira recado "Conferir no portal" nas observações da guia. Com a guia `ativa`, o gatilho
  `tg_aplicar_guia` vincula as sessões e o paciente sai da Renovação.
- **PC sem a senha do portal (19/11/2026):** `--verificar` devolve `SEM_SENHA` sem abrir navegador e o
  servidor não grava nada. Antes esse PC gravava "Senha do portal Casacaresc não configurada" na guia a
  cada 4h e a checagem não andava. No botão manual, a resposta é a instrução de abrir o `iniciar.bat`.
- **Continua em análise:** limpa `erro_codigo`/`erro_mensagem` velhos do job (recado de checagem que falhou).
- **Retorno do botão manual:** `POST /verificar/:jobId` devolve `situacao` (APROVADO, NEGADA, EM_ANALISE,
  NAO_ENCONTRADA, ERRO, SEM_SENHA) e `situacao_texto`, para o CRM dizer o resultado.

### 10.2 Senha da guia (22/12/2026)

A senha da guia (usada pelo robô de execução na Pesquisa de Guias) é lida na tela **Detalhes da Guia > Dados da Autorização**
(campos *Senha* e *Validade*). Como abrir: na lista da Pesquisa de Guias, **marca a caixinha da guia e clica em "Detalhes"** da barra
de cima (clicar na linha não abre). Só leitura: o robô nunca clica em Gerar Cobrança, Editar, Cancelar, Incluir Anexo ou Salvar.
- `robo.py`: `abrir_detalhes_marcando`, `extrair_senha_validade` (só aceita a tela cujo Nº Guia Prestador é o da guia pedida), `ler_senha_da_guia`.
- Autorização na hora: depois da Pesquisa de Guias, se a guia está Autorizada, lê a senha e devolve `senha_autorizacao` e `validade_senha`;
  `executor.ts` grava as duas no job. Checagem de 4 em 4 horas (`casacaresc-verificador.ts`): ao aprovar, grava a senha no job se ainda estiver vazia.
- Correção: `JS_LER_PESQUISA` confundia a barra de botões com o cabeçalho da lista e nunca achava a guia (`consultar_guia` devolvia vazio); agora
  usa só linhas folha e exige uma célula "Nº Guia Prestador".
- **Passada única (guias antigas, só leitura):** `cd servidor-local && npm run casacaresc:passada-senhas` lê o portal e **não grava**;
  guarda o lido em `servidor-local/passada-senhas-resultado.json` (fora do git, tem senhas) e mostra só contagens. Depois de conferir:
  `npm run casacaresc:passada-senhas -- --gravar` grava só onde `senha_autorizacao` está vazia (nunca sobrescreve; `validade_senha` só se vazia).
  `PYTHON_CASACARESC` aponta outro Python, se o PC não tiver o do `preparar.bat`.
- Robô de execução: `guia.senha` vazia → erro antes de abrir o navegador: "A guia está sem a senha no CRM. Confira a guia autorizada."

## 11. Robô GEAP — execução de guias SP/SADT (03/12/2026, em teste)

Executa no portal da GEAP (geap.topsaude.com.br) a guia SP/SADT que o CRM já conferiu: digita a guia com
uma linha por sessão, salva, finaliza, gera e envia o lote, confere o recibo e anexa a foto da guia.
**Ainda não testado contra o portal de verdade:** os seletores da primeira versão são pelo rótulo
impresso e são ajustados no modo ensaio (abaixo).

### 11.1 Contrato com o CRM

- O CRM cria linhas em `geap_execucao_jobs` (`status = 'pendente'`) e chama `POST /geap/executar` com
  `{"jobIds": ["uuid", ...]}`. Resposta imediata `202 {aceitos, recusados, fila}`; só jobs `pendente` entram.
- Colunas que o robô LÊ: `id, status, payload (jsonb), tentativa, numero_guia_prestador, numero_lote,
  numero_protocolo`.
- Colunas que o robô GRAVA — só estas, pela seção 5 do contrato do CRM (`docs/robo-geap-contrato.md`):
  `status, worker_id, pego_em, iniciado_em, concluido_em, duracao_ms, resultado, numero_guia_prestador,
  numero_lote, numero_protocolo, recibo_aceito, anexo_enviado, erro_passo, erro_mensagem`. Os nomes do erro
  são `erro_passo` e `erro_mensagem` (até 03/12 o servidor mandava `passo_erro`/`mensagem_erro`, que não
  existem: o banco recusava o UPDATE de pegar o job e ele nunca rodava).
- Status que o servidor grava: `executando` (ao pegar; `worker_id` = PC-pid, `pego_em`/`iniciado_em`),
  `concluida` ou `erro`. `tentativa` NÃO é gravada pelo robô: o gatilho do CRM soma 1 quando o status vira
  `executando`.
- Payload: `guia` (campos 4, 5, 8, 10, 13, 15–18, 22, 25, 27, 28), `procedimento` (`tipo` tipico/aba/neuro,
  `codigo`, `descricao`, `valor_unitario`), `datas_execucao` (dd/mm/aaaa, na ordem) e `anexo_guia`
  (`storage_bucket`, `storage_path`, `nome_arquivo`). Exemplo fictício: `unimed-mvp-final/ensaio/payload.exemplo.json`.
- Resultado de sucesso: `{status: "concluida", numero_guia_prestador, numero_lote, numero_protocolo,
  recibo_aceito: true, anexo_enviado: true, concluido_em (ISO -03:00)}`. Erro: `{status: "erro", passo,
  mensagem, numero_guia_prestador, numero_lote, numero_protocolo}` + `screenshot_path`/`html_path` do dump.
  `passo` ∈ `retomada | login | criar_guia | salvar_guia | finalizar_guia | gerar_lote | enviar_lote | recibo | anexo`.

### 11.1b Ligar a GEAP num computador (08/12/2026)

Rodar `configurar-geap.bat` na pasta do robô e digitar a senha do portal GEAP (duas vezes). Ele grava
`GEAP_SENHA="..."` nos dois `.env` (aspas por causa do "#"; UTF-8 sem BOM). Depois, fechar a janela preta e
abrir o `iniciar.bat`. O código de acesso (20055633) é fixo no robô. A senha nunca vai para o GitHub.

### 11.2 Travas

- **Anti-duplicação:** job que já tem `numero_guia_prestador` NÃO abre o robô: erro passo `retomada`,
  "Guia já criada no portal (número X). Precisa conferência manual antes de reprocessar." (servidor e robô
  checam). O auto-reset de jobs travados do `index.ts` **não** mexe nesta tabela: voltar um job GEAP para
  `pendente` sozinho poderia criar guia duplicada.
- **Retomada (04/12/2026):** a gestão clica em "Retomar no robô" no CRM (RPC `geap_retomar_execucao`, migration
  424 do CRM): o job volta para `pendente` com `retomar = true`. Só com `retomar` o servidor deixa passar job que
  já tem número de guia; ao pegar o job grava `retomar = false` e manda `retomar: true` no input do robô. O robô
  (`retomada.ts`) **nunca cria guia nova**: se ainda não há lote, acha a guia pela "Pesquisa Guia" e lê a
  situação. "Em Digitação": abre e finaliza. "Digitação Concluída": segue. Outra situação (Enviada etc.): para
  sem mexer, erro passo `retomada`. Depois segue dos números gravados: gera lote só se não há lote, envia só se
  não há protocolo, e faz recibo e anexo.
- **Números na hora:** o robô imprime `@@GEAP_NUMEROS {...}` assim que lê cada número (guia logo depois de
  salvar, lote logo depois de gerar, protocolo logo depois de enviar); o servidor grava na mesma hora.
  Número já gravado nunca é apagado nem trocado (`numerosParaGravar`).
- **Foto antes do portal:** o servidor baixa `anexo_guia` do Storage antes de abrir o robô; sem foto, erro
  `anexo` sem tocar no portal. Arquivo temporário em `%TEMP%\geap-jobs\<job>.<ext>`, apagado no fim (também no erro).
- **Um job por vez:** fila própria em `geap-executor.ts`; o job só é pego com `UPDATE ... WHERE status='pendente'`.
- **Lote:** só a guia do job é marcada; se houver outra marcada, para (`gerar_lote`).
- **Carteirinha:** o nome que o portal mostra no campo 10 tem que bater com `guia.nome_beneficiario` (sem
  acento, caixa e espaços extras), senão para: "Carteirinha não confere com o nome do paciente".
- **Antes de salvar:** linhas de execução = número de datas e 65 Total Geral = datas × valor unitário.
- **Diálogos do navegador:** `alert` é aceito e guardado (o protocolo vem num alert); `confirm` é recusado,
  exceto no clique da ação do passo (salvar, finalizar, gerar, enviar, processar).
- **Sem dado de paciente no console:** o servidor só repassa as linhas `[geap <job>] ...`; stderr do robô
  não vai para o console.

### 11.3 Passo a passo no portal (`unimed-mvp-final/src/geap/`)

1. `login` (`login.ts`): portalprestador → login.geap.com.br, código 20055633 + `GEAP_SENHA`, fecha até 2
   avisos, card "Portal TISS" abre aba nova (geap.topsaude.com.br) — o robô segue nela.
2. `criar_guia` (`guia.ts`): TISS > Digitação TISS > Guia de SP/SADT > Nova Guia > Criar Guia. Campos 4, 5, 8
   (confere o 10), 13 = 20055633, 15, 16 = "06 - CRM...", 17, 18 = opção que termina com a UF, 19 = 225125
   (precisa aparecer "Médico clínico"), 21 = "1 - Eletiva", 22, 24 = "22 - ...", 25, 26 (só aba/neuro digita),
   27, 28, 29 = 20055633, 31 = CNES 9378715 (apaga o 9999999), 32 = "03 - Outras Terapias", 33 = "9 - Não
   Acidentes", 91 = "01 - Ambulatorial". Execução: uma linha por data (37, 40 = "22 -", 41, 42 só aba/neuro,
   43 = 1, 46 = 1,00, 47 = valor "66,00"); da 2ª em diante, ".: Incluir Procedimento :." de DENTRO de Dados
   da Execução. Confere linhas e total.
3. `salvar_guia`: disquete → "Guia N gerada com sucesso." (grava N na hora) e "(Em Digitação)".
4. `finalizar_guia`: lápis → "Guia N finalizada com sucesso." e "(Digitação Concluída)".
5. `gerar_lote` (`faturamento.ts`): TISS > Digitação TISS > Lote de Faturamento > Nova Remessa, Intercâmbio
   "Não", marca só a linha com Nº Guia = N, engrenagem "Executar" → "Lote(s) L, gerado(s) com sucesso".
6. `enviar_lote`: Pesquisar Remessas > Executar > linha Nº Lote = L e "Liberado para Emissão" > Enviar →
   alert "... Protocolo nº.P" (lido e aceito).
7. `recibo`: TISS > 2ª via recibo entrega, Referência mais recente pela data (`escolherReferenciaMaisRecente`),
   procura o protocolo paginando (Próximo), rádio + Executar; exige "Recibo de Entrega de Arquivo - Aceito"
   e "Não houve ocorrência de erros".
8. `anexo`: TISS > Anexo Conta Medica, mesma Referência ("Lista de Nrs obtida"), NR = P ("Lista de Contas
   obtida"), Conta = N, Tipo Anexo "AUTORIZAÇÃO PRÉVIA", Descrição "autorização", foto pelo input de arquivo
   (sem diálogo do Windows), confere a miniatura, Processar → "Dados Salvos com sucesso" com NR e Conta.
9. Grava o resultado de sucesso.

**Recarregamento (postback):** todo campo preenchido recarrega a página (~1 s, rolagem volta ao topo). Depois
de cada campo o robô espera (rede ociosa + sem postback ASP.NET/jQuery), **acha o campo de novo** e confere o
valor; sumiu, preenche de novo (até 3 vezes, depois erro). Selects pelo texto da opção, nunca pelo índice.
Campos pelo rótulo (`seletores.ts`) até o ensaio dar o `id` real (campo `css`, que tem prioridade); tabelas pelo
título da coluna (`tabelas.ts`), nunca pela posição na tela. Tempo máximo por passo: `GEAP_PASSO_TIMEOUT_MS`
(5 min); o job inteiro: `GEAP_TIMEOUT_MS` no servidor (30 min).

**Erro:** print + HTML em `unimed-mvp-final/screenshots/geap-<job>-<passo>.{png,html}` (fora do git),
mensagem em português simples, números parciais preservados.

### 11.3.1 O que o ensaio de 03/12/2026 mostrou do portal

- **Telas em iframe.** O menu do TISS abre cada tela pela função `abrirLink` do portal. Digitação TISS (Guia
  SP/SADT, Lote de Faturamento) abre no iframe `principal2`, e a **barra azul** fica em OUTRO iframe,
  `toolbarMvcToAsp`. 2ª via de recibo e Anexo Conta Médica são carregadas direto na página. O robô abre a tela
  clicando no próprio link do menu pelo `data-href` (`TELA` em `seletores.ts`), sem passar o mouse no menu, e
  preenche dentro do iframe (`abrirTela` em `portal.ts`).
- **Ids reais da guia** (ASP.NET WebForms) em `GUIA` de `seletores.ts`. Linhas de execução pelo id com o
  número da linha: `#ProcedimentosRealizadosUC1_dtlProcedimentoRealizado_txtDataExame_{i}_txtData_{i}`,
  `..._ucProcedimento_{i}_ddlTabela_{i}`, `..._txtCodigoProcedimento_{i}`, `..._txtQtdeExame_{i}`,
  `..._txtPercRA_{i}` (46 Fator), `..._txtValorUnitario_{i}`. Incluir linha:
  `#ProcedimentosRealizadosUC1_lnkIncluirProcedimento` (o da Solicitação é `DadosSolicitacaoUC1_...`).
  Total: `#TotalGuiaUC1_txtTotalGeral`. Criar Guia: `#TabContainerGuia_TPNovaGuia_NovaGuiaButton`.
- **CBO:** o "Médico clínico" aparece no campo `..._BuscaCBOS1_txtCBOSNome`, não como texto solto.
- **Formatação do portal:** quantidade "1" vira "1,00"; a conferência compara campo numérico pelo número.
- **Barra (iframe `toolbarMvcToAsp`)** depois de Criar Guia: Voltar, Limpar, **Salvar** (`gravar.gif`),
  Imprimir, **Finalizar** (`finalizar.gif`); antes, só Limpar e Executar. Clique pelo `title`.
- **Login:** o botão fica em "Entrando..." alguns segundos; o robô espera o card "Portal TISS" ou o botão voltar
  a "Entrar" (senha recusada).
- **Datas (primeiro teste real, 03/12/2026):** o portal recusa data depois de hoje ("Data inválida. A data não deve
  ser superior ao dia de hoje.") e apaga o campo. O robô barra antes de abrir o navegador (`problemasDoPayload`)
  data da autorização (4), da solicitação (22) ou de sessão no futuro, com a instrução de conferir a foto.
- **Senha (5):** o portal recusa senha cancelada com o aviso "Senha cancelada." — não há o que o robô faça; a guia
  precisa ser conferida no portal/CRM.
- **Avisos do portal:** campo recusado com `alert()` sai na mensagem de erro como `O portal avisou: "..."`.
- **Barra = envio do formulário:** `AcaoToolBar(n)` grava `hidAcao` e envia o `form01` inteiro (3 Salvar, 5
  Executar/pesquisar, 7 Finalizar). Campo `disabled` (ex.: 29) não é enviado. Quarto teste real: Finalizar quebrou
  no servidor do portal (`ContratadoExecutanteUC.GetBind`, Convert.ToInt32) com a guia já salva. Antes do
  Finalizar o robô confere os numéricos do Executante; a página "Server Error" vira mensagem curta.
- **Enviar lote (sexto teste real):** aba Pesquisar Remessas, filtro "Nº Lote"
  (`#TabContainerRemessa_PesquisaRemessa_txtNumeroLote`), situação padrão "1 - Liberado para Emissão". O "Executar"
  recarrega o quadro inteiro: o robô espera a linha do lote com o botão "Enviar" aparecer antes de clicar.
- **Recibo (sexto teste real):** 2ª via de recibo entrega: referência mais recente, pagina até achar o protocolo,
  marca o rádio e clica em `#btnExecutar` (espera aparecer). Confere "Recibo de Entrega de Arquivo - Aceito" e
  "Não houve ocorrência de erros". Só leitura.
- **Anexo (sexto teste real):** Anexo Conta Médica com ids fixos: `#dropReferencia` (a do recibo), `#dropNr`
  (o NR é o nº do protocolo), `#dropConta` (texto = nº da guia), `#dropTipoAnexo` (AUTORIZAÇÃO PRÉVIA),
  `#txtAnexoDesc`, `input[type=file]`, botão "Processar". O envio do arquivo é confirmado pelo cartão do Dropzone `.dz-preview.dz-success` (PDF
  não tem miniatura e o portal renomeia o arquivo). NR e conta chegam depois do aviso "obtida": o robô
  espera a opção aparecer.
- **Pesquisa Guia (só leitura):** aba `__tab_TabContainerGuia_TPPesquisaGuia`, emissão de/até
  (`..._txtInicioEmissao_txtData`, `..._txtFimEmissao_txtData`), "Executar" da barra lista; o número da guia é um
  link que abre a guia. O filtro "Situação" (`..._ddlSituacao`) vem em "Em Digitação" e não tem "todas": a retomada
  pesquisa `EM_DIGITACAO`, depois `DIGITACAO_CONCLUIDA`, depois `ENVIADA`, e procura o ícone "Executar" de novo
  a cada volta (o postback redesenha a barra).
- **tsx x navegador (terceiro teste real):** o servidor roda o robô com tsx (esbuild), que injeta `__name(...)` nas
  funções nomeadas; dentro do navegador isso não existe e o `evaluate()` quebrava. `executar.ts` define um
  `__name` neutro por `context.addInitScript`. O ensaio roda com o mesmo tsx do servidor para não divergir.
- **Barra (segundo teste real):** ícones achados pelo `title` (`\bSalvar\b`, `\bFinalizar\b`, `\bExecutar\b`) no
  iframe `toolbarMvcToAsp`, procurado de novo pelo nome se o portal o trocar (`procurarIcone`); o ensaio confere
  que Salvar e Finalizar seriam achados, sem clicar. Sem "gerada/finalizada com sucesso", o texto do painel de
  inconsistências (`#MensagemUC1_pnlMsgs`, `lerInconsistencias`) e o último aviso do portal vão na mensagem.
- **Ainda não visto no portal:** as telas dos passos 3 a 8 (salvar, finalizar, lote, envio, recibo, anexo). Os
  seletores delas seguem pelo rótulo/título da coluna e serão confirmados no primeiro teste real.

### 11.4 Senha e configuração

`GEAP_SENHA` no `.env` do `servidor-local` (o servidor repassa ao robô) e, para o ensaio, no `.env` do
`unimed-mvp-final`. **Senha com `#` tem que ficar entre aspas** (`GEAP_SENHA="..."`), senão o
dotenv corta no `#` e o portal só diz que não aceitou. O robô recusa com essa instrução quando acha `#` sem aspas
na linha, e o servidor avisa ao subir. Vazia: o servidor sobe e os outros robôs seguem iguais; o job GEAP para em `login` com
aviso. Opcionais: `GEAP_URL`, `GEAP_PASSO_TIMEOUT_MS`, `GEAP_ACAO_TIMEOUT_MS`, `GEAP_NAVEGACAO_TIMEOUT_MS`,
`GEAP_POSTBACK_TIMEOUT_MS`, `GEAP_TIMEOUT_MS`.

**PC de teste (só GEAP):** `VERIFICACAO_AUTOMATICA=false` (o cron de 4h das guias em análise não inicia; ele entra
no portal da Unimed e, sem a senha real, poderia bloquear a conta) e `SOMENTE_GEAP=true` (pula a checagem da
versão da senha da Unimed e recusa com 403 `/executar`, `/executar-sessao`, `/verificar-em-analise` e
`/verificar/:id`). Padrões `true`/`false` = recepção sem mudança. `/health` mostra os dois.

### 11.5 Modo ensaio

`cd unimed-mvp-final && npm run geap:ensaio` lê `ensaio/payload.json` (fora do git; copie o exemplo), abre o
navegador visível, faz login e preenche a guia inteira (passos 1 e 2, com todas as linhas e a conferência do
total), tira `ensaio/ensaio-final.png` e **para antes do disquete**: nada é salvo no portal e o Supabase não é
tocado. O HTML de cada tela (e de cada iframe) vai para `ensaio/dumps/` para mapear os seletores. Prints:
`ensaio/ensaio-final-1-topo.png` (topo da guia) e `ensaio/ensaio-final.png` (execução e 65 - Total Geral).
Navegador: o Chromium do Playwright; se não estiver instalado no PC, o Microsoft Edge (como o robô Casacaresc). `GEAP_ENSAIO_ESPERA_MS`
(15 s) deixa a janela aberta no fim.

### 11.6 Testes

`cd unimed-mvp-final && npm run test:geap` (valor no formato do portal, descrição por tipo, referência mais
recente, protocolo do alert, números das mensagens, nome, UF, total, trava anti-duplicação, payload) e
`cd servidor-local && npm test` (marcador de números, nunca apagar número, trava, resultado, passo provável).
Runner do próprio Node (`node:test`), sem dependência nova.

---

## 12. Robô Casacaresc — execução (faturamento) de guias SP/SADT (22/12/2026, em teste)

Segundo robô da Casacaresc (o primeiro, Python, só **autoriza**). Este **fatura**: acha a guia já autorizada,
gera a guia de cobrança, lança as datas realizadas, salva e anexa a guia assinada. Em TypeScript/Playwright,
mesmo modelo do robô GEAP: `unimed-mvp-final/src/casacaresc/` (`executar.ts` orquestra, `fluxo.ts` mexe nas telas,
`regras.ts` são as regras puras com testes, `portal.ts` ajudantes, `config.ts` credenciais, `ensaio.ts`).

**Contrato com o CRM** (tabela `casacaresc_execucao_jobs`): o CRM chama `POST /casacaresc/executar {"jobIds":[...]}`.
Fila própria, um job por vez; recusa job inexistente ou não pendente; job que já tem `numero_guia_cobranca`
termina em erro no passo `retomada` sem abrir o navegador. O robô grava: `status`, `worker_id`, `pego_em`,
`iniciado_em`, `concluido_em`, `duracao_ms`, `resultado`, `numero_guia_cobranca`, `anexo_enviado`, `erro_passo`,
`erro_mensagem`. Payload: `guia{senha (obrigatória, campo 5 TISS; é o que a pesquisa usa), numero_guia_prestador (opcional; só confere na lista), numero_carteira, nome_beneficiario}`,
`procedimento{tipo,codigo,valor_unitario}`, `profissional_executante|null`, `datas_execucao[]`, `anexo_guia`.

**Validações antes de abrir o navegador:** datas dd/mm/aaaa reais, sem repetição e nenhuma no futuro (hora de
Brasília); código x valor (50000470 = 83,66 tipico; 225000286 = 110,00 tea); anexo presente; o servidor ainda
confere tipo (DOC, DOCX, JPEG, JPG, PNG, PDF, ZIP) e tamanho (até 15 MB) do arquivo baixado.

**Fluxo no portal:** login → Pesquisar Guias > Pesquisa de Guias (preenche SÓ o campo **Nº Guia Operadora/Senha** com a senha da guia e clica em Pesquisar; datas e demais filtros ficam como o portal preenche) → exatamente 1 guia
Autorizada, Solicit. SP/SADT, carteirinha do pedido → marcar e "Gerar Cobrança SP/SADT" → Tipo de Atendimento
"Terapias", Indicação Acidente "Não acidente", Regime "Ambulatorial" (conferidos) → Itens Executados (CBO 251510,
data, valor unitário — Quantidade e Fator já vêm 1 e 1,00, o robô só confere; sobras apagadas pela lixeira uma a uma conferindo a contagem; total de cada
linha conferido) → Dados da Execução (Luciano, ou o profissional se houver exatamente 1 opção; senão Luciano e
`resultado.executante = "luciano (psicóloga sem cadastro)"`) → Anexos (só Próximo) → Resumo (linhas, datas e Total
Geral = n × valor; se não bater, NÃO salva) → Salvar ("Sair do site?" aceito) → Detalhes da Guia: lê o
"Nº Guia Prestador" e **grava na hora** (marcador `@@CASACARESC_NUMEROS`) → Incluir Anexo > DOCUMENTO > arquivo > Incluir.

**Passos de erro** (`erro_passo`): `retomada`, `validacao`, `login`, `pesquisar_guia`, `gerar_cobranca`, `atendimento`,
`itens`, `executante`, `anexos_tela`, `resumo`, `salvar`, `detalhes_guia`, `anexo`. Alertas do navegador e mensagens
da tela entram na `erro_mensagem`.

**Lições da GEAP aplicadas:** o servidor abre o robô com o mesmo `tsx` que o ensaio usa; `__name` neutro no
navegador (`addInitScript`); teste de regressão que barra caractere de controle escondido nos `.ts`; número da guia
gravado no instante em que aparece; nunca clicar em Salvar fora de job real.

**Credenciais:** as mesmas do robô de autorização — `CASACARESC_EMAIL`/`CASACARESC_SENHA` (se existirem no
`servidor-local/.env`) ou `EMAIL`/`SENHA` do `robo-casacaresc/.env`. Nunca em log. Senha com `#` precisa de aspas.

**PC de teste (`SOMENTE_GEAP=true`):** `/casacaresc/executar` e `/geap/executar` NÃO são bloqueadas (teste de
regressão em `casacaresc-exec-regras.test.ts`); Unimed e SC Saúde continuam recusadas.

**Ensaio:** `npm run casacaresc:ensaio` (em `unimed-mvp-final`), com `ensaio/casacaresc-payload.json` (fora do git;
modelo: `casacaresc-payload.exemplo.json`) ou montado de um job real com `npm run casacaresc:montar-ensaio -- <id>` (em
`servidor-local`). Vai até o Resumo e para antes do Salvar; mostra guia achada, linhas preenchidas/apagadas,
executante e se o botão Salvar seria achado, sem clicar. Testes: `npm run test:casacaresc` e `npm test` (servidor).

**Validado no portal real (22/12/2026, ensaio até o Resumo):** login, Pesquisa de Guias (precisa clicar em
Pesquisar; o Enter não busca), Gerar Cobrança, Atendimento, Itens (cada sessão é um bloco `table[ng-repeat*="termos"]`
com campos `placeHolder.*`; a lixeira abre o modal "Sim, desejo remover"), Dados da Execução e Resumo. **Ainda NÃO
validados** (só o Salvar real mostra): Detalhes da Guia (leitura do Nº Guia Prestador) e o anexo.

**Achados do ensaio real:**
- O portal recusa valor informado acima do "Vlr. Unit. Negociado" ("Valor informado não pode ser superior ao negociado").
  Na guia do ensaio o negociado era R$ 0,06, então 83,66 não passa da tela de itens. É dado da tabela de preços do portal.
- Contratado Executante só lista prestadores contratados (a clínica); a psicóloga não aparece, então fica o Luciano
  (`luciano (psicóloga sem cadastro)`). A tela tem uma área "Profissionais Executantes > Incluir novo" que o robô não usa.
- **Mudança de contrato (22/12/2026):** a pesquisa é pela **senha da guia** (`guia.senha`, obrigatória; sem ela o pedido é recusado antes de abrir o navegador). `guia.numero_guia_prestador` é opcional e, se vier, o Nº Guia Prestador da lista tem que bater. O robô não mexe em datas nem em outros filtros da pesquisa.
- 2º ensaio (valor real 83,66, sem ajuste): a pesquisa pela senha achou 1 guia Autorizada; chegou ao Resumo com 2 linhas, CBO 251510, 83,66 em cada, total 167,32, CNES e botão Salvar. O Vlr. Unit. Negociado lido ficou 0,00 (campo sem valor; o portal não recusou), então o diagnóstico só para se ficar entre 0 e o valor do pedido.
- Itens: o robô só faz CBO, Data Realização e Vlr. Unit. Inform. (Quantidade e Fator já vêm 1 e 1,00; só confere). Lê o Vlr. Unit. Negociado depois de cada ação e para se ficar entre 0 e o valor do pedido.
- Código do TEA: o robô de autorização usa 2250005286; 225000286 não aparece na pesquisa de procedimentos do portal.
