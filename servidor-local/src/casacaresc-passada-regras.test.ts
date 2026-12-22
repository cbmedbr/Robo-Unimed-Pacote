import { test } from "node:test";
import assert from "node:assert/strict";
import { atualizacaoDoJob, resumoDaLeitura, senhaValida } from "./casacaresc-passada-regras.js";

const lido = (o: object = {}) => ({ job_id: "j", numero_prestador: "1", achou: true, senha: "AB12CD", validade_senha: "2027-01-17", ...o });

test("senhaValida descarta vazio, curto e palavra sem dígito", () => {
  assert.equal(senhaValida("AB12CD"), true);
  assert.equal(senhaValida("Senha"), false);
  assert.equal(senhaValida("12"), false);
  assert.equal(senhaValida(null), false);
});

test("grava senha e validade quando o job está vazio", () => {
  assert.deepEqual(atualizacaoDoJob({ id: "j", senha_autorizacao: null, validade_senha: null }, lido()), {
    senha_autorizacao: "AB12CD",
    validade_senha: "2027-01-17",
  });
});

test("nunca sobrescreve senha nem validade já gravadas", () => {
  assert.equal(atualizacaoDoJob({ id: "j", senha_autorizacao: "XX99YY", validade_senha: "2027-02-02" }, lido()), null);
  assert.deepEqual(atualizacaoDoJob({ id: "j", senha_autorizacao: "", validade_senha: "2027-02-02" }, lido()), { senha_autorizacao: "AB12CD" });
});

test("não grava se a senha lida não presta", () => {
  assert.equal(atualizacaoDoJob({ id: "j", senha_autorizacao: null, validade_senha: null }, lido({ senha: "Senha" })), null);
});

test("resumo conta achadas e senhas lidas", () => {
  assert.deepEqual(resumoDaLeitura([lido(), lido({ senha: null }), lido({ achou: false, senha: null })]), { total: 3, achadas: 2, senhasLidas: 1 });
});
