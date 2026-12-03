import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { ErroGeap } from "./tipos";

dotenv.config();

export interface ConfigGeap {
  senha: string;
  urlLogin: string;
  headless: boolean;
  screenshotDir: string;
  /** Tempo máximo de cada passo inteiro (login, criar guia...). */
  passoTimeoutMs: number;
  /** Espera de um clique/campo. */
  acaoTimeoutMs: number;
  navegacaoTimeoutMs: number;
  /** Espera depois de cada campo para o recarregamento (postback) do portal. */
  postbackTimeoutMs: number;
  /** Modo ensaio: grava o HTML de cada tela aqui. Null fora do ensaio. */
  dumpTelasDir: string | null;
}

/**
 * Configuração do robô GEAP. Só ele exige GEAP_SENHA: sem ela os outros robôs
 * seguem funcionando e este recusa com mensagem legível no passo "login".
 */
export function carregarConfigGeap(opcoes: { ensaio?: boolean; dumpTelasDir?: string } = {}): ConfigGeap {
  if (senhaComCerquilhaSemAspas(path.resolve(".env"))) {
    throw new ErroGeap(
      "login",
      'A GEAP_SENHA no .env tem "#" e está sem aspas: o robô lê só até antes do "#". Coloque a senha entre aspas, ex.: GEAP_SENHA="sua#senha".'
    );
  }
  const senha = (process.env.GEAP_SENHA ?? "").trim();
  if (!senha) {
    throw new ErroGeap(
      "login",
      "GEAP_SENHA não está preenchida no .env deste computador. Sem ela o robô não entra no portal da GEAP."
    );
  }
  return {
    senha,
    urlLogin: process.env.GEAP_URL || "https://sisgeap.geap.com.br/portalprestador",
    // Ensaio é sempre visível: é para olhar o preenchimento.
    headless: opcoes.ensaio ? false : process.env.HEADLESS === "true",
    screenshotDir: process.env.SCREENSHOT_DIR || "./screenshots",
    passoTimeoutMs: parseInt(process.env.GEAP_PASSO_TIMEOUT_MS || "300000", 10),
    acaoTimeoutMs: parseInt(process.env.GEAP_ACAO_TIMEOUT_MS || "20000", 10),
    navegacaoTimeoutMs: parseInt(process.env.GEAP_NAVEGACAO_TIMEOUT_MS || "60000", 10),
    postbackTimeoutMs: parseInt(process.env.GEAP_POSTBACK_TIMEOUT_MS || "15000", 10),
    dumpTelasDir: opcoes.dumpTelasDir ?? null,
  };
}

/**
 * O dotenv corta o valor sem aspas no "#" (comentário). A senha da GEAP tem
 * "#": sem aspas o portal recebe a senha incompleta e só diz que não aceitou.
 */
export function senhaComCerquilhaSemAspas(arquivoEnv: string): boolean {
  let texto = "";
  try {
    texto = fs.readFileSync(arquivoEnv, "utf-8");
  } catch {
    return false;
  }
  return linhaSenhaSemAspasComCerquilha(texto);
}

export function linhaSenhaSemAspasComCerquilha(textoEnv: string): boolean {
  const linha = textoEnv.split(/\r?\n/).find(l => /^\s*GEAP_SENHA\s*=/.test(l));
  if (!linha) return false;
  const valor = linha.replace(/^\s*GEAP_SENHA\s*=\s*/, "");
  if (/^["'`]/.test(valor)) return false;
  return valor.includes("#");
}
