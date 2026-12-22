import fs from "fs";
import path from "path";
import { Dialog, Locator, Page } from "playwright";
import { ConfigCasacaresc } from "./config";
import { ErroCasacaresc, PassoCasacaresc } from "./tipos";

/**
 * Ajudantes do portal Benner Conecta (portalconectasaude.com.br).
 *
 * Cada campo pode recarregar parte da tela: localizar o campo DE NOVO a cada
 * tentativa (nunca guardar o Locator de antes) e conferir o valor depois.
 */

/** Espera o recarregamento do portal terminar. */
export async function esperarPostback(page: Page, config: ConfigCasacaresc): Promise<void> {
  await page.waitForTimeout(300);
  await page.waitForLoadState("domcontentloaded", { timeout: config.postbackTimeoutMs }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: config.postbackTimeoutMs }).catch(() => {});
  await page.waitForTimeout(200);
}

/**
 * Alertas do navegador. Alertas e o "Sair do site?" (beforeunload) são aceitos
 * e guardados; confirmações (`confirm()`) são RECUSADAS, a não ser que o passo
 * diga que espera uma (a lixeira das linhas) — aceitar uma pergunta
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
  private async tratar(d: Dialog) {
    this.ultimos.push(`${d.type()}: ${d.message()}`);
    try {
      if (d.type() === "confirm" && !this.aceitarConfirmacao) await d.dismiss();
      else await d.accept();
    } catch {
      // diálogo já fechado
    }
  }
}

/** Textos de aviso/erro visíveis na tela (alertas do portal, validações, toasts). */
export async function lerAvisosTela(page: Page): Promise<string[]> {
  const seletor = [
    ".alert:visible",
    ".alert-danger:visible",
    ".validation-summary-errors:visible",
    ".field-validation-error:visible",
    ".toast-error:visible",
    ".toast-message:visible",
    ".swal2-popup:visible",
    ".bootbox-body:visible",
    ".modal.show .modal-body:visible",
  ].join(", ");
  const textos = await page.locator(seletor).allInnerTexts().catch(() => [] as string[]);
  return textos.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** Print + HTML da tela, para diagnóstico. Nunca levanta erro. */
export async function salvarDump(
  page: Page | null,
  pasta: string,
  nome: string
): Promise<{ screenshot_path: string | null; html_path: string | null }> {
  if (!page) return { screenshot_path: null, html_path: null };
  try {
    fs.mkdirSync(pasta, { recursive: true });
    const base = path.resolve(pasta, nome.replace(/[^a-zA-Z0-9_-]/g, "_"));
    let screenshot_path: string | null = `${base}.png`;
    let html_path: string | null = `${base}.html`;
    await page.screenshot({ path: screenshot_path, fullPage: true }).catch(() => {
      screenshot_path = null;
    });
    try {
      fs.writeFileSync(html_path, await page.content(), "utf-8");
    } catch {
      html_path = null;
    }
    return { screenshot_path, html_path };
  } catch {
    return { screenshot_path: null, html_path: null };
  }
}

/** Roda um passo com tempo máximo; estourou = ErroCasacaresc com mensagem clara. */
export async function comTempoMaximo<T>(passo: PassoCasacaresc, ms: number, fn: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const estouro = new Promise<never>((_, rej) => {
    timer = setTimeout(
      () => rej(new ErroCasacaresc(passo, `O passo "${passo}" passou de ${Math.round(ms / 1000)} segundos sem terminar.`)),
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
 * Botão/link pelo texto (regex, para button/a) ou pelo value do input (texto
 * simples, sem caixa). Só os visíveis.
 */
export function botaoPorTexto(page: Page, texto: RegExp, valor: string): Locator {
  const v = valor.replace(/"/g, "");
  return page
    .locator("button:visible, a:visible, [role=button]:visible")
    .filter({ hasText: texto })
    .or(page.locator(`input[type=button][value*="${v}" i]:visible, input[type=submit][value*="${v}" i]:visible`));
}

/** Campo (input/select) que vem depois do rótulo. Usa o `for` do label quando há. */
export async function campoDoRotulo(page: Page, rotulo: RegExp, tipo: "input" | "select"): Promise<Locator> {
  const lbl = page.locator("label").filter({ hasText: rotulo }).first();
  await lbl.waitFor({ state: "attached", timeout: 20000 });
  const alvo = await lbl.getAttribute("for").catch(() => null);
  if (alvo) {
    const el = page.locator(`[id="${alvo}"]`);
    if ((await el.count().catch(() => 0)) > 0) return el.first();
  }
  return lbl.locator(`xpath=following::${tipo}[not(@type='hidden')][1]`);
}

/** Lê o que está num campo ou célula: valor do input/select, senão o texto. */
export async function lerCampo(loc: Locator): Promise<string> {
  return loc
    .first()
    .evaluate((el: Element) => {
      const t = el.tagName;
      if (t === "INPUT" || t === "TEXTAREA") return (el as HTMLInputElement).value;
      if (t === "SELECT") return (el as HTMLSelectElement).options[(el as HTMLSelectElement).selectedIndex]?.text ?? "";
      const inner = el.querySelector("input:not([type=hidden]), select, textarea") as HTMLInputElement | HTMLSelectElement | null;
      if (inner) {
        return inner.tagName === "SELECT"
          ? ((inner as HTMLSelectElement).options[(inner as HTMLSelectElement).selectedIndex]?.text ?? "")
          : (inner as HTMLInputElement).value;
      }
      return (el as HTMLElement).innerText ?? "";
    })
    .catch(() => "");
}
