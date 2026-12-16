import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularCicloMensal } from "./ciclo.js";

const em = (ano: number, mes: number, d: number) => new Date(ano, mes - 1, d, 10);

test("Unimed: em 21/12/2026 a renovação já é de janeiro, emitida no dia", () => {
  assert.deepEqual(calcularCicloMensal(false, { unimed: true, hoje: em(2026, 12, 21) }), {
    dataEmissao: "2026-12-21",
    mesUtilizacao: "2027-01-01",
  });
  assert.deepEqual(calcularCicloMensal(false, { unimed: true, hoje: em(2026, 12, 20) }), {
    dataEmissao: "2026-12-01",
    mesUtilizacao: "2026-12-01",
  });
});

test("SC Saúde não antecipa: 21/12 ainda é dezembro, 25/12 já é janeiro", () => {
  assert.equal(calcularCicloMensal(false, { unimed: false, hoje: em(2026, 12, 21) }).mesUtilizacao, "2026-12-01");
  assert.equal(calcularCicloMensal(false, { unimed: false, hoje: em(2026, 12, 25) }).mesUtilizacao, "2027-01-01");
});

test("primeira guia vale do dia em que foi pedida, no mês corrente", () => {
  assert.deepEqual(calcularCicloMensal(true, { unimed: true, hoje: em(2026, 12, 21) }), {
    dataEmissao: "2026-12-21",
    mesUtilizacao: "2026-12-01",
  });
});
