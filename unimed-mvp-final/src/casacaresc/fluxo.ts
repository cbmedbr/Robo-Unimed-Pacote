import { Locator, Page } from "playwright";
import { ConfigCasacaresc } from "./config";
import { ErroCasacaresc, PassoCasacaresc, PayloadCasacaresc } from "./tipos";
import {
  CBO_CODIGO, DetalhesGuia, LinhaPesquisa, ResumoLido, escolherExecutante, escolherOpcao,
  formatarValorBR, lerDetalhesGuia, lerValorBR, normalizarTexto, problemaDaGuiaPesquisada,
  problemaDasLinhasDoPortal, problemaDosDetalhes, valorConfere,
} from "./regras";
import { Dialogos, botaoPorTexto, campoDoRotulo, esperarPostback, lerAvisosTela, lerCampo } from "./portal";

/** Passos da tela do portal, na ordem do fluxo. Cada função levanta ErroCasacaresc com o passo certo. */

const pausa = (page: Page, ms: number) => page.waitForTimeout(ms);

const avisoTexto = (avisos: string[], max = 250) => (avisos.length ? ` Aviso do portal: "${avisos.join(" | ").slice(0, max)}".` : "");

// ─────────────────────────────────────────────────────────────── login (passo 1)

export async function fazerLogin(page: Page, config: ConfigCasacaresc): Promise<void> {
  await page.goto(config.urlLogin, { waitUntil: "domcontentloaded" });
  await pausa(page, 1500);
  if (!page.url().includes("/Account/Login")) return; // já logado

  await page.locator("input[type=email], input[name*='mail' i], input[id*='mail' i]").first().fill(config.email);
  await page.locator("input[type=password]").first().fill(config.senha);
  const lembrar = page.locator("input[type=checkbox]");
  if ((await lembrar.count()) > 0 && !(await lembrar.first().isChecked().catch(() => true))) {
    await lembrar.first().check().catch(() => {});
  }
  const acessar = page.locator("button").filter({ hasText: /Acessar/i });
  if ((await acessar.count()) > 0) await acessar.first().click();
  else await page.locator("input[type=submit]").first().click();

  const saiu = () => !page.url().includes("/Account/Login");
  try {
    await page.waitForURL(() => saiu(), { timeout: 60000 });
  } catch {
    const avisos = await lerAvisosTela(page);
    if (avisos.length || config.headless) {
      throw new ErroCasacaresc("login", `O portal não aceitou o login.${avisoTexto(avisos, 200)}`);
    }
    // Janela visível: pode ser 2 fatores ou captcha. Espera uma pessoa resolver.
    console.log("[casacaresc] login não passou sozinho (2 fatores ou captcha?). Esperando uma pessoa resolver na janela...");
    await page.waitForURL(() => saiu(), { timeout: Math.max(30000, config.loginTimeoutMs - 70000) }).catch(() => {
      throw new ErroCasacaresc("login", "O login não passou: ninguém resolveu o 2º fator/captcha na janela a tempo.");
    });
  }
  await esperarPostback(page, config);
}

// ─────────────────────────────────────────────────────── pesquisar a guia (passos 2 a 4)

async function clicarMenu(page: Page, config: ConfigCasacaresc, texto: RegExp, nome: string): Promise<void> {
  const item = page.getByText(texto).locator("visible=true").first();
  try {
    await item.waitFor({ state: "visible", timeout: config.acaoTimeoutMs });
    await item.click();
  } catch {
    throw new ErroCasacaresc("pesquisar_guia", `Não achei o menu "${nome}".`);
  }
  await pausa(page, 500);
}

function linhasDaPesquisa(page: Page, numeroGuia: string): Locator {
  // Só o corpo da tabela: o cabeçalho tem uma caixa "marcar todas" que não é guia.
  const corpo = "tbody tr:not(:has(tr)):has(td)";
  const comMarca = page.locator(corpo).filter({ has: page.locator("input[type=checkbox], input[type=radio]") });
  return comMarca.or(page.locator(corpo).filter({ hasText: numeroGuia }));
}

