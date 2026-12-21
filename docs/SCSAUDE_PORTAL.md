# SC Saúde — mapeamento do portal

> **Status: reconhecimento em andamento.** Nada implementado no robô ainda, nada em produção.
> Este documento registra o que já foi confirmado **contra o portal real**, para que o adaptador
> seja escrito em cima de fato e não de suposição.
>
> O processo de negócio descrito pela operação está no documento *"Solicitação de autorização
> SC Saúde"*. Este arquivo cobre **como o portal se comporta** — inclusive várias coisas que
> aquele documento não menciona porque quem opera à mão nem percebe.

---

## 1. Acesso

| | |
|---|---|
| Portal | `https://portal.scsaude.sc.gov.br/sistemas` |
| Após login | `https://atendimento.scsaude.sc.gov.br/home` |
| Versão vista | Atendimento 4.56.5 |
| Operadora (id interno) | `757444` |

Credenciais ficam em `unimed-mvp-final/.env` como `SCSAUDE_USUARIO` e `SCSAUDE_SENHA`, fora do
controle de versão. **Este repositório é público — nunca commite as credenciais.**

> **A senha precisa estar entre aspas no `.env`.** Ela contém `#`, e o `dotenv` trata isso como
> início de comentário: sem aspas o valor é truncado no `#` e o portal responde apenas
> "usuário e/ou senha inválidos", sem nada apontando para o arquivo de configuração.
> Foi o primeiro problema que enfrentamos, e custou duas rodadas.

---

## 2. Fluxo mapeado

Tudo abaixo foi confirmado executando contra o portal em 29/09/2026.

### 2.1 Login

| Campo | Seletor |
|---|---|
| Usuário | `input[name="username"]` |
| Senha | `input[name="password"]` (id é `senha`, não `password`) |
| Entrar | `input[name="submit"]` |

O botão é `input[type=submit]` com `value="Entrar"` — **não tem texto**. Clicar por texto
(`getByText`) acha outro elemento e o formulário nunca é enviado, sem erro aparente.

Erros de login aparecem em `#login-error`, `#username-error` e `#password-error`.

### 2.2 Menu

Após o login, a tela oferece **Análise de Contas · Atendimento · Setup**. Clicar em
"Atendimento" leva para outro domínio (`atendimento.scsaude.sc.gov.br`) — a navegação entre
domínios derruba qualquer `page.evaluate()` disparado cedo demais.

Menu lateral: Painel · Atendimentos (Novo, Meus Atendimentos, Solicitações e Encaminhamentos) · Sair.

### 2.3 Novo atendimento

`/atendimentos/novo` oferece dois caminhos:

| Botão | Seletor |
|---|---|
| Solicitação de Autorização | `input[name="form-selecao:btn-proc-solic-aut"]` |
| Captura / Execução | `input[name="form-selecao:btn-proc-captura-execucao"]` |

O SOP manda usar **Captura / Execução** mesmo para solicitar autorização.

### 2.4 Localizar o beneficiário

| Campo | Seletor |
|---|---|
| Operadora | `select[name="form-principal:select-operadora"]` |
| Tipo de atendimento | `select[name="form-principal:select-tipo-atendimento"]` |
| Nº da carteira | `input[name="form-principal:numeroCarteira:value"]` |
| Nome | `input[name="form-principal:nomeBeneficiario:value"]` |
| CPF | `input[name="form-principal:cpfBeneficiario:value"]` |
| Próximo Passo | `input[name="form-principal:criar-atendimento-button"]` |

Quatro armadilhas, nenhuma delas no documento da operação:

1. **A operadora é obrigatória e vem vazia.** Só existe uma opção real ("SC Saúde", valor `757444`).
   Sem ela o "Próximo Passo" fica `disabled`.
2. **Escolher a operadora limpa o tipo de atendimento.** A ordem correta é operadora → esperar o
   recarregamento → tipo.
3. **O tipo tem vizinhas parecidas:** Internação, SADT, SADT Internado, SADT Pronto Socorro.
   A correta é `SADT` exato — casar por "contém SADT" pega a errada.
4. **Os três campos de busca são typeahead** (`data-provide="typeahead"`), com um
   `:hiddenId` que guarda a escolha. `fill()` grava o valor sem disparar a busca: é preciso
   **digitar** (`pressSequentially`) e clicar na sugestão. O botão só habilita depois disso.

O formulário monta em AJAX. Espere pelo elemento (`waitForSelector`), nunca por tempo fixo.

### 2.5 Capturar Guias

`/guias/capturas?cid=1` — é a "nuvem" do documento. Tem:

- botão **Digitar uma Guia** (leva ao formulário de nova solicitação)
- filtro por Número da Guia e intervalo de Data da Solicitação
- tabela: Data · Número da Guia · Tipo da Guia · Solicitante · Senha · Validade · Situação
- ícone **Capturar guias**, habilitado conforme o status

### 2.6 Formulário da guia

`/solicitacoes/exames/novo?cid=1`, alcançado pelo botão **Digitar uma Guia**.

