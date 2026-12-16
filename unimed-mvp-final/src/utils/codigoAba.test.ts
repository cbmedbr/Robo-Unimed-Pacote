import { test } from "node:test";
import assert from "node:assert/strict";
import { codigoAbaAntigoEncerrado, codigoAbaNaTela } from "./codigoAba";

test("o código antigo vale até o último minuto de 31/12/2026 em Brasília", () => {
  assert.equal(codigoAbaAntigoEncerrado(new Date("2026-12-31T23:59:00-03:00")), false);
  assert.equal(codigoAbaAntigoEncerrado(new Date("2027-01-01T00:00:00-03:00")), true);
});

test("reconhece o código na tela da guia, com ou sem a tabela e a pontuação", () => {
  assert.equal(codigoAbaNaTela(["2250005103"]), "antigo");
  assert.equal(codigoAbaNaTela(["Procedimento 50005103 TERAPIA ABA"]), "antigo");
  assert.equal(codigoAbaNaTela(["22.50.005-103"]), "antigo");
  assert.equal(codigoAbaNaTela(["2250005286"]), "novo");
  assert.equal(codigoAbaNaTela(["50005286", "2250005103"]), "novo");
});

test("outro procedimento, número de guia ou tela sem código não dizem nada", () => {
  assert.equal(codigoAbaNaTela(["50000470", "225000510399", "guia 50143051780", ""]), null);
  assert.equal(codigoAbaNaTela([]), null);
});
