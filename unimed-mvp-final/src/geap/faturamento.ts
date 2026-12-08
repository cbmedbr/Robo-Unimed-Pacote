import fs from "fs";
import { Locator, Page } from "playwright";
import { ConfigGeap } from "./config";
import { ErroGeap, PassoGeap } from "./tipos";
import { escolherReferenciaMaisRecente, extrairNumeroLote, extrairProtocolo, normalizarTexto } from "./regras";
import { ANEXO, Alvo, BARRA, LOTE, RECIBO, TELA } from "./seletores";
import {
  Dialogos, Tela, TelaAberta, abrirTela, campoPorRotulo, paginaDe, clicarIcone, esperarPostback, esperarTexto, irAoTopo,
  preencherCampo, selecionarPorTexto, telaViva,
} from "./portal";
import { marcarNaTabela } from "./tabelas";

const alvoDe = (page: Tela, a: Alvo, tipo: "input" | "select" = "input") => (): Locator =>
  a.css ? page.locator(a.css) : campoPorRotulo(page, a.rotulo, tipo);

async function clicarAba(page: Tela, texto: RegExp, config: ConfigGeap): Promise<void> {
  await page.getByText(texto).locator("visible=true").first().click({ timeout: config.acaoTimeoutMs }).catch(() => {});
  await esperarPostback(page, config);
}

async function clicarMarcado(page: Tela, marca: string, config: ConfigGeap): Promise<void> {
  await page.locator(`[data-robo-alvo="${marca}"]`).first().click({ timeout: config.acaoTimeoutMs });
}

/** Passo "gerar_lote": marca SÓ a guia deste job e gera o lote. Devolve o nº do lote. */
export async function gerarLote(
  tiss: Page,
  numeroGuia: string,
  config: ConfigGeap,
  dialogos: Dialogos
): Promise<{ lote: string; tela: TelaAberta }> {
  const PASSO: PassoGeap = "gerar_lote";
  const tela = await abrirTela(tiss, config, PASSO, TELA.lote);
  const page = tela.form;
  await clicarAba(page, LOTE.abaNovaRemessa, config);
  // Intercâmbio é um par de botões de opção (Não/Sim, 5º teste real); o "Não"
  // costuma vir marcado. Só garante.
  const naoIntercambio = page.locator(LOTE.intercambioNao).first();
  if ((await naoIntercambio.count()) === 0) {
    throw new ErroGeap(PASSO, 'Não achei a opção "Não" de Intercâmbio na Nova Remessa.');
  }
  if (!(await naoIntercambio.isChecked().catch(() => false))) {
    await naoIntercambio.check({ timeout: config.acaoTimeoutMs });
    await esperarPostback(page, config);
  }

  const achou = await marcarNaTabela(
    page,
    { exige: [LOTE.colNumeroGuia], ondeColuna: { coluna: LOTE.colNumeroGuia, igual: numeroGuia }, elemento: "checkbox" },
    "lote-guia"
  );
  if (!achou) throw new ErroGeap(PASSO, `A guia ${numeroGuia} não apareceu na lista da Nova Remessa.`);
  const caixa = page.locator('[data-robo-alvo="lote-guia"]').first();
  if (!(await caixa.isChecked().catch(() => false))) await caixa.check({ timeout: config.acaoTimeoutMs });
  await esperarPostback(page, config);
  await conferirSoUmaMarcada(page, numeroGuia);

  await irAoTopo(page);
  dialogos.esperarConfirmacao(true);
  try {
    if (!(await clicarIcone(tela.barra, BARRA.executar, config))) {
      throw new ErroGeap(PASSO, 'Não achei o ícone "Executar" (engrenagem) na barra azul.');
    }
    const msg = await esperarTexto([tela.form, tela.barra], /Lote\(?s?\)?\s*\d+\s*,?\s*gerado\(?s?\)?\s+com\s+sucesso/i, config.navegacaoTimeoutMs);
    const lote = msg ? extrairNumeroLote(msg) : null;
    if (!lote) throw new ErroGeap(PASSO, 'Não apareceu "Lote(s) N, gerado(s) com sucesso".');
    return { lote, tela };
  } finally {
    dialogos.esperarConfirmacao(false);
  }
}