| Campo | Seletor (prefixo `form-principal:`) |
|---|---|
| Nº guia do prestador | `numeGuiaPrestador` |
| Nº guia principal | `numeGuiaPrincipal` |
| Carteirinha | `numeroCarteira` |
| Atendimento RN | `atendimentoRN` (radio `:0` / `:1`) |
| **Profissional solicitante** | `nomeProfissionalSolicitante:value` |
| Conselho | `conselhoProfissional` |
| **Nº do conselho** | `numConselhoProfissionalSolicitante:value` |
| UF do conselho | `ufConselho` |
| CBOS | `cbosProfissional` (select) |
| **Contratado solicitante** | `idPrestSolicitante:value` e `razaoPrestSolicitante:value` |
| Caráter | `caraterAtendimento` (select) |
| Data da solicitação | `dtSolicitacao:value` |
| Indicação clínica | `indicacaoClinica` (textarea) |
| Observação | `observacaoInput` (textarea) |

Procedimentos, em lista indexada (`procedimentos-solicitados-list:tabelaProcedimentos:0:`):

| Campo | Seletor |
|---|---|
| Tabela | `…:0:procedimento:tabela` (select) |
| Código | `…:0:procedimento:codigo` |
| Descrição | `…:0:procedimento:descricao` |
| Quantidade | `…:0:quantidadeSolicitada` |
| Incluir | `procedimentos-solicitados-list:btnAddProcedimento` |

O índice `:0:` indica que o portal aceita **várias linhas** de procedimento.

**Opções confirmadas:**

- `caraterAtendimento`: Selecione · **Eletiva** · Urgência/Emergência
- `tabela`: Selecione · 00 · 18 · 19 · 20 · **22 - TUSS _ Procedimentos e eventos em saúde** · 98
  — confirma o "tabela sempre 22" do documento da operação
- `cbosProfissional`: só "Selecione" com o formulário vazio; deve popular depois que o
  profissional for escolhido

**Todo campo terminado em `:value` é typeahead.** É o mesmo padrão dos campos de busca do
beneficiário: exige digitar e clicar na sugestão, e `fill()` não funciona. Isso vale para o
profissional solicitante, o número do conselho e o contratado solicitante — justamente os três
campos mais delicados do formulário.

**Botões da tela:** Anexar Documentos · Anexos · Beneficiário · Solicitar OPME · Solicitar
Radioterapia · Solicitar Quimioterapia · **Solicitar Autorização** · **Gerar Guia** ·
Incluir Procedimento.

> Os dois últimos em negrito são os que enviam a solicitação. O script de reconhecimento nunca
> os clica — estão na lista de proibidos.

#### Comportamento confirmado com um caso real (29/09/2026)

Preenchemos o formulário inteiro com um pedido de verdade, **parando antes de solicitar**.
Tudo abaixo foi observado, não deduzido:

| Campo | O que acontece |
|---|---|
| Carteirinha, nome, CNS | já vêm preenchidos do beneficiário escolhido |
| Atend. a RN | já vem em **Não** — não precisa mexer |
| Profissional solicitante | typeahead por **nome**; devolve `<nº conselho> - <Nome do Médico>` |
| Conselho / nº / UF | preenchem **sozinhos** ao escolher o profissional |
| CBOS | preenche **sozinho** (`225125`, "Médico clínico") e é a única opção |
| Contratado solicitante | typeahead; ver a cadeia de fallback abaixo |
| Data da solicitação | já vem com **a data de hoje** |
| Caráter | select comum, "Eletiva" |
| Indicação clínica | textarea comum |
| Procedimento | **também é typeahead**, não um campo de texto |
| Quantidade | campo comum |

**A cadeia de fallback do contratado solicitante funciona como o documento descreve.** No caso
testado, a médica é de outro estado e a clínica dela não tem cadastro:

```
"<nome da clínica do pedido>"  → nenhuma sugestão
"consultorio"                  → 99999999999999 - CONSULTORIO
```

O prestador genérico tem código `99999999999999`. Vale notar que o fallback **não é um erro**:
é o caminho normal para médico de fora, e vai acontecer com frequência.

**O procedimento é typeahead e devolve a regra de cobertura na descrição:**

```
22 - 10101118 - Sessao de Psicoterapia / Psicologo - (12 ou ate 40 por ano se cumprir diretriz)
```

Ou seja, o próprio portal informa o limite anual. Isso é informação nova, que não estava no
documento da operação, e pode importar para o CRM ao calcular quantidade.

#### Modal "Anexar Documento"

Abre por cima do formulário e tem: **Arquivo para anexar** (botão *Adicionar*), **Mensagem**
(textarea) e os botões **Anexar** / **Cancelar**.

A tela ainda lista, acima, os **Documentos Necessários** — no caso, "1. Pedido Médico" — com um
ícone de clipe na linha.

#### Informativos modais

O portal abre informativos que ficam **por cima e engolem os cliques**, e aparecem de forma
**intermitente**: no mesmo fluxo, um paciente disparou o modal e outro não.

