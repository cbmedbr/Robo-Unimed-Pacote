// config.ts — carrega e valida variáveis de ambiente

import "dotenv/config";
import { readFileSync } from "node:fs";

// A senha da GEAP tem "#". Sem aspas no .env o dotenv corta no "#" e o portal
// recusa o login sem dizer por quê. Só avisa: os outros robôs não dependem dela.
try {
  const linha = readFileSync(".env", "utf-8").split(/\r?\n/).find((l) => /^\s*GEAP_SENHA\s*=/.test(l));
  const valor = (linha ?? "").replace(/^\s*GEAP_SENHA\s*=\s*/, "");
  if (valor && !/^["'`]/.test(valor) && valor.includes("#")) {
    console.warn('\n⚠️  GEAP_SENHA no .env tem "#" e está sem aspas: coloque entre aspas, ex.: GEAP_SENHA="sua#senha"\n');
  }
} catch {
  // sem .env legível: o resto da validação avisa
}

function obrigatorio(nome: string): string {
  const v = process.env[nome];
  if (!v) {
    console.error(`\n❌ Variável de ambiente obrigatória ausente: ${nome}`);
    console.error(`   Verifique seu arquivo .env\n`);
    process.exit(1);
  }
  return v;
}

function opcional(nome: string, padrao: string): string {
  return process.env[nome] ?? padrao;
}

export const config = {
  supabaseUrl: obrigatorio("SUPABASE_URL"),
  supabaseServiceRoleKey: obrigatorio("SUPABASE_SERVICE_ROLE_KEY"),
  unimedUsuario: obrigatorio("UNIMED_USUARIO"),
  unimedSenha: obrigatorio("UNIMED_SENHA"),

  // ---------------------------------------------------------------------
  // SC Saúde — desligado por padrão
  //
  // O `iniciar.bat` puxa da main automaticamente, então manter o código numa
  // branch não protegeria ninguém: no instante do merge, todas as máquinas
  // recebem. O isolamento é em tempo de execução — só a máquina com
  // SCSAUDE_HABILITADO=true no .env aceita job de SC Saúde.
  //
  // As credenciais são opcionais de propósito: a máquina que não opera SC
  // Saúde não precisa tê-las, e o servidor não deve recusar a subir por isso.
  // ---------------------------------------------------------------------
  scsaudeHabilitado: opcional("SCSAUDE_HABILITADO", "false") === "true",
  scsaudeUsuario: process.env.SCSAUDE_USUARIO ?? "",
  scsaudeSenha: process.env.SCSAUDE_SENHA ?? "",
  roboCaminho: obrigatorio("ROBO_CAMINHO"),
  roboTimeoutMs: parseInt(opcional("ROBO_TIMEOUT_MS", "180000"), 10),

  // O SC Saúde para e espera a pessoa conferir antes de emitir, então o job
  // dura o tempo de alguém ler a tela com calma. Com os 3 minutos da Unimed o
  // servidor mataria o robô no meio da conferência, fechando a janela com a
  // guia preenchida na frente da pessoa. 25 minutos cobre a espera de 15 do
  // robô mais o tempo de preencher.
  scsaudeTimeoutMs: parseInt(opcional("SCSAUDE_TIMEOUT_MS", "1500000"), 10),
  // Casacaresc: mesmo motivo do SC Saúde, o robô espera a pessoa conferir
  // (15 min no robô) antes de autorizar. 25 min cobre a espera + preencher.
  casacarescTimeoutMs: parseInt(opcional("CASACARESC_TIMEOUT_MS", "1500000"), 10),
  // GEAP (execução SP/SADT): a senha é opcional de propósito. Máquina sem ela
  // sobe normal e os outros robôs seguem iguais; só o job GEAP recusa, com a
  // mensagem no passo "login". O código de acesso (20055633) é fixo no robô.
  geapSenha: (process.env.GEAP_SENHA ?? "").trim(),
  // Execução GEAP faz 8 passos no portal (guia, lote, envio, recibo, anexo),
  // cada um com tempo máximo próprio no robô. 30 min cobre o caminho inteiro.
  geapTimeoutMs: parseInt(opcional("GEAP_TIMEOUT_MS", "1800000"), 10),
  // Execução CASACARESC (SP/SADT): login, pesquisa, 5 telas, salvar e anexo. O
  // login pode esperar uma pessoa resolver 2 fatores/captcha (até 7 min).
  casacarescExecTimeoutMs: parseInt(opcional("CASACARESC_EXEC_TIMEOUT_MS", "2400000"), 10),
  // Checagem automática das guias em análise (cron de 4h, entra no portal da
  // Unimed). Padrão ligado: os PCs da recepção não mudam nada. Com "false" o
  // cron não inicia — PC de teste sem senha real da Unimed não pode tentar
  // entrar no portal (bloquearia a conta).
  verificacaoAutomatica: opcional("VERIFICACAO_AUTOMATICA", "true") !== "false",
  // PC que só roda o robô GEAP (ex.: o de teste). Padrão desligado: a recepção
  // não muda nada. Com "true": pula a checagem da versão da senha da Unimed e
  // recusa as rotas dos robôs Unimed, SC Saúde e Casacaresc, para nenhum clique
  // no CRM tentar entrar num portal com senha falsa.
  somenteGeap: opcional("SOMENTE_GEAP", "false") === "true",
  roboHeadless: opcional("ROBO_HEADLESS", "false") === "true",
  port: parseInt(opcional("PORT", "9876"), 10),
  corsOrigins: opcional("CORS_ORIGINS", "*").split(",").map((s) => s.trim()),
};
