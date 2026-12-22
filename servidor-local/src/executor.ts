// executor.ts — converte job → input do robô e executa em subprocesso
//
// Por que subprocesso:
//   - Isolamento: se um Chrome trava, não derruba o servidor
//   - Paralelismo real: cada Chrome tem processo próprio
//   - Limpeza: matar processo é simples
//
// Cada job chama o robô existente em ROBO_CAMINHO via npx tsx index.ts.

import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { supabase } from "./supabase.js";
import { versaoCodigo } from "./versao.js";
import type { UnimedJob, InputAutorizacaoRobo, ResultadoRobo } from "./types.js";
import { operadoraDoJob, COMANDO_POR_OPERADORA, type Operadora } from "./operadora.js";
import { jobParaInputScSaude, ErroPreparoScSaude } from "./scsaude-job.js";
import { calcularCicloMensal } from "./ciclo.js";
import { recusaDoPedido } from "./codigoAba.js";
import { guiaCasacarescDoResultado } from "./casacaresc-guia.js";
import {
  jobParaInputCasacaresc,
  ErroPreparoCasacaresc,
  PASTA_CASACARESC,
  pythonCasacaresc,
} from "./casacaresc-job.js";

const PASTA_TEMP = path.join(os.tmpdir(), "unimed-jobs");
const PASTA_DUMPS = path.join(os.tmpdir(), "unimed-dumps");

await fs.mkdir(PASTA_TEMP, { recursive: true });
await fs.mkdir(PASTA_DUMPS, { recursive: true });

// ============================================================================
// Conversão job (Supabase) → input do robô
// ============================================================================

