import { Page } from "playwright";
import { ConfigGeap } from "./config";
import { ErroGeap } from "./tipos";
import { normalizarTexto } from "./regras";
import { BARRA, PESQUISA_GUIA, TELA } from "./seletores";
import { TelaAberta, abrirTela, esperarPostback, procurarIcone, salvarDump } from "./portal";

/**
 * RETOMADA (04/12/2026): o trabalho já tem número de guia na GEAP. O robô
 * NUNCA cria guia nova aqui: acha a guia existente pela aba "Pesquisa Guia"
 * (emissão nos últimos 90 dias), lê a situação e, se pedido, abre a guia.
 */

export type SituacaoGuia = "em_digitacao" | "digitacao_concluida" | "outra";

/** Situação pelo texto da linha da pesquisa ("Em Digitação", "Digitação Concluída", "Enviada"...). */
export function situacaoDaLinha(textoLinha: string): { situacao: SituacaoGuia; texto: string } {
  const t = normalizarTexto(textoLinha);
  if (/DIGITACAO CONCLUIDA/.test(t)) return { situacao: "digitacao_concluida", texto: "Digitação Concluída" };
  if (/EM DIGITACAO/.test(t)) return { situacao: "em_digitacao", texto: "Em Digitação" };
  const m = t.match(/\b(ENVIADA|EM ANALISE|CANCELADA|GLOSADA|PAGA|LIBERADA)\b/);
  return { situacao: "outra", texto: m ? m[1] : "desconhecida" };
}

const dataBR = (d: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(d);

/**
 * Acha a guia pelo número na Pesquisa Guia e devolve a situação e a tela.
 * Só pesquisa (o "Executar" da barra, nesta aba, lista): não altera nada.
 */
export async function localizarGuiaExistente(
  tiss: Page,
  numero: string,
  config: ConfigGeap
): Promise<{ situacao: SituacaoGuia; texto: string; tela: TelaAberta }> {
  const PASSO = "retomada" as const;
  const tela = await abrirTela(tiss, config, PASSO, TELA.guiaSpsadt);
  const f = tela.form;
  await f.locator(PESQUISA_GUIA.aba).click({ timeout: config.acaoTimeoutMs }).catch(() => {
    throw new ErroGeap(PASSO, 'Não achei a aba "Pesquisa Guia".');
  });
  await esperarPostback(f, config);
  const hoje = new Date();
  const inicio = new Date(hoje.getTime() - 90 * 24 * 60 * 60 * 1000);
  await f.locator(PESQUISA_GUIA.inicioEmissao).fill(dataBR(inicio));
  await f.locator(PESQUISA_GUIA.fimEmissao).fill(dataBR(hoje));
  await esperarPostback(f, config);

  // O filtro "Situação" não tem "todas" (vem em "Em Digitação"): pesquisa uma
  // situação de cada vez até a guia aparecer.
  const link = f.locator(`a:text-is("${numero}")`);
  for (const situacao of PESQUISA_GUIA.situacoes) {
    await f.locator(PESQUISA_GUIA.situacao).selectOption(situacao).catch(() => {
      throw new ErroGeap(PASSO, 'Não consegui escolher a situação na "Pesquisa Guia".');
    });
    await esperarPostback(f, config);
    // procura de novo a cada volta: o postback redesenha a barra
    const onde = await procurarIcone(tela.barra, BARRA.executar);
    if (!onde) throw new ErroGeap(PASSO, 'Não achei o "Executar" para pesquisar as guias.');
    await onde.locator('[data-robo-alvo="icone"]').first().click({ timeout: config.acaoTimeoutMs });
    await esperarPostback(f, config);
    await tiss.waitForTimeout(1500);
    if (config.dumpTelasDir) await salvarDump(tiss, config.dumpTelasDir, `retomada-pesquisa-${situacao}`);
    if ((await link.count()) > 0) break;
  }

  const linha = f.locator("tr").filter({ has: link }).first();
  if ((await linha.count()) === 0) {
    throw new ErroGeap(
      PASSO,
      `Não achei a guia ${numero} na pesquisa (emitidas nos últimos 90 dias). Nada foi feito; confira no portal.`
    );
  }
  const texto = await linha.innerText().catch(() => "");
  return { ...situacaoDaLinha(texto), tela };
}

/** Abre a guia (link do número) para finalizar. */
export async function abrirGuiaExistente(tela: TelaAberta, numero: string, config: ConfigGeap): Promise<void> {
  const link = tela.form.locator(`a:text-is("${numero}")`).first();
  await link.click({ timeout: config.acaoTimeoutMs }).catch(() => {
    throw new ErroGeap("retomada", `Não consegui abrir a guia ${numero} na pesquisa.`);
  });
  await esperarPostback(tela.form, config);
  await tela.form.waitForTimeout(2000);
}
