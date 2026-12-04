// geap-executor.ts — execução de guias SP/SADT da GEAP (tabela geap_execucao_jobs)
//
// O CRM cria as linhas e chama POST /geap/executar {jobIds}. Aqui:
//   - fila própria, UM job por vez (o portal não aguenta dois na mesma conta);
//   - trava anti-duplicação ANTES de abrir o robô (job com nº de guia não roda);
//   - baixa a foto da guia do Storage antes de criar qualquer coisa no portal;
//   - abre o robô (unimed-mvp-final, comando geap-executar) e grava cada número
//     NA HORA em que ele avisa (@@GEAP_NUMEROS), nunca apagando um já gravado;
//   - grava o resultado final e apaga os arquivos temporários (também no erro).
// Nada de dado de paciente no console: só o id do job.

import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { supabase } from "./supabase.js";
import {
  NumerosGeap, extensaoDoArquivo, lerMarcadorNumeros, lerResultado, mensagemRetomada,
  numerosParaGravar, passoProvavel,
} from "./geap-regras.js";

const TABELA = "geap_execucao_jobs";
const PASTA_TEMP = path.join(os.tmpdir(), "geap-jobs");
const WORKER_ID = `${os.hostname()}-${process.pid}`;

interface JobGeap extends NumerosGeap {
  id: string;
  status: string;
  payload: any;
  tentativa: number | null;
}

const fila: string[] = [];
let emExecucao: string | null = null;

export function geapOcupado(): { em_execucao: string | null; na_fila: number } {
  return { em_execucao: emExecucao, na_fila: fila.length };
}

/** Coloca jobs na fila (sem repetir) e começa se estiver parado. */
export function enfileirarGeap(ids: string[]): void {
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
      await executarJobGeap(id);
    } catch (e: any) {
      console.error(`[geap ${id}] erro fora do executor: ${e?.message ?? e}`);
    } finally {
      emExecucao = null;
    }
  }
}

async function gravar(id: string, campos: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.from(TABELA).update(campos).eq("id", id);
  if (error) console.error(`[geap ${id}] não consegui gravar no banco: ${error.message}`);
}

/** Grava números que chegaram, sem apagar nem trocar os que já estão lá. */
async function gravarNumeros(id: string, novos: Partial<NumerosGeap>, atuais: NumerosGeap): Promise<void> {
  const campos = numerosParaGravar(novos, atuais);
  if (!Object.keys(campos).length) return;
  Object.assign(atuais, campos);
  await gravar(id, campos);
  console.log(`[geap ${id}] número(s) gravado(s): ${Object.keys(campos).join(", ")}`);
}

async function encerrarComErro(id: string, passo: string, mensagem: string, numeros: NumerosGeap, extra: Record<string, unknown> = {}) {
  const resultado = { status: "erro", passo, mensagem, ...numeros, ...extra };
  await gravar(id, {
    status: "erro",
    erro_passo: passo,
    erro_mensagem: mensagem,
    resultado,
    concluido_em: new Date().toISOString(),
  });
  console.log(`[geap ${id}] erro no passo ${passo}`);
}