/** Menu Pesquisar Guias > Pesquisa de Guias, busca e confere que há exatamente a guia certa. */
export async function pesquisarGuia(page: Page, p: PayloadCasacaresc, config: ConfigCasacaresc): Promise<{ marcar: () => Promise<void> }> {
  const passo: PassoCasacaresc = "pesquisar_guia";
  await clicarMenu(page, config, /^\s*Pesquisar Guias\s*$/i, "Pesquisar Guias");
  await clicarMenu(page, config, /^\s*Pesquisa de Guias\s*$/i, "Pesquisa de Guias");
  await esperarPostback(page, config);

  const campo = await campoDoRotulo(page, /N[º°o]?\.?\s*Guia\s+Operadora\s*\/\s*Senha/i, "input").catch(() => {
    throw new ErroCasacaresc(passo, 'Não achei o campo "Nº Guia Operadora/Senha" na Pesquisa de Guias.');
  });
  const senha = p.guia.senha.trim();
  await campo.click();
  await campo.fill("");
  await campo.fill(senha);
  // Clica em Pesquisar (o Enter sozinho não disparou a busca neste portal).
  const pesquisar = botaoPorTexto(page, /^\s*Pesquisar\s*$/i, "Pesquisar").first();
  if (await pesquisar.isVisible().catch(() => false)) await pesquisar.click();
  else await campo.press("Enter");
  await esperarPostback(page, config);

  const linhas = linhasDaPesquisa(page, senha);
  // Espera a lista (ou a mensagem de "nenhum resultado") aparecer.
  const limite = Date.now() + 20000;
  while (Date.now() < limite) {
    if ((await linhas.count()) > 0) break;
    const corpo = await page.locator("body").innerText().catch(() => "");
    if (/nenhum\s+(registro|resultado|guia)|n[ãa]o\s+(foram\s+)?encontrad/i.test(corpo)) break;
    await pausa(page, 500);
  }
  const lidas: LinhaPesquisa[] = [];
  const total = await linhas.count();
  for (let i = 0; i < total; i++) {
    lidas.push({ celulas: (await linhas.nth(i).locator("td").allInnerTexts()).map((c) => c.replace(/\s+/g, " ").trim()) });
  }
  const problema = problemaDaGuiaPesquisada(lidas, p);
  if (problema) throw new ErroCasacaresc(passo, problema);
  return {
    marcar: async () => {
      const linha = linhasDaPesquisa(page, senha).first();
      const caixa = linha.locator("input[type=checkbox], input[type=radio]").first();
      if ((await caixa.count()) > 0) await caixa.check({ timeout: config.acaoTimeoutMs });
      else await linha.click();
    },
  };
}

/** Espera um rótulo de campo aparecer; se não vier, o erro leva o aviso do portal. */
async function esperarTelaComRotulo(page: Page, passo: PassoCasacaresc, rotulo: RegExp, tela: string): Promise<void> {
  try {
    await page.locator("label:visible").filter({ hasText: rotulo }).first().waitFor({ state: "visible", timeout: 30000 });
  } catch {
    throw new ErroCasacaresc(passo, `Não abriu ${tela}.${avisoTexto(await lerAvisosTela(page))}`);
  }
  await pausa(page, 600);
}

export async function gerarCobranca(page: Page, config: ConfigCasacaresc, marcar: () => Promise<void>): Promise<void> {
  const passo: PassoCasacaresc = "gerar_cobranca";
  await marcar();
  const botao = botaoPorTexto(page, /Gerar\s+Cobran[çc]a\s+SP\s*\/?\s*SADT/i, "Gerar Cobran").first();
  if (!(await botao.isVisible().catch(() => false))) {
    throw new ErroCasacaresc(passo, 'Não achei o botão "Gerar Cobrança SP/SADT" depois de marcar a guia.');
  }
  await botao.click();
  await esperarPostback(page, config);
  await esperarTelaComRotulo(page, passo, /Tipo\s+de\s+Atendimento/i, "a tela de atendimento");
}

// ───────────────────────────────────────────────────────── botão Próximo (todas as telas)

export async function clicarProximo(page: Page, config: ConfigCasacaresc, passo: PassoCasacaresc): Promise<void> {
  const btn = botaoPorTexto(page, /Pr[oó]ximo/i, "Pr").last();
  try {
    await btn.waitFor({ state: "visible", timeout: config.acaoTimeoutMs });
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
  } catch {
    throw new ErroCasacaresc(passo, 'Não achei o botão "Próximo" no fim da página.');
  }
  await esperarPostback(page, config);
}

/** Depois do Próximo: espera a tela anterior sumir (senão o portal recusou: lê o aviso). */
async function esperarSairDaTela(page: Page, config: ConfigCasacaresc, passo: PassoCasacaresc, aindaNaTela: () => Promise<boolean>): Promise<void> {
  const limite = Date.now() + 30000;
  while (Date.now() < limite) {
    if (!(await aindaNaTela().catch(() => false))) {
      await esperarPostback(page, config);
      return;
    }
    await pausa(page, 500);
  }
  throw new ErroCasacaresc(passo, `O portal não passou para a próxima tela.${avisoTexto(await lerAvisosTela(page))}`);
}

const temRotulo = (page: Page, rx: RegExp) => async () => (await page.locator("label:visible").filter({ hasText: rx }).count()) > 0;