/** Nenhuma guia antiga pode ir junto no lote. */
async function conferirSoUmaMarcada(page: Tela, numeroGuia: string): Promise<void> {
  const outras = await page
    .evaluate(() =>
      Array.from(document.querySelectorAll("input[type=checkbox]:checked")).filter(
        (c) => c.getAttribute("data-robo-alvo") !== "lote-guia" && c.closest("tr")
      ).length
    )
    .catch(() => 0);
  if (outras > 0) {
    throw new ErroGeap("gerar_lote", `Havia outra(s) guia(s) marcada(s) além da ${numeroGuia}. Parei para não mandar guia errada no lote.`);
  }
}

/** Passo "enviar_lote": envia o lote e lê o protocolo do alerta. */
export async function enviarLote(tela: TelaAberta, numeroLote: string, config: ConfigGeap, dialogos: Dialogos): Promise<string> {
  const PASSO: PassoGeap = "enviar_lote";
  await clicarAba(tela.form, LOTE.abaPesquisarRemessas, config);
  // Filtra pelo número do lote (a situação já vem em "Liberado para Emissão").
  await telaViva(tela.form).locator(LOTE.pesquisaNumeroLote).fill(numeroLote).catch(() => {});
  await irAoTopo(telaViva(tela.form));
  if (!(await clicarIcone(tela.barra, BARRA.executar, config))) {
    throw new ErroGeap(PASSO, 'Não achei o "Executar" para pesquisar o lote.');
  }
  // 6º teste real (04/12/2026): o Executar recarrega o quadro inteiro e a tabela
  // era lida no meio do carregamento (página vazia). Espera a linha aparecer.
  let page: Tela = telaViva(tela.form);
  let achou: string | null = null;
  const limiteBusca = Date.now() + config.navegacaoTimeoutMs;
  while (Date.now() < limiteBusca) {
    page = telaViva(tela.form);
    await esperarPostback(page, config);
    achou = await marcarNaTabela(
      page,
      {
        exige: [LOTE.colNumeroLote],
        ondeColuna: { coluna: LOTE.colNumeroLote, igual: numeroLote },
        linhaContem: LOTE.situacaoLiberado,
        elemento: "acao",
        textoAcao: LOTE.botaoEnviar,
      },
      "enviar-lote"
    ).catch(() => null);
    if (achou) break;
    await page.waitForTimeout(1000).catch(() => {});
  }
  if (!achou) throw new ErroGeap(PASSO, `O lote ${numeroLote} não apareceu como "Liberado para Emissão" com o botão Enviar.`);

  dialogos.limpar();
  dialogos.esperarConfirmacao(true);
  try {
    await clicarMarcado(page, "enviar-lote", config);
    const limite = Date.now() + config.navegacaoTimeoutMs;
    while (Date.now() < limite) {
      const texto = dialogos.ultimos.find((m) => /protocolo/i.test(m));
      if (texto) {
        const protocolo = extrairProtocolo(texto);
        if (!protocolo) throw new ErroGeap(PASSO, `O aviso do envio não trouxe o número do protocolo: "${texto}"`);
        return protocolo;
      }
      await page.waitForTimeout(300);
    }
    throw new ErroGeap(PASSO, "Cliquei em Enviar e não apareceu o aviso com o protocolo.");
  } finally {
    dialogos.esperarConfirmacao(false);
    await esperarPostback(page, config);
  }
}

/** Escolhe a referência (MM/AAAA) mais recente. Devolve o texto escolhido. */
async function escolherReferencia(page: Tela, config: ConfigGeap, passo: PassoGeap, a: Alvo): Promise<string> {
  let escolhida = "";
  await selecionarPorTexto(page, config, passo, "Referência", alvoDe(page, a, "select"), (ops) => {
    escolhida = escolherReferenciaMaisRecente(ops) ?? "";
    return escolhida || null;
  });
  return escolhida;
}

