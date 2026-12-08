import fs from "fs";
import path from "path";
import { Browser, chromium, Page } from "playwright";
import { ConfigGeap, carregarConfigGeap } from "./config";
import { ErroGeap, InputGeap, NumerosGeap, PassoGeap, ResultadoGeap } from "./tipos";
import { agoraIsoBrasilia, mensagemRetomada, problemasDoPayload } from "./regras";
import { Dialogos, TelaAberta, abrirTela, comTempoMaximo, procurarIcone, salvarDump } from "./portal";
import { abrirGuiaExistente, localizarGuiaExistente } from "./retomada";
import { fazerLoginGeap } from "./login";
import { finalizarGuia, preencherGuia, salvarGuia } from "./guia";
import { conferirRecibo, enviarAnexo, enviarLote, gerarLote } from "./faturamento";
import { BARRA, GUIA, TELA } from "./seletores";

/** Marcador que o servidor lê no stdout para gravar cada número NA HORA. */
export const MARCADOR_NUMEROS = "@@GEAP_NUMEROS";

export interface OpcoesExecucaoGeap {
  /** Para antes do disquete: não salva nada no portal. */
  ensaio?: boolean;
  /** Onde gravar o HTML de cada tela (ensaio). */
  dumpTelasDir?: string;
  /** Onde gravar o print final do ensaio. */
  screenshotEnsaio?: string;
  /** Avisado assim que cada número é lido. Padrão: imprime o marcador. */
  onNumeros?: (n: Partial<NumerosGeap>) => Promise<void> | void;
  /** Ensaio: deixa a janela aberta este tempo antes de fechar, para olhar. */
  esperaAntesDeFecharMs?: number;
}

export type ResultadoEnsaioGeap = { status: "ensaio_ok"; screenshot_path: string | null; html_dir: string | null };

/**
 * Chromium do Playwright; se ele não estiver instalado neste PC (versão nova
 * do Playwright sem `npx playwright install`), usa o Microsoft Edge do
 * Windows, como o robô Casacaresc.
 */
