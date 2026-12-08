import fs from "fs";
import path from "path";
import { Dialog, Frame, Locator, Page } from "playwright";
import { ConfigGeap } from "./config";
import { ErroGeap, PassoGeap } from "./tipos";
import { lerValorBR, normalizarTexto } from "./regras";

/**
 * Ajudantes do portal geap.topsaude.com.br.
 *
 * O ponto que manda em tudo: QUALQUER campo preenchido dispara um
 * recarregamento (postback) de ~1s que volta a rolagem para o topo e recria os
 * elementos. Por isso cada campo é localizado DE NOVO depois de cada
 * recarregamento (nunca guardar o Locator de antes) e o valor é conferido.
 *
 * As telas de Digitação TISS (guia SP/SADT, lote) abrem num IFRAME
 * (`principal2`) e a barra azul (disquete, lápis, engrenagem) fica em OUTRO
 * iframe (`toolbarMvcToAsp`). 2ª via de recibo e Anexo Conta Médica são
 * carregadas direto na página. Por isso quase tudo aqui recebe uma `Tela`
 * (página ou iframe).
 */

export type Tela = Page | Frame;

/** A tela aberta: onde ficam os campos e onde fica a barra de ícones. */
export interface TelaAberta {
  form: Tela;
  barra: Tela;
}

const ehFrame = (t: Tela): t is Frame => typeof (t as Frame).parentFrame === "function";
export const paginaDe = (t: Tela): Page => (ehFrame(t) ? t.page() : t);

/** Espera o recarregamento do portal terminar: rede ociosa + sem postback assíncrono. */
export async function esperarPostback(page: Tela, config: ConfigGeap): Promise<void> {
  await page.waitForTimeout(300);
  await page.waitForLoadState("domcontentloaded", { timeout: config.postbackTimeoutMs }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: config.postbackTimeoutMs }).catch(() => {});
  // ASP.NET AJAX (UpdatePanel): espera o postback assíncrono acabar, se houver.
  const limite = Date.now() + config.postbackTimeoutMs;
  while (Date.now() < limite) {
    const ocupado = await page
      .evaluate(() => {
        const w = window as unknown as { Sys?: any; jQuery?: any };
        const prm = w.Sys?.WebForms?.PageRequestManager?.getInstance?.();
        const asp = prm ? prm.get_isInAsyncPostBack() : false;
        const jq = w.jQuery ? w.jQuery.active > 0 : false;
        return asp || jq || document.readyState !== "complete";
      })
      .catch(() => false);
    if (!ocupado) break;
    await page.waitForTimeout(200);
  }
  await page.waitForTimeout(200);
}

/** Comparação tolerante de valor de campo (máscaras de data, pontos, caixa). */
export function valorConfere(atual: string, esperado: string): boolean {
  // Número: o portal formata sozinho ("1" vira "1,00", "66" vira "66,00").
  const numerico = (t: string) => /^\s*\d[\d.,]*\s*$/.test(t) && !/\d{2}\/\d{2}\/\d{4}/.test(t);
  if (numerico(atual) && numerico(esperado) && /[.,]/.test(atual + esperado)) {
    const a = lerValorBR(atual);
    const b = lerValorBR(esperado);
    if (a !== null && b !== null) return Math.abs(a - b) < 0.005;
  }
  const limpa = (t: string) => normalizarTexto(t).replace(/[^A-Z0-9]/g, "");
  return limpa(atual) === limpa(esperado);
}

/**
 * Preenche um campo e confere que o valor ficou lá depois do recarregamento.
 * `localizar` é chamado de novo a cada tentativa. Até 3 tentativas.
 */
export async function preencherCampo(
  page: Tela,
  config: ConfigGeap,
  passo: PassoGeap,
  rotulo: string,
  localizar: () => Locator | Promise<Locator>,
  valor: string,
  opcoes: { limparAntes?: boolean; conferir?: boolean } = {}
): Promise<void> {
  const inicio = Date.now();
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    const campo = (await localizar()).first();
    try {
      await campo.waitFor({ state: "visible", timeout: config.acaoTimeoutMs });
      await campo.scrollIntoViewIfNeeded().catch(() => {});
      await campo.click({ timeout: config.acaoTimeoutMs });
      if (opcoes.limparAntes !== false) await campo.fill("");
      await campo.fill(valor);
      await campo.press("Tab");
    } catch {
      // campo recriado no meio do recarregamento: tenta de novo
    }
    await esperarPostback(page, config);
    if (opcoes.conferir === false) return;
    const atual = await (await localizar()).first().inputValue({ timeout: config.acaoTimeoutMs }).catch(() => "");
    if (valorConfere(atual, valor)) return;
  }
  // O portal costuma recusar o valor com um alert() e apagar o campo: o texto
  // do aviso é o que diz o porquê (ex.: data inválida).
  const aviso = ultimoAvisoPortal && ultimoAvisoPortal.em >= inicio ? ultimoAvisoPortal.texto.replace(/\s+/g, " ").trim() : "";
  throw new ErroGeap(
    passo,
    `O campo "${rotulo}" não ficou preenchido depois de 3 tentativas.` + (aviso ? ` O portal avisou: "${aviso}".` : "")
  );
}

