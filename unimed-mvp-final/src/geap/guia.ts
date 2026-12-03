import { Locator, Page } from "playwright";
import { ConfigGeap } from "./config";
import { ErroGeap, PayloadGeap } from "./tipos";
import {
  CBO_MEDICO, CNES_CLINICA, CODIGO_GEAP, extrairNumeroGuiaFinalizada, extrairNumeroGuiaGerada,
  formatarValorBR, lerValorBR, nomesConferem, resumirErroServidor, opcaoUfPorSigla, precisaDigitarDescricao, totalEsperado,
} from "./regras";
import { Alvo, BARRA, EXECUCAO, GUIA, TELA } from "./seletores";
import {
  Dialogos, Tela, TelaAberta, abrirTela, campoPorRotulo, lerInconsistencias, telaViva, clicarIcone, esperarPostback, esperarTexto, irAoTopo,
  opcaoQueComeca, preencherCampo, salvarDump, selecionarPorTexto,
} from "./portal";

const PASSO = "criar_guia" as const;

function alvo(page: Tela, a: Alvo, tipo: "input" | "select" | "textarea" = "input"): () => Locator {
  return () => (a.css ? page.locator(a.css) : campoPorRotulo(page, a.rotulo, tipo));
}

/** Campo de uma linha de "Dados da Execução" pelo id da linha (localizado de novo a cada uso). */
function celulaExecucao(page: Tela, seletor: string): () => Locator {
  return () => page.locator(seletor);
}

/**
 * Passo "criar_guia": abre a SP/SADT nova e preenche TUDO, inclusive uma
 * linha de execução por data, e confere linhas e total. Não salva.
 */
export async function preencherGuia(tiss: Page, p: PayloadGeap, config: ConfigGeap): Promise<TelaAberta> {
  const g = p.guia;
  const prof = g.profissional_solicitante;
  const proc = p.procedimento;
  const fill = (rotulo: string, a: Alvo, valor: string, opts?: { limparAntes?: boolean }) =>
    preencherCampo(page, config, PASSO, rotulo, alvo(page, a), valor, opts);
  const escolher = (rotulo: string, a: Alvo, fn: (o: string[]) => string | null) =>
    selecionarPorTexto(page, config, PASSO, rotulo, alvo(page, a, "select"), fn);

  const tela = await abrirTela(tiss, config, PASSO, TELA.guiaSpsadt);
  const page = tela.form;
  // Aba "Nova Guia" > "Criar Guia" (o botão só aparece com a aba aberta).
  const criar = page.locator(GUIA.botaoCriarGuia).first();
  if (!(await criar.isVisible().catch(() => false))) {
    await page.getByText(/Nova\s+Guia/i).locator("visible=true").first().click({ timeout: config.acaoTimeoutMs }).catch(() => {});
    await esperarPostback(page, config);
  }
  try {
    await criar.click({ timeout: config.acaoTimeoutMs });
  } catch {
    throw new ErroGeap(PASSO, 'Não achei o botão "Criar Guia".');
  }
  await esperarPostback(page, config);
  // Grava a página inteira (o formulário e a barra ficam em iframes).
  if (config.dumpTelasDir) await salvarDump(tiss, config.dumpTelasDir, "formulario-guia-vazio");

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
  // O nome do CBO aparece num campo ao lado do código, não como texto solto.
  let nomeCbo = "";
  for (let t = 0; t < 10 && !/M[eé]dico\s+cl[ií]nico/i.test(nomeCbo); t++) {
    nomeCbo = await alvo(page, GUIA.cboNome)().first().inputValue({ timeout: 2000 }).catch(() => "");
    if (!/M[eé]dico\s+cl[ií]nico/i.test(nomeCbo)) await page.waitForTimeout(500);
  }
  if (!/M[eé]dico\s+cl[ií]nico/i.test(nomeCbo)) {
    throw new ErroGeap(PASSO, `O CBO ${CBO_MEDICO} não mostrou "Médico clínico" (mostrou "${nomeCbo || "nada"}").`);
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
    const cel = (seletor: string) => celulaExecucao(page, seletor);
    await preencherCampo(page, config, PASSO, `37 - Data (linha ${n})`, cel(EXECUCAO.data(i)), p.datas_execucao[i]);
    await selecionarPorTexto(page, config, PASSO, `40 - Tabela (linha ${n})`, cel(EXECUCAO.tabela(i)), opcaoQueComeca("22 -"));
    await preencherCampo(page, config, PASSO, `41 - Cód. Proc. (linha ${n})`, cel(EXECUCAO.codigo(i)), proc.codigo);
    if (precisaDigitarDescricao(proc.tipo)) {
      await preencherCampo(page, config, PASSO, `42 - Descrição (linha ${n})`, cel(EXECUCAO.descricao(i)), proc.descricao ?? "");
    }
    await preencherCampo(page, config, PASSO, `43 - Qtde (linha ${n})`, cel(EXECUCAO.qtde(i)), "1");
    await preencherCampo(page, config, PASSO, `46 - Fator Red/Acresc (linha ${n})`, cel(EXECUCAO.fator(i)), "1,00");
    await preencherCampo(page, config, PASSO, `47 - Valor Unitário (linha ${n})`, cel(EXECUCAO.valor(i)), valor);
  }

  await conferirAntesDeSalvar(page, p, config);
  return tela;
}

/** O ".: Incluir Procedimento :." de DENTRO de "Dados da Execução" (há outro na Solicitação). */
async function incluirLinhaExecucao(page: Tela, config: ConfigGeap): Promise<void> {
  const link = page.locator(EXECUCAO.incluirProcedimento).first();
  try {
    await link.click({ timeout: config.acaoTimeoutMs });
  } catch {
    throw new ErroGeap(PASSO, 'Não achei o ".: Incluir Procedimento :." de Dados da Execução.');
  }
  await esperarPostback(page, config);
}