Sempre tentar fechar (botão "Fechar") antes de cada clique importante. Existe um checkbox
"Ok. Entendi. Não abrir automaticamente", mas é preferível que a automação seja resistente ao
modal a depender de uma preferência da conta que também afeta quem usa o portal à mão.

#### Cuidado com seleção por texto

Três vezes o mesmo erro pegou o reconhecimento:

| Elemento | Armadilha |
|---|---|
| Entrar | é `input[type=submit]`, **não tem texto** — clicar por texto pega outro elemento |
| Próximo Passo | idem |
| Digitar uma Guia | o texto aparece **também no parágrafo informativo** que cita o botão |

Regra para o adaptador: **selecionar por `name`/`id` sempre que existir**; por texto só em último
caso e restringindo a tag (`a:has-text(...)`, nunca `getByText`). Este portal é generoso nisso —
quase tudo tem `name` estável no padrão `form-principal:…`.

---

## 3. API REST interna

O portal usa endpoints JSON que apareceram no tráfego. Não vamos automatizar por eles —
automação de tela é mais previsível e a sessão já funciona —, mas são úteis para diagnóstico:

| Endpoint | Para quê |
|---|---|
| `/rest/operadoras/757444/beneficiarios?numeroCarteira=` | busca por carteirinha |
| `/rest/operadoras/757444/beneficiarios?cpf=` | busca por CPF |
| `/rest/operadoras/757444/beneficiarios?nome=` | busca por nome |
| `/rest/operadoras/757444/profissionais?nome=` | busca do médico solicitante |
| `/rest/operadoras/757444/prestadores/local?nome=` | busca do contratado solicitante |
| `/rest/beneficios?origem=P&beneficioCodigoTuss=&codigoTabela=` | busca do procedimento |
| `/rest/solicitacoes/quantidades/{diarias,mensais,periodo}` | números do painel |

A busca devolve `numeroCarteira`, `pessoa.nome`, `pessoa.cpf`, entre outros. Quando não encontra,
responde **`200` com lista vazia** — nunca um erro. Quem consumir isso precisa tratar a lista
vazia explicitamente, senão a falha passa em silêncio.

---

## 4. Carteirinhas do CRM podem não bater

No primeiro paciente testado, a carteirinha guardada no CRM **não existia no SC Saúde**: faltava
um zero à esquerda e o dígito final era outro (16 dígitos no CRM contra 17 no portal). A busca
por CPF encontrou a paciente normalmente e devolveu o número correto.

Consequências para o desenho:

- **Buscar por CPF primeiro**, carteirinha como segunda tentativa. O CPF não muda quando o
  paciente troca de cartão — ressalva que o próprio documento da operação faz.
- **Vale auditar as carteirinhas de SC Saúde no CRM** antes de ligar a automação, usando a API
  de consulta por CPF. Se o problema for generalizado, o robô falharia em boa parte dos
  pacientes — e falharia em silêncio, porque o portal só devolve lista vazia.

---

## 5. Regras de negócio

### Procedimentos

| Tipo | Código |
|---|---|
| Sessões típicas | `10101118` |
| Sessões atípicas | `13107208` |

Psicopedagogia e avaliação neuro **não existem no SC Saúde por enquanto** (decidido em 29/09/2026).

### Quantidade

Típicas: **4 sessões** em fevereiro, abril, junho, setembro e novembro; **5** nos demais meses.
São os meses de 30 dias mais fevereiro contra os de 31 — ou seja, é uma contagem de semanas.

Atípicas: 5, ou conforme o pedido médico quando for 2× por semana.

> **A SC Saúde libera apenas a quantidade exata para UM mês de terapia** (confirmado pela
> operação em 19/10/2026). Não existe pedir cobertura "até o dia 7 do mês seguinte" como na
> Unimed: a janela é o mês, e pedir acima disso dispara a crítica `SCAUT_0155` (seção 10.2).
> É a diferença de regra mais importante entre as duas operadoras, e ela vive no CRM.

> **Quem calcula é o CRM**, não o robô (decidido em 29/09/2026). É a mesma regra adotada para a
> Unimed em 22/09: o robô digita o que recebe e não recalcula nada. Ter dois donos da mesma
> decisão foi o que produziu os bugs de agosto.

### Outros campos do formulário

- Caráter de atendimento: **eletiva**
- Indicação: sempre o CID
- Tabela: **22** (normalmente já preenchida)
- CBOS: normalmente automático; quando não vier, usar **clínico**
- Contratado solicitante: o local onde o médico atende. Se não estiver na lista →
  "pesquisar outros prestadores" → busca pelo nome do local → se nada aparecer, **"consultório"**
- Telefone em alerta de guia em análise: genérico **48999999999**

---

## 6. Status possíveis da guia

Lidas direto do filtro de situação do portal em 27/10/2026 — são mais do que o documento da
operação dizia:

