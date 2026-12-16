/**
 * Código da Terapia ABA na Unimed (virada de 2027).
 *
 *   antigo 2250005103 — executa e autoriza até 31/12/2026
 *   novo   2250005286 — já aceito em dezembro/2026; único a partir de 01/01/2027
 *
 * Vale a data em que se executa, não a da sessão: sessão de dezembro executada
 * em janeiro com guia do código antigo também é barrada. Regra da gestão.
 *
 * Espelhos: `servidor-local/src/codigoAba.ts`, `src/lib/codigoAbaUnimed.js` (CRM)
 * e a migration 436. Mudou aqui, mude lá.
 */

export const CODIGO_ABA_ANTIGO = "2250005103";
export const CODIGO_ABA_NOVO = "2250005286";

export function codigoAbaAntigoEncerrado(agora: Date = new Date()): boolean {
  return agora.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) >= "2027-01-01";
}

/** Os números com cara de código num texto, sem pontuação ("22.50.005-103" → "2250005103"). */
function codigosNoTexto(texto: string): string[] {
  return (texto.match(/\d[\d.\-]{6,}\d/g) ?? []).map((t) => t.replace(/\D/g, ""));
}

/**
 * Qual código ABA a tela da guia mostra. O portal pode escrever sem a tabela
 * ("50005103"). Se os dois aparecerem, vale o novo: na dúvida não se barra aqui,
 * porque o CRM e o banco já conferiram o código da guia pedida.
 */
export function codigoAbaNaTela(textos: string[]): "antigo" | "novo" | null {
  const codigos = new Set(textos.flatMap(codigosNoTexto));
  const tem = (codigo: string) => codigos.has(codigo) || codigos.has(codigo.slice(2));
  if (tem(CODIGO_ABA_NOVO)) return "novo";
  return tem(CODIGO_ABA_ANTIGO) ? "antigo" : null;
}