async function jobParaInputRobo(job: UnimedJob): Promise<{
  input: InputAutorizacaoRobo;
  pdfLocalPath: string;
}> {
  // 1. Baixa o PDF do pedido médico do Supabase Storage
  const pathStorage = job.pedido_medico_path_snapshot;
  // Todos os documentos ficam no bucket "documentos". O path gravado no
  // paciente é o caminho dentro desse bucket (ex: "pacientes/novo/pedido_medico_xxx.pdf").
  const bucket = "documentos";
  const filePath = pathStorage;

  const { data, error } = await supabase.storage.from(bucket).download(filePath);
  if (error || !data) {
    throw new Error(
      `Não consegui baixar o PDF do pedido (${pathStorage}): ${error?.message ?? "data vazio"}`
    );
  }
  const buffer = Buffer.from(await data.arrayBuffer());

  // Salva localmente em um arquivo temporário com nome do job
  const pdfLocal = path.join(PASTA_TEMP, `${job.id}.pdf`);
  await fs.writeFile(pdfLocal, buffer);

  // 2. Determina tipo paciente. Não tenho campo no banco que diga LOCAL/INTERCAMBIO.
  // Heurística: carteirinha começa com "0025" (Unimed Florianópolis) → LOCAL.
  // Outros prefixos → INTERCAMBIO. Pode evoluir conforme aparecer caso real.
  const tipoPaciente: "LOCAL" | "INTERCAMBIO" = job.carteirinha_snapshot
    .replace(/\D/g, "")
    .startsWith("0025")
    ? "LOCAL"
    : "INTERCAMBIO";

  // 3. Tipo de procedimento derivado do código
  const tipoPorCodigo: Record<string, "TIPICO" | "ATIPICO" | "PSICOPEDAGOGIA" | "AVALIACAO_NEURO"> = {
    "50000470": "TIPICO",
    "2250005103": "ATIPICO",
    "2250005286": "ATIPICO", // ABA a partir de 2027 (ver codigoAba.ts)
    "2250005278": "PSICOPEDAGOGIA",
    "2250005367": "AVALIACAO_NEURO",
  };
  const tipoProc = tipoPorCodigo[job.procedimento_codigo];
  if (!tipoProc) {
    throw new Error(`Código de procedimento desconhecido: ${job.procedimento_codigo}`);
  }

  // 4. Telefone e email — precisam ser reais pra portal aceitar
  // Por enquanto, usa números/emails placeholder genéricos. Recomendo evoluir
  // pra puxar do paciente quando estiver cadastrado.
  // O robô tem proteção contra placeholders, então se vier vazio, ele falha.
  const telefone = await buscarTelefonePaciente(job.paciente_id);
  const email = await buscarEmailPaciente(job.paciente_id);

  // 5. Especialidade do pedido — fixo "PSICOLOGIA" pra esse caso de uso
  const especialidade = "PSICOLOGIA";

  // 6. Indicação clínica — texto enviado ao portal Unimed
  //
  // Formato: "CID <código> <descrição>", e mais nada.
  //   exemplo: "CID F41.1 Transtorno de ansiedade generalizada"
  //
  // Até 30/09/2026 o texto também trazia "Encaminhamento para psicoterapia",
  // a quantidade de sessões e, quando a frequência era maior que 1x por
  // semana, os dias de atendimento. A clínica definiu que o campo deve levar
  // apenas o diagnóstico.
  //
  // DEVE começar com "CID " — a validação do robô exige esse prefixo.
  const codigoCid = (job.cid_snapshot ?? "").trim();
  const descricaoCid = await buscarDescricaoCid(codigoCid);

  // Sem descrição o job falha aqui, antes de abrir navegador. Decisão da
  // clínica: é preferível travar o job a mandar indicação clínica incompleta.
  // Acontece com código que não existe no CID-10 (F41.7, F41.32) e com código
  // válido ainda ausente da tabela `cids` — nos dois casos alguém precisa
  // corrigir o cadastro.
  if (!descricaoCid) {
    // A busca é exata, então `f41.1` não acha nada. Sem esta distinção o erro
    // mandaria cadastrar um código que na verdade só está mal digitado — e o
    // robô recusaria esse mesmo código adiante, por formato.
    const formatoValido = /^[A-Z]\d{2}(\.\d{1,2})?$/.test(codigoCid);

    throw new Error(
      `CID_SEM_DESCRICAO: não há descrição para o CID "${codigoCid}", então não dá para montar ` +
        "a indicação clínica. " +
        (formatoValido
          ? "O código está bem formado, mas não existe na tabela de CIDs — cadastre-o lá, " +
            "ou corrija o CID no cadastro do paciente."
          : "O código está fora do formato do CID-10 (letra + 2 dígitos + opcional .dígitos, " +
            "ex: F41.1) — corrija o CID no cadastro do paciente.")
    );
  }

  const indicacaoClinica = `CID ${codigoCid} ${descricaoCid}`;

  // 7. Normalizar CRM do médico — o OCR pode extrair como "12/23929" (código
  // numérico da UF + barra + número). Mapa de códigos numéricos → UF:
  // Mapa: código numérico do CRM regional → UF (fonte: CFM)
  const UF_POR_CODIGO: Record<string, string> = {
    "01": "AC", "02": "AL", "03": "AM", "04": "AP", "05": "BA", "06": "CE",
    "07": "DF", "08": "ES", "09": "GO", "10": "MA", "11": "MG", "12": "MS",
    "13": "MT", "14": "PA", "15": "PB", "16": "PE", "17": "PI", "18": "PR",
    "19": "RJ", "20": "RN", "21": "RO", "22": "RR", "23": "RS", "24": "SC",
    "25": "SE", "26": "SP", "27": "TO",
  };

  let numeroCrm = job.medico_crm_snapshot;
  let ufCrm = job.medico_uf_snapshot;

  // Formato "XX/NNNNN" → separar código UF e número
  const matchCrm = numeroCrm.match(/^(\d{1,2})\s*[\/\-]\s*(\d{3,})$/);
  if (matchCrm) {
    const codigoUf = matchCrm[1].padStart(2, "0");
    const ufConvertida = UF_POR_CODIGO[codigoUf];
    if (ufConvertida) {
      ufCrm = ufConvertida;
    }
    numeroCrm = matchCrm[2];
    console.log(`[${job.id}] CRM normalizado: "${job.medico_crm_snapshot}" → número=${numeroCrm}, UF=${ufCrm}`);
  }

  // Remove qualquer caractere não-numérico restante do CRM
  numeroCrm = numeroCrm.replace(/\D/g, "");

  const input: InputAutorizacaoRobo = {
    paciente: {
      nome: job.paciente_nome_snapshot,
      carteirinha_raw: job.carteirinha_snapshot,
      tipo: tipoPaciente,
      telefone,
      email,
    },
    medico_solicitante: {
      nome: job.medico_nome_snapshot,
      uf_crm: ufCrm,
      numero_crm: numeroCrm,
    },
    cid: job.cid_snapshot,
    indicacao_clinica_formatada: indicacaoClinica,
    procedimento: {
      tipo: tipoProc,
      codigo: job.procedimento_codigo,
      quantidade_solicitada: job.procedimento_quantidade,
    },
    especialidade_pedido: especialidade,
    pedido_medico_path: pdfLocal,
    psicologo_executante_nome: job.psicologo_executante_nome || undefined,
    is_primeira_guia: job.is_primeira_guia ?? false,
  };

  return { input, pdfLocalPath: pdfLocal };
}

/**
 * Sobe o print do comprovante para o Storage e preenche `guias.protocolo_path`,
 * que é a coluna PROTOCOLO da tela de guias do CRM.
 *
 * O robô salva o PNG no disco da máquina onde rodou. Como o servidor é quem
 * dispara o robô, o arquivo está no disco local dele neste momento — depois
 * disso, ninguém mais alcança.
 *
 * Nunca derruba o job: a guia já existe na Unimed e no CRM. Falha aqui vira
 * aviso no console, não erro de autorização.
 */
