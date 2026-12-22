#!/usr/bin/env node
import fs from "fs";
import path from "path";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { InputAutorizacao, ResultadoAutorizacao } from "./types";
import { validarInput, ErroValidacao } from "./validacao";
import { executarAutorizacao } from "./autorizacao";
import { verificarStatusEmLote } from "./verificar_status";
import { executarSessao } from "./executar_sessao";
import { DadosExecucao } from "./execucao/tipos";
import { carregarConfig } from "./utils/config";
import { logger } from "./utils/logger";
import { InputAutorizacaoScSaude, ResultadoScSaude } from "./scsaude/tipos";
import { carregarConfigScSaude } from "./scsaude/config";
import { executarAutorizacaoScSaude } from "./scsaude/autorizacao";
import { executarGeap } from "./geap/executar";
import { InputGeap } from "./geap/tipos";
import { executarCasacaresc } from "./casacaresc/executar";
import { InputCasacaresc } from "./casacaresc/tipos";

/**
 * Autorização no SC Saúde.
 *
 * Um comando próprio, não uma variação do `autorizar`: os dois portais não se
 * parecem e o input é diferente (o SC Saúde localiza o paciente por CPF, a
 * Unimed por carteirinha). Quem escolhe o comando é o servidor, a partir do
 * plano do paciente — a colaboradora abre o mesmo robô de sempre.
 */
async function comandoScSaude(inputPath: string): Promise<void> {
  if (!fs.existsSync(inputPath)) {
    logger.error({ inputPath }, "arquivo de input não encontrado");
    process.exit(1);
  }

  let input: InputAutorizacaoScSaude;
  try {
    input = JSON.parse(fs.readFileSync(inputPath, "utf-8"));
  } catch (err) {
    logger.error({ err: (err as Error).message }, "falha ao ler/parsear JSON de input");
    process.exit(1);
  }

  let config;
  try {
    config = carregarConfigScSaude();
  } catch (err) {
    // Credencial ausente é o caso esperado em máquina que não é a de teste.
    // Sai com resultado legível em vez de stack trace.
    console.log(
      JSON.stringify(
        {
          sucesso: false,
          erro_codigo: "CONFIG_AUSENTE",
          erro_mensagem: (err as Error).message,
        },
        null,
        2
      )
    );
    process.exit(1);
  }

  logger.info({ paciente: input.paciente?.nome_completo }, "iniciando autorização SC Saúde");

  const resultado = await executarAutorizacaoScSaude(input, config);
  console.log(JSON.stringify(traduzirParaOServidor(resultado, input), null, 2));
  process.exit(resultado.sucesso ? 0 : 1);
}

/**
 * Traduz o resultado do SC Saúde para o contrato que o servidor lê.
 *
 * O adaptador fala a língua do portal dele (`senha`, `comprovante_path`,
 * situação `AUTORIZADA`). O `executor.ts` do servidor lê outra coisa
 * (`senha_autorizacao`, `screenshot_comprovante_path`, situação `APROVADO`) —
 * ele nasceu para a Unimed. Sem esta tradução o job até era gravado, mas a
 * senha e o comprovante se perdiam no caminho, em silêncio.
 *
 * **A situação é o que importa aqui.** `EM_ANALISE` é exatamente o valor que o
 * servidor já reconhece para criar a guia com `status = em_analise` e marcar o
 * job como `sucesso_em_analise`. É assim que a guia do SC Saúde que foi para
 * auditoria chega ao CRM para conferência humana, em vez de virar erro.
 */
function traduzirParaOServidor(
  r: ResultadoScSaude,
  input: InputAutorizacaoScSaude
): Record<string, unknown> {
  const situacao =
    r.situacao === "EM_ANALISE" ? "EM_ANALISE" : r.situacao === "NEGADA" ? "NEGADA" : "APROVADO";

  return {
    sucesso: r.sucesso,
    situacao,
    numero_guia: r.numero_guia ?? null,
    senha_autorizacao: r.senha ?? null,
    validade_senha: r.validade_senha ?? null,
    data_solicitacao: r.data_solicitacao ?? null,
    screenshot_comprovante_path: r.comprovante_path ?? null,
    // Quantidade: o SC Saúde não mostra "autorizada" separada do pedido na
    // tela de captura, e em análise não há nada autorizado ainda. Mandar o
    // pedido e deixar `autorizada` nula é o que o servidor já sabe tratar —
    // ele cai para o pedido e avisa no log.
    quantidade_solicitada: input.procedimento?.quantidade ?? null,
    quantidade_autorizada: null,
    alertas: r.alertas ?? [],
    observacao: r.observacao ?? null,
    erro_codigo: r.erro_codigo ?? null,
    // `mensagem` é o nome que o servidor procura no caminho de erro.
    mensagem: r.erro_mensagem ?? null,
    erro_mensagem: r.erro_mensagem ?? null,
    screenshot_path: r.comprovante_path ?? null,
    duracao_ms: r.duracao_ms ?? null,
  };
}