| Código interno | Rótulo na tela |
|---|---|
| `AUTORIZADO` | Autorizado |
| `AUTORIZADO_PARCIALMENTE` | Parcialmente Autorizado |
| `EM_ANALISE` | **Em análise** |
| `AGUARDANDO_JUSTIFICATIVA` | **Aguardando justificativa técnica do solicitante** |
| `AGUARDANDO_DOCUMENTACAO` | **Aguardando documentação do prestador** |
| `AGUARDANDO_RETORNO` | **Aguardando retorno do prestador** |
| `PERICIA` | **Perícia** |
| `NEGADO` | Negado |
| `CANCELADA` | Cancelado |

> **Use o código, não o rótulo.** Os códigos saem do `value` dos checkboxes do filtro de
> situação e não mudam com tradução, acento ou ajuste de texto. O rótulo muda; o código não.
> Repare que "Cancelado" na tela é `CANCELADA` no código — eles nem concordam em gênero.

**As duas telas não oferecem as mesmas situações.** *Solicitações e Encaminhamentos* filtra por
nove; *Meus Atendimentos* filtra por **treze** — as nove acima mais:

| Só em Meus Atendimentos | O que significa |
|---|---|
| Executado | a sessão já foi registrada na guia |
| Capturada | a clínica assumiu a guia |
| Bloqueada | — a confirmar |
| Alerta | — a confirmar |

Faz sentido: *Encaminhados* lista o que está pendente de decisão da operadora, então não tem
estado de execução. **Para acompanhar o ciclo de vida da guia, a tela certa é Meus
Atendimentos.**

As quatro em negrito não estavam mapeadas. **Três delas são pedidos de ação**, não espera:
a guia parou porque falta alguma coisa do nosso lado. Tratar tudo como "em análise" faria o
robô esperar por algo que nunca vem sozinho.

"Parcialmente autorizada" casa com a leitura de quantidade autorizada já implementada para a
Unimed em 22/09 — a guia deve ser gravada com o **autorizado**, não com o pedido.

---

## 7. Onde as guias ficam depois (telas de lista)

Mapeado em 27/10/2026, navegando em modo somente-leitura.

| Tela | Endereço | Para quê |
|---|---|---|
| Solicitações e Encaminhamentos | `/atendimentos/encaminhados` | guias pendentes de decisão da operadora |
| Meus Atendimentos | `/solicitacoes` | guias já capturadas pela clínica |

As duas têm o mesmo conjunto de filtros, com `name` estável:

```
form-filtros:inicio-data-solicitacao:value   form-filtros:fim-data-solicitacao:value
form-filtros:inicio-data-validade:value      form-filtros:fim-data-validade:value
form-filtros:carteira-filtro:value           form-filtros:beneficiario-filtro:value
```

*Meus Atendimentos* tem um filtro bem mais completo, visto na tela em 27/10/2026:

```
Data da Solicitação (início/fim)    Data de Validade (início/fim)
Data da Digitação (início/fim)      Convênio (já vem em SC Saúde)
Número Carteira                     Beneficiário
Número Guia                         Tipo Atendimento
Número Guia Principal               Guias com Intercorrência (Todos/Sim/Não)
Situação da Guia (13 checkboxes)
```

A tabela de resultados tem as colunas **Nº Guia · Data Solicitação · Tipo · Situação**, e o
número da guia é link para os detalhes. Há ainda uma tabela de procedimentos com
**Tabela · Código · Descrição · Qtd. Autorizada · Qtd. Executada** — é dela que sai o saldo
da guia.

A situação é um `<select>` com id gerado pelo JSF (`form-filtros:j_idt257` numa tela,
`j_idt270` na outra). **Esse id não é estável** — é contagem de componente, muda quando a
operadora mexe no layout. Para o robô, selecionar pela opção ("Em análise") e não pelo id.

Botões: **Pesquisar** e **Limpar**.

### Quatro armadilhas destas telas

Todas encontradas na prática, tentando rastrear uma guia em análise:

1. **O período vem limitado aos últimos 7 dias, e resiste à automação.**
   `inicio-data-solicitacao` e `fim-data-solicitacao` chegam preenchidos com a semana
   corrente. Quem não alargar recebe *"Nenhum registro encontrado"* e conclui que não há
   guias — quando só não houve naquela semana.

   **E alargar pela automação não funcionou.** Em 27/10/2026 tentamos três caminhos:
   `page.fill()`, digitação caractere a caractere (`pressSequentially`) e `Escape` para
   fechar o date picker. Nos três o campo **voltou sozinho** para a janela padrão antes da
   busca rodar. O valor é reimposto numa re-renderização do JSF.

   **Resolvido em 27/10/2026:** os campos são jQuery UI datepicker (classe `hasDatepicker`),
   e escrever no input não atualiza o estado interno do widget, que reimpõe o valor. A forma
   que funciona é usar a API do próprio widget:

   ```js
   const $ = window.jQuery;
   const campo = $("#form-filtros\\:inicio-data-solicitacao\\:value");
   campo.datepicker("setDate", new Date(2026, 9, 1));
   campo.trigger("change");   // sem isto o JSF não enxerga o valor novo
   ```

