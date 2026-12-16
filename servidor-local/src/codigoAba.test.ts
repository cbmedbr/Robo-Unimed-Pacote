import { test } from "node:test";
import assert from "node:assert/strict";
import { recusaDaExecucao, recusaDoPedido } from "./codigoAba.js";

const dezembro = new Date("2026-12-31T23:59:00-03:00");
const janeiro = new Date("2027-01-01T00:00:00-03:00");
const antiga = { tipo_procedimento: "aba", codigo_procedimento: "2250005103" };
const nova = { tipo_procedimento: "aba", codigo_procedimento: "2250005286" };

test("execução: até 31/12 os dois códigos, de 01/01 em diante só o novo", () => {
  assert.equal(recusaDaExecucao(antiga, dezembro), null);
  assert.equal(recusaDaExecucao(nova, dezembro), null);
  assert.match(recusaDaExecucao(antiga, janeiro) ?? "", /código ABA antigo/);
  assert.equal(recusaDaExecucao(nova, janeiro), null);
  assert.equal(recusaDaExecucao(null, janeiro), null);
  assert.equal(recusaDaExecucao({ tipo_procedimento: "psicoterapia", codigo_procedimento: null }, janeiro), null);
});

test("pedido: o código antigo só é recusado na Unimed e a partir de 01/01", () => {
  const job = (plano: string, codigo: "2250005103" | "2250005286") => ({
    plano_saude_nome_snapshot: plano,
    procedimento_codigo: codigo,
  });
  assert.equal(recusaDoPedido(job("Unimed", "2250005103"), dezembro), null);
  assert.match(recusaDoPedido(job("Unimed", "2250005103"), janeiro) ?? "", /2250005286/);
  assert.equal(recusaDoPedido(job("Unimed", "2250005286"), janeiro), null);
  assert.equal(recusaDoPedido(job("SC Saúde", "2250005103"), janeiro), null);
  assert.equal(recusaDoPedido(job("Casacaresc", "2250005103"), janeiro), null);
});