// ───────────────────────────────────────────────────────────────── atendimento (passo 5)

/** Escolhe a opção de um campo de lista (select) pelo texto e confere que ficou. */
async function escolherNaLista(page: Page, config: ConfigCasacaresc, passo: PassoCasacaresc, rotulo: RegExp, nomeCampo: string, alvo: string): Promise<string> {
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    const sel = await campoDoRotulo(page, rotulo, "select").catch(() => {
      throw new ErroCasacaresc(passo, `Não achei o campo "${nomeCampo}".`);
    });
    const opcoes = (await sel.locator("option").allInnerTexts().catch(() => [] as string[])).map((o) => o.trim());
    const idx = escolherOpcao(opcoes, alvo);
    if (idx === null) {
      throw new ErroCasacaresc(passo, `Não achei uma única opção "${alvo}" em "${nomeCampo}" (opções vistas: ${opcoes.slice(0, 8).join(" / ") || "nenhuma"}).`);
    }
    const valor = await sel.locator("option").nth(idx).getAttribute("value");
    const pelaTela = await sel.selectOption({ index: idx }, { timeout: 3000 }).then(() => true).catch(() => false);
    if (!pelaTela) {
      // Lista escondida (select2 por cima): muda o valor e avisa o portal.
      await sel.evaluate((el: Element, v: string | null) => {
        const s = el as HTMLSelectElement;
        s.value = v ?? "";
        s.dispatchEvent(new Event("input", { bubbles: true }));
        s.dispatchEvent(new Event("change", { bubbles: true }));
        const jq = (window as unknown as { jQuery?: (e: Element) => { trigger: (n: string) => void } }).jQuery;
        if (jq) jq(s).trigger("change");
      }, valor);
    }
    await esperarPostback(page, config);
    const atual = await lerCampo(await campoDoRotulo(page, rotulo, "select"));
    if (normalizarTexto(atual) === normalizarTexto(opcoes[idx])) return atual;
  }
  throw new ErroCasacaresc(passo, `Não consegui deixar "${alvo}" escolhido em "${nomeCampo}" depois de 3 tentativas.`);
}

const RX_TIPO = /Tipo\s+de\s+Atendimento/i;
const RX_ACIDENTE = /Indica[çc][ãa]o\s+(de\s+)?Acidente/i;
const RX_REGIME = /Regime\s+(de\s+)?Atendimento/i;

export async function preencherAtendimento(page: Page, config: ConfigCasacaresc): Promise<string[]> {
  const passo: PassoCasacaresc = "atendimento";
  const escolhidos = [
    await escolherNaLista(page, config, passo, RX_TIPO, "Tipo de Atendimento", "Terapias"),
    await escolherNaLista(page, config, passo, RX_ACIDENTE, "Indicação Acidente", "Não acidente"),
    await escolherNaLista(page, config, passo, RX_REGIME, "Regime de Atendimento", "Ambulatorial"),
  ];
  // Confere os 3 de novo (um postback tardio pode ter desfeito algum).
  const conferir: [RegExp, string, string][] = [
    [RX_TIPO, "Tipo de Atendimento", "TERAPIAS"],
    [RX_ACIDENTE, "Indicação Acidente", "NAO ACIDENTE"],
    [RX_REGIME, "Regime de Atendimento", "AMBULATORIAL"],
  ];
  for (const [rx, nome, esperado] of conferir) {
    const atual = normalizarTexto(await lerCampo(await campoDoRotulo(page, rx, "select")));
    if (!atual.includes(esperado)) throw new ErroCasacaresc(passo, `"${nome}" ficou com "${atual}" em vez de "${esperado}".`);
  }
  await clicarProximo(page, config, passo);
  await esperarSairDaTela(page, config, passo, temRotulo(page, RX_TIPO));
  return escolhidos;
}

// ──────────────────────────────────────────────────────── itens executados (passo 6)
//
// Tela Angular: cada sessão é um bloco <table ng-repeat="termo in ...termos"> com campos de name
// "placeHolder.<Campo>" (os ids se repetem, por isso tudo é localizado dentro do bloco, pelo name).

const CAMPOS_ITEM = {
  quantidade: "placeHolder.Quantidade",
  data: "placeHolder.DataRealizacao",
  fator: "placeHolder.FatorReducaoAcrescimo",
  valorUnitario: "placeHolder.ValorUnitarioInformado",
  negociado: "placeHolder.ValorUnitarioNegociado",
  valorTotal: "placeHolder.ValorInformadoTotal",
  codigo: "placeHolder.Codigo",
} as const;

function blocosItens(page: Page): Locator {
  return page.locator('table[ng-repeat*="termos"]');
}