/** Último alert/confirm do portal (texto e hora), para explicar um campo recusado. */
export let ultimoAvisoPortal: { texto: string; em: number } | null = null;

/** Escolhe uma opção de <select> pelo TEXTO (nunca pelo índice) e confere. */
export async function selecionarPorTexto(
  page: Tela,
  config: ConfigGeap,
  passo: PassoGeap,
  rotulo: string,
  localizar: () => Locator | Promise<Locator>,
  escolher: (opcoes: string[]) => string | null
): Promise<void> {
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    const sel = (await localizar()).first();
    await sel.waitFor({ state: "visible", timeout: config.acaoTimeoutMs }).catch(() => {});
    const opcoes = await sel.locator("option").allInnerTexts().catch(() => [] as string[]);
    const alvo = escolher(opcoes.map(o => o.trim()));
    if (!alvo) {
      throw new ErroGeap(passo, `Não achei a opção certa em "${rotulo}".`);
    }
    await sel.selectOption({ label: alvo }).catch(() => {});
    await esperarPostback(page, config);
    const atual = await (await localizar())
      .first()
      .evaluate((el: HTMLSelectElement) => el.options[el.selectedIndex]?.text ?? "")
      .catch(() => "");
    if (normalizarTexto(atual) === normalizarTexto(alvo)) return;
  }
  throw new ErroGeap(passo, `Não consegui escolher a opção em "${rotulo}" depois de 3 tentativas.`);
}

/** Opção que começa com o texto dado (ex.: "1 - Eletiva"). */
export const opcaoQueComeca = (inicio: string) => (opcoes: string[]) =>
  opcoes.find(o => normalizarTexto(o).startsWith(normalizarTexto(inicio))) ?? null;

/**
 * Campo pelo RÓTULO impresso ao lado ("4 - Data da Autorização"): o primeiro
 * input/select/textarea visível depois do texto. Serve enquanto o id real não
 * estiver mapeado em seletores.ts (descoberto no ensaio).
 */
