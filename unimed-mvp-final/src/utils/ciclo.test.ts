import { test } from "node:test";
import assert from "node:assert/strict";
import { renovacaoEhDoMesSeguinte } from "./ciclo";

const dia = (ano: number, mes: number, d: number) => new Date(ano, mes - 1, d, 10);

test("dezembro de 2026 abre janeiro no dia 21", () => {
  assert.equal(renovacaoEhDoMesSeguinte(dia(2026, 12, 20)), false);
  for (const d of [21, 24, 25, 31]) assert.equal(renovacaoEhDoMesSeguinte(dia(2026, 12, d)), true);
});

test("nos outros meses, só os últimos 7 dias", () => {
  assert.equal(renovacaoEhDoMesSeguinte(dia(2027, 1, 21)), false);
  assert.equal(renovacaoEhDoMesSeguinte(dia(2027, 1, 24)), false);
  assert.equal(renovacaoEhDoMesSeguinte(dia(2027, 1, 25)), true);
  assert.equal(renovacaoEhDoMesSeguinte(dia(2027, 2, 21)), false);
  assert.equal(renovacaoEhDoMesSeguinte(dia(2027, 2, 22)), true);
  assert.equal(renovacaoEhDoMesSeguinte(dia(2027, 12, 21)), false);
});
