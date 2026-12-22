// casacaresc-executor.ts — execução (faturamento) de guias SP/SADT da CASACARESC
// (tabela casacaresc_execucao_jobs)
//
// O CRM cria as linhas e chama POST /casacaresc/executar {jobIds}. Aqui:
//   - fila própria, UM job por vez;
//   - trava anti-duplicação ANTES de abrir o robô (job com numero_guia_cobranca não roda);
//   - baixa o arquivo da guia assinada do Storage antes de tocar no portal;
//   - abre o robô (unimed-mvp-final, comando casacaresc-executar) e grava o
//     número da guia de cobrança NA HORA em que ele avisa (@@CASACARESC_NUMEROS);
//   - grava o resultado final e apaga os arquivos temporários (também no erro).
// Nada de dado de paciente no console: só o id do job.

import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { supabase } from "./supabase.js";
import { lerResultado } from "./geap-regras.js";
import { extensaoAnexoCasa, lerNumeroCobranca, mensagemRetomadaCasa, problemaDoAnexoCasa } from "./casacaresc-exec-regras.js";

const TABELA = "casacaresc_execucao_jobs";
const PASTA_TEMP = path.join(os.tmpdir(), "casacaresc-jobs");
const WORKER_ID = `${os.hostname()}-${process.pid}`;

const fila: string[] = [];
let emExecucao: string | null = null;

export function casacarescOcupado(): { em_execucao: string | null; na_fila: number } {
  return { em_execucao: emExecucao, na_fila: fila.length };
}

/** Coloca jobs na fila (sem repetir) e começa se estiver parado. */
export function enfileirarCasacaresc(ids: string[]): void {
  for (const id of ids) {
    if (id !== emExecucao && !fila.includes(id)) fila.push(id);
  }
  if (!emExecucao) void processarFila();
}

async function processarFila(): Promise<void> {
  while (fila.length) {
    const id = fila.shift()!;
    emExecucao = id;
    try {
      await executarJobCasacaresc(id);
    } catch (e: any) {
      console.error(`[casacaresc ${id}] erro fora do executor: ${e?.message ?? e}`);
    } finally {
      emExecucao = null;
    }
  }
}

async function gravar(id: string, campos: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.from(TABELA).update(campos).eq("id", id);
  if (error) console.error(`[casacaresc ${id}] não consegui gravar no banco: ${error.message}`);
}

/** Estado do número no servidor: nunca apaga nem troca um número já gravado. */
interface Estado {
  numero_guia_cobranca: string | null;
}

async function gravarNumero(id: string, novo: string | null, estado: Estado): Promise<void> {
  if (!novo || (estado.numero_guia_cobranca && estado.numero_guia_cobranca !== novo)) return;
  if (estado.numero_guia_cobranca === novo) return;
  estado.numero_guia_cobranca = novo;
  await gravar(id, { numero_guia_cobranca: novo });
  console.log(`[casacaresc ${id}] número da guia de cobrança gravado`);
}

async function encerrarComErro(id: string, passo: string, mensagem: string, estado: Estado, extra: Record<string, unknown> = {}) {
  const resultado = { status: "erro", passo, mensagem, ...estado, ...extra };
  await gravar(id, {
    status: "erro",
    erro_passo: passo,
    erro_mensagem: mensagem,
    resultado,
    concluido_em: new Date().toISOString(),
    ...(typeof extra.anexo_enviado === "boolean" ? { anexo_enviado: extra.anexo_enviado } : {}),
  });
  console.log(`[casacaresc ${id}] erro no passo ${passo}`);
}