async function abrirNavegador(headless: boolean): Promise<Browser> {
  try {
    return await chromium.launch({ headless });
  } catch (e) {
    if (!/Executable doesn't exist|playwright install/i.test((e as Error)?.message ?? "")) throw e;
    console.log("[geap] Chromium do Playwright não instalado; usando o Microsoft Edge");
    return chromium.launch({ headless, channel: "msedge" });
  }
}

const imprimirNumeros = (n: Partial<NumerosGeap>) => {
  console.log(`${MARCADOR_NUMEROS} ${JSON.stringify(n)}`);
};

/**
 * Execução completa de uma guia GEAP (passos 1 a 9), ou o ensaio (1 e 2).
 * Nunca levanta erro: devolve o resultado do contrato. Não imprime dado de
 * paciente: os logs usam só o id do job.
 */
export async function executarGeap(input: InputGeap, opcoes: OpcoesExecucaoGeap = {}): Promise<ResultadoGeap | ResultadoEnsaioGeap> {
  const p = input.payload;
  const jobId = p?.job_id ?? "sem-id";
  const onNumeros = opcoes.onNumeros ?? imprimirNumeros;
  const numeros: NumerosGeap = {
    numero_guia_prestador: input.numeros_atuais?.numero_guia_prestador ?? null,
    numero_lote: input.numeros_atuais?.numero_lote ?? null,
    numero_protocolo: input.numeros_atuais?.numero_protocolo ?? null,
  };
  let passo: PassoGeap = "login";
  let browser: Browser | null = null;
  let tiss: Page | null = null;
  let page: Page | null = null;
  let config: ConfigGeap | null = null;

  const erro = (ps: PassoGeap, mensagem: string, dump: { screenshot_path: string | null; html_path: string | null } = { screenshot_path: null, html_path: null }): ResultadoGeap => ({
    status: "erro", passo: ps, mensagem, ...numeros, ...dump,
  });

  // TRAVA ANTI-DUPLICAÇÃO: guia já criada no portal não é criada de novo.
  // Só a retomada pedida pela gestão (input.retomar) segue dos números.
  const retomar = input.retomar === true;
  const retomada = mensagemRetomada(numeros);
  if (retomada && !opcoes.ensaio && !retomar) return erro("retomada", retomada);
  if (retomar && !numeros.numero_guia_prestador) {
    return erro("retomada", "Retomada pedida sem número de guia: não há o que retomar. Use Tentar de novo.");
  }

  const problemas = problemasDoPayload(p);
  if (problemas.length) return erro("criar_guia", `Dados da guia com problema: ${problemas.join(" ")}`);

  try {
    config = carregarConfigGeap({ ensaio: opcoes.ensaio, dumpTelasDir: opcoes.dumpTelasDir });
    const cfg = config;
    console.log(`[geap ${jobId}] abrindo o navegador${opcoes.ensaio ? " (ENSAIO: para antes de salvar)" : ""}`);
    browser = await abrirNavegador(cfg.headless);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    // O servidor abre o robô com tsx (esbuild), que embrulha funções com nome em
    // `__name(...)`. Esse ajudante não existe DENTRO do navegador: toda função
    // mandada por evaluate() quebrava ("__name is not defined") e o robô dizia
    // "não achei o ícone de salvar" (2º e 3º testes reais, 03/12/2026). Define um
    // __name que não faz nada em toda página e iframe, antes do script do portal.
    await context.addInitScript({ content: "globalThis.__name = globalThis.__name || function (f) { return f; };" });
    page = await context.newPage();
    page.setDefaultTimeout(cfg.acaoTimeoutMs);
    page.setDefaultNavigationTimeout(cfg.navegacaoTimeoutMs);
    new Dialogos(page);

    passo = "login";
    tiss = await comTempoMaximo(passo, cfg.passoTimeoutMs, () => fazerLoginGeap(context, page!, cfg));
    tiss.setDefaultTimeout(cfg.acaoTimeoutMs);
    tiss.setDefaultNavigationTimeout(cfg.navegacaoTimeoutMs);
    const dialogos = new Dialogos(tiss);
    if (cfg.dumpTelasDir) await salvarDump(tiss, cfg.dumpTelasDir, "tiss-inicio");
    console.log(`[geap ${jobId}] login ok`);

    if (retomar) {
      // ── RETOMADA: acha a guia existente; finaliza só se ainda estiver Em Digitação.
      const guiaExistente = numeros.numero_guia_prestador!;
      console.log(`[geap ${jobId}] retomada a partir dos números gravados`);
      if (!numeros.numero_lote) {
        passo = "retomada";
        const achada = await comTempoMaximo(passo, cfg.passoTimeoutMs, () => localizarGuiaExistente(tiss!, guiaExistente, cfg));
        console.log(`[geap ${jobId}] guia achada no portal: ${achada.texto}`);
        if (achada.situacao === "em_digitacao") {
          passo = "finalizar_guia";
          await comTempoMaximo(passo, cfg.passoTimeoutMs, async () => {
            await abrirGuiaExistente(achada.tela, guiaExistente, cfg);
            await finalizarGuia(achada.tela, guiaExistente, cfg, dialogos);
          });
        } else if (achada.situacao !== "digitacao_concluida") {
          throw new ErroGeap(
            "retomada",
            `A guia ${guiaExistente} está "${achada.texto}" no portal e não há lote gravado. Parei sem mexer: confira no portal e use Concluir manualmente.`
          );
        }
      }
      return await terminar(guiaExistente);
    }

    passo = "criar_guia";
    const telaGuia = await comTempoMaximo(passo, cfg.passoTimeoutMs, () => preencherGuia(tiss!, p, cfg));
    console.log(`[geap ${jobId}] guia preenchida e conferida`);

    if (opcoes.ensaio) {
      const destino = opcoes.screenshotEnsaio ?? path.resolve("ensaio", "ensaio-final.png");
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      // O iframe do formulário tem rolagem própria (800 px): dois prints,
      // um com o topo da guia e outro rolado até o 65 - Total Geral.
      const form = telaGuia.form;
      await form.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
      await tiss.waitForTimeout(400);
      await tiss.screenshot({ path: destino.replace(/\.png$/, "-1-topo.png"), fullPage: true }).catch(() => {});
      await form.locator(GUIA.totalGeral.css!).first().scrollIntoViewIfNeeded().catch(() => {});
      await tiss.waitForTimeout(400);
      await tiss.screenshot({ path: destino, fullPage: true }).catch(() => {});
      if (cfg.dumpTelasDir) await salvarDump(tiss, cfg.dumpTelasDir, "formulario-guia-preenchido");
      // Sem clicar: o ícone de Salvar e o de Finalizar seriam achados?
      if (process.env.GEAP_DEBUG_ICONES === "true") {
        for (const f of tiss.frames()) {
          const info = await f
            .evaluate(() =>
              Array.from(document.querySelectorAll("[title]"))
                .map((e) => {
                  const r = (e as HTMLElement).getBoundingClientRect();
                  return `${e.tagName}:${e.getAttribute("title")}:${Math.round(r.width)}x${Math.round(r.height)}`;
                })
                .slice(0, 12)
                .join(" | ")
            )
            .catch((err: Error) => `ERRO ${err.message.split("\n")[0]}`);
          console.log(`[geap ${jobId}] DEBUG frame "${f.name()}" ${f.isDetached() ? "(solto)" : ""}: ${info}`);
        }
      }
      const temSalvar = !!(await procurarIcone(telaGuia.barra, BARRA.salvar));
      const temFinalizar = !!(await procurarIcone(telaGuia.barra, BARRA.finalizar));
      console.log(`[geap ${jobId}] ENSAIO: ícone Salvar ${temSalvar ? "achado" : "NÃO achado"}; Finalizar ${temFinalizar ? "achado" : "NÃO achado"} (nada clicado)`);
      console.log(`[geap ${jobId}] ENSAIO: parei antes do disquete. Nada foi salvo no portal.`);
      if (opcoes.esperaAntesDeFecharMs) await tiss.waitForTimeout(opcoes.esperaAntesDeFecharMs);
      return { status: "ensaio_ok", screenshot_path: fs.existsSync(destino) ? destino : null, html_dir: cfg.dumpTelasDir };
    }

    passo = "salvar_guia";
    await comTempoMaximo(passo, cfg.passoTimeoutMs, () =>
      salvarGuia(telaGuia, cfg, dialogos, async (n) => {
        numeros.numero_guia_prestador = n;
        await onNumeros({ numero_guia_prestador: n });
      })
    );
    const guia = numeros.numero_guia_prestador!;
    console.log(`[geap ${jobId}] guia salva no portal`);
    // Estado de depois de salvar, para diagnóstico (fora do git: screenshots/).
    await salvarDump(tiss, cfg.screenshotDir, `geap-${jobId}-apos-salvar`);

    passo = "finalizar_guia";
    await comTempoMaximo(passo, cfg.passoTimeoutMs, () => finalizarGuia(telaGuia, guia, cfg, dialogos));

    return await terminar(guia);

    /** Lote (se ainda não há), envio (se não há protocolo), recibo e anexo. */
    async function terminar(guiaN: string): Promise<ResultadoGeap> {
      let lote = numeros.numero_lote;
      let telaLote: TelaAberta | null = null;
      if (!lote) {
        passo = "gerar_lote";
        const r = await comTempoMaximo(passo, cfg.passoTimeoutMs, () => gerarLote(tiss!, guiaN, cfg, dialogos));
        lote = r.lote;
        telaLote = r.tela;
        numeros.numero_lote = lote;
        await onNumeros({ numero_lote: lote });
      }
      let protocolo = numeros.numero_protocolo;
      if (!protocolo) {
        passo = "enviar_lote";
        const loteN = lote;
        protocolo = await comTempoMaximo(passo, cfg.passoTimeoutMs, async () => {
          const t = telaLote ?? (await abrirTela(tiss!, cfg, "enviar_lote", TELA.lote));
          return enviarLote(t, loteN, cfg, dialogos);
        });
        numeros.numero_protocolo = protocolo;
        await onNumeros({ numero_protocolo: protocolo });
      }

      passo = "recibo";
      const protocoloN = protocolo;
      const referencia = await comTempoMaximo(passo, cfg.passoTimeoutMs, () => conferirRecibo(tiss!, protocoloN, cfg));

      passo = "anexo";
      if (!input.anexo_local_path) throw new ErroGeap("anexo", "O servidor não entregou a foto da guia para anexar.");
      await comTempoMaximo(passo, cfg.passoTimeoutMs, () =>
        enviarAnexo(tiss!, { referencia, protocolo: protocoloN, numeroGuia: guiaN, arquivo: input.anexo_local_path! }, cfg, dialogos)
      );

      console.log(`[geap ${jobId}] concluída`);
      return {
        status: "concluida",
        numero_guia_prestador: guiaN,
        numero_lote: lote,
        numero_protocolo: protocoloN,
        recibo_aceito: true,
        anexo_enviado: true,
        concluido_em: agoraIsoBrasilia(),
      };
    }
  } catch (e) {
    const ps = e instanceof ErroGeap ? e.passo : passo;
    const mensagem = e instanceof ErroGeap ? e.message : `Erro inesperado no passo "${passo}": ${(e as Error)?.message ?? e}`;
    const pasta = config?.screenshotDir ?? "./screenshots";
    const dump = await salvarDump(tiss ?? page, pasta, `geap-${jobId}-${ps}`);
    console.log(`[geap ${jobId}] erro no passo ${ps}`);
    return erro(ps, mensagem, dump);
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}
