import { Page } from "playwright";
import { logger } from "../utils/logger";
import { RoboError } from "./tipos";

/**
 * Etapas 2-3: Navega pelo menu para "Exames em aberto", filtra por nome
 * do paciente e clica na guia correta.
 *
 * Baseado no fluxo confirmado do robô de coleta (examesEmAberto.ts).
 */
/**
 * O que aconteceu na escolha da guia. O CRM passou a deixar a colaboradora
 * escolher qual guia executar, entao "abriu outra" deixou de ser detalhe de
 * log: ela precisa saber que a guia pedida nao estava em exames em aberto.
 */
export interface ResultadoAberturaGuia {
  /** true quando abrimos exatamente a guia pedida */
  codigoConfere: boolean;
  /** codigo pedido pelo CRM (vazio quando nenhum foi enviado) */
  codigoPedido: string;
}

export async function buscarEAbrirGuia(
  page: Page,
  nomePaciente: string,
  timeout: number,
  codigoGuia?: string
): Promise<ResultadoAberturaGuia> {
  // 1. Navegar pelo menu (igual robô de coleta)
  logger.info("navegando pelo menu: Exames > Exames em aberto");

  await page.locator('#mainMenuItem2').click({ timeout });
  await new Promise((r) => setTimeout(r, 1500));

  // `noWaitAfter` porque o clique AQUI dispara navegação, e por padrão o
  // Playwright espera essa navegação terminar dentro do timeout do clique.
  // Quando o portal demora, o clique FUNCIONA e mesmo assim lança timeout —
  // foi o que aconteceu em 28/10/2026: o log dizia "click action done" e em
  // seguida "waiting for scheduled navigations to finish", estourando com
  // ERRO_DESCONHECIDO. Quem espera a navegação é a linha de baixo, que já
  // existia e já tolera demora.
  //
  // O timeout também era 5000 fixo, destoando dos 30s que todos os outros
  // cliques deste arquivo usam.
  await page
    .locator('a:has-text("Exames em aberto")')
    .first()
    .click({ timeout, noWaitAfter: true });

  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});

  // Verificar se caiu pro login
  if (page.url().includes("Login.do")) {
    throw new RoboError("SESSAO_EXPIRADA", "Portal redirecionou para login após navegar");
  }

  // Confirma que a tela abriu, em vez de seguir e falhar adiante com um erro
  // que não aponta para cá. O filtro por nome do beneficiário é o que
  // caracteriza a tela de exames em aberto.
  //
  // `waitFor`, NÃO `isVisible`: o `isVisible()` do Playwright **não espera** —
  // checa na hora e devolve false se o elemento ainda não renderizou, e o
  // `timeout` que se passa a ele não o faz tentar de novo. Medido: 66ms contra
  // os 2,5s que o `waitFor` espera no mesmo caso.
  //
  // Esta checagem entrou em 28/10 com `isVisible({ timeout: 15000 })` e
  // derrubou execuções que teriam funcionado: a sessão inteira durava 6s, prova
  // de que os 15s nunca aconteceram.
  const abriu = await page
    .locator('input[name="s_nm_benef"]')
    .first()
    .waitFor({ state: "visible", timeout: 15000 })
    .then(() => true)
    .catch(() => false);

  if (!abriu) {
    throw new RoboError(
      "EXAMES_EM_ABERTO_NAO_ABRIU",
      "Cliquei em 'Exames em aberto' mas a tela de filtro não apareceu. " +
        "Normalmente é lentidão do portal — tente de novo. Nada foi alterado."
    );
  }

  // 2. Limpar campos de data (igual robô de coleta)
  const camposData = ['input[name="s_dt_ini"]', 'input[name="s_dt_fim"]', 'input[name="s_dt_atend_ini"]', 'input[name="s_dt_atend_fim"]'];
  for (const sel of camposData) {
    try {
      const el = page.locator(sel).first();
      if (await el.isVisible({ timeout: 1000 })) await el.fill("");
    } catch {}
  }

  // 3. Filtrar por nome do paciente
  logger.info({ paciente: nomePaciente }, "filtrando por nome");
  await page.locator('input[name="s_nm_benef"]').first().fill(nomePaciente);

  // Clica Filtrar
  // Mesma razao do clique anterior: a espera de navegacao fica com o
  // waitForLoadState abaixo, nao embutida no clique.
  await page
    .locator('input[value="Filtrar"], button:has-text("Filtrar")')
    .first()
    .click({ timeout, noWaitAfter: true });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});

  // Verificar se caiu pro login ao filtrar
  if (page.url().includes("Login.do")) {
    throw new RoboError("SESSAO_EXPIRADA", "Portal redirecionou para login ao filtrar");
  }

  // 4. Ler resultados
  const textoBody = await page.textContent("body") || "";
  const matchCount = textoBody.match(/(\d+)\s+exame\(s\)\s+encontrado/i);
  const count = matchCount ? parseInt(matchCount[1]) : 0;

  logger.info({ count }, "exames encontrados");

  if (count === 0) {
    throw new RoboError(
      "PACIENTE_NAO_ENCONTRADO",
      `Nenhuma guia encontrada para "${nomePaciente}" em exames em aberto`
    );
  }

  // 5. Clicar na guia correspondente — SÓ nela.
  //
  // Até 18/12/2026, sem o código ou sem achá-lo na lista, o robô clicava na
  // PRIMEIRA guia do paciente e executava a sessão nela. A sessão era gravada
  // na Unimed numa guia e debitada no CRM em outra: 34 a 69 execuções por
  // semana em out–dez/2026, e era assim que guias que nunca existiram na
  // Unimed (o caso do #NR_GUIA, ver finalizar.ts) pareciam funcionar.
  //
  // Agora, decisão do responsável em 18/12/2026: sem a guia correspondente,
  // para aqui com erro — antes de abrir guia, antes do QR Code, sem executar.
  // Só dígitos: é como o número aparece na lista do portal (no CRM, em
  // 90 dias, todo código é só dígitos ou vazio).
  const codigo = (codigoGuia || "").replace(/\D/g, "");
  if (!codigo) {
    throw new RoboError(
      "GUIA_NAO_INFORMADA",
      "O CRM não informou qual guia executar, e o robô não executa sem saber qual é. " +
        "Escolha a guia da sessão no CRM e tente de novo. Nada foi executado."
    );
  }

  // Texto do link IGUAL ao código (não "contém"), e `waitFor` em vez de
  // `isVisible`: o isVisible não espera (ver acima), então uma tabela que
  // ainda estava renderizando virava "guia não encontrada".
  const linkGuia = page
    .locator("a.MagnetoDataLink")
    .filter({ hasText: new RegExp(`^\\s*${codigo}\\s*$`) })
    .first();
  const achou = await linkGuia
    .waitFor({ state: "visible", timeout: 10000 })
    .then(() => true)
    .catch(() => false);

  if (!achou) {
    const naTela = (await page.locator("a.MagnetoDataLink").allInnerTexts().catch(() => [] as string[]))
      .map((t) => t.trim())
      .filter((t) => /^\d{8,}$/.test(t));
    logger.error({ codigo, naTela, count }, "guia pedida não está em exames em aberto — nada executado");
    throw new RoboError(
      "GUIA_NAO_ENCONTRADA",
      `A guia ${codigo} não está em Exames em aberto para "${nomePaciente}". ` +
        (naTela.length
          ? `O portal mostra para esse nome: ${naTela.join(", ")}. `
          : `O portal encontrou ${count} exame(s), mas nenhum com esse número. `) +
        "Nada foi executado. Confira no CRM se a guia escolhida é a certa: ela pode não existir na " +
        "Unimed, estar vencida ou sem saldo."
    );
  }

  logger.info({ codigo }, "clicando na guia pelo código");
  await linkGuia.click({ timeout, noWaitAfter: true });
  const codigoConfere = true;

  // 6. Aguardar tela de execução
  await page.waitForURL(/\/sadt\/execucao\.do/, { timeout });

  logger.info("tela de execução da guia aberta");

  return { codigoConfere, codigoPedido: codigo };
}
