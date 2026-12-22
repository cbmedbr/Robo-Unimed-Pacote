// =============================================================================
// Data de realização no plano (22/12/2026, migration 442 do CRM)
// =============================================================================
// Quando o psicólogo atendeu em outro dia e não mudou a agenda, a equipe troca
// no CRM a data que vai para o portal (até 30 dias da agenda, nunca depois de
// hoje; o banco do CRM recusa o job fora disso). O robô grava no portal a data
// trocada; o CRM continua com a data da agenda em data_execucao.
// =============================================================================

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const MEIA_NOITE_UTC = /^\d{4}-\d{2}-\d{2}T00:00(?::00(?:\.\d+)?)?(?:Z|[+-]00:00)$/;

/** Formato aceito para a data no plano: 'YYYY-MM-DD' ou vazio. */
export function dataPlanoValida(valor: unknown): boolean {
  return valor === undefined || valor === null || valor === "" || (typeof valor === "string" && DIA.test(valor));
}

/**
 * O que o robô recebe em `data_execucao`: a data da agenda, ou a do plano com
 * o MESMO horário da agenda (hora local deste PC, como o robô lê). Agenda só
 * com o dia (ou meia-noite UTC, que o robô trata como dia) → só o dia.
 */
export function dataExecucaoParaPortal(dataAgenda: string, dataPlano?: string | null): string {
  if (!dataPlano) return dataAgenda;
  if (!DIA.test(dataPlano)) throw new Error(`data_realizacao_plano inválida: "${dataPlano}"`);
  if (!dataAgenda || DIA.test(dataAgenda) || MEIA_NOITE_UTC.test(dataAgenda)) return dataPlano;
  const d = new Date(dataAgenda);
  if (Number.isNaN(d.getTime())) return dataPlano;
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${dataPlano}T${hh}:${mi}:00`;
}
