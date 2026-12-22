// Passada ÚNICA, só leitura no portal, para guias Casacaresc antigas sem senha no CRM.
//   npm run casacaresc:passada-senhas              -> modo "só mostrar": lê o portal, NÃO grava no banco
//   npm run casacaresc:passada-senhas -- --gravar  -> grava no banco o que a leitura anterior achou
// No portal: pesquisa (consultar_guia), marca a caixinha, clica em Detalhes e lê a Senha.
// Nunca clica em Gerar Cobrança, Editar, Cancelar, Incluir Anexo nem Salvar.
// A leitura fica em passada-senhas-resultado.json (fora do git: tem senhas). Não imprime senhas.
// Python: usa o do preparar.bat; PYTHON_CASACARESC aponta outro, se precisar.
import { spawn } from "node:child_process";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { supabase } from "./supabase.js";
import { pythonCasacaresc } from "./casacaresc-job.js";
import { atualizacaoDoJob, resumoDaLeitura, type ResultadoLeitura } from "./casacaresc-passada-regras.js";

const PASTA_ROBO = path.resolve(import.meta.dirname, "..", "..", "robo-casacaresc");
const ARQ_RESULTADO = path.resolve(import.meta.dirname, "..", "passada-senhas-resultado.json");
// Plano Casacaresc no CRM (o nome do plano no job pode variar; o id não).
const PLANO_CASACARESC = "6fdec243-94aa-48d3-a3ac-6694e6fa3621";
const gravar = process.argv.includes("--gravar");

async function jobsSemSenha() {
  const { data, error } = await supabase
    .from("unimed_aprovacao_jobs")
    .select("id, numero_guia_unimed, senha_autorizacao, validade_senha, created_at")
    .eq("plano_saude_id_snapshot", PLANO_CASACARESC)
    .in("status", ["sucesso", "sucesso_em_analise"])
    .not("numero_guia_unimed", "is", null);
  if (error) throw new Error(error.message);
  return (data ?? []).filter((j: any) => !String(j.senha_autorizacao ?? "").trim());
}

function lerPortal(entrada: string): Promise<ResultadoLeitura[]> {
  return new Promise((resolve, reject) => {
    const env = process.env.PYTHON_CASACARESC;
    const py = env ? { cmd: env, args: [] as string[] } : pythonCasacaresc();
    if (!py) return reject(new Error("Sem Python neste PC."));
    let saida = "";
    const proc = spawn(py.cmd, [...py.args, "-u", path.join(PASTA_ROBO, "robo.py"), "--ler-senhas", entrada], {
      cwd: PASTA_ROBO,
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    });
    proc.stdout.on("data", (c) => {
      const t = c.toString();
      saida += t;
      // só o andamento (sem números de guia nem senhas)
      for (const l of t.split(/\r?\n/)) if (/^\[?[\d:\] ]*Guia \d+\/\d+/.test(l) || /Login ok/.test(l)) console.log(l.replace(/\d{6,}/g, "#"));
    });
    proc.stderr.on("data", () => {});
    proc.on("error", reject);
    proc.on("close", () => {
      const i = saida.lastIndexOf("=== RESULTADO ===");
      try {
        const trecho = saida.substring(i);
        resolve(JSON.parse(trecho.substring(trecho.indexOf("{"), trecho.lastIndexOf("}") + 1)).resultados ?? []);
      } catch {
        reject(new Error("Não consegui ler o resultado do robô."));
      }
    });
  });
}

if (!gravar) {
  const jobs = await jobsSemSenha();
  console.log(`Jobs Casacaresc (sucesso/em análise) com senha vazia: ${jobs.length}`);
  const entrada = path.join(PASTA_ROBO, "resultados", "passada-entrada-tmp.json");
  await fs.mkdir(path.dirname(entrada), { recursive: true });
  await fs.writeFile(
    entrada,
    JSON.stringify({ guias: jobs.map((j: any) => ({ job_id: j.id, numero_prestador: String(j.numero_guia_unimed), data_solicitacao: String(j.created_at).slice(0, 10) })) })
  );
  const lidos = await lerPortal(entrada);
  await fs.writeFile(ARQ_RESULTADO, JSON.stringify(lidos));
  await fs.rm(entrada, { force: true });
  const r = resumoDaLeitura(lidos);
  console.log(`MODO SÓ MOSTRAR (nada foi gravado): ${r.total} guias consultadas, ${r.achadas} achadas no portal, ${r.senhasLidas} senhas lidas.`);
  console.log("Para gravar: npm run casacaresc:passada-senhas -- --gravar");
} else {
  if (!existsSync(ARQ_RESULTADO)) throw new Error("Rode primeiro o modo só mostrar.");
  const lidos: ResultadoLeitura[] = JSON.parse(await fs.readFile(ARQ_RESULTADO, "utf8"));
  let gravadas = 0;
  for (const l of lidos) {
    const { data: atual } = await supabase.from("unimed_aprovacao_jobs").select("id, senha_autorizacao, validade_senha").eq("id", l.job_id).maybeSingle();
    if (!atual) continue;
    const upd = atualizacaoDoJob(atual as any, l);
    if (!upd) continue;
    // só grava se continua vazio (filtro no próprio update)
    const { error } = await supabase.from("unimed_aprovacao_jobs").update(upd).eq("id", l.job_id).or("senha_autorizacao.is.null,senha_autorizacao.eq.");
    if (!error) gravadas++;
  }
  console.log(`Gravadas: ${gravadas} de ${lidos.length} guias.`);
}
process.exit(0);
