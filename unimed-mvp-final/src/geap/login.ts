import { BrowserContext, Page } from "playwright";
import { ConfigGeap } from "./config";
import { ErroGeap } from "./tipos";
import { CODIGO_GEAP } from "./regras";
import { LOGIN } from "./seletores";
import { campoPorRotulo, esperarPostback } from "./portal";

/**
 * Passo "login": portal do prestador → login.geap.com.br → card "Portal TISS",
 * que abre o TISS (geap.topsaude.com.br) numa ABA NOVA. Devolve essa aba.
 */
export async function fazerLoginGeap(context: BrowserContext, page: Page, config: ConfigGeap): Promise<Page> {
  await page.goto(config.urlLogin, { waitUntil: "domcontentloaded", timeout: config.navegacaoTimeoutMs });
  await page.waitForLoadState("networkidle", { timeout: config.navegacaoTimeoutMs }).catch(() => {});

  const usuario = LOGIN.usuario.css ? page.locator(LOGIN.usuario.css) : campoPorRotulo(page, LOGIN.usuario.rotulo);
  const senha = page.locator(LOGIN.senha.css!);
  try {
    await usuario.first().fill(CODIGO_GEAP, { timeout: config.acaoTimeoutMs });
    await senha.first().fill(config.senha, { timeout: config.acaoTimeoutMs });
  } catch {
    throw new ErroGeap("login", "Não achei os campos de código e senha na tela de login da GEAP.");
  }
  await page.getByRole("button", { name: LOGIN.botaoEntrar }).first().click({ timeout: config.acaoTimeoutMs })
    .catch(() => page.locator("input[type=submit], button[type=submit]").first().click({ timeout: config.acaoTimeoutMs }));
  await page.waitForLoadState("networkidle", { timeout: config.navegacaoTimeoutMs }).catch(() => {});

  // Senha errada costuma voltar para a mesma tela com o campo de senha.
  const aindaNoLogin = await senha.first().isVisible().catch(() => false);
  if (aindaNoLogin && /login/i.test(page.url())) {
    const aviso = await page.locator("[class*=error], [class*=alert], [role=alert]").first().innerText({ timeout: 2000 }).catch(() => "");
    throw new ErroGeap(
      "login",
      `O portal da GEAP não aceitou o login${aviso ? `: "${aviso.replace(/\s+/g, " ").trim()}"` : ""}. Confira a GEAP_SENHA no .env.`
    );
  }

  // Até 2 avisos em modal: fecha no X se estiverem na frente.
  await fecharAvisos(page);

  const card = page.getByText(LOGIN.cardPortalTiss).locator("visible=true").first();
  try {
    await card.waitFor({ state: "visible", timeout: config.navegacaoTimeoutMs });
  } catch {
    throw new ErroGeap("login", 'Entrou no portal da GEAP mas não achou o card "Portal TISS".');
  }
  const [tiss] = await Promise.all([
    context.waitForEvent("page", { timeout: config.navegacaoTimeoutMs }),
    card.click().catch(async () => {
      await fecharAvisos(page);
      await card.click({ force: true });
    }),
  ]).catch(() => {
    throw new ErroGeap("login", 'Cliquei em "Portal TISS" e a aba do TISS não abriu.');
  });
  await tiss.waitForLoadState("domcontentloaded", { timeout: config.navegacaoTimeoutMs }).catch(() => {});
  await esperarPostback(tiss, config);
  return tiss;
}

async function fecharAvisos(page: Page): Promise<void> {
  for (let i = 0; i < 3; i++) {
    const fechar = page
      .locator(
        "[role=dialog] button[aria-label*=lose i], [role=dialog] .close, .modal.show .close, .modal.show [data-dismiss=modal], .modal.show [data-bs-dismiss=modal], button.close"
      )
      .locator("visible=true")
      .first();
    if (!(await fechar.isVisible().catch(() => false))) return;
    await fechar.click().catch(() => {});
    await page.waitForTimeout(600);
  }
}
