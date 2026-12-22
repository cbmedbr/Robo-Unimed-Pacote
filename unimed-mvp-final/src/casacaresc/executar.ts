import fs from "fs";
import path from "path";
import { Browser, chromium, Page } from "playwright";
import { ConfigCasacaresc, carregarConfigCasacaresc } from "./config";
import { ErroCasacaresc, InputCasacaresc, NumerosCasacaresc, PassoCasacaresc, PayloadCasacaresc, ResultadoCasacaresc } from "./tipos";
import {
  MARCADOR_NUMEROS, agoraIsoBrasilia, mensagemRetomada, problemasDoAnexo, problemasDoPayload, problemasDoResumo, resumirAvisos,
} from "./regras";
import { Dialogos, comTempoMaximo, lerAvisosTela, salvarDump } from "./portal";
import {
  botaoSalvar, enviarAnexo, escolherExecutanteNoPortal, fazerLogin, gerarCobranca, lerResumo, passarAnexos, pesquisarGuia,
  preencherAtendimento, preencherItens, salvarEEsperarDetalhes,
} from "./fluxo";

export interface OpcoesExecucaoCasacaresc {
  /** Para ANTES do Salvar: não salva nada no portal. */
  ensaio?: boolean;
  dumpTelasDir?: string;
  screenshotEnsaio?: string;
  /** Avisado assim que o número da guia de cobrança é lido. Padrão: imprime o marcador. */
  onNumeros?: (n: Partial<NumerosCasacaresc>) => Promise<void> | void;
  esperaAntesDeFecharMs?: number;
}

export interface ResultadoEnsaioCasacaresc {
  status: "ensaio_ok";
  guia_achada: boolean;
  linhas_preenchidas: number;
  linhas_apagadas: number;
  executante: string;
  botao_salvar_achado: boolean;
  screenshot_path: string | null;
  html_dir: string | null;
}

