/**
 * Espelho da regra de ciclo mensal do robô (`unimed-mvp-final/src/utils/ciclo.ts`).
 *
 * Renovação criada nos ÚLTIMOS 7 DIAS de um mês pertence ao mês SEGUINTE —
 * é a renovação antecipada da competência que vem. Fora dessa janela, a guia
 * é do mês corrente e a data de emissão vai para o dia 1º.
 *
 * Para a Unimed é só rede de segurança, para máquinas com o robô desatualizado:
 * a fonte da verdade continua sendo o robô, que sabe a hora real em que falou
 * com o portal. O SC Saúde não devolve ciclo e usa sempre esta conta.
 */

// Só UNIMED. Dezembro de 2026: o pedido de janeiro abre no dia 21 (Natal e
// Ano-novo). Mudou aqui, mude no robô e no CRM (`src/lib/sessoesParaAutorizar.js`).
const ABERTURA_ANTECIPADA_UNIMED = [{ ano: 2026, mes: 11, dia: 21 }];

export function calcularCicloMensal(
  isPrimeiraGuia: boolean,
  { unimed, hoje = new Date() }: { unimed: boolean; hoje?: Date }
): { dataEmissao: string; mesUtilizacao: string } {
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  const ultimoDia = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate();
  const abriuAntes =
    unimed &&
    ABERTURA_ANTECIPADA_UNIMED.some(
      (a) => a.ano === hoje.getFullYear() && a.mes === hoje.getMonth() && hoje.getDate() >= a.dia
    );
  const ehProximoMes = abriuAntes || ultimoDia - hoje.getDate() < 7;

  if (isPrimeiraGuia) {
    return {
      dataEmissao: iso(hoje),
      mesUtilizacao: iso(new Date(hoje.getFullYear(), hoje.getMonth(), 1)),
    };
  }

  if (ehProximoMes) {
    return {
      dataEmissao: iso(hoje),
      mesUtilizacao: iso(new Date(hoje.getFullYear(), hoje.getMonth() + 1, 1)),
    };
  }

  const primeiroDia = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
  return { dataEmissao: iso(primeiroDia), mesUtilizacao: iso(primeiroDia) };
}
