import { Locator, Page } from "playwright";
import { ConfigGeap } from "./config";
import { ErroGeap, PayloadGeap } from "./tipos";
import {
  CBO_MEDICO, CNES_CLINICA, CODIGO_GEAP, extrairNumeroGuiaFinalizada, extrairNumeroGuiaGerada,
  formatarValorBR, lerValorBR, nomesConferem, opcaoUfPorSigla, precisaDigitarDescricao, totalEsperado,
} from "./regras";
import { Alvo, BARRA, EXECUCAO, GUIA, MENU_GUIA_SPSADT } from "./seletores";
import {
  Dialogos, abrirMenu, campoPorRotulo, clicarIcone, esperarPostback, esperarTexto, irAoTopo,
  opcaoQueComeca, preencherCampo, salvarDump, selecionarPorTexto,
} from "./portal";
import { marcarNaTabela } from "./tabelas";

const PASSO = "criar_guia" as const;

function alvo(page: Page, a: Alvo, tipo: "input" | "select" | "textarea" = "input"): () => Locator {
  return () => (a.css ? page.locator(a.css) : campoPorRotulo(page, a.rotulo, tipo));
}

/** Campo de uma linha de "Dados da Execução" (marcado de novo a cada uso). */
function celulaExecucao(page: Page, linha: number, coluna: RegExp): () => Promise<Locator> {
  const marca = `exec-${linha}-${coluna.source.replace(/[^a-z]/gi, "")}`;
  return async () => {
    await marcarNaTabela(
      page,
      { exige: [EXECUCAO.colCodigo, EXECUCAO.colValor], coluna, indiceComCampo: linha, elemento: "input" },
      marca
    );
    return page.locator(`[data-robo-alvo="${marca}"]`);
  };
}

/**
 * Passo "criar_guia": abre a SP/SADT nova e preenche TUDO, inclusive uma
 * linha de execução por data, e confere linhas e total. Não salva.
 */
