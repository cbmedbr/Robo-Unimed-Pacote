import { operadoraDoJob } from "./operadora.js";
import type { UnimedJob } from "./types.js";

/**
 * Código da Terapia ABA na Unimed (virada de 2027). Espelho de
 * `unimed-mvp-final/src/utils/codigoAba.ts` — lá está a regra explicada.
 *
 * Só a Unimed: SC Saúde e Casacaresc recebem no job o código antigo e o servidor
 * traduz para o delas.
 */
export const CODIGO_ABA_ANTIGO = "2250005103";
export const CODIGO_ABA_NOVO = "2250005286";

export function codigoAbaAntigoEncerrado(agora: Date = new Date()): boolean {
  return agora.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) >= "2027-01-01";
}

export const MSG_EXECUCAO_CODIGO_ANTIGO =
  `Esta guia é do código ABA antigo (${CODIGO_ABA_ANTIGO}), que a Unimed só aceitou até 31/12/2026. ` +
  `Use uma guia com o código novo (${CODIGO_ABA_NOVO}).`;

/** Motivo para não pedir esta guia hoje, ou null. */
export function recusaDoPedido(
  job: Pick<UnimedJob, "plano_saude_nome_snapshot" | "procedimento_codigo">,
  agora: Date = new Date()
): string | null {
  if (job.procedimento_codigo !== CODIGO_ABA_ANTIGO) return null;
  if (operadoraDoJob(job) !== "unimed" || !codigoAbaAntigoEncerrado(agora)) return null;
  return (
    `A Unimed não autoriza mais o código ABA antigo (${CODIGO_ABA_ANTIGO}) desde 01/01/2027. ` +
    `Peça a guia de novo pelo CRM, com o código novo (${CODIGO_ABA_NOVO}).`
  );
}

/** Motivo para não executar esta guia hoje, ou null. */
export function recusaDaExecucao(
  guia: { tipo_procedimento?: string | null; codigo_procedimento?: string | null } | null,
  agora: Date = new Date()
): string | null {
  const antiga = guia?.tipo_procedimento === "aba" && guia.codigo_procedimento === CODIGO_ABA_ANTIGO;
  return antiga && codigoAbaAntigoEncerrado(agora) ? MSG_EXECUCAO_CODIGO_ANTIGO : null;
}