function campoItem(page: Page, indice: number, campo: keyof typeof CAMPOS_ITEM): Locator {
  // O Codigo aparece 2 vezes (versões do TISS); o .first() pega a visível ou a primeira, ambas com o mesmo valor.
  return blocosItens(page).nth(indice).locator(`input[name="${CAMPOS_ITEM[campo]}"]`).first();
}

async function textoDaLinha(bloco: Locator): Promise<string> {
  return bloco
    .evaluate((el: Element) => {
      const valores = Array.from(el.querySelectorAll("input")).map((i) => (i as HTMLInputElement).value).join(" ");
      return `${(el as HTMLElement).innerText} ${valores}`;
    })
    .catch(() => "");
}

async function preencherCampoItem(page: Page, config: ConfigCasacaresc, indice: number, campo: keyof typeof CAMPOS_ITEM, rotulo: string, valor: string): Promise<void> {
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    const el = campoItem(page, indice, campo);
    try {
      await el.waitFor({ state: "visible", timeout: config.acaoTimeoutMs });
      await el.scrollIntoViewIfNeeded().catch(() => {});
      await el.click({ timeout: config.acaoTimeoutMs });
      await el.press("Control+A");
      if (tentativa === 2) {
        await el.press("Delete");
        await el.pressSequentially(valor, { delay: 40 });
      } else {
        await el.fill(valor);
      }
      await el.press("Tab");
    } catch {
      // campo recriado no meio do recarregamento: tenta de novo
    }
    await esperarPostback(page, config);
    const atual = await lerCampo(campoItem(page, indice, campo));
    // Data: tem que ficar exatamente dd/mm/aaaa, sem sobra da máscara.
    if (campo === "data" ? atual.trim() === valor : valorConfere(atual, valor)) return;
  }
  throw new ErroCasacaresc("itens", `Linha ${indice + 1}: o campo "${rotulo}" não ficou com "${valor}" depois de 3 tentativas.`);
}

async function lerNegociado(page: Page, indice: number): Promise<number | null> {
  return lerValorBR(await lerCampo(campoItem(page, indice, "negociado")));
}

async function conferirQuantidadeEFator(page: Page, indice: number): Promise<void> {
  const qtd = await lerCampo(campoItem(page, indice, "quantidade"));
  const fator = await lerCampo(campoItem(page, indice, "fator"));
  if (!valorConfere(qtd, "1")) throw new ErroCasacaresc("itens", `Linha ${indice + 1}: a Quantidade veio "${qtd}" no portal, esperado 1. Não corrigi.`);
  if (!valorConfere(fator, "1,00")) throw new ErroCasacaresc("itens", `Linha ${indice + 1}: o Fator Red/Acresc veio "${fator}" no portal, esperado 1,00. Não corrigi.`);
}

async function escolherCbo(page: Page, config: ConfigCasacaresc, indice: number): Promise<void> {
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    const sel = blocosItens(page).nth(indice).locator('select[name^="CodigoCbo"]').first();
    if ((await sel.count().catch(() => 0)) === 0) return; // sem CBO nesta linha: o portal já define
    const opcoes = (await sel.locator("option").allInnerTexts().catch(() => [] as string[])).map((o) => o.trim());
    const i = opcoes.findIndex((o) => o.includes(CBO_CODIGO));
    if (i < 0) throw new ErroCasacaresc("itens", `Linha ${indice + 1}: não achei o CBO ${CBO_CODIGO} (psicólogo clínico) na lista.`);
    await sel.selectOption({ index: i }).catch(() => {});
    await esperarPostback(page, config);
    if ((await lerCampo(blocosItens(page).nth(indice).locator('select[name^="CodigoCbo"]').first())).includes(CBO_CODIGO)) return;
  }
  throw new ErroCasacaresc("itens", `Linha ${indice + 1}: o CBO ${CBO_CODIGO} não ficou escolhido.`);
}

async function apagarUltimaLinha(page: Page, config: ConfigCasacaresc, dialogos: Dialogos): Promise<void> {
  const antes = await blocosItens(page).count();
  const lixeira = blocosItens(page).nth(antes - 1).locator('a[ng-click^="confirmarRemocao"], a:has(.glyphicon-trash)').first();
  if ((await lixeira.count().catch(() => 0)) === 0) throw new ErroCasacaresc("itens", "Não achei a lixeira na linha que sobrou para apagar.");
  dialogos.esperarConfirmacao(true);
  try {
    await lixeira.scrollIntoViewIfNeeded().catch(() => {});
    await lixeira.click({ timeout: config.acaoTimeoutMs });
    await pausa(page, 800);
    // Confirmação em janelinha do próprio portal (modal), se houver.
    const ok = page
      .locator(".modal:visible button, .bootbox:visible button, .swal2-popup:visible button, .sweet-alert:visible button")
      .filter({ hasText: /^\s*(sim(,.*)?|ok|confirmar|excluir|remover)\s*$/i })
      .first();
    if (await ok.isVisible().catch(() => false)) await ok.click().catch(() => {});
    await esperarPostback(page, config);
  } finally {
    dialogos.esperarConfirmacao(false);
  }
  const limite = Date.now() + 15000;
  while (Date.now() < limite) {
    if ((await blocosItens(page).count()) === antes - 1) return;
    await pausa(page, 400);
  }
  throw new ErroCasacaresc("itens", `Apaguei pela lixeira mas a contagem não caiu de ${antes} para ${antes - 1}. Parei.`);
}