/** Chromium do Playwright; se não estiver instalado neste PC, usa o Microsoft Edge. */
async function abrirNavegador(headless: boolean): Promise<Browser> {
  try {
    return await chromium.launch({ headless });
  } catch (e) {
    if (!/Executable doesn't exist|playwright install/i.test((e as Error)?.message ?? "")) throw e;
    console.log("[casacaresc] Chromium do Playwright não instalado; usando o Microsoft Edge");
    return chromium.launch({ headless, channel: "msedge" });
  }
}

const imprimirNumeros = (n: Partial<NumerosCasacaresc>) => {
  console.log(`${MARCADOR_NUMEROS} ${JSON.stringify(n)}`);
};

/**
 * Execução completa de uma guia da CASACARESC (passos 1 a 12), ou o ensaio
 * (1 a 9, parando antes do Salvar). Nunca levanta erro: devolve o contrato.
 * Não imprime dado de paciente: os logs usam só o id do job.
 */
export async function executarCasacaresc(
  input: InputCasacaresc,
  opcoes: OpcoesExecucaoCasacaresc = {}
): Promise<ResultadoCasacaresc | ResultadoEnsaioCasacaresc> {
  const p: PayloadCasacaresc = input.payload;
  const jobId = p?.job_id ?? "sem-id";
  const onNumeros = opcoes.onNumeros ?? imprimirNumeros;
  const numeros: NumerosCasacaresc = { numero_guia_cobranca: input.numeros_atuais?.numero_guia_cobranca ?? null };
  let passo: PassoCasacaresc = "login";
  let anexoEnviado = false;
  let browser: Browser | null = null;
  let page: Page | null = null;
  let config: ConfigCasacaresc | null = null;
  let dialogos: Dialogos | null = null;

  const erro = (ps: PassoCasacaresc, mensagem: string, dump: { screenshot_path: string | null; html_path: string | null } = { screenshot_path: null, html_path: null }): ResultadoCasacaresc => ({
    status: "erro", passo: ps, mensagem, ...numeros, anexo_enviado: anexoEnviado, ...dump,
  });

  // TRAVA ANTI-DUPLICAÇÃO: guia de cobrança já criada não é criada de novo.
  const retomada = mensagemRetomada(numeros);
  if (retomada && !opcoes.ensaio) return erro("retomada", retomada);

  const problemas = problemasDoPayload(p);
  if (problemas.length) return erro("validacao", `Dados do pedido com problema: ${problemas.join(" ")}`);
  if (!opcoes.ensaio) {
    if (!input.anexo_local_path || !fs.existsSync(input.anexo_local_path)) {
      return erro("anexo", "O servidor não entregou o arquivo da guia assinada para anexar.");
    }
    const prob = problemasDoAnexo(input.anexo_local_path, fs.statSync(input.anexo_local_path).size);
    if (prob.length) return erro("anexo", prob.join(" "));
  }

  try {
    config = carregarConfigCasacaresc({ ensaio: opcoes.ensaio, dumpTelasDir: opcoes.dumpTelasDir });
    const cfg = config;
    console.log(`[casacaresc ${jobId}] abrindo o navegador${opcoes.ensaio ? " (ENSAIO: para antes do Salvar)" : ""}`);
    browser = await abrirNavegador(cfg.headless);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    // O servidor abre o robô com tsx (esbuild), que embrulha funções com nome em
    // `__name(...)`; esse ajudante não existe DENTRO do navegador. Define um que não faz nada.
    await context.addInitScript({ content: "globalThis.__name = globalThis.__name || function (f) { return f; };" });
    page = await context.newPage();
    page.setDefaultTimeout(cfg.acaoTimeoutMs);
    page.setDefaultNavigationTimeout(cfg.navegacaoTimeoutMs);
    const pg = page;
    const dlg = (dialogos = new Dialogos(pg));
    const dump = async (nome: string) => {
      if (cfg.dumpTelasDir) await salvarDump(pg, cfg.dumpTelasDir, nome);
    };

    passo = "login";
    await comTempoMaximo(passo, cfg.loginTimeoutMs, () => fazerLogin(pg, cfg));
    console.log(`[casacaresc ${jobId}] login ok`);

    passo = "pesquisar_guia";
    const achada = await comTempoMaximo(passo, cfg.passoTimeoutMs, () => pesquisarGuia(pg, p, cfg));
    await dump("pesquisa-guias");
    console.log(`[casacaresc ${jobId}] guia achada: 1 autorizada`);

    passo = "gerar_cobranca";
    await comTempoMaximo(passo, cfg.passoTimeoutMs, () => gerarCobranca(pg, cfg, achada.marcar));
    await dump("atendimento");

    passo = "atendimento";
    await comTempoMaximo(passo, cfg.passoTimeoutMs, () => preencherAtendimento(pg, cfg));
    await dump("itens");

    passo = "itens";
    const itens = await comTempoMaximo(passo, cfg.passoTimeoutMs, () => preencherItens(pg, p, cfg, dlg));
    console.log(`[casacaresc ${jobId}] itens: ${itens.preenchidas} preenchida(s), ${itens.apagadas} apagada(s)`);
    await dump("executante");

    passo = "executante";
    const executante = await comTempoMaximo(passo, cfg.passoTimeoutMs, () => escolherExecutanteNoPortal(pg, p, cfg));
    console.log(`[casacaresc ${jobId}] executante: ${executante.startsWith("luciano") ? executante : "profissional do pedido"}`);
    await dump("anexos");

    passo = "anexos_tela";
    await comTempoMaximo(passo, cfg.passoTimeoutMs, () => passarAnexos(pg, cfg));

    passo = "resumo";
    const resumo = await lerResumo(pg);
    await dump("resumo");
    const difs = problemasDoResumo(resumo, p);
    if (difs.length) throw new ErroCasacaresc(passo, `O resumo do portal não bate com o pedido (${difs.join("; ")}). NÃO salvei.`);

    if (opcoes.ensaio) {
      const destino = opcoes.screenshotEnsaio ?? path.resolve("ensaio", "casacaresc-ensaio-final.png");
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      await pg.screenshot({ path: destino, fullPage: true }).catch(() => {});
      const temSalvar = (await botaoSalvar(pg).count().catch(() => 0)) > 0;
      console.log(`[casacaresc ${jobId}] ENSAIO: botão Salvar ${temSalvar ? "achado" : "NÃO achado"} (nada clicado). Nada foi salvo no portal.`);
      if (opcoes.esperaAntesDeFecharMs) await pg.waitForTimeout(opcoes.esperaAntesDeFecharMs);
      return {
        status: "ensaio_ok",
        guia_achada: true,
        linhas_preenchidas: itens.preenchidas,
        linhas_apagadas: itens.apagadas,
        executante,
        botao_salvar_achado: temSalvar,
        screenshot_path: fs.existsSync(destino) ? destino : null,
        html_dir: cfg.dumpTelasDir,
      };
    }

    passo = "salvar";
    const numero = await comTempoMaximo(passo, cfg.passoTimeoutMs, () =>
      salvarEEsperarDetalhes(pg, p, dlg, async (n) => {
        numeros.numero_guia_cobranca = n;
        await onNumeros({ numero_guia_cobranca: n });
      })
    );
    console.log(`[casacaresc ${jobId}] guia de cobrança salva no portal`);
    await salvarDump(pg, cfg.screenshotDir, `casacaresc-${jobId}-apos-salvar`);

    passo = "anexo";
    const arquivo = input.anexo_local_path!;
    await comTempoMaximo(passo, cfg.passoTimeoutMs, () => enviarAnexo(pg, arquivo, path.basename(arquivo, path.extname(arquivo)), cfg));
    anexoEnviado = true;

    console.log(`[casacaresc ${jobId}] concluída`);
    return {
      status: "concluida",
      numero_guia_cobranca: numero,
      anexo_enviado: true,
      linhas_preenchidas: itens.preenchidas,
      executante,
      concluido_em: agoraIsoBrasilia(),
    };
  } catch (e) {
    const ps = e instanceof ErroCasacaresc ? e.passo : passo;
    let mensagem = e instanceof ErroCasacaresc ? e.message : `Erro inesperado no passo "${passo}": ${(e as Error)?.message ?? e}`;
    // Avisos do portal (alert do navegador e mensagens da tela) entram na mensagem.
    const avisos = resumirAvisos([...(dialogos?.ultimos ?? []), ...(page ? await lerAvisosTela(page) : [])]);
    if (avisos && !mensagem.includes(avisos.slice(0, 30))) mensagem += ` Avisos do portal: ${avisos}`;
    const dump = await salvarDump(page, config?.screenshotDir ?? "./screenshots", `casacaresc-${jobId}-${ps}`);
    console.log(`[casacaresc ${jobId}] erro no passo ${ps}`);
    return erro(ps, mensagem, dump);
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}