async function subirProtocolo(
  jobId: string,
  guiaId: string | null,
  caminhoLocal: string | null
): Promise<void> {
  if (!guiaId || !caminhoLocal) return;

  try {
    const arquivo = await fs.readFile(caminhoLocal);
    const destino = `guias/${guiaId}/protocolo_${Date.now()}.png`;

    const { error: upErr } = await supabase.storage
      .from("documentos")
      .upload(destino, arquivo, { contentType: "image/png", upsert: false });

    if (upErr) {
      console.warn(`[${jobId}] Não consegui subir o comprovante: ${upErr.message}`);
      return;
    }

    const { error: updErr } = await supabase
      .from("guias")
      .update({ protocolo_path: destino })
      .eq("id", guiaId);

    if (updErr) {
      console.warn(`[${jobId}] Comprovante subiu mas não gravei em guias.protocolo_path: ${updErr.message}`);
      return;
    }

    console.log(`[${jobId}] Comprovante anexado à guia: ${destino}`);
  } catch (e: any) {
    // Arquivo pode não existir (execução antiga, disco limpo). Não é fatal.
    console.warn(`[${jobId}] Comprovante não anexado (${caminhoLocal}): ${e.message}`);
  }
}

async function buscarTelefonePaciente(pacienteId: string): Promise<string> {
  const { data } = await supabase
    .from("pacientes")
    .select("telefone, responsavel_telefone")
    .eq("id", pacienteId)
    .maybeSingle();
  return data?.telefone || data?.responsavel_telefone || "";
}

/**
 * Descrição oficial do CID, pela tabela de referência `cids`.
 *
 * A descrição não pode sair do cadastro do paciente: o `cid_snapshot` do job é
 * de quando o job foi criado e diverge do cadastro atual em ~12% dos casos
 * (e em ~25% o paciente sequer tem CID preenchido, embora o job tenha). Buscar
 * pelo código garante que descrição e código sempre falam do mesmo diagnóstico.
 *
 * Retorna "" quando o código não existe na tabela — quem chama decide.
 */
async function buscarDescricaoCid(codigo: string): Promise<string> {
  const { data } = await supabase
    .from("cids")
    .select("descricao")
    .eq("codigo", codigo.trim())
    .maybeSingle();
  return (data?.descricao || "").trim();
}

async function buscarEmailPaciente(pacienteId: string): Promise<string> {
  const { data } = await supabase
    .from("pacientes")
    .select("email")
    .eq("id", pacienteId)
    .maybeSingle();
  return data?.email || "";
}

// ============================================================================
// Execução do robô em subprocesso
// ============================================================================

