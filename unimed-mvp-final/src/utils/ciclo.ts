/**
 * Ciclo mensal da RENOVAÇÃO da Unimed: a guia pedida hoje é deste mês ou do
 * mês que vem?
 *
 * Regra: nos últimos 7 dias do mês a guia já é a do mês seguinte. Fora disso, é
 * do mês corrente e a emissão vai para o dia 1º.
 *
 * Esta conta estava escrita em três lugares (data no SGU, mês de utilização e
 * "Data do Atendimento" na finalização). Eles PRECISAM concordar: se um virar o
 * mês e o outro não, a guia sai com datas que se contradizem.
 *
 * O CRM tem a mesma regra e a mesma exceção em `src/lib/sessoesParaAutorizar.js`,
 * e o servidor local em `servidor-local/src/ciclo.ts`. Mudou aqui, mude lá.
 */

// Exceções combinadas com a gestão. Dezembro de 2026: o pedido de janeiro abre
// no dia 21, por causa do Natal e do Ano-novo. `mes` é o de Date (0 = janeiro).
const ABERTURA_ANTECIPADA = [{ ano: 2026, mes: 11, dia: 21 }];

export function diasAteFimDoMes(hoje: Date): number {
  return new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate() - hoje.getDate();
}

export function renovacaoEhDoMesSeguinte(hoje: Date): boolean {
  const abriuAntes = ABERTURA_ANTECIPADA.some(
    (a) => a.ano === hoje.getFullYear() && a.mes === hoje.getMonth() && hoje.getDate() >= a.dia
  );
  return abriuAntes || diasAteFimDoMes(hoje) < 7;
}