2. **A situação não é um `<select>`.** É um grupo de checkboxes numa tabela de classe
   `vb_checkbox_status_guia`. O `value` de cada um é o código interno (`EM_ANALISE`), que é o
   seletor estável. O input em si fica escondido atrás do rótulo estilizado (`vd_checkbox`),
   então marcar exige clicar no `<label>`, não no `<input>`.

3. **Período largo derruba a busca.** Com 01/01 a 27/10 o portal respondeu
   *"O servidor apresentou problemas ao realizar a requisição"* — um alerta vermelho no canto,
   fácil de não notar, e a lista fica vazia como se não houvesse guias. Buscar **mês a mês**.

4. **O botão Pesquisar tem `col-sm-0`** — largura zero no desktop. O Playwright recusa clicar
   no que não tem área, e o erro sai como timeout genérico, sem dizer que o problema é
   layout. Rolar até ele e disparar o clique pelo DOM resolve.

---

## 8. A etapa de captura

Guia autorizada na hora já é capturada automaticamente. Guia que cai **em análise** fica na nuvem
e precisa ser **capturada depois**, manualmente, quando for autorizada.

É um fluxo inteiro que não existe na Unimed: além de ler o status, precisa **agir** no portal.
Fica fora do primeiro corte.

---

## 9. Como isolar numa máquina só

Duas coisas diferentes precisam ser isoladas, e a resposta não é a mesma para as duas.

### O adaptador (código que o robô roda sozinho)

O `iniciar.bat` puxa da `main` automaticamente, então **manter o código numa branch não protege
ninguém**: no instante do merge, todas as máquinas recebem.

O isolamento tem que ser em tempo de execução:

```
SCSAUDE_HABILITADO=true
```

no `.env` **apenas** da máquina de teste. **Implementado em 19/10/2026**: o servidor recusa job
de SC Saúde sem essa variável, com o erro `SCSAUDE_NAO_HABILITADO` e uma mensagem que diz o que
fazer. Nas demais máquinas o código fica inerte mesmo presente. Mesmo princípio do
`sistema/SENHA_VERSAO.txt`: controle por máquina, não por branch.

Junto da variável vão `SCSAUDE_USUARIO` e `SCSAUDE_SENHA` — esta **entre aspas**, porque a
senha contém `#`. Ambas são opcionais no servidor: a máquina que não opera SC Saúde não precisa
tê-las, e o servidor não deixa de subir por isso.

Quem decide o portal é o **plano do paciente**, em `operadora.ts`. Ninguém escolhe portal na
tela: a colaboradora abre o mesmo `iniciar.bat` de sempre.

### Como ligar numa máquina

Rodar **`ferramentas\configurar-scsaude.bat`** nela, e digitar usuário e senha quando pedir. O script grava
nos dois `.env`, resolve as duas armadilhas que já nos custaram incidentes — **UTF-8 sem BOM**
(com BOM o dotenv ignora a primeira variável) e **aspas na senha** (sem elas o `#` corta o valor)
— e é idempotente: rodar de novo sobrescreve em vez de duplicar linha.

Para desligar: `ferramentas\configurar-scsaude.ps1 -Desligar`. As credenciais ficam guardadas e inativas,
para religar sem redigitar.

Existe para ninguém precisar editar o `.env` no Bloco de Notas — foi assim que uma vez um `ã`
corrompido no `ROBO_CAMINHO` derrubou o robô de uma máquina inteira.

### O observador (ferramenta rodada à mão)

Aqui não é preciso gate nenhum. `ferramentas\observar-scsaude.bat` e `unimed-mvp-final/observar-scsaude.ts`
**não são chamados por nada** — nem pelo `iniciar.bat`, nem pelo servidor, nem pelo robô. Nas
outras máquinas os dois arquivos chegam pelo `git pull` e ficam parados no disco.

Por isso podem ir para a `main` sem risco, e é assim que se entrega a ferramenta para uma
colaboradora distante, sem pen drive.

O que o observador faz: abre um Chrome no portal e registra cada tela nova (HTML, imagem,
inventário de campos) e cada chamada `/rest/`. **Não clica, não preenche, não envia.** Também
**não faz login** — quem entra é a pessoa, com a senha dela, que assim não precisa sair da
máquina dela.

A saída fica em `unimed-mvp-final/recon-scsaude-manual/`, coberta pelo `recon-*/` do
`.gitignore`. **Contém nome, CPF e carteirinha de paciente real** — este repositório é público,
então essa pasta nunca pode ser commitada nem publicada; vai compactada, por canal interno.

---

## 10. Depois de enviar: alertas, resultado e captura

> Mapeado em 16/10/2026 a partir de **duas autorizações reais** feitas à mão pela
> colaboradora que opera o portal, com 46 capturas de tela. Os prints ficam em
> `unimed-mvp-final/screenshots/` — pasta coberta pelo `.gitignore`, porque tem nome e
> carteirinha de paciente. Portal na versão **4.56.5**.