export async function preencherGuia(page: Page, p: PayloadGeap, config: ConfigGeap): Promise<void> {
  const g = p.guia;
  const prof = g.profissional_solicitante;
  const proc = p.procedimento;
  const fill = (rotulo: string, a: Alvo, valor: string, opts?: { limparAntes?: boolean }) =>
    preencherCampo(page, config, PASSO, rotulo, alvo(page, a), valor, opts);
  const escolher = (rotulo: string, a: Alvo, fn: (o: string[]) => string | null) =>
    selecionarPorTexto(page, config, PASSO, rotulo, alvo(page, a, "select"), fn);

  await abrirMenu(page, config, PASSO, MENU_GUIA_SPSADT);
  await page.getByText(/Nova\s+Guia/i).locator("visible=true").first().click({ timeout: config.acaoTimeoutMs }).catch(() => {});
  await esperarPostback(page, config);
  const criar = page.getByText(/^\s*Criar\s+Guia\s*$/i).locator("visible=true").first();
  try {
    await criar.click({ timeout: config.acaoTimeoutMs });
  } catch {
    await page.getByRole("button", { name: /Criar\s+Guia/i }).first().click({ timeout: config.acaoTimeoutMs })
      .catch(() => {
        throw new ErroGeap(PASSO, 'Não achei o botão "Criar Guia".');
      });
  }
  await esperarPostback(page, config);
  if (config.dumpTelasDir) await salvarDump(page, config.dumpTelasDir, "formulario-guia-vazio");

  // Cabeçalho
  await fill("4 - Data da Autorização", GUIA.dataAutorizacao, g.data_autorizacao);
  await fill("5 - Senha", GUIA.senha, g.senha);

  // Beneficiário: a carteira traz o nome; ele tem que ser o do paciente.
  await fill("8 - Número da Carteira", GUIA.numeroCarteira, g.numero_carteira);
  const nomePortal = await alvo(page, GUIA.nomeBeneficiario)()
    .first()
    .inputValue({ timeout: config.acaoTimeoutMs })
    .catch(() => "");
  if (!nomesConferem(nomePortal, g.nome_beneficiario)) {
    throw new ErroGeap(PASSO, "Carteirinha não confere com o nome do paciente");
  }

  // Solicitante: o portal traz a clínica; troca pelo médico da guia.
  await fill("13 - Código na Operadora", GUIA.codigoOperadoraSolicitante, CODIGO_GEAP);
  await fill("15 - Nome do Profissional Solicitante", GUIA.nomeSolicitante, prof.nome);
  await escolher("16 - Conselho Profissional", GUIA.conselho, opcaoQueComeca("06 - CRM"));
  await fill("17 - Número no Conselho", GUIA.numeroConselho, prof.numero_conselho);
  await escolher("18 - UF", GUIA.uf, (ops) => opcaoUfPorSigla(ops, prof.uf));
  await fill("19 - Código CBO", GUIA.cbo, CBO_MEDICO);
  if (!(await esperarTexto(page, /M[eé]dico\s+cl[ií]nico/i, 5000))) {
    throw new ErroGeap(PASSO, `O CBO ${CBO_MEDICO} não mostrou "Médico clínico".`);
  }

  // Solicitação
  await escolher("21 - Caráter do Atendimento", GUIA.carater, opcaoQueComeca("1 - Eletiva"));
  await fill("22 - Data da Solicitação", GUIA.dataSolicitacao, g.data_solicitacao);
  await escolher("24 - Tabela", GUIA.tabelaSolicitacao, opcaoQueComeca("22 -"));
  await fill("25 - Código do Procedimento", GUIA.codigoProcedimento, proc.codigo);
  if (precisaDigitarDescricao(proc.tipo)) {
    await fill("26 - Descrição", GUIA.descricao, proc.descricao ?? "");
  }
  await fill("27 - Qtde Solic.", GUIA.qtdeSolicitada, String(g.qtde_solicitada));
  await fill("28 - Qtde Autoriz.", GUIA.qtdeAutorizada, String(g.qtde_autorizada));

  // Contratado executante: o portal põe CNES 9999999; troca pelo da clínica.
  await fill("29 - Código na Operadora", GUIA.codigoOperadoraExecutante, CODIGO_GEAP);
  await fill("31 - CNES", GUIA.cnes, CNES_CLINICA, { limparAntes: true });

  // Atendimento
  await escolher("32 - Tipo de Atendimento", GUIA.tipoAtendimento, opcaoQueComeca("03 - Outras Terapias"));
  await escolher("33 - Indicação de Acidente", GUIA.indicacaoAcidente, opcaoQueComeca("9 - N"));
  await escolher("91 - Regime de atendimento", GUIA.regime, opcaoQueComeca("01 - Ambulatorial"));

  // Execução: uma linha por data, na ordem.
  const valor = formatarValorBR(proc.valor_unitario);
  for (let i = 0; i < p.datas_execucao.length; i++) {
    if (i > 0) await incluirLinhaExecucao(page, config);
    const n = i + 1;
    const cel = (col: RegExp) => celulaExecucao(page, i, col);
    await preencherCampo(page, config, PASSO, `37 - Data (linha ${n})`, cel(EXECUCAO.colData), p.datas_execucao[i]);
    await selecionarPorTexto(page, config, PASSO, `40 - Tabela (linha ${n})`, cel(EXECUCAO.colTabela), opcaoQueComeca("22 -"));
    await preencherCampo(page, config, PASSO, `41 - Cód. Proc. (linha ${n})`, cel(EXECUCAO.colCodigo), proc.codigo);
    if (precisaDigitarDescricao(proc.tipo)) {
      await preencherCampo(page, config, PASSO, `42 - Descrição (linha ${n})`, cel(EXECUCAO.colDescricao), proc.descricao ?? "");
    }
    await preencherCampo(page, config, PASSO, `43 - Qtde (linha ${n})`, cel(EXECUCAO.colQtde), "1");
    await preencherCampo(page, config, PASSO, `46 - Fator Red/Acresc (linha ${n})`, cel(EXECUCAO.colFator), "1,00");
    await preencherCampo(page, config, PASSO, `47 - Valor Unitário (linha ${n})`, cel(EXECUCAO.colValor), valor);
  }

  await conferirAntesDeSalvar(page, p, config);
}

/** O ".: Incluir Procedimento :." de DENTRO de "Dados da Execução" (há outro na Solicitação). */
async function incluirLinhaExecucao(page: Page, config: ConfigGeap): Promise<void> {
  const link = page
    .locator(
      `xpath=//*[contains(normalize-space(text()), '${EXECUCAO.secao}')]/following::*[self::a or self::span or self::input][contains(normalize-space(.), 'Incluir Procedimento') or contains(@value, 'Incluir Procedimento')][1]`
    )
    .first();
  try {
    await link.click({ timeout: config.acaoTimeoutMs });
  } catch {
    throw new ErroGeap(PASSO, 'Não achei o ".: Incluir Procedimento :." de Dados da Execução.');
  }
  await esperarPostback(page, config);
}