/**
 * Execução de guia SP/SADT na GEAP (passos 1 a 9). Input = { payload,
 * anexo_local_path, numeros_atuais } gravado pelo servidor. Os números saem
 * no stdout assim que lidos (@@GEAP_NUMEROS) e o resultado depois de
 * "=== RESULTADO ===", como nos outros comandos. Sem dado de paciente no log.
 */
async function comandoGeap(inputPath: string): Promise<void> {
  let input: InputGeap;
  try {
    input = JSON.parse(fs.readFileSync(inputPath, "utf-8"));
  } catch (err) {
    console.log("\n=== RESULTADO ===");
    console.log(JSON.stringify({ status: "erro", passo: "login", mensagem: "Não consegui ler o pedido do servidor.", numero_guia_prestador: null, numero_lote: null, numero_protocolo: null }, null, 2));
    process.exit(1);
  }
  const resultado = await executarGeap(input);
  console.log("\n=== RESULTADO ===");
  console.log(JSON.stringify(resultado, null, 2));
  process.exit(resultado.status === "concluida" ? 0 : 1);
}

/**
 * Execução (faturamento) de guia SP/SADT na CASACARESC. Input = { payload,
 * anexo_local_path, numeros_atuais }. O número da guia de cobrança sai no
 * stdout assim que lido (@@CASACARESC_NUMEROS); o resultado depois de
 * "=== RESULTADO ===". Sem dado de paciente no log.
 */
async function comandoCasacarescExecutar(inputPath: string): Promise<void> {
  let input: InputCasacaresc;
  try {
    input = JSON.parse(fs.readFileSync(inputPath, "utf-8"));
  } catch {
    console.log("\n=== RESULTADO ===");
    console.log(JSON.stringify({ status: "erro", passo: "validacao", mensagem: "Não consegui ler o pedido do servidor.", numero_guia_cobranca: null }, null, 2));
    process.exit(1);
  }
  const resultado = await executarCasacaresc(input);
  console.log("\n=== RESULTADO ===");
  console.log(JSON.stringify(resultado, null, 2));
  process.exit(resultado.status === "concluida" ? 0 : 1);
}

async function comandoAutorizar(inputPath: string, dryRun: boolean): Promise<void> {
  if (!fs.existsSync(inputPath)) {
    logger.error({ inputPath }, "arquivo de input não encontrado");
    process.exit(1);
  }

  let input: InputAutorizacao;
  try {
    const conteudo = fs.readFileSync(inputPath, "utf-8");
    input = JSON.parse(conteudo);
  } catch (err) {
    logger.error({ err: (err as Error).message }, "falha ao ler/parsear JSON de input");
    process.exit(1);
  }

  try {
    validarInput(input);
  } catch (err) {
    if (err instanceof ErroValidacao) {
      const resultado: ResultadoAutorizacao = {
        sucesso: false,
        etapa: "validacao",
        erro_codigo: err.erroCodigo,
        mensagem: err.mensagemDetalhada,
        screenshot_path: null,
        tentativas: 0,
        timestamp: new Date().toISOString(),
      };
      console.log(JSON.stringify(resultado, null, 2));
      process.exit(1);
    }
    throw err;
  }

  if (dryRun) {
    logger.info("dry-run: validação OK, não executando robô");
    process.exit(0);
  }

  const config = carregarConfig();

  logger.info(
    { paciente: input.paciente.nome, tipo: input.paciente.tipo },
    "iniciando autorização"
  );

  const resultado = await executarAutorizacao(input, config);

  console.log("\n=== RESULTADO ===");
  console.log(JSON.stringify(resultado, null, 2));

  process.exit(resultado.sucesso ? 0 : 1);
}