export async function executarJobCasacaresc(id: string): Promise<void> {
  const { data, error } = await supabase
    .from(TABELA)
    .select("id, status, payload, numero_guia_cobranca")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) {
    console.error(`[casacaresc ${id}] job não encontrado (${error?.message ?? "sem linha"})`);
    return;
  }
  const job = data as { id: string; status: string; payload: any; numero_guia_cobranca: string | null };
  const estado: Estado = { numero_guia_cobranca: job.numero_guia_cobranca ?? null };
  if (job.status !== "pendente") {
    console.log(`[casacaresc ${id}] ignorado: status ${job.status}, não pendente`);
    return;
  }

  // TRAVA ANTI-DUPLICAÇÃO: nem abre o robô.
  const retomada = mensagemRetomadaCasa(estado.numero_guia_cobranca);
  if (retomada) {
    await encerrarComErro(id, "retomada", retomada, estado);
    return;
  }

  // Pega o job só se ainda estiver pendente (outro PC pode ter pego).
  const agora = new Date();
  const { data: pego } = await supabase
    .from(TABELA)
    .update({
      status: "executando",
      pego_em: agora.toISOString(),
      iniciado_em: agora.toISOString(),
      worker_id: WORKER_ID,
      erro_passo: null,
      erro_mensagem: null,
    })
    .eq("id", id)
    .eq("status", "pendente")
    .select("id");
  if (!pego?.length) {
    console.log(`[casacaresc ${id}] outro computador já pegou este job`);
    return;
  }

  await fs.mkdir(PASTA_TEMP, { recursive: true });
  const anexo = job.payload?.anexo_guia ?? {};
  const ext = extensaoAnexoCasa(anexo.nome_arquivo ?? anexo.storage_path);
  const arquivoAnexo = path.join(PASTA_TEMP, `${id}${ext || ".bin"}`);
  const arquivoInput = path.join(PASTA_TEMP, `${id}-input.json`);

  try {
    // Arquivo da guia ANTES de tocar no portal.
    if (!anexo.storage_bucket || !anexo.storage_path) {
      await encerrarComErro(id, "anexo", "O pedido veio sem o arquivo da guia assinada (anexo_guia).", estado);
      return;
    }
    const { data: blob, error: errBaixar } = await supabase.storage.from(anexo.storage_bucket).download(anexo.storage_path);
    if (errBaixar || !blob) {
      await encerrarComErro(id, "anexo", "Não consegui baixar a guia assinada do CRM. Nada foi feito no portal.", estado);
      return;
    }
    const bytes = Buffer.from(await blob.arrayBuffer());
    const problemaAnexo = problemaDoAnexoCasa(anexo.nome_arquivo ?? anexo.storage_path, bytes.length);
    if (problemaAnexo) {
      await encerrarComErro(id, "anexo", `${problemaAnexo} Nada foi feito no portal.`, estado);
      return;
    }
    await fs.writeFile(arquivoAnexo, bytes);
    await fs.writeFile(
      arquivoInput,
      JSON.stringify({ payload: job.payload, anexo_local_path: arquivoAnexo, numeros_atuais: estado })
    );

    console.log(`[casacaresc ${id}] abrindo o robô de execução da Casacaresc`);
    const r = await rodarRobo(id, arquivoInput, estado);
    const duracao = Date.now() - agora.getTime();
    if (r?.status === "concluida") {
      await gravarNumero(id, r.numero_guia_cobranca, estado);
      await gravar(id, {
        status: "concluida",
        resultado: r,
        anexo_enviado: r.anexo_enviado === true,
        erro_passo: null,
        erro_mensagem: null,
        concluido_em: new Date().toISOString(),
        duracao_ms: duracao,
      });
      console.log(`[casacaresc ${id}] concluída`);
    } else if (r?.status === "erro") {
      await gravarNumero(id, r.numero_guia_cobranca, estado);
      await gravar(id, { duracao_ms: duracao });
      const { screenshot_path, html_path } = r;
      await encerrarComErro(id, r.passo ?? passoProvavel(estado), r.mensagem ?? "Erro sem mensagem.", estado, {
        anexo_enviado: r.anexo_enviado === true,
        screenshot_path: screenshot_path ?? null,
        html_path: html_path ?? null,
      });
    } else {
      await gravar(id, { duracao_ms: duracao });
      await encerrarComErro(
        id,
        passoProvavel(estado),
        "O robô parou sem devolver resultado (fechou ou passou do tempo). Confira no portal antes de reprocessar.",
        estado
      );
    }
  } finally {
    await fs.unlink(arquivoAnexo).catch(() => {});
    await fs.unlink(arquivoInput).catch(() => {});
  }
}

/** Passo provável quando o robô morreu sem resultado. */
function passoProvavel(e: Estado): string {
  return e.numero_guia_cobranca ? "anexo" : "salvar";
}

function rodarRobo(id: string, inputPath: string, estado: Estado): Promise<any | null> {
  return new Promise((resolve) => {
    // Mesmo tsx do próprio servidor, como o robô da GEAP (caminho com acento quebra o file:// cru).
    const tsxCli = fileURLToPath(new URL("../node_modules/tsx/dist/cli.mjs", import.meta.url));
    const scriptPath = config.roboCaminho + "/src/index.ts";
    let stdout = "";
    let pendente = "";
    let gravacoes = Promise.resolve();
    let terminou = false;

    const proc = spawn(process.execPath, [tsxCli, scriptPath, "casacaresc-executar", "--input", inputPath], {
      cwd: config.roboCaminho,
      env: {
        ...process.env,
        HEADLESS: config.roboHeadless ? "true" : "false",
      },
    });

    const timer = setTimeout(() => {
      console.error(`[casacaresc ${id}] passou de ${Math.round(config.casacarescExecTimeoutMs / 60000)} min; encerrando o robô`);
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignora
      }
    }, config.casacarescExecTimeoutMs);

    proc.stdout.on("data", (chunk) => {
      const txt = chunk.toString();
      stdout += txt;
      pendente += txt;
      const linhas = pendente.split(/\r?\n/);
      pendente = linhas.pop() ?? "";
      for (const linha of linhas) {
        const n = lerNumeroCobranca(linha);
        // Grava na hora, em ordem (encadeado).
        if (n) gravacoes = gravacoes.then(() => gravarNumero(id, n, estado));
        // Console: só as linhas do robô, que levam o id do job e nenhum dado de paciente.
        else if (linha.startsWith("[casacaresc ")) console.log(linha);
      }
    });
    proc.stderr.on("data", () => {
      // stderr pode trazer dado da guia num stack trace: não vai para o console.
    });
    proc.on("error", (err) => {
      if (terminou) return;
      terminou = true;
      clearTimeout(timer);
      console.error(`[casacaresc ${id}] não consegui abrir o robô: ${err.message}`);
      resolve(null);
    });
    proc.on("close", async () => {
      if (terminou) return;
      terminou = true;
      clearTimeout(timer);
      const n = lerNumeroCobranca(pendente);
      if (n) gravacoes = gravacoes.then(() => gravarNumero(id, n, estado));
      await gravacoes;
      resolve(lerResultado(stdout));
    });
  });
}