export async function executarJob(jobId: string): Promise<void> {
  console.log(`[${jobId}] Iniciando execução`);

  // 1. Busca job no banco
  const { data: job, error: jobErr } = await supabase
    .from("unimed_aprovacao_jobs")
    .select("*")
    .eq("id", jobId)
    .maybeSingle<UnimedJob>();

  if (jobErr || !job) {
    console.error(`[${jobId}] Job não encontrado:`, jobErr?.message);
    return;
  }

  // Código ABA antigo depois de 31/12/2026 (pedido que ficou na fila): falha aqui,
  // com o motivo. Vem antes do UPDATE porque o banco também o recusa (migration 436).
  const recusa = recusaDoPedido(job);
  if (recusa) {
    console.error(`[${jobId}] ${recusa}`);
    await supabase
      .from("unimed_aprovacao_jobs")
      .update({
        status: "falhou",
        erro_codigo: "CODIGO_ABA_ANTIGO",
        erro_mensagem: recusa,
        concluido_em: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("status", "pendente");
    return;
  }

  // 2. Marca como executando (UPDATE atômico com WHERE status=pendente)
  // O commit no worker_id mostra, pelo Supabase, que versão atendeu o pedido (ver versao.ts).
  const workerId = `local-${process.pid}@${versaoCodigo.commit}`;
  const agora = new Date().toISOString();
  const { data: jobBloqueado, error: lockErr } = await supabase
    .from("unimed_aprovacao_jobs")
    .update({ status: "executando", worker_id: workerId, pego_em: agora, iniciado_em: agora })
    .eq("id", jobId)
    .eq("status", "pendente")
    .select("id")
    .maybeSingle();

  if (lockErr || !jobBloqueado) {
    console.log(`[${jobId}] Já foi pego por outro worker ou não está pendente`);
    return;
  }

  const inicioMs = Date.now();
  let resultado: ResultadoRobo;

  try {
    // 3. Qual portal este job usa. Sai do plano do paciente — ninguém
    //    escolhe portal na tela.
    const operadora = operadoraDoJob(job);

    if (operadora === "scsaude" && !config.scsaudeHabilitado) {
      // O código de SC Saúde chega em todas as máquinas pelo git pull, mas
      // só opera onde o .env libera. Recusar aqui, com mensagem clara, é
      // melhor do que deixar rodar num lugar sem credencial e falhar lá
      // dentro com erro de login.
      throw new Error(
        "SCSAUDE_NAO_HABILITADO: este computador não está liberado para o SC Saúde. " +
          "O robô de SC Saúde ainda está em teste numa máquina só — " +
          "peça para quem cuida do robô rodar este job por lá."
      );
    }

    // 4. Converte job → input do robô do portal certo
    const { input, pdfLocalPath } =
      operadora === "scsaude"
        ? await jobParaInputScSaude(job)
        : operadora === "casacaresc"
          ? await jobParaInputCasacaresc(job)
          : await jobParaInputRobo(job);

    // 5. Salva input em arquivo JSON temporário
    const inputPath = path.join(PASTA_TEMP, `${jobId}-input.json`);
    await fs.writeFile(inputPath, JSON.stringify(input, null, 2));

    // 6. Executa o robô como subprocesso, no subcomando da operadora
    resultado = await rodarSubprocesso(jobId, inputPath, operadora);

    // 7. Limpa arquivos temporários
    try {
      await fs.unlink(inputPath);
      await fs.unlink(pdfLocalPath);
    } catch {
      // Ignora erro de cleanup
    }
  } catch (e: any) {
    const mensagem = e.message ?? "Erro antes de iniciar o robô";
    console.error(`[${jobId}] Erro fatal:`, mensagem);

    // Mensagem no formato "CODIGO: detalhe" vira o próprio código no CRM. Sem
    // isto tudo que falha antes do robô aparece como ERRO_PRE_EXECUCAO, que
    // não diz o que corrigir.
    const prefixo = /^([A-Z][A-Z0-9_]{4,}):/.exec(mensagem);

    // O preparo do SC Saude carrega o codigo numa propriedade, nao no texto.
    const codigoPreparo =
      e instanceof ErroPreparoScSaude || e instanceof ErroPreparoCasacaresc ? e.codigo : null;

    resultado = {
      sucesso: false,
      erro_codigo: codigoPreparo ?? (prefixo ? prefixo[1] : "ERRO_PRE_EXECUCAO"),
      erro_mensagem: mensagem,
      duracao_ms: Date.now() - inicioMs,
    };
  }

  // 8. Atualiza job no banco com resultado
  await atualizarJobComResultado(jobId, job, resultado);
}

// ============================================================================
// Subprocesso do robô
// ============================================================================

function rodarSubprocesso(
  jobId: string,
  inputPath: string,
  operadora: Operadora = "unimed"
): Promise<ResultadoRobo> {
  return new Promise((resolve) => {
    const inicioMs = Date.now();
    let stdoutTotal = "";
    let stderrTotal = "";
    let timeoutHandle: NodeJS.Timeout | null = null;
    let resolvido = false;

    function resolverUmaVez(r: ResultadoRobo) {
      if (resolvido) return;
      resolvido = true;
      if (timeoutHandle) clearTimeout(timeoutHandle);
      resolve(r);
    }

    // Usa node diretamente com tsx CLI — evita problemas de shell/npx no Node v26
    //
    // fileURLToPath, NÃO `.pathname`: pathname faz percent-encoding, então uma
    // pasta com acento vira "Jo%C3%A3o" e o caminho deixa de existir. O robô
    // morria sem carregar, com "Cannot find module ...cli.mjs" e saída 1 —
    // reportado como ROBO_FALHOU, sem pista da causa.
    const tsxCli = fileURLToPath(new URL("../node_modules/tsx/dist/cli.mjs", import.meta.url));
    const scriptPath = config.roboCaminho + "/src/index.ts";
    // O subcomando vai explícito mesmo para a Unimed (onde `autorizar` é o
    // padrão): assim o comando no log diz qual portal foi usado, sem deduzir.
    const comando = COMANDO_POR_OPERADORA[operadora];

    // O SC Saude para e espera a pessoa conferir antes de emitir. Com o
    // timeout da Unimed, o servidor mataria o robo no meio da conferencia e
    // fecharia a janela com a guia preenchida na frente dela.
    const timeoutMs =
      operadora === "scsaude"
        ? config.scsaudeTimeoutMs
        : operadora === "casacaresc"
          ? config.casacarescTimeoutMs
          : config.roboTimeoutMs;

    // Casacaresc é o robô Python em robo-casacaresc/. Ele lê a própria senha do
    // .env da pasta dele (criado pelo preparar.bat) e devolve o mesmo
    // "=== RESULTADO ===" que o robô TypeScript, então o resto daqui vale igual.
    const py = operadora === "casacaresc" ? pythonCasacaresc() : null;
    const [exe, argv, pasta] =
      operadora === "casacaresc" && py
        ? [py.cmd, [...py.args, "-u", path.join(PASTA_CASACARESC, "robo.py"), "--input", inputPath], PASTA_CASACARESC]
        : [process.execPath, [tsxCli, scriptPath, comando, "--input", inputPath], config.roboCaminho];

    const proc = spawn(
      exe,
      argv,
      {
        cwd: pasta,
        env: {
          ...process.env,
          // Robô Python: sem isto o console do Windows quebra ao imprimir acento.
          PYTHONIOENCODING: "utf-8",
          UNIMED_USUARIO: config.unimedUsuario,
          UNIMED_SENHA: config.unimedSenha,
          // Só vão quando a máquina tem: o robô recusa com CONFIG_AUSENTE e
          // mensagem legível se faltarem.
          ...(config.scsaudeUsuario ? { SCSAUDE_USUARIO: config.scsaudeUsuario } : {}),
          ...(config.scsaudeSenha ? { SCSAUDE_SENHA: config.scsaudeSenha } : {}),
          HEADLESS: config.roboHeadless ? "true" : "false",
        },
      }
    );

    proc.stdout.on("data", (chunk) => {
      const txt = chunk.toString();
      stdoutTotal += txt;
      // Loga em tempo real pro operador acompanhar
      process.stdout.write(`[${jobId}] ${txt}`);
    });

    proc.stderr.on("data", (chunk) => {
      const txt = chunk.toString();
      stderrTotal += txt;
      process.stderr.write(`[${jobId}] ERR: ${txt}`);
    });

    proc.on("error", (err) => {
      console.error(`[${jobId}] Falha ao iniciar subprocesso:`, err);
      resolverUmaVez({
        sucesso: false,
        erro_codigo: "SUBPROCESSO_ERRO",
        erro_mensagem: `Não consegui iniciar o robô: ${err.message}`,
        duracao_ms: Date.now() - inicioMs,
      });
    });

    proc.on("close", (code) => {
      const duracao = Date.now() - inicioMs;

      // O robô imprime o resultado depois de "=== RESULTADO ===" como JSON
      // multilinhas indentado. Estratégia: extrair o último bloco { ... } do
      // stdout e fazer JSON.parse.
      let parsed: any = null;

      // Tenta achar o bloco depois de "=== RESULTADO ==="
      const idxMarcador = stdoutTotal.lastIndexOf("=== RESULTADO ===");
      const trecho =
        idxMarcador >= 0 ? stdoutTotal.substring(idxMarcador) : stdoutTotal;

      // Procura primeiro { e último } balanceado
      const idxAbre = trecho.indexOf("{");
      const idxFecha = trecho.lastIndexOf("}");
      if (idxAbre >= 0 && idxFecha > idxAbre) {
        const candidato = trecho.substring(idxAbre, idxFecha + 1);
        try {
          parsed = JSON.parse(candidato);
        } catch {
          // ignora
        }
      }

      if (parsed && typeof parsed === "object") {
        if (parsed.sucesso === true) {
          resolverUmaVez({
            sucesso: true,
            numero_guia: parsed.numero_guia,
            senha_autorizacao: parsed.senha_autorizacao ?? undefined,
            situacao: parsed.situacao ?? "APROVADO",
            observacao: parsed.observacao ?? undefined,
            comprovante_path: parsed.screenshot_comprovante_path ?? undefined,
            quantidade_solicitada: parsed.quantidade_solicitada ?? null,
            quantidade_autorizada: parsed.quantidade_autorizada ?? null,
            // Só o robô Casacaresc devolve: o executor usa só nesse plano.
            data_autorizacao: parsed.data_autorizacao ?? null,
            numero_operadora: parsed.numero_operadora ?? null,
            data_validade: parsed.data_validade ?? null,
            duracao_ms: parsed.duracao_ms ?? duracao,
          });
        } else {
          // ResultadoErro tem campos: etapa, erro_codigo, mensagem, screenshot_path
          resolverUmaVez({
            sucesso: false,
            erro_codigo: parsed.erro_codigo ?? "ERRO_DESCONHECIDO",
            erro_mensagem: parsed.mensagem ?? "(sem mensagem)",
            dump_screenshot_path: parsed.screenshot_path ?? undefined,
            duracao_ms: duracao,
          });
        }
        return;
      }

      // Fallback: não conseguiu parsear saída
      resolverUmaVez({
        sucesso: false,
        erro_codigo: code === 0 ? "RESULTADO_NAO_PARSEAVEL" : "ROBO_FALHOU",
        erro_mensagem:
          code === 0
            ? "Robô terminou mas não consegui ler o resultado JSON"
            : `Robô saiu com código ${code}. Stderr: ${stderrTotal.slice(-500)}`,
        duracao_ms: duracao,
      });
    });

    // Timeout
    timeoutHandle = setTimeout(() => {
      console.warn(`[${jobId}] Timeout, matando processo`);
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignora
      }
      resolverUmaVez({
        sucesso: false,
        erro_codigo: "TIMEOUT",
        erro_mensagem: `Robô demorou mais de ${Math.round(timeoutMs / 1000)}s. Encerrado.`,
        duracao_ms: Date.now() - inicioMs,
      });
    }, timeoutMs);
  });
}

// ============================================================================
// Atualização do job + criação da guia em caso de sucesso
// ============================================================================

async function atualizarJobComResultado(
  jobId: string,
  job: UnimedJob,
  resultado: ResultadoRobo
): Promise<void> {
  if (resultado.sucesso) {
    // Situação retornada pelo portal
    const emAnalise = resultado.situacao === "EM_ANALISE";
    const negada = resultado.situacao === "NEGADA";

    // Guia em `guias` recebe status diferente conforme situação retornada pelo portal
    //   APROVADO → guias.status = 'ativa' (uso normal)
    //   EM_ANALISE  → guias.status = 'em_analise' (aguardando aprovação Unimed)
    //   NEGADA      → guias.status = 'negada' (Unimed recusou)
    // Casacaresc (22/12/2026): o código da guia é o Nº Guia no Prestador. Sem
    // ele a guia não pode ser `ativa` (o banco recusa e ela sumia do CRM):
    // entra em análise com o recado para a recepção preencher o número.
    const guiaCasa = operadoraDoJob(job) === "casacaresc"
      ? guiaCasacarescDoResultado(resultado, negada)
      : null;

    const statusGuia: "ativa" | "em_analise" | "negada" = negada
      ? "negada"
      : emAnalise || guiaCasa?.forcarEmAnalise
        ? "em_analise"
        : "ativa";

    // Sessões da guia: o que a Unimed AUTORIZOU, não o que pedimos.
    //
    // Enquanto o pedido era sempre 5, autorização parcial quase não aparecia.
    // Com pedidos de 9-13 ela fica provável, e uma guia inflada faz o CRM
    // liberar sessão contra saldo que não existe na operadora.
    //
    // Sem leitura (guia em análise, por exemplo) cai para o pedido — é o que
    // se sabe no momento, e o cron de verificação revisita a guia depois.
    const autorizadoPeloPortal =
      typeof resultado.quantidade_autorizada === "number" && resultado.quantidade_autorizada > 0
        ? resultado.quantidade_autorizada
        : null;

    const sessoesAutorizadas = autorizadoPeloPortal ?? job.procedimento_quantidade;
    const autorizacaoParcial = autorizadoPeloPortal !== null
      && autorizadoPeloPortal < job.procedimento_quantidade;

    if (autorizacaoParcial) {
      console.warn(
        `[${jobId}] ⚠️ AUTORIZAÇÃO PARCIAL: pedimos ${job.procedimento_quantidade} sessões, ` +
          `a Unimed liberou ${autorizadoPeloPortal}. Guia ${resultado.numero_guia}.`
      );
    } else if (autorizadoPeloPortal === null && !negada) {
      console.log(
        `[${jobId}] Quantidade autorizada não veio na tela — gravando o pedido (${job.procedimento_quantidade}).`
      );
    }

    // data_emissao = data que foi preenchida no SGU (dia 1 ou hoje se últimos 7 dias)
    // mes_utilizacao = mês para o qual a guia vale (ex: 2026-08-01)
    //
    // O robô devolve os dois. Quando ele NÃO devolve, é sinal de que aquela
    // máquina está com código anterior a 10/08 — e aí o valor precisa ser
    // calculado aqui, pela MESMA regra, em vez de assumir "mês atual".
    //
    // O `|| mês atual` que existia aqui antes causou 673 guias com validade um
    // mês curta: toda renovação feita nos últimos 7 dias de um mês pertence ao
    // mês seguinte, e o padrão silencioso jogava para o mês corrente sem avisar
    // ninguém. Nunca troque isto por um valor "plausível" outra vez.
    const cicloRobo = resultado.mes_utilizacao && resultado.data_emissao_sgu;

    if (!cicloRobo) {
      // O adaptador do SC Saúde não devolve esses campos — o ciclo mensal da
      // Unimed (data de emissão no SGU, mês de utilização) não existe lá.
      // Mandar a colaboradora "atualizar a máquina" seria instrução errada.
      if (operadoraDoJob(job) !== "unimed") {
        console.log(
          `[${jobId}] ${operadoraDoJob(job)} não devolve ciclo mensal — calculando aqui pela regra da clínica.`
        );
      } else {
        console.error(
          `[${jobId}] ⚠️ O robô não devolveu mes_utilizacao/data_emissao_sgu. ` +
            `A máquina que executou está com código desatualizado (anterior a 10/08). ` +
            `Calculando aqui pela mesma regra, mas ATUALIZE aquela máquina.`
        );
      }
    }

    // Casacaresc: a guia nasce no dia em que foi autorizada (sem a regra de
    // "dia 1º / mês seguinte" da Unimed) e vale 60 dias corridos.
    const ehCasacaresc = operadoraDoJob(job) === "casacaresc";

    // Casacaresc: a data de autorização lida no recibo vence a de hoje.
    const dataAutCasa =
      ehCasacaresc && /^\d{4}-\d{2}-\d{2}$/.test(resultado.data_autorizacao ?? "")
        ? resultado.data_autorizacao!
        : null;

    const ciclo = cicloRobo
      ? { dataEmissao: resultado.data_emissao_sgu!, mesUtilizacao: resultado.mes_utilizacao! }
      : dataAutCasa
        ? { dataEmissao: dataAutCasa, mesUtilizacao: dataAutCasa.slice(0, 8) + "01" }
        : calcularCicloMensal(ehCasacaresc ? true : (job.is_primeira_guia ?? false), {
            unimed: operadoraDoJob(job) === "unimed",
          });

    const dataEmissao = ciclo.dataEmissao;
    const mesUtilizacao = ciclo.mesUtilizacao;

    // data_validade:
    //   Renovação:     dia 7 do mês seguinte ao mes_utilizacao
    //   Primeira guia: fim do mês seguinte ao mes_utilizacao + 7 dias
    //     Ex: primeira guia em 25/ago → mes_utilizacao=ago → validade = 07/out
    //     (cobre agosto + setembro inteiro + 7 dias em outubro)
    let dataValidade: string | undefined;
    if (!negada && ehCasacaresc) {
      // Validade lida no recibo; sem leitura, 60 dias da autorização (regra da operação).
      if (/^\d{4}-\d{2}-\d{2}$/.test(resultado.data_validade ?? "")) {
        dataValidade = resultado.data_validade!;
      } else {
        const v = new Date(dataEmissao + "T12:00:00");
        v.setDate(v.getDate() + 60);
        dataValidade = v.toISOString().slice(0, 10);
      }
    } else if (!negada) {
      const mesUtil = new Date(mesUtilizacao + "T12:00:00");
      if (job.is_primeira_guia) {
        const validadeDate = new Date(mesUtil.getFullYear(), mesUtil.getMonth() + 2, 7);
        dataValidade = validadeDate.toISOString().slice(0, 10);
      } else {
        const validadeDate = new Date(mesUtil.getFullYear(), mesUtil.getMonth() + 1, 7);
        dataValidade = validadeDate.toISOString().slice(0, 10);
      }
    }

    const { data: novaGuia, error: guiaErr } = await supabase
      .from("guias")
      .insert({
        // Casacaresc: o código da guia é o Nº Guia no Prestador (decisão da
        // gestão, 22/12/2026), o mesmo que a checagem de 4h pesquisa no portal.
        codigo_guia: guiaCasa ? guiaCasa.codigo : resultado.numero_guia || null,
        paciente_id: job.paciente_id,
        medico_id: job.medico_id_snapshot,
        plano_saude_id: job.plano_saude_id_snapshot,
        // Dono da guia (migration 338 do CRM): o psicólogo para quem ela foi
        // pedida — o mesmo do "Profissional Executante" no portal. A
        // distribuição no CRM prefere a guia do psicólogo da sessão; sem isto a
        // guia nascia sem dono e a sessão de outra psicóloga podia consumi-la.
        // Exige a coluna guias.psicologo_executante_id (já em produção).
        psicologo_executante_id: job.psicologo_executante_id ?? null,
        // Com qual código a Unimed autorizou (migration 436 do CRM): é o que
        // decide até quando a guia ABA executa. Só Unimed — nos outros planos o
        // job traz o código da Unimed, que não é o da guia.
        ...(operadoraDoJob(job) === "unimed" ? { codigo_procedimento: job.procedimento_codigo } : {}),
        sessoes_autorizadas: sessoesAutorizadas,
        sessoes_executadas: 0,
        data_emissao: dataEmissao,
        mes_utilizacao: mesUtilizacao,
        ...(dataValidade ? { data_validade: dataValidade } : {}),
        status: statusGuia,
        // A observação do robô vem primeiro: hoje ela é o recado da guia em
        // análise do SC Saúde, que é o único jeito de quem abrir a guia no CRM
        // saber que falta a auditoria decidir e onde achá-la no portal.
        ...(guiaCasa && (guiaCasa.notas.length || resultado.observacao)
          ? { observacoes: [...guiaCasa.notas, resultado.observacao].filter(Boolean).join("\n") }
          : resultado.observacao
          ? { observacoes: resultado.observacao }
          : negada
            ? { observacoes: "Guia negada automaticamente pelo portal Unimed" }
            : autorizacaoParcial
              ? {
                  observacoes:
                    `Autorização parcial: pedimos ${job.procedimento_quantidade} sessões, ` +
                    `a Unimed liberou ${autorizadoPeloPortal}.`,
                }
              : {}),
      })
      .select("id")
      .maybeSingle();

    // `.select().maybeSingle()` pode voltar sem linha mesmo com o insert tendo
    // funcionado. Quando isso acontece, a guia existe mas o job fica com
    // guia_id nulo — e o gatilho do CRM que tipa a guia (trg_marcar_guia_robo)
    // só dispara no UPDATE que preenche guia_id. Resultado: guia nasce com o
    // tipo default (psicoterapia) e uma sessão de ABA não pode consumi-la.
    //
    // Havia 28 jobs nessa situação, 6 deles com guia existente no CRM.
    // Recupera o id pelo código da guia antes de desistir.
    let guiaId: string | null = novaGuia?.id ?? null;

    if (!guiaErr && !guiaId && resultado.numero_guia) {
      const { data: recuperada } = await supabase
        .from("guias")
        .select("id")
        .eq("codigo_guia", resultado.numero_guia)
        .eq("paciente_id", job.paciente_id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      guiaId = recuperada?.id ?? null;

      if (guiaId) {
        console.log(`[${jobId}] guia_id recuperado por codigo_guia: ${guiaId}`);
      } else {
        console.error(
          `[${jobId}] ⚠️ Guia ${resultado.numero_guia} ficou sem guia_id no job. ` +
            `A guia NÃO será tipada pelo CRM e vai herdar o tipo default — ` +
            `procedimento era ${job.procedimento_codigo} (${job.procedimento_categoria}).`
        );
      }
    }

    // Status do job:
    //   negado             → guia gerada mas Unimed negou
    //   sucesso_em_analise → guia gerada mas portal indicou "Em estudo/análise"
    //   sucesso            → guia autorizada normalmente
    const statusJob: "sucesso" | "sucesso_em_analise" | "negado" = negada
      ? "negado"
      : emAnalise
        ? "sucesso_em_analise"
        : "sucesso";

    if (guiaErr) {
      console.error(`[${jobId}] Erro ao criar guia em \`guias\`:`, guiaErr.message);
      // Marca job como sucesso mesmo assim pra não perder o número.
      await supabase
        .from("unimed_aprovacao_jobs")
        .update({
          status: statusJob,
          numero_guia_unimed: resultado.numero_guia ?? null,
          senha_autorizacao: resultado.senha_autorizacao ?? null,
          situacao_unimed: resultado.situacao ?? null,
          erro_codigo: "GUIA_DB_ERRO",
          erro_mensagem: `Guia gerada na Unimed mas falhou criar no CRM: ${guiaErr.message}`,
          concluido_em: new Date().toISOString(),
          duracao_ms: resultado.duracao_ms,
        })
        .eq("id", jobId);
      return;
    }

    await supabase
      .from("unimed_aprovacao_jobs")
      .update({
        status: statusJob,
        guia_id: guiaId,
        numero_guia_unimed: resultado.numero_guia ?? null,
        senha_autorizacao: resultado.senha_autorizacao ?? null,
        situacao_unimed: resultado.situacao ?? null,
        comprovante_path: resultado.comprovante_path ?? null,
        // Job segue como sucesso — a guia existe. A mensagem é para a recepção
        // ver na tela que o saldo é menor do que o pedido, ou que a guia foi
        // para análise e precisa de acompanhamento.
        ...(resultado.observacao
          ? { erro_mensagem: resultado.observacao }
          : {}),
        ...(autorizacaoParcial
          ? {
              erro_mensagem:
                `Autorização parcial: pedimos ${job.procedimento_quantidade} sessões, ` +
                `a Unimed liberou ${autorizadoPeloPortal}. Guia criada com o autorizado.`,
            }
          : {}),
        // Casacaresc autorizada sem número: a tela do CRM mostra o que fazer.
        ...(guiaCasa?.erroCodigo
          ? { erro_codigo: guiaCasa.erroCodigo, erro_mensagem: guiaCasa.notas[0] }
          : {}),
        concluido_em: new Date().toISOString(),
        duracao_ms: resultado.duracao_ms,
      })
      .eq("id", jobId);

    // Sobe o comprovante para o CRM. Antes ficava só no disco da máquina que
    // rodou o job, e a coluna PROTOCOLO da tela de guias aparecia vazia — a
    // equipe subia à mão depois (só 20% das guias do robô tinham protocolo).
    await subirProtocolo(jobId, guiaId, resultado.comprovante_path ?? null);

    if (negada) {
      console.log(
        `[${jobId}] ❌ Guia ${resultado.numero_guia} NEGADA pela Unimed.`
      );
    } else if (emAnalise) {
      console.log(
        `[${jobId}] ⚠ Sucesso EM ANÁLISE. Guia ${resultado.numero_guia} aguarda aprovação manual da Unimed.`
      );
    } else {
      console.log(`[${jobId}] ✅ Sucesso. Guia ${resultado.numero_guia} autorizada.`);
    }
  } else {
    // Restrição administrativa: status especial para monitoramento
    const statusJob = resultado.erro_codigo === "BENEFICIARIO_RESTRICAO" ? "restricao" : "falhou";

    await supabase
      .from("unimed_aprovacao_jobs")
      .update({
        status: statusJob,
        erro_codigo: resultado.erro_codigo ?? "ERRO_DESCONHECIDO",
        erro_mensagem: resultado.erro_mensagem ?? "(sem mensagem)",
        dump_html_path: resultado.dump_html_path ?? null,
        dump_screenshot_path: resultado.dump_screenshot_path ?? null,
        concluido_em: new Date().toISOString(),
        duracao_ms: resultado.duracao_ms,
      })
      .eq("id", jobId);

    console.log(
      `[${jobId}] ${statusJob === "restricao" ? "⚠️ Restrição" : "❌ Falhou"}: ${resultado.erro_codigo} - ${resultado.erro_mensagem}`
    );
  }
}