/** Passo "recibo": acha o protocolo (paginando) e confere o recibo "Aceito". Devolve a referência usada. */
export async function conferirRecibo(tiss: Page, protocolo: string, config: ConfigGeap): Promise<string> {
  const PASSO: PassoGeap = "recibo";
  const tela = await abrirTela(tiss, config, PASSO, TELA.recibo);
  const page = tela.form;
  const referencia = await escolherReferencia(page, config, PASSO, RECIBO.referencia);

  let achou = false;
  for (let pagina = 1; pagina <= 30; pagina++) {
    achou = !!(await marcarNaTabela(
      page,
      { exige: [RECIBO.colProtocolos], ondeColuna: { coluna: RECIBO.colProtocolos, igual: protocolo }, elemento: "radio" },
      "recibo-radio"
    ));
    if (achou) break;
    const proximo = page.getByText(RECIBO.proximo).locator("visible=true").first();
    if (!(await proximo.isVisible().catch(() => false))) break;
    await proximo.click().catch(() => {});
    await esperarPostback(page, config);
  }
  if (!achou) throw new ErroGeap(PASSO, `Não achei o protocolo ${protocolo} na 2ª via de recibo (${referencia}).`);
  await page.locator('[data-robo-alvo="recibo-radio"]').first().check({ timeout: config.acaoTimeoutMs });
  await esperarPostback(page, config);

  // O recibo pode abrir na mesma aba ou numa nova.
  const novaAba = paginaDe(page).context().waitForEvent("page", { timeout: 8000 }).catch(() => null);
  // Sexto teste real: o botão é <button id="btnExecutar"> com ícone; espera aparecer.
  const botao = page.locator(RECIBO.botaoExecutarId).or(page.getByRole("button", { name: RECIBO.botaoExecutar })).first();
  const temBotao = await botao.waitFor({ state: "visible", timeout: config.acaoTimeoutMs }).then(() => true).catch(() => false);
  if (temBotao) await botao.click({ timeout: config.acaoTimeoutMs });
  else if (!(await clicarIcone(tela.barra, BARRA.executar, config))) {
    throw new ErroGeap(PASSO, 'Não achei o botão "Executar" do recibo.');
  }
  const novaAberta = await novaAba;
  const aba: Tela = novaAberta ?? page;
  await aba.waitForLoadState("domcontentloaded").catch(() => {});
  const aceito = await esperarTexto(aba, RECIBO.tituloAceito, config.navegacaoTimeoutMs);
  const semErros = aceito ? await esperarTexto(aba, RECIBO.semErros, 5000) : null;
  if (!aceito || !semErros) {
    const corpo = (await aba.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 300);
    if (novaAberta) await novaAberta.close().catch(() => {});
    throw new ErroGeap(PASSO, `O recibo não veio "Aceito" sem erros. A tela mostrou: "${corpo}"`);
  }
  if (novaAberta) await novaAberta.close().catch(() => {});
  return referencia;
}

/** Escolhe em <select> a opção que contém o número, ou preenche o campo. */
async function escolherNumero(page: Tela, config: ConfigGeap, passo: PassoGeap, rotulo: string, a: Alvo, numero: string) {
  const sel = campoPorRotulo(page, a.rotulo, "select").first();
  const ehSelect = a.css ? (await page.locator(a.css).first().evaluate((e) => e.tagName).catch(() => "")) === "SELECT"
    : await sel.isVisible().catch(() => false);
  if (ehSelect) {
    const casa = (o: string) => o.replace(/\D/g, "") === numero || new RegExp(`\\b${numero}\\b`).test(o);
    // Sexto teste real: a lista chega depois do aviso "obtida"; espera a opção aparecer.
    const limite = Date.now() + config.navegacaoTimeoutMs;
    while (Date.now() < limite) {
      const ops = await alvoDe(page, a, "select")().first().locator("option").allInnerTexts().catch(() => [] as string[]);
      if (ops.some((o) => casa(o.trim()))) break;
      await page.waitForTimeout(500);
    }
    await selecionarPorTexto(page, config, passo, rotulo, alvoDe(page, a, "select"), (ops) => ops.find(casa) ?? null);
  } else {
    await preencherCampo(page, config, passo, rotulo, alvoDe(page, a), numero);
  }
}