export interface ResultadoItens {
  preenchidas: number;
  apagadas: number;
}

export async function preencherItens(page: Page, p: PayloadCasacaresc, config: ConfigCasacaresc, dialogos: Dialogos): Promise<ResultadoItens> {
  const passo: PassoCasacaresc = "itens";
  try {
    await blocosItens(page).first().waitFor({ state: "visible", timeout: 30000 });
  } catch {
    throw new ErroCasacaresc(passo, `A lista de itens executados não apareceu.${avisoTexto(await lerAvisosTela(page))}`);
  }
  const n = p.datas_execucao.length;
  const unit = formatarValorBR(p.procedimento.valor_unitario);

  const total0 = await blocosItens(page).count();
  const linhasPortal: { codigo: string }[] = [];
  for (let i = 0; i < total0; i++) linhasPortal.push({ codigo: await textoDaLinha(blocosItens(page).nth(i)) });
  const problema = problemaDasLinhasDoPortal(linhasPortal, p);
  if (problema) throw new ErroCasacaresc(passo, problema);

  // Quantidade e Fator já vêm 1 e 1,00: só confere (nunca digita nem corrige).
  for (let i = 0; i < n; i++) await conferirQuantidadeEFator(page, i);

  // Em cada linha usada: a) CBO, b) Data Realização, c) Vlr. Unit. Inform. — e lê o negociado depois de cada uma.
  const valorPedido = p.procedimento.valor_unitario;
  for (let i = 0; i < n; i++) {
    const log: string[] = [];
    const registrar = async (acao: string, depoisDe: string) => {
      const neg = await lerNegociado(page, i);
      log.push(`depois ${depoisDe} = ${neg === null ? "?" : formatarValorBR(neg)}`);
      if (neg !== null && neg > 0.005 && neg < valorPedido - 0.005) {
        console.log(`[casacaresc] negociado linha ${i + 1}: ${log.join("; ")}`);
        throw new ErroCasacaresc(passo, `Linha ${i + 1}: o Vlr. Unit. Negociado do portal ficou ${formatarValorBR(neg)} (menor que o valor do pedido, ${unit}) depois de ${acao}. Parei sem corrigir.`);
      }
    };
    log.push(`antes = ${(await lerNegociado(page, i)) === null ? "?" : formatarValorBR((await lerNegociado(page, i))!)}`);
    await escolherCbo(page, config, i);
    await registrar("escolher o CBO", "do CBO");
    await preencherCampoItem(page, config, i, "data", "Data Realização", p.datas_execucao[i]);
    await registrar("digitar a data", "da data");
    await preencherCampoItem(page, config, i, "valorUnitario", "Vlr. Unit. Inform.", unit);
    await registrar("digitar o valor", "do valor");
    console.log(`[casacaresc] negociado linha ${i + 1}: ${log.join("; ")}`);
  }

  let apagadas = 0;
  while ((await blocosItens(page).count()) > n) {
    await apagarUltimaLinha(page, config, dialogos);
    apagadas++;
  }

  // Confere tudo de novo, linha a linha (apagar pode ter recarregado a lista).
  const restantes = await blocosItens(page).count();
  if (restantes !== n) throw new ErroCasacaresc(passo, `Depois de apagar sobraram ${restantes} linha(s); o pedido tem ${n} data(s).`);
  for (let i = 0; i < n; i++) {
    if (!valorConfere(await lerCampo(campoItem(page, i, "data")), p.datas_execucao[i])) throw new ErroCasacaresc(passo, `Linha ${i + 1}: a data ficou diferente de ${p.datas_execucao[i]}.`);
    if (!valorConfere(await lerCampo(campoItem(page, i, "quantidade")), "1")) throw new ErroCasacaresc(passo, `Linha ${i + 1}: a quantidade não ficou 1.`);
    if (!valorConfere(await lerCampo(campoItem(page, i, "fator")), "1,00")) throw new ErroCasacaresc(passo, `Linha ${i + 1}: o fator não ficou 1,00.`);
    if (!valorConfere(await lerCampo(campoItem(page, i, "valorUnitario")), unit)) throw new ErroCasacaresc(passo, `Linha ${i + 1}: o valor unitário não ficou ${unit}.`);
    const total = lerValorBR(await lerCampo(campoItem(page, i, "valorTotal")));
    if (total === null || Math.abs(total - p.procedimento.valor_unitario) > 0.005) {
      throw new ErroCasacaresc(passo, `Linha ${i + 1}: o Vlr. Inform. Total é ${total === null ? "ilegível" : formatarValorBR(total)}, esperado ${unit}.`);
    }
  }
  await clicarProximo(page, config, passo);
  await esperarSairDaTela(page, config, passo, async () => await blocosItens(page).first().isVisible());
  return { preenchidas: n, apagadas };
}