### 10.1 A sequência

```
formulário preenchido
   └─ clica  Solicitar Autorização        (ícone no canto direito da barra)
        ├─ modal  Alertas                 → botão "OK, entendi"      (quando há alerta)
        └─ modal  Resultado da Autorização
             ├─ "Guia Autorizada"         → botão "Finalizar e Gerar a Guia"
             └─ "Visualizar Pendências/Alterar Solicitação"  (volta ao formulário)
                  └─ tela  Guia Capturada  ← número da guia, senha e validade
```

O cabeçalho da página acompanha o estado, e é o sinal mais confiável de onde se está:

| Faixa no topo | Significa |
|---|---|
| `⚙ Guia com Pendência` (amarela) | ainda não foi autorizada |
| `✔ Guia Autorizada` (verde) | autorização saiu, falta gerar a guia |
| `☑ Guia Capturada` (azul) | terminou — guia existe e está em *Meus Atendimentos* |

O ícone **Gerar Guia** na barra começa cinza (desabilitado) e só acende depois que a
autorização sai. Serve como segundo sinal de que a guia foi autorizada.

### 10.2 Modal "Alertas"

Título **Alertas**, texto *"A guia solicitada possui alertas."* e uma tabela com
**Pendência | Descrição | Observação**. Fecha em **"OK, entendi"**.

Alerta não impede a autorização — nos dois casos reais a guia foi autorizada mesmo com
alerta. Os que apareceram:

| Código | Texto |
|---|---|
| `SCAUT_0152` | *O item solicitado possui Diretriz de Utilização conforme Edital vigente. Favor atentar-se* |
| `SCAUT_0155` | *Prezado prestador, a quantidade solicitada está acima do permitido por período.* |

O `SCAUT_0155` saiu com **quantidade 4** — então o limite por período do SC Saúde é menor
do que a conta que usamos. **Confirmar o número certo com a operadora antes de o robô pedir
sozinho**, senão todo pedido nasce com alerta.

### 10.3 Tela "Guia Capturada"

É o equivalente à tela de sucesso da Unimed, e é de onde sai tudo que o CRM precisa gravar:

| Campo | Exemplo |
|---|---|
| Beneficiário | `<carteirinha 17 dígitos>  <NOME DO PACIENTE>` |
| Convênio | SC Saúde |
| **Número da Guia** | 8 dígitos |
| **Senha** | 8 dígitos |
| **Validade da Senha** | `15/12/2026` |
| Data da Solicitação | `16/10/2026` |
| Tipo | SADT |

> Valores reais omitidos: este repositório é público. Os prints originais, com os dados,
> estão na pasta ignorada pelo git.

Ações disponíveis: **Imprimir** e **Solicitação Completa**. O título da página é
`SADT — Resumo da Solicitação`.

A validade saiu em **15/12** para uma solicitação de **16/10**: dois meses, não o dia 7 do
mês seguinte como na Unimed. É outra regra de validade, e o CRM precisa saber disso.

### 10.4 "Guia com Pendência" e o reprocessamento

Quando a guia é alterada depois de uma tentativa, aparece a faixa amarela
`⚙ Guia com Pendência` e, abaixo, uma tarja laranja: **"Guia alterada. Por favor reprocesse
a guia."** O caminho é clicar de novo em *Solicitar Autorização* — cujo tooltip, nesse
estado, é *"Processar autorização da guia"*.

### 10.5 Documentos necessários

Acima de *Detalhes Guia* existe um bloco **Documentos Necessários** listando o que a
operadora exige, com um ícone de clipe por linha e um link *Abrir todos anexos*. Nos dois
casos a lista foi:

```
1. Pedido Médico com Justificativa técnica
```

### 10.6 O que os casos reais revelaram sobre o preenchimento

- **Indicação clínica:** a colaboradora digitou só `f41.1`, em minúscula. O campo aceita.
  Para o robô vale a mesma regra da Unimed (`CID <código> <descrição>`), mas registre que o
  portal não valida formato.
- **CBOS:** veio `Médico clinico`.
- **Nome do Contratado Solicitante:** `CONSULTORIO MEDICO` — confirma a cadeia de fallback
  já mapeada na seção 2.
- **Procedimento:** `22 - TUSS`, código `10101118`,
  *Sessao de Psicoterapia / Psicologo - (12 ou ate 40 por ano se cumprir diretriz)*.

---

## 11. O adaptador (código)

Escrito em 19/10/2026. Vive em `unimed-mvp-final/src/scsaude/`, separado do fluxo da Unimed.
É **um robô só**: `index.ts` ganhou o subcomando `scsaude`, e quem escolhe é o servidor a
partir do plano do paciente.

```
npx ts-node -T src/index.ts scsaude --input job.json
```

