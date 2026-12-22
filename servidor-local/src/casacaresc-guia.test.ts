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

import { dataBuscaDoJob, emissaoDaChecagem } from "./casacaresc-guia.js";

test("dataBuscaDoJob usa o dia de Brasília menos um", () => {
  // 18/11 às 15:59 em Brasília
  assert.equal(dataBuscaDoJob("2026-11-18T18:59:51.914Z"), "2026-11-17");
  // 21/12 às 22:30 em Brasília = 22/12 01:30 UTC: o dia do pedido é 21/12
  assert.equal(dataBuscaDoJob("2026-12-22T01:30:00Z"), "2026-12-20");
  // virada de mês
  assert.equal(dataBuscaDoJob("2026-12-01T13:00:00+00:00"), "2026-11-30");
});

test("emissaoDaChecagem: autorização lida > solicitação > hoje", () => {
  assert.deepEqual(emissaoDaChecagem({ data_autorizacao: "2026-11-19", data_solicitacao: "2026-11-18" }, "2026-12-22"), {
    emissao: "2026-11-19",
    recado: null,
  });
  const s = emissaoDaChecagem({ data_autorizacao: null, data_solicitacao: "2026-11-18" }, "2026-12-22");
  assert.equal(s.emissao, "2026-11-18");
  assert.match(s.recado ?? "", /solicita/);
  const h = emissaoDaChecagem({ data_autorizacao: "", data_solicitacao: "lixo" }, "2026-12-22");
  assert.equal(h.emissao, "2026-12-22");
  assert.match(h.recado ?? "", /checagem/);
});