// ─────────────────────────────────────────────────────────── executante (passo 7)

const OPCOES_IGNORADAS = /selecionar\s+outro|nenhum\s+resultado|no\s+results|searching|buscando|pesquisando/i;
const RX_EXECUTANTE = /Contratado\s+Executante/i;

async function executanteAtual(page: Page): Promise<string> {
  const lbl = page.locator("label").filter({ hasText: RX_EXECUTANTE }).first();
  const rend = lbl.locator("xpath=following::*[contains(@class,'select2-selection__rendered') or contains(@class,'select2-chosen')][1]");
  if ((await rend.count().catch(() => 0)) > 0) return ((await rend.innerText().catch(() => "")) || "").trim();
  return (await lerCampo(await campoDoRotulo(page, RX_EXECUTANTE, "select"))).trim();
}

/** Procura o profissional na caixa de busca (select2) ou na lista; devolve o texto escolhido ou null. */
async function trocarExecutante(page: Page, prof: NonNullable<PayloadCasacaresc["profissional_executante"]>): Promise<string | null> {
  const lbl = page.locator("label").filter({ hasText: RX_EXECUTANTE }).first();
  const caixa = lbl.locator("xpath=following::*[contains(@class,'select2-selection') or contains(@class,'select2-choice')][1]");
  if ((await caixa.count().catch(() => 0)) === 0) {
    const sel = await campoDoRotulo(page, RX_EXECUTANTE, "select");
    const opcoes = (await sel.locator("option").allInnerTexts().catch(() => [] as string[])).map((o) => o.trim());
    const k = escolherExecutante(opcoes, prof);
    if (k === null) return null;
    await sel.selectOption({ index: k });
    return opcoes[k];
  }
  await caixa.click();
  await pausa(page, 600);
  const busca = page.locator(".select2-container--open .select2-search__field, .select2-drop-active input.select2-input, .select2-dropdown input.select2-search__field").first();
  const termos = [prof.nome, String(prof.numero_conselho ?? "").replace(/\D/g, "")].filter((t) => t.length >= 4);
  for (const termo of termos) {
    if (await busca.isVisible().catch(() => false)) {
      await busca.fill("");
      await busca.fill(termo);
      await pausa(page, 1500);
    }
    const itens = page.locator(".select2-container--open .select2-results__option, .select2-drop-active .select2-result, .select2-results li");
    const textos = (await itens.allInnerTexts().catch(() => [] as string[])).map((t) => t.trim());
    const validos = textos.map((t, i) => ({ t, i })).filter((x) => x.t && !OPCOES_IGNORADAS.test(x.t));
    console.log(`[casacaresc] executante: busca por ${termo === prof.nome ? "nome" : "conselho"} trouxe ${validos.length} opção(ões) válida(s)`);
    const k = escolherExecutante(validos.map((x) => x.t), prof);
    if (k !== null) {
      await itens.nth(validos[k].i).click();
      return validos[k].t;
    }
  }
  await page.keyboard.press("Escape").catch(() => {});
  return null;
}

/**
 * Mantém o Luciano (padrão do portal) ou troca pelo profissional do pedido.
 * Devolve quem ficou: "luciano", o nome do profissional ou
 * "luciano (psicóloga sem cadastro)" quando não achou exatamente 1 opção.
 */