export async function executarJobGeap(id: string): Promise<void> {
  const { data, error } = await supabase
    .from(TABELA)
    .select("id, status, payload, tentativa, numero_guia_prestador, numero_lote, numero_protocolo, retomar")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) {
    console.error(`[geap ${id}] job não encontrado (${error?.message ?? "sem linha"})`);
    return;
  }
  const job = data as JobGeap;
  const numeros: NumerosGeap = {
    numero_guia_prestador: job.numero_guia_prestador ?? null,
    numero_lote: job.numero_lote ?? null,
    numero_protocolo: job.numero_protocolo ?? null,
  };
  if (job.status !== "pendente") {
    console.log(`[geap ${id}] ignorado: status ${job.status}, não pendente`);
    return;
  }

  // TRAVA ANTI-DUPLICAÇÃO: nem abre o robô — a não ser que a gestão tenha
  // pedido a RETOMADA no CRM (retomar = true, 424): aí o robô segue dos números
  // gravados e nunca cria guia nova.
  const retomar = (job as any).retomar === true;
  const retomada = mensagemRetomada(numeros);
  if (retomada && !retomar) {
    await encerrarComErro(id, "retomada", retomada, numeros);
    return;
  }

  // Pega o job só se ainda estiver pendente (outro PC pode ter pego).
  // Só colunas que o contrato deixa o robô gravar (docs/robo-geap-contrato.md,
  // seção 5, no CRM). `tentativa` NÃO: o gatilho do CRM soma 1 sozinho quando
  // o status vira "executando".
  const agora = new Date().toISOString();
  const { data: pego } = await supabase
    .from(TABELA)
    .update({
      status: "executando",
      pego_em: agora,
      iniciado_em: agora,
      worker_id: WORKER_ID,
      erro_passo: null,
      erro_mensagem: null,
      // A retomada vale uma vez: se parar de novo, a gestão pede outra.
      retomar: false,
    })
    .eq("id", id)
    .eq("status", "pendente")
    .select("id");
  if (!pego?.length) {
    console.log(`[geap ${id}] outro computador já pegou este job`);
    return;
  }

  await fs.mkdir(PASTA_TEMP, { recursive: true });
  const anexo = job.payload?.anexo_guia ?? {};
  const arquivoAnexo = path.join(PASTA_TEMP, `${id}${extensaoDoArquivo(anexo.nome_arquivo ?? anexo.storage_path)}`);
  const arquivoInput = path.join(PASTA_TEMP, `${id}-input.json`);

  try {
    // Foto da guia ANTES de criar qualquer coisa no portal.
    if (!anexo.storage_bucket || !anexo.storage_path) {
      await encerrarComErro(id, "anexo", "O pedido veio sem a foto da guia (anexo_guia).", numeros);
      return;
    }
    const { data: blob, error: errBaixar } = await supabase.storage.from(anexo.storage_bucket).download(anexo.storage_path);
    if (errBaixar || !blob) {
      await encerrarComErro(id, "anexo", "Não consegui baixar a foto da guia do CRM. Nada foi feito no portal.", numeros);
      return;
    }
    await fs.writeFile(arquivoAnexo, Buffer.from(await blob.arrayBuffer()));
    await fs.writeFile(
      arquivoInput,
      JSON.stringify({ payload: job.payload, anexo_local_path: arquivoAnexo, numeros_atuais: numeros, retomar })
    );

    console.log(`[geap ${id}] abrindo o robô GEAP`);
    const r = await rodarRobo(id, arquivoInput, numeros);
    if (r?.status === "concluida") {
      await gravarNumeros(id, r, numeros);
      await gravar(id, {
        status: "concluida",
        resultado: r,
        erro_passo: null,
        erro_mensagem: null,
        concluido_em: new Date().toISOString(),
      });
      console.log(`[geap ${id}] concluída`);
    } else if (r?.status === "erro") {
      await gravarNumeros(id, r, numeros);
      const { screenshot_path, html_path } = r;
      await encerrarComErro(id, r.passo ?? passoProvavel(numeros), r.mensagem ?? "Erro sem mensagem.", numeros, {
        screenshot_path: screenshot_path ?? null,
        html_path: html_path ?? null,
      });
    } else {
      await encerrarComErro(
        id,
        passoProvavel(numeros),
        "O robô parou sem devolver resultado (fechou ou passou do tempo). Confira no portal antes de reprocessar.",
        numeros
      );
    }
  } finally {
    await fs.unlink(arquivoAnexo).catch(() => {});
    await fs.unlink(arquivoInput).catch(() => {});
  }
}

function rodarRobo(id: string, inputPath: string, numeros: NumerosGeap): Promise<any | null> {
  return new Promise((resolve) => {
    // Mesmo jeito do executor.ts: tsx do próprio servidor (caminho com acento quebra o file:// cru).
    const tsxCli = fileURLToPath(new URL("../node_modules/tsx/dist/cli.mjs", import.meta.url));
    const scriptPath = config.roboCaminho + "/src/index.ts";
    let stdout = "";
    let pendente = "";
    let gravacoes = Promise.resolve();
    let terminou = false;

    const proc = spawn(process.execPath, [tsxCli, scriptPath, "geap-executar", "--input", inputPath], {
      cwd: config.roboCaminho,
      env: {
        ...process.env,
        ...(config.geapSenha ? { GEAP_SENHA: config.geapSenha } : {}),
        HEADLESS: config.roboHeadless ? "true" : "false",
      },
    });

    const timer = setTimeout(() => {
      console.error(`[geap ${id}] passou de ${Math.round(config.geapTimeoutMs / 60000)} min; encerrando o robô`);
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignora
      }
    }, config.geapTimeoutMs);

    proc.stdout.on("data", (chunk) => {
      const txt = chunk.toString();
      stdout += txt;
      pendente += txt;
      const linhas = pendente.split(/\r?\n/);
      pendente = linhas.pop() ?? "";
      for (const linha of linhas) {
        const n = lerMarcadorNumeros(linha);
        // Grava na hora, em ordem (encadeado).
        if (n) gravacoes = gravacoes.then(() => gravarNumeros(id, n, numeros));
        // Console: só as linhas do robô GEAP, que levam o id do job e nenhum dado de paciente.
        else if (linha.startsWith("[geap ")) console.log(linha);
      }
    });
    proc.stderr.on("data", () => {
      // stderr pode trazer dado da guia num stack trace: não vai para o console.
    });
    proc.on("error", (err) => {
      if (terminou) return;
      terminou = true;
      clearTimeout(timer);
      console.error(`[geap ${id}] não consegui abrir o robô: ${err.message}`);
      resolve(null);
    });
    proc.on("close", async () => {
      if (terminou) return;
      terminou = true;
      clearTimeout(timer);
      const n = lerMarcadorNumeros(pendente);
      if (n) gravacoes = gravacoes.then(() => gravarNumeros(id, n, numeros));
      await gravacoes;
      resolve(lerResultado(stdout));
    });
  });
}