/** Passo "anexo": envia a foto da guia como AUTORIZAÇÃO PRÉVIA. */
export async function enviarAnexo(
  tiss: Page,
  args: { referencia: string; protocolo: string; numeroGuia: string; arquivo: string },
  config: ConfigGeap,
  dialogos: Dialogos
): Promise<void> {
  const PASSO: PassoGeap = "anexo";
  if (!fs.existsSync(args.arquivo)) throw new ErroGeap(PASSO, "A foto da guia não foi baixada para enviar como anexo.");
  const page = (await abrirTela(tiss, config, PASSO, TELA.anexo)).form;

  await selecionarPorTexto(page, config, PASSO, "Referência", alvoDe(page, ANEXO.referencia, "select"), (ops) =>
    ops.find((o) => normalizarTexto(o) === normalizarTexto(args.referencia)) ?? escolherReferenciaMaisRecente(ops)
  );
  if (!(await esperarTexto(page, ANEXO.avisoNrs, config.navegacaoTimeoutMs))) {
    throw new ErroGeap(PASSO, 'Escolhi a referência e não apareceu "Lista de Nrs obtida".');
  }
  await escolherNumero(page, config, PASSO, "NR", ANEXO.nr, args.protocolo);
  if (!(await esperarTexto(page, ANEXO.avisoContas, config.navegacaoTimeoutMs))) {
    throw new ErroGeap(PASSO, 'Escolhi o NR e não apareceu "Lista de Contas obtida".');
  }
  await escolherNumero(page, config, PASSO, "Conta", ANEXO.conta, args.numeroGuia);
  await selecionarPorTexto(page, config, PASSO, "Tipo Anexo", alvoDe(page, ANEXO.tipoAnexo, "select"), (ops) =>
    ops.find((o) => normalizarTexto(o) === normalizarTexto(ANEXO.tipoAutorizacao)) ?? null
  );
  await preencherCampo(page, config, PASSO, "Descrição Novo Anexo", alvoDe(page, ANEXO.descricao), ANEXO.textoDescricao);

  const input = page.locator(ANEXO.inputArquivo).first();
  try {
    await input.setInputFiles(args.arquivo, { timeout: config.acaoTimeoutMs });
  } catch {
    throw new ErroGeap(PASSO, "Não consegui colocar a foto da guia na área de anexos.");
  }
  await esperarPostback(page, config);
  // Sexto teste real: PDF não tem miniatura e o portal renomeia o arquivo. O
  // sinal certo é o do próprio Dropzone: o cartão do arquivo com "dz-success".
  const subiu = await page
    .locator(ANEXO.arquivoEnviado)
    .first()
    .waitFor({ state: "attached", timeout: config.navegacaoTimeoutMs })
    .then(() => true)
    .catch(() => false);
  if (!subiu) {
    const erro = await page.locator(".dz-preview.dz-error [data-dz-errormessage]").first().innerText().catch(() => "");
    throw new ErroGeap(PASSO, `A foto foi colocada, mas o portal não confirmou o envio na área de anexos.${erro ? ` Aviso: ${erro}` : ""}`);
  }

  dialogos.esperarConfirmacao(true);
  try {
    const processar = page.getByRole("button", { name: ANEXO.botaoProcessar }).first();
    await processar.click({ timeout: config.acaoTimeoutMs }).catch(async () => {
      await page.getByText(ANEXO.botaoProcessar).locator("visible=true").first().click({ timeout: config.acaoTimeoutMs });
    });
    const aviso = await esperarTexto(page, /Dados\s+Salvos\s+com\s+sucesso[^\n]*/i, config.navegacaoTimeoutMs);
    const corpo = aviso ? await page.locator("body").innerText().catch(() => "") : "";
    if (!aviso || !corpo.includes(args.protocolo) || !corpo.includes(args.numeroGuia)) {
      throw new ErroGeap(PASSO, `Não apareceu "Dados Salvos com sucesso" com o NR ${args.protocolo} e a conta ${args.numeroGuia}.`);
    }
  } finally {
    dialogos.esperarConfirmacao(false);
  }
}