/** Linhas de execução = datas e 65 Total Geral = datas × valor. */
async function conferirAntesDeSalvar(page: Page, p: PayloadGeap, config: ConfigGeap): Promise<void> {
  let preenchidas = 0;
  for (let i = 0; i < 200; i++) {
    const loc = await celulaExecucao(page, i, EXECUCAO.colData)();
    if ((await loc.count()) === 0) break;
    const v = await loc.first().inputValue().catch(() => "");
    if (v.trim()) preenchidas++;
  }
  if (preenchidas !== p.datas_execucao.length) {
    throw new ErroGeap(
      PASSO,
      `A guia ficou com ${preenchidas} linha(s) de execução, mas são ${p.datas_execucao.length} data(s).`
    );
  }
  const esperado = totalEsperado(p.datas_execucao, p.procedimento.valor_unitario);
  const campoTotal = alvo(page, GUIA.totalGeral)().first();
  const textoTotal =
    (await campoTotal.inputValue({ timeout: 3000 }).catch(() => "")) ||
    (await esperarTexto(page, /Total\s+Geral[^\d]{0,40}[\d.,]+/i, 3000)) ||
    "";
  const total = lerValorBR(textoTotal.replace(/^[^\d]*/, ""));
  if (total === null || Math.abs(total - esperado) > 0.005) {
    throw new ErroGeap(
      PASSO,
      `O 65 - Total Geral ficou ${textoTotal || "vazio"}, mas deveria ser ${formatarValorBR(esperado)}.`
    );
  }
}

/** Passo "salvar_guia": disquete → "Guia N gerada com sucesso." Devolve N. */
export async function salvarGuia(
  page: Page,
  config: ConfigGeap,
  dialogos: Dialogos,
  onNumero: (numero: string) => Promise<void>
): Promise<string> {
  await irAoTopo(page);
  dialogos.esperarConfirmacao(true);
  try {
    if (!(await clicarIcone(page, BARRA.salvar, config))) {
      throw new ErroGeap("salvar_guia", "Não achei o ícone de salvar (disquete) na barra azul.");
    }
    const msg = await esperarTexto(page, /Guia\s*(?:n\s*[º°o.]*\s*)?\d+\s*gerada\s+com\s+sucesso/i, config.navegacaoTimeoutMs);
    const numero = msg ? extrairNumeroGuiaGerada(msg) : null;
    if (!numero) {
      throw new ErroGeap("salvar_guia", 'Cliquei em salvar e não apareceu "Guia N gerada com sucesso."');
    }
    // Grava o número ANTES de qualquer outra conferência: a guia já existe no portal.
    await onNumero(numero);
    if (!(await esperarTexto(page, /\(\s*Em\s+Digita[cç][aã]o\s*\)/i, 15000))) {
      throw new ErroGeap("salvar_guia", `A guia ${numero} foi gerada, mas o status "(Em Digitação)" não apareceu.`);
    }
    return numero;
  } finally {
    dialogos.esperarConfirmacao(false);
  }
}

/** Passo "finalizar_guia": lápis → "Guia N finalizada com sucesso." */
export async function finalizarGuia(page: Page, numero: string, config: ConfigGeap, dialogos: Dialogos): Promise<void> {
  await irAoTopo(page);
  dialogos.esperarConfirmacao(true);
  try {
    if (!(await clicarIcone(page, BARRA.finalizar, config))) {
      throw new ErroGeap("finalizar_guia", "Não achei o ícone de finalizar (lápis) na barra azul.");
    }
    const msg = await esperarTexto(page, /Guia\s*(?:n\s*[º°o.]*\s*)?\d+\s*finalizada\s+com\s+sucesso/i, config.navegacaoTimeoutMs);
    const finalizada = msg ? extrairNumeroGuiaFinalizada(msg) : null;
    if (finalizada !== numero) {
      throw new ErroGeap("finalizar_guia", `A guia ${numero} não apareceu como finalizada.`);
    }
    if (!(await esperarTexto(page, /\(\s*Digita[cç][aã]o\s+Conclu[ií]da\s*\)/i, 15000))) {
      throw new ErroGeap("finalizar_guia", `A guia ${numero} não ficou com o status "(Digitação Concluída)".`);
    }
  } finally {
    dialogos.esperarConfirmacao(false);
  }
}
