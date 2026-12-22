import { test } from "node:test";
import assert from "node:assert/strict";
import { guiaCasacarescDoResultado, RECADO_NUMERO_NAO_LIDO } from "./casacaresc-guia.js";

test("grava o Nº Guia no Prestador e guarda operadora e senha na observação", () => {
  const g = guiaCasacarescDoResultado({ numero_guia: "12345678", numero_operadora: "999000111", senha_autorizacao: "9990001110" });
  assert.equal(g.codigo, "12345678");
  assert.equal(g.forcarEmAnalise, false);
  assert.equal(g.erroCodigo, null);
  assert.deepEqual(g.notas, ["Casacaresc: Nº da guia na operadora 999000111, senha 9990001110."]);
});

test("nunca usa o número da operadora no lugar do prestador", () => {
  const g = guiaCasacarescDoResultado({ numero_guia: null, numero_operadora: "999000111" });
  assert.equal(g.codigo, null);
});

test("sem número: guia em análise com o recado, nunca ativa sem código", () => {
  const g = guiaCasacarescDoResultado({ numero_guia: "" });
  assert.equal(g.forcarEmAnalise, true);
  assert.equal(g.erroCodigo, "NUMERO_NAO_LIDO");
  assert.deepEqual(g.notas, [RECADO_NUMERO_NAO_LIDO]);
});

test("negada sem número não vira em análise", () => {
  const g = guiaCasacarescDoResultado({ numero_guia: null }, true);
  assert.equal(g.forcarEmAnalise, false);
  assert.equal(g.erroCodigo, null);
});

test("número com sujeira vira só dígitos", () => {
  assert.equal(guiaCasacarescDoResultado({ numero_guia: " 12345678 " }).codigo, "12345678");
});