async function comandoVerificar(
  guiasPath: string | undefined,
  guiasCli: string[]
): Promise<void> {
  let numeros: string[] = [];

  if (guiasPath) {
    if (!fs.existsSync(guiasPath)) {
      logger.error({ guiasPath }, "arquivo de guias não encontrado");
      process.exit(1);
    }
    try {
      const conteudo = fs.readFileSync(guiasPath, "utf-8");
      const parsed = JSON.parse(conteudo);
      if (!Array.isArray(parsed)) {
        throw new Error("arquivo deve conter um array de strings");
      }
      numeros = parsed.map((v) => String(v));
    } catch (err) {
      logger.error({ err: (err as Error).message }, "falha ao ler arquivo de guias");
      process.exit(1);
    }
  }

  if (guiasCli.length > 0) {
    numeros = [...numeros, ...guiasCli];
  }

  numeros = Array.from(new Set(numeros.filter((s) => /^\d+$/.test(s))));

  if (numeros.length === 0) {
    logger.error("nenhuma guia válida pra verificar");
    process.exit(1);
  }

  const config = carregarConfig();

  logger.info({ qtd: numeros.length }, "iniciando verificação de status");

  const resultados = await verificarStatusEmLote(numeros, config);

  console.log("\n=== RESULTADO ===");
  console.log(JSON.stringify({ resultados }, null, 2));

  process.exit(0);
}

async function comandoExecutarSessao(inputPath: string): Promise<void> {
  if (!fs.existsSync(inputPath)) {
    logger.error({ inputPath }, "arquivo de input não encontrado");
    process.exit(1);
  }

  let dados: DadosExecucao;
  try {
    const conteudo = fs.readFileSync(inputPath, "utf-8");
    dados = JSON.parse(conteudo);
  } catch (err) {
    logger.error({ err: (err as Error).message }, "falha ao ler/parsear JSON de input");
    process.exit(1);
  }

  if (!dados.sessao_id || !dados.paciente?.nome_completo || !dados.paciente?.carteirinha) {
    logger.error("input inválido: faltam campos obrigatórios (sessao_id, paciente.nome_completo, paciente.carteirinha)");
    process.exit(1);
  }

  logger.info(
    { paciente: dados.paciente.nome_completo, sessao_id: dados.sessao_id },
    "iniciando execução de sessão"
  );

  const resultado = await executarSessao(dados);

  console.log("\n=== RESULTADO ===");
  console.log(JSON.stringify(resultado, null, 2));

  process.exit(resultado.sucesso ? 0 : 1);
}

async function main() {
  const argv = await yargs(hideBin(process.argv))
    .command(
      ["autorizar", "$0"],
      "Gera uma nova guia na Unimed (comando padrão)",
      (y) =>
        y
          .option("input", {
            alias: "i",
            type: "string",
            describe: "Caminho para o arquivo JSON de input",
            demandOption: true,
          })
          .option("dry-run", {
            type: "boolean",
            default: false,
            describe: "Apenas valida o input, não executa o robô",
          })
    )
    .command(
      "executar-sessao",
      "Executa 1 sessão de uma guia já autorizada (com QR Code)",
      (y) =>
        y.option("input", {
          alias: "i",
          type: "string",
          describe: "Caminho para o arquivo JSON com dados da sessão",
          demandOption: true,
        })
    )
    .command(
      "verificar",
      "Verifica status de guias já geradas (Em estudo / Em análise)",
      (y) =>
        y
          .option("guias-file", {
            type: "string",
            describe: "Caminho para JSON contendo array de números de guia",
          })
          .option("guia", {
            type: "array",
            string: true,
            default: [] as string[],
            describe: "Número da guia (pode repetir: --guia X --guia Y)",
          })
    )
    .command(
      "geap-executar",
      "Executa guia SP/SADT na GEAP (digita, salva, lote, envio, recibo e anexo)",
      (y) =>
        y.option("input", {
          alias: "i",
          type: "string",
          describe: "Caminho para o arquivo JSON de input",
          demandOption: true,
        })
    )
    .command(
      "scsaude",
      "Solicita autorização no portal do SC Saúde",
      (y) =>
        y.option("input", {
          alias: "i",
          type: "string",
          describe: "Caminho para o arquivo JSON de input",
          demandOption: true,
        })
    )
    .help()
    .parseAsync();

  const comando = argv._[0] as string | undefined;

  if (comando === "casacaresc-executar") {
    await comandoCasacarescExecutar((argv as any).input as string);
  } else if (comando === "geap-executar") {
    await comandoGeap((argv as any).input as string);
  } else if (comando === "scsaude") {
    await comandoScSaude((argv as any).input as string);
  } else if (comando === "executar-sessao") {
    await comandoExecutarSessao((argv as any).input as string);
  } else if (comando === "verificar") {
    await comandoVerificar(
      (argv as any)["guias-file"] as string | undefined,
      ((argv as any).guia ?? []) as string[]
    );
  } else {
    await comandoAutorizar(
      (argv as any).input as string,
      ((argv as any)["dry-run"] ?? false) as boolean
    );
  }
}

main().catch((err) => {
  logger.fatal({ err }, "erro não tratado");
  process.exit(1);
});