export function campoPorRotulo(
  raiz: Tela | Locator,
  rotulo: string,
  tipo: "input" | "select" | "textarea" = "input"
): Locator {
  const alvo =
    tipo === "input"
      ? "input[not(@type='hidden') and not(@type='button') and not(@type='submit') and not(@type='image') and not(@type='checkbox') and not(@type='radio')]"
      : tipo;
  const texto = rotulo.replace(/'/g, "");
  return raiz.locator(
    `xpath=//*[contains(normalize-space(text()), '${texto}')]/following::${alvo}[1]`
  );
}

/** Abre um menu do portal pelos textos ("TISS" > "Digitação TISS" > ...). */
export async function abrirMenu(
  page: Page,
  config: ConfigGeap,
  passo: PassoGeap,
  caminho: readonly (string | RegExp)[]
): Promise<void> {
  const itemDe = (t: string | RegExp) =>
    (typeof t === "string" ? page.getByText(t, { exact: true }) : page.getByText(t)).locator("visible=true").first();
  for (let i = 0; i < caminho.length; i++) {
    const item = itemDe(caminho[i]);
    try {
      await item.waitFor({ state: "visible", timeout: config.acaoTimeoutMs });
      if (i < caminho.length - 1) {
        await item.hover();
        await page.waitForTimeout(400);
        // Menus que abrem só no clique.
        const proximo = itemDe(caminho[i + 1]);
        if (!(await proximo.isVisible().catch(() => false))) await item.click();
      } else {
        await item.click();
      }
    } catch {
      const nomes = caminho.slice(0, i + 1).map(t => (typeof t === "string" ? t : t.source));
      throw new ErroGeap(passo, `Não achei o menu "${nomes.join(" > ")}".`);
    }
  }
  await esperarPostback(page, config);
  if (config.dumpTelasDir) {
    const ultimo = caminho[caminho.length - 1];
    await salvarDump(page, config.dumpTelasDir, `menu-${typeof ultimo === "string" ? ultimo : ultimo.source}`);
  }
}

/** Espera um texto aparecer na página (mensagem do portal). Devolve o texto inteiro achado. */
export async function esperarTexto(
  telas: Tela | Tela[],
  padrao: RegExp,
  timeoutMs: number
): Promise<string | null> {
  const lista = Array.isArray(telas) ? telas : [telas];
  const limite = Date.now() + timeoutMs;
  while (Date.now() < limite) {
    for (const t of lista) {
      const corpo = await t.locator("body").innerText({ timeout: 5000 }).catch(() => "");
      const m = corpo.match(padrao);
      if (m) return m[0];
    }
    await lista[0].waitForTimeout(500);
  }
  return null;
}

/**
 * Alertas do navegador. O portal usa `alert()` para o protocolo do envio do
 * lote. Alertas são aceitos e guardados; confirmações (`confirm()`) são
 * RECUSADAS, a não ser que o passo diga que espera uma — aceitar uma pergunta
 * desconhecida poderia excluir ou reenviar algo.
 */
export class Dialogos {
  ultimos: string[] = [];
  private aceitarConfirmacao = false;
  constructor(page: Page) {
    page.on("dialog", (d: Dialog) => this.tratar(d));
  }
  esperarConfirmacao(sim: boolean) {
    this.aceitarConfirmacao = sim;
  }
  limpar() {
    this.ultimos = [];
  }
  private async tratar(d: Dialog) {
    this.ultimos.push(d.message());
    ultimoAvisoPortal = { texto: d.message(), em: Date.now() };
    try {
      if (d.type() === "confirm" && !this.aceitarConfirmacao) await d.dismiss();
      else await d.accept();
    } catch {
      // diálogo já fechado
    }
  }
}

/** Print + HTML da tela, para diagnóstico. Nunca levanta erro. */
export async function salvarDump(
  page: Tela | null,
  pasta: string,
  nome: string
): Promise<{ screenshot_path: string | null; html_path: string | null }> {
  if (!page) return { screenshot_path: null, html_path: null };
  try {
    fs.mkdirSync(pasta, { recursive: true });
    const base = path.resolve(pasta, nome.replace(/[^a-zA-Z0-9_-]/g, "_"));
    let screenshot_path: string | null = `${base}.png`;
    let html_path: string | null = `${base}.html`;
    await paginaDe(page).screenshot({ path: screenshot_path, fullPage: true }).catch(() => {
      screenshot_path = null;
    });
    try {
      fs.writeFileSync(html_path, await page.content(), "utf-8");
    } catch {
      html_path = null;
    }
    // O conteúdo de verdade fica nos iframes: grava um HTML por iframe.
    const frames = ehFrame(page) ? page.childFrames() : page.frames().filter((f) => f !== page.mainFrame());
    let i = 0;
    for (const f of frames) {
      i++;
      const html = await f.content().catch(() => "");
      if (html) fs.writeFileSync(`${base}-iframe${i}-${(f.name() || "sem-nome").replace(/[^a-zA-Z0-9_-]/g, "_")}.html`, html, "utf-8");
    }
    return { screenshot_path, html_path };
  } catch {
    return { screenshot_path: null, html_path: null };
  }
}

/** Roda um passo com tempo máximo; estourou = ErroGeap com mensagem clara. */
export async function comTempoMaximo<T>(passo: PassoGeap, ms: number, fn: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const estouro = new Promise<never>((_, rej) => {
    timer = setTimeout(
      () => rej(new ErroGeap(passo, `O passo "${passo}" passou de ${Math.round(ms / 1000)} segundos sem terminar.`)),
      ms
    );
  });
  try {
    return await Promise.race([fn(), estouro]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Clica num ícone da barra (disquete, lápis, engrenagem) pelo title/alt e,
 * se não houver, pelo nome da imagem. Devolve false se não achou.
 */
/**
 * O iframe pode ter sido trocado pelo portal (o da barra é recarregado depois
 * do "Criar Guia", quando aparecem Salvar e Finalizar): pega o atual pelo nome.
 */
export function telaViva(t: Tela): Tela {
  if (ehFrame(t) && t.isDetached()) {
    const nova = t.page().frame({ name: t.name() });
    if (nova) return nova;
  }
  return t;
}

/** Marca o ícone (title/alt; senão nome da imagem) nesta tela. */
async function marcarIcone(t: Tela, padrao: RegExp): Promise<boolean> {
  return t
    .evaluate(
      ({ source, flags }) => {
        const rx = new RegExp(source, flags);
        document.querySelectorAll('[data-robo-alvo="icone"]').forEach(e => e.removeAttribute("data-robo-alvo"));
        const visivel = (e: Element) => {
          const r = (e as HTMLElement).getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const candidatos = Array.from(document.querySelectorAll("img, input[type=image], a, button, span, i")).filter(visivel);
        const porTitulo = candidatos.find(e => rx.test(`${e.getAttribute("title") || ""} ${e.getAttribute("alt") || ""}`));
        const porImagem = candidatos.find(e => rx.test(e.getAttribute("src") || ""));
        const el = porTitulo ?? porImagem;
        if (!el) return false;
        el.setAttribute("data-robo-alvo", "icone");
        return true;
      },
      { source: padrao.source, flags: padrao.flags }
    )
    .catch((e: Error) => {
      if (process.env.GEAP_DEBUG_ICONES === "true") console.log(`[geap] DEBUG marcarIcone falhou: ${String(e?.message ?? e).split("\n")[0]}`);
      return false;
    });
}

/**
 * Acha o ícone da barra SEM clicar. Procura na barra informada (pega a atual,
 * se o portal trocou o iframe) e, se não achar, nos outros iframes da página.
 * Devolve a tela onde ele está marcado, ou null.
 */
export async function procurarIcone(barra: Tela, padrao: RegExp): Promise<Tela | null> {
  const viva = telaViva(barra);
  if (await marcarIcone(viva, padrao)) return viva;
  const pagina = paginaDe(viva);
  const nomes = ["toolbarMvcToAsp", "toolbar"];
  const frames = [
    ...nomes.map(n => pagina.frame({ name: n })).filter((f): f is Frame => !!f),
    ...pagina.frames(),
  ];
  for (const f of frames) {
    if (f === viva || f.isDetached()) continue;
    if (await marcarIcone(f, padrao)) return f;
  }
  return null;
}

/** Clica no ícone da barra (disquete, lápis, engrenagem). Devolve false se não achou. */
export async function clicarIcone(page: Tela, padrao: RegExp, config: ConfigGeap): Promise<boolean> {
  const onde = await procurarIcone(page, padrao);
  if (!onde) return false;
  await onde.locator('[data-robo-alvo="icone"]').first().click({ timeout: config.acaoTimeoutMs });
  return true;
}

/**
 * Texto do painel "Inconsistências na validação dos dados digitados" do portal,
 * se estiver aberto (senão ""). Vai para a mensagem de erro do salvar/finalizar.
 */
export async function lerInconsistencias(form: Tela): Promise<string> {
  const t = telaViva(form);
  const painel = t.locator("#MensagemUC1_pnlMsgs");
  if (!(await painel.isVisible().catch(() => false))) return "";
  const texto = await t.locator("#MensagemUC1_pnlResultado").innerText({ timeout: 3000 }).catch(() => "");
  return texto.replace(/\s+/g, " ").trim().slice(0, 400);
}

/** Sobe a página até o topo (a barra azul fica lá). */
export async function irAoTopo(page: Tela): Promise<void> {
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
}

/** Espera o iframe `nome` da página carregar algo (não em branco). */
async function esperarFrame(page: Page, nome: string, config: ConfigGeap): Promise<Frame | null> {
  const limite = Date.now() + config.navegacaoTimeoutMs;
  while (Date.now() < limite) {
    const f = page.frame({ name: nome });
    if (f && f.url() && f.url() !== "about:blank") {
      await f.waitForLoadState("domcontentloaded", { timeout: config.navegacaoTimeoutMs }).catch(() => {});
      return f;
    }
    await page.waitForTimeout(300);
  }
  return null;
}

/**
 * Abre uma tela do TISS pelo link do menu (o `data-href` do item), sem
 * depender de passar o mouse no menu: clica no próprio link, que chama o
 * `abrirLink` do portal. Devolve onde ficam os campos e a barra de ícones.
 */
export async function abrirTela(tiss: Page, config: ConfigGeap, passo: PassoGeap, chave: string): Promise<TelaAberta> {
  const achou = await tiss
    .evaluate((c) => {
      const a = Array.from(document.querySelectorAll("a[data-href]")).find((e) =>
        (e.getAttribute("data-href") || "").includes(c)
      ) as HTMLElement | undefined;
      if (!a) return false;
      a.click();
      return true;
    }, chave)
    .catch(() => false);
  if (!achou) throw new ErroGeap(passo, `Não achei no menu do TISS o item "${chave}".`);

  let tela: TelaAberta = { form: tiss, barra: tiss };
  if (/DigitacaoTiss/i.test(chave)) {
    const form = await esperarFrame(tiss, "principal2", config);
    if (!form) throw new ErroGeap(passo, `A tela "${chave}" não abriu.`);
    const barra = (await esperarFrame(tiss, "toolbarMvcToAsp", config)) ?? form;
    tela = { form, barra };
  }
  await esperarPostback(tela.form, config);
  if (config.dumpTelasDir) await salvarDump(tiss, config.dumpTelasDir, `tela-${chave.split("/").pop()}`);
  return tela;
}