export async function escolherExecutanteNoPortal(page: Page, p: PayloadCasacaresc, config: ConfigCasacaresc): Promise<string> {
  const passo: PassoCasacaresc = "executante";
  await esperarTelaComRotulo(page, passo, RX_EXECUTANTE, "a tela Dados da Execução");
  const prof = p.profissional_executante;
  let quem = "luciano";
  if (prof) {
    const escolhido = await trocarExecutante(page, prof);
    await esperarPostback(page, config);
    if (escolhido !== null) {
      const atual = normalizarTexto(await executanteAtual(page));
      if (!atual.includes(normalizarTexto(prof.nome).split(" ")[0])) {
        throw new ErroCasacaresc(passo, `Escolhi o profissional no portal mas o campo mostra "${atual}".`);
      }
      await pausa(page, 1500); // o CNES preenche sozinho depois
      quem = prof.nome;
    } else {
      quem = "luciano (psicóloga sem cadastro)";
    }
  }
  if (quem.startsWith("luciano")) {
    const atual = normalizarTexto(await executanteAtual(page));
    if (!atual.includes("LUCIANO")) throw new ErroCasacaresc(passo, `O Contratado Executante do portal é "${atual}", não o Luciano. Parei.`);
  }
  await clicarProximo(page, config, passo);
  await esperarSairDaTela(page, config, passo, temRotulo(page, RX_EXECUTANTE));
  return quem;
}

// ───────────────────────────────────────────────────── anexos (passo 8) e resumo (passo 9)

export const botaoSalvar = (page: Page): Locator => botaoPorTexto(page, /^\s*Salvar\s*$/i, "Salvar");

/** Tela Anexos: só Próximo. Espera o botão Salvar do resumo aparecer. */
export async function passarAnexos(page: Page, config: ConfigCasacaresc): Promise<void> {
  const passo: PassoCasacaresc = "anexos_tela";
  await pausa(page, 800);
  await clicarProximo(page, config, passo);
  try {
    await botaoSalvar(page).first().waitFor({ state: "visible", timeout: 30000 });
  } catch {
    throw new ErroCasacaresc(passo, `O resumo não abriu depois da tela Anexos.${avisoTexto(await lerAvisosTela(page))}`);
  }
}

export async function lerResumo(page: Page): Promise<ResumoLido> {
  // A tabela de execução do Resumo tem outra tabela dentro (profissionais): olha só as linhas de
  // primeiro nível da tabela cujo cabeçalho tem "Qtd. Exec.".
  const lido = await page.evaluate(() => {
    const rx = /\d{2}\/\d{2}\/\d{4}/;
    const tabelas = Array.from(document.querySelectorAll("table")).filter((t) => (t as HTMLElement).offsetParent !== null).filter((t) =>
      Array.from(t.querySelectorAll(":scope > thead th")).some((th) => /qtd\.?\s*exec/i.test(th.textContent || ""))
    );
    const linhas = tabelas.flatMap((t) =>
      Array.from(t.querySelectorAll(":scope > tbody > tr")).filter((tr) => tr.querySelectorAll(":scope > td").length >= 5)
        .map((tr) => (tr as HTMLElement).innerText.replace(/\s+/g, " ").trim())
        .filter((x) => rx.test(x))
    );
    return { linhas, corpo: document.body.innerText };
  });
  const total = /Total\s+Geral\s*[:\-]?\s*(?:R\$)?\s*([\d.]+,\d{2})/i.exec(lido.corpo)?.[1] ?? null;
  return {
    linhas: lido.linhas.map((t) => ({ data: /\d{2}\/\d{2}\/\d{4}/.exec(t)![0], codigo: t })),
    totalGeral: total ? lerValorBR(total) : null,
  };
}

// ───────────────────────────────────────────────────────── salvar e detalhes (10 e 11)

/**
 * Clica em Salvar e espera a tela "Detalhes da Guia". Assim que o número da
 * guia de cobrança aparece, avisa (onNumero) ANTES de qualquer conferência.
 */
export async function salvarEEsperarDetalhes(
  page: Page,
  p: PayloadCasacaresc,
  dialogos: Dialogos,
  onNumero: (n: string) => Promise<void>
): Promise<string> {
  await botaoSalvar(page).last().scrollIntoViewIfNeeded().catch(() => {});
  await botaoSalvar(page).last().click(); // o "Sair do site?" é aceito pelo Dialogos
  const limite = Date.now() + 90000;
  let detalhes: DetalhesGuia | null = null;
  let corpo = "";
  while (Date.now() < limite) {
    await pausa(page, 1000);
    corpo = await page.locator("body").innerText({ timeout: 5000 }).catch(() => "");
    if (/Detalhes\s+da\s+Guia/i.test(corpo)) {
      detalhes = lerDetalhesGuia(corpo);
      if (detalhes.numeroPrestador) break;
    }
  }
  if (!detalhes?.numeroPrestador) {
    const avisos = [...dialogos.ultimos, ...(await lerAvisosTela(page))];
    if (/Detalhes\s+da\s+Guia/i.test(corpo)) {
      throw new ErroCasacaresc("detalhes_guia", 'A tela "Detalhes da Guia" abriu mas não consegui ler o "Nº Guia Prestador". A guia PODE ter sido criada no portal: confira antes de repetir.');
    }
    throw new ErroCasacaresc(
      "salvar",
      `Cliquei em Salvar e a tela Detalhes da Guia não apareceu em 90 s.${avisoTexto(avisos)} A guia PODE ter sido criada: confira no portal antes de repetir.`
    );
  }
  // Número gravado na hora: é a trava contra duplicação.
  await onNumero(detalhes.numeroPrestador);
  const problema = problemaDosDetalhes(detalhes, [p.guia.numero_guia_prestador, p.guia.senha]);
  if (problema) throw new ErroCasacaresc("detalhes_guia", `${problema} A guia de cobrança ${detalhes.numeroPrestador} foi criada: confira no portal.`);
  return detalhes.numeroPrestador;
}