/** Linhas de execução = datas e 65 Total Geral = datas × valor. */
async function conferirAntesDeSalvar(page: Tela, p: PayloadGeap, config: ConfigGeap): Promise<void> {
  let preenchidas = 0;
  for (let i = 0; i < 200; i++) {
    const loc = page.locator(EXECUCAO.data(i));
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
  tela: TelaAberta,
  config: ConfigGeap,
  dialogos: Dialogos,
  onNumero: (numero: string) => Promise<void>
): Promise<string> {
  const page = [tela.form, tela.barra];
  await irAoTopo(tela.form);
  dialogos.esperarConfirmacao(true);
  try {
    if (!(await clicarIcone(tela.barra, BARRA.salvar, config))) {
      throw new ErroGeap("salvar_guia", "Não achei o ícone de salvar (disquete) na barra azul.");
    }
    const msg = await esperarTexto(page, /Guia\s*(?:n\s*[º°o.]*\s*)?\d+\s*gerada\s+com\s+sucesso/i, config.navegacaoTimeoutMs);
    const numero = msg ? extrairNumeroGuiaGerada(msg) : null;
    if (!numero) {
      throw new ErroGeap("salvar_guia", 'Cliquei em salvar e não apareceu "Guia N gerada com sucesso."' + await motivoDoPortal(tela, dialogos));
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
export async function finalizarGuia(tela: TelaAberta, numero: string, config: ConfigGeap, dialogos: Dialogos): Promise<void> {
  const page = [tela.form, tela.barra];
  // A barra envia o formulário inteiro (AcaoToolBar(7)) e o portal converte os
  // números do Contratado Executante: valor vazio quebra no servidor ("Input
  // string was not in a correct format", 4º teste real). Espera a página
  // assentar e confere os campos ANTES de clicar.
  await esperarPostback(tela.form, config);
  await tela.form.waitForLoadState("networkidle", { timeout: config.postbackTimeoutMs }).catch(() => {});
  const ruins = await camposExecutanteRuins(tela.form);
  if (ruins.length) {
    throw new ErroGeap(
      "finalizar_guia",
      `Antes de finalizar, o Contratado Executante está incompleto (${ruins.join("; ")}). Não cliquei em Finalizar; a guia ${numero} segue Em Digitação.`
    );
  }
  await irAoTopo(tela.form);
  dialogos.esperarConfirmacao(true);
  try {
    if (!(await clicarIcone(tela.barra, BARRA.finalizar, config))) {
      throw new ErroGeap("finalizar_guia", "Não achei o ícone de finalizar (lápis) na barra azul.");
    }
    const msg = await esperarTexto(page, /Guia\s*(?:n\s*[º°o.]*\s*)?\d+\s*finalizada\s+com\s+sucesso/i, config.navegacaoTimeoutMs);
    const finalizada = msg ? extrairNumeroGuiaFinalizada(msg) : null;
    if (finalizada !== numero) {
      throw new ErroGeap("finalizar_guia", `A guia ${numero} não apareceu como finalizada.` + await motivoDoPortal(tela, dialogos));
    }
    if (!(await esperarTexto(page, /\(\s*Digita[cç][aã]o\s+Conclu[ií]da\s*\)/i, 15000))) {
      throw new ErroGeap("finalizar_guia", `A guia ${numero} não ficou com o status "(Digitação Concluída)".`);
    }
  } finally {
    dialogos.esperarConfirmacao(false);
  }
}

/** O que o portal disse quando não veio a mensagem de sucesso (inconsistências e aviso). */
async function motivoDoPortal(tela: TelaAberta, dialogos: Dialogos): Promise<string> {
  const partes: string[] = [];
  const erroServidor = await lerErroDoServidor(tela.form);
  if (erroServidor) partes.push(erroServidor);
  const inc = await lerInconsistencias(tela.form);
  if (inc) partes.push(`Inconsistências do portal: "${inc}".`);
  const aviso = dialogos.ultimos[dialogos.ultimos.length - 1];
  if (aviso) partes.push(`Último aviso do portal: "${aviso.replace(/\s+/g, " ").trim().slice(0, 300)}".`);
  return partes.length ? " " + partes.join(" ") : "";
}

/** Campos numéricos do Contratado Executante que o Finalizar converte (vazio/não numérico = problema). */
async function camposExecutanteRuins(form: Tela): Promise<string[]> {
  const campos: [string, string][] = [
    ["#ContratadoExecutanteUC1_hdfCodPrestador", "código do prestador (oculto)"],
    ["#ContratadoExecutanteUC1_hdfCodPrestadorTS", "código interno do prestador (oculto)"],
    ["#ContratadoExecutanteUC1_CNESUC_txtCNES", "31 - CNES"],
  ];
  const ruins: string[] = [];
  for (const [css, nome] of campos) {
    const loc = telaViva(form).locator(css).first();
    if ((await loc.count()) === 0) continue; // tela sem o campo: não há o que conferir
    const v = (await loc.inputValue().catch(() => "")).trim();
    if (!/^\d+$/.test(v)) ruins.push(`${nome} = "${v}"`);
  }
  return ruins;
}

/** Página "Server Error" do portal: texto do erro e onde quebrou. */
async function lerErroDoServidor(form: Tela): Promise<string> {
  const corpo = await telaViva(form).locator("body").innerText({ timeout: 3000 }).catch(() => "");
  return resumirErroServidor(corpo);
}
