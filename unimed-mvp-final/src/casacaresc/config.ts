import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { ErroCasacaresc } from "./tipos";
import { linhaComCerquilhaSemAspas } from "./regras";

dotenv.config();
// A senha fica no servidor-local/.env (o mesmo que o servidor usa): o ensaio, que roda
// da pasta do robô, também precisa enxergá-la. Não sobrescreve o que já veio do ambiente.
dotenv.config({ path: path.resolve(__dirname, "..", "..", "..", "servidor-local", ".env") });

export interface ConfigCasacaresc {
  email: string;
  senha: string;
  urlLogin: string;
  headless: boolean;
  screenshotDir: string;
  /** Tempo máximo de cada passo inteiro. */
  passoTimeoutMs: number;
  /** Tempo máximo do login (inclui esperar uma pessoa resolver 2 fatores/captcha). */
  loginTimeoutMs: number;
  acaoTimeoutMs: number;
  navegacaoTimeoutMs: number;
  /** Espera depois de cada campo para o recarregamento do portal. */
  postbackTimeoutMs: number;
  /** Modo ensaio: grava o HTML de cada tela aqui. Null fora do ensaio. */
  dumpTelasDir: string | null;
}

/** .env do robô Python da Casacaresc (onde o preparar.bat grava a senha neste PC). */
export const ENV_ROBO_PYTHON = path.resolve(__dirname, "..", "..", "..", "robo-casacaresc", ".env");

/**
 * Credenciais do portal Benner Conecta: as MESMAS do robô de autorização.
 * Ordem: CASACARESC_EMAIL / CASACARESC_SENHA do ambiente (servidor-local/.env),
 * senão EMAIL / SENHA do robo-casacaresc/.env. A senha nunca vai para log.
 */
export function lerCredenciais(env: NodeJS.ProcessEnv = process.env): { email: string; senha: string; semAspas: boolean } {
  let email = (env.CASACARESC_EMAIL ?? "").trim();
  let senha = (env.CASACARESC_SENHA ?? "").trim();
  let semAspas = false;
  if (fs.existsSync(ENV_ROBO_PYTHON)) {
    const texto = fs.readFileSync(ENV_ROBO_PYTHON, "utf-8");
    const doArquivo = dotenv.parse(texto);
    if (!email) email = (doArquivo.EMAIL ?? "").trim();
    if (!senha) {
      senha = (doArquivo.SENHA ?? "").trim();
      semAspas = linhaComCerquilhaSemAspas(texto, "SENHA");
    }
  }
  if (!email) email = "clinica@lucianonoceti.com.br";
  return { email, senha, semAspas };
}

export function carregarConfigCasacaresc(opcoes: { ensaio?: boolean; dumpTelasDir?: string } = {}): ConfigCasacaresc {
  const { email, senha, semAspas } = lerCredenciais();
  if (semAspas) {
    throw new ErroCasacaresc(
      "login",
      'A SENHA no robo-casacaresc/.env tem "#" e está sem aspas: o robô lê só até antes do "#". Coloque a senha entre aspas.'
    );
  }
  if (!senha) {
    throw new ErroCasacaresc(
      "login",
      "Este computador não tem a senha do portal Casacaresc (CASACARESC_SENHA no servidor-local/.env ou SENHA no robo-casacaresc/.env). Sem ela o robô não entra no portal."
    );
  }
  return {
    email,
    senha,
    urlLogin: process.env.CASACARESC_URL || "https://portalconectasaude.com.br/Account/Login",
    // Ensaio é sempre visível: é para olhar o preenchimento.
    headless: opcoes.ensaio ? false : process.env.HEADLESS === "true",
    screenshotDir: process.env.SCREENSHOT_DIR || "./screenshots",
    passoTimeoutMs: parseInt(process.env.CASACARESC_PASSO_TIMEOUT_MS || "300000", 10),
    loginTimeoutMs: parseInt(process.env.CASACARESC_LOGIN_TIMEOUT_MS || "420000", 10),
    acaoTimeoutMs: parseInt(process.env.CASACARESC_ACAO_TIMEOUT_MS || "20000", 10),
    navegacaoTimeoutMs: parseInt(process.env.CASACARESC_NAVEGACAO_TIMEOUT_MS || "60000", 10),
    postbackTimeoutMs: parseInt(process.env.CASACARESC_POSTBACK_TIMEOUT_MS || "15000", 10),
    dumpTelasDir: opcoes.dumpTelasDir ?? null,
  };
}