// ──────────────────────────────────────────────────────────────────── anexo (passo 12)

export async function enviarAnexo(page: Page, arquivo: string, nomeBase: string, config: ConfigCasacaresc): Promise<void> {
  const passo: PassoCasacaresc = "anexo";
  const abrir = botaoPorTexto(page, /Incluir\s+Anexo/i, "Incluir Anexo").first();
  if (!(await abrir.isVisible().catch(() => false))) throw new ErroCasacaresc(passo, 'Não achei o botão "Incluir Anexo" na guia.');
  await abrir.click();
  await esperarPostback(page, config);

  // Tipo do anexo: "DOCUMENTO".
  const selects = page.locator("select:visible");
  let escolheu = false;
  const totalSelects = await selects.count();
  for (let i = 0; i < totalSelects; i++) {
    const opcoes = (await selects.nth(i).locator("option").allInnerTexts().catch(() => [] as string[])).map((o) => o.trim());
    const k = escolherOpcao(opcoes, "DOCUMENTO");
    if (k !== null) {
      await selects.nth(i).selectOption({ index: k });
      escolheu = true;
      break;
    }
  }
  if (!escolheu) throw new ErroCasacaresc(passo, 'Não achei a opção "DOCUMENTO" no tipo do anexo.');
  await esperarPostback(page, config);

  // Caixa "Clique aqui ou arraste um arquivo" (Dropzone).
  const caixa = page.getByText(/Clique\s+aqui\s+ou\s+arraste/i).first();
  let enviouArquivo = false;
  try {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 10000 }), caixa.click()]);
    await chooser.setFiles(arquivo);
    enviouArquivo = true;
  } catch {
    const entrada = page.locator("input[type=file]").last();
    if ((await entrada.count()) > 0) {
      await entrada.setInputFiles(arquivo);
      enviouArquivo = true;
    }
  }
  if (!enviouArquivo) throw new ErroCasacaresc(passo, "Não consegui entregar o arquivo à caixa de anexo do portal.");

  // Dropzone: espera o arquivo ficar como enviado (dz-success) ou recusado (dz-error).
  const limite = Date.now() + 45000;
  while (Date.now() < limite) {
    if ((await page.locator(".dz-error:visible").count().catch(() => 0)) > 0) {
      const msg = await page.locator(".dz-error-message:visible").first().innerText().catch(() => "");
      throw new ErroCasacaresc(passo, `O portal recusou o arquivo.${msg ? ` Motivo: "${msg.trim().slice(0, 200)}".` : ""} A guia de cobrança já foi criada.`);
    }
    if ((await page.locator(".dz-success:visible").count().catch(() => 0)) > 0) break;
    if ((await page.locator(".dropzone, .dz-message").count().catch(() => 0)) === 0) break; // sem Dropzone: segue
    await pausa(page, 700);
  }

  const incluir = page
    .locator("button:visible, a:visible, input[type=button]:visible, input[type=submit]:visible")
    .filter({ hasText: /^\s*Incluir\s*$/i })
    .or(page.locator('input[type=button][value="Incluir" i]:visible, input[type=submit][value="Incluir" i]:visible'))
    .first();
  if (!(await incluir.isVisible().catch(() => false))) throw new ErroCasacaresc(passo, 'Não achei o botão "Incluir" do anexo.');
  await incluir.click();
  await esperarPostback(page, config);

  // Confirma que o anexo aparece na guia (pelo nome do arquivo enviado).
  const ate = Date.now() + 30000;
  while (Date.now() < ate) {
    const corpo = await page.locator("body").innerText({ timeout: 5000 }).catch(() => "");
    if (corpo.includes(nomeBase)) return;
    await pausa(page, 1000);
  }
  throw new ErroCasacaresc(
    passo,
    `Cliquei em Incluir mas não vi o anexo na guia.${avisoTexto(await lerAvisosTela(page), 200)} A guia de cobrança já foi criada: confira o anexo no portal.`
  );
}