| Arquivo | Papel |
|---|---|
| `tipos.ts` | input, resultado, `ErroScSaude` |
| `config.ts` | `SCSAUDE_USUARIO`, `SCSAUDE_SENHA`, `SCSAUDE_URL` do `.env` |
| `portal.ts` | `typeahead()` e `fecharInformativos()` — os dois padrões do portal |
| `login.ts` | login e entrada no sistema Atendimento |
| `beneficiario.ts` | Novo → Captura/Execução → operadora → SADT → CPF → Digitar uma Guia |
| `formulario.ts` | médico, CBOS, contratado (com fallback), caráter, indicação, procedimento |
| `anexo.ts` | modal Anexar Documento |
| `finalizar.ts` | Solicitar Autorização → Alertas → Resultado → Guia Capturada |
| `autorizacao.ts` | orquestrador, validação prévia e print de falha por etapa |

O resultado sai em JSON no stdout, mesmo contrato da Unimed. Códigos de erro próprios:
`CONFIG_AUSENTE`, `VALIDACAO_INPUT`, `CPF_INVALIDO`, `BENEFICIARIO_NAO_LOCALIZADO`,
`MEDICO_NAO_LOCALIZADO`, `CBOS_NAO_PREENCHIDO`, `CONTRATADO_NAO_LOCALIZADO`,
`INDICACAO_CLINICA_VAZIA`, `PROCEDIMENTO_NAO_LOCALIZADO`, `PEDIDO_MEDICO_AUSENTE`,
`GUIA_EM_ANALISE`, `GUIA_NEGADA`, `NUMERO_GUIA_NAO_CAPTURADO`, `GUIA_NAO_CAPTURADA`.

**Ainda não está ligado:** falta o roteamento no servidor e o gate `SCSAUDE_HABILITADO`.
Nenhum job chega aqui até isso existir.

---

## 12. Execução de sessão — no escopo, sem mapa

**Decidido em 19/10/2026: a clínica vai executar sessão no SC Saúde também**, como já faz na
Unimed. Isso dobra o escopo do robô: além de pedir a autorização, ele terá que registrar a
sessão realizada.

O que já se sabe, pelo texto do próprio portal no topo da guia de SADT:

> *"Clicando em GERAR GUIA, a guia será criada, capturada e incluída em **MEUS ATENDIMENTOS**.
> Lá você poderá visualizar os detalhes da guia e **executá-la**."*

Então a porta de entrada é **Atendimento → Atendimentos → Meus Atendimentos**, e não o caminho
de *Novo* usado na autorização. O status `Executada` da seção 6 é o destino.

**Nada além disso está mapeado.** Os dumps de reconhecimento (`recon-scsaude/`) pararam na tela
de novo atendimento, e as 46 capturas de 16/10 cobrem só a autorização. Faltam:

- como localizar a guia em *Meus Atendimentos* (filtros, busca)
- a tela da guia aberta e onde se informa a data da sessão realizada
- se existe confirmação (como o "Finalizar Parcial → Confirmar" da Unimed) e qual o texto dela
- a tela de sucesso e o que ela devolve
- se há token/validação do beneficiário, como o QR Code da Unimed

O caminho para levantar isso é o mesmo que funcionou em 16/10: **a colaboradora executa uma
sessão real e manda as capturas**. Não depende do adaptador de autorização e pode correr em
paralelo com ele.

---

## 13. A guia EM ANÁLISE

Mapeada em 27/10/2026, abrindo uma guia real em modo somente-leitura.

**Elas existem** — e não são raras. Numa janela de três semanas havia cinco.

### 13.1 Quem vai para análise

A guia que encontramos é de **sessão ABA** (`13107208`), não de psicoterapia típica. A
crítica que a prendeu foi:

```
SCAUT_0360: Item necessita de auditoria.
```

Isso fecha com o que já sabíamos: as duas autorizações típicas de 16/10 saíram **autorizadas
na hora**. A hipótese de trabalho passa a ser:

| Procedimento | Caminho esperado |
|---|---|
| `10101118` psicoterapia típica | autorizada na hora |
| `13107208` ABA | **vai para auditoria** |

**Para o robô isso muda a prioridade:** o fluxo de análise não é exceção rara, é o caminho
normal do ABA. Tratar como erro geraria alarme em todo pedido atípico.

### 13.2 Como reconhecer, sem depender de texto

| Sinal | Valor |
|---|---|
| Faixa no topo | `⚙ Em análise` (amarela) |
| **Senha** | **vazia** |
| **Validade da Senha** | **vazia** |
| Prestador que Capturou a Guia | `-` |

**Senha vazia é o marcador mais confiável.** Guia autorizada sempre tem senha e validade;
em análise, os dois campos ficam em branco. Dá para ler isso tanto na lista quanto na guia
aberta, sem depender do texto da faixa.

### 13.3 A barra de ferramentas muda

Some o que serve para pedir, aparece o que serve para acompanhar:

```
Anexar Documentos · Anexos · Beneficiário · Resumo da Guia ·
Cancelar Guia · Mensagens Guia · Priorizar Guia
```

Não há *Solicitar Autorização* nem *Gerar Guia* — a solicitação já foi enviada. As três
últimas são novas e úteis:

- **Mensagens Guia** — conversa com a operadora. É por onde se responde quando a situação é
  *Aguardando justificativa técnica* ou *Aguardando documentação*.
- **Priorizar Guia** — pede urgência na auditoria.
- **Cancelar Guia** — desiste do pedido.

### 13.4 O que a operação já faz à mão

A guia examinada trazia, em *Observação / Justificativa*:

```
GUIA EM ANÁLISE | PREZADOS, PACIENTE REALIZA TRATAMENTO 2X POR SEMANA
NOS DIA 28/10 30/10 04/11 09/11
```

Ou seja: **a clínica já usa esse campo para justificar a frequência à auditoria**. É o
equivalente ao que a Unimed recebia na indicação clínica até 30/09. Se o robô for pedir ABA,
precisa preencher isso — senão a auditoria recebe um pedido de 4 sessões sem explicação.

Outro detalhe do caso real: a indicação clínica estava como `CID 11. 6A02.0` — **CID-11**, não
CID-10. O portal aceita. Vale lembrar que o CRM tem 29 pacientes com código CID-11, que a
validação do robô da Unimed recusa.

### 13.5 O robô entrega a guia em análise para conferência humana

Implementado em 17/11/2026.

**A guia em análise é sucesso, não erro.** A solicitação chegou à operadora e a guia existe no
portal — falta a auditoria decidir. Como a análise é o caminho *normal* do ABA (13.1), tratá-la
como falha encheria o CRM de alarme em todo pedido atípico.

O desfecho vai para o CRM no mesmo estado que a Unimed já produz:

| Onde | Valor |
|---|---|
| `unimed_aprovacao_jobs.status` | `sucesso_em_analise` |
| `unimed_aprovacao_jobs.situacao_unimed` | `EM_ANALISE` |
| `guias.status` | `em_analise` |
| `guias.observacoes` | recado em português, com o nº da guia ou como achá-la |

**Como a situação é reconhecida.** Texto sozinho não basta: "Em análise" aparece no filtro de
situação, que está na tela antes de qualquer coisa ser enviada. O marcador é a combinação:

> o botão **Solicitar Autorização** sumiu **e** a tela mostra um dos estados de análise.

Na guia em análise esse botão não existe (13.3) — enquanto ele estiver lá, a pessoa ainda está
conferindo e o robô não conclui nada.

**Os quatro estados que não são espera** (seção 6) entram como `EM_ANALISE` também, mas o
recado diz o que fazer, porque ninguém deve ficar esperando por eles:

| Estado | Recado |
|---|---|
| Aguardando justificativa técnica | responder por *Mensagens Guia* |
| Aguardando documentação | anexar por *Anexar Documentos* |
| Aguardando retorno do prestador | ver *Mensagens Guia* |
| Perícia | prazo é da operadora |

**O número da guia é lido por rótulo e pode vir nulo.** Essa tela nunca foi vista em execução
real, só em modo somente-leitura. Sem número, o recado manda procurar em *Meus Atendimentos*
pelo beneficiário e pela data. Falhar numa guia que a operadora já recebeu seria pior.

**O que o robô não faz:** acompanhar. Ele não volta para ver se a auditoria decidiu — consultar
guia em análise no SC Saúde continua fora (13.6). A entrega é para uma pessoa.

Verificação: `npm run verifica-scsaude` em `unimed-mvp-final/` roda o classificador contra oito
telas sintéticas, incluindo a armadilha do "Em análise" no filtro.

### 13.6 O que continua fora

**A captura em si.** O texto do portal diz onde ela acontece:

> *"Para executar uma destas guias, crie um novo ATENDIMENTO e capture a guia desejada."*

Ou seja: a captura não se faz de dentro da guia, e sim pelo caminho *Novo → Captura/Execução*,
já mapeado na seção 2. O que falta é só o clique final em **Capturar guias** — que tem efeito
real na operadora e, por isso, não foi executado no reconhecimento.

---

## 14. O que ainda falta



1. **A guia que fica EM ANÁLISE.** Nas duas autorizações reais o resultado foi *Guia
   Autorizada* na hora, então o caminho de análise continua sem mapa — tanto a tela de
   resultado quanto a captura posterior. É o que falta para o robô saber esperar em vez de
   tratar como falha.
2. **O pedido de telefone/e-mail**, citado no documento original da operação, não apareceu
   em nenhuma das duas. Pode ter deixado de existir, ou depender do paciente.
3. **Por que a crítica `SCAUT_0155` disparou com quantidade 4**, se a regra é um mês de
   terapia (seção 5). Pode ser guia ainda ativa no período, ou a diretriz de utilização do
   procedimento. Vale perguntar à operadora — sem isso o robô vai gerar alerta em todo pedido.
4. **A regra de validade da senha** (saiu em 2 meses; confirmar se é sempre assim).

Antes de escrever o adaptador:

5. Decidir como o CRM identifica um job como SC Saúde e roteia
6. Ensinar o CRM a regra de quantidade por mês
7. Auditar as carteirinhas de SC Saúde no CRM
