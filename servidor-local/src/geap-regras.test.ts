import { test } from "node:test";
import assert from "node:assert/strict";
import {
  lerMarcadorNumeros, numerosParaGravar, mensagemRetomada, lerResultado, passoProvavel, extensaoDoArquivo,
} from "./geap-regras.js";

test("marcador de números no stdout do robô", () => {
  assert.deepEqual(lerMarcadorNumeros('@@GEAP_NUMEROS {"numero_guia_prestador":"3525260"}'), {
    numero_guia_prestador: "3525260",
  });
  assert.deepEqual(lerMarcadorNumeros('[job] @@GEAP_NUMEROS {"numero_lote":"718908","numero_protocolo":null}'), {
    numero_lote: "718908",
  });
  assert.equal(lerMarcadorNumeros("[geap x] login ok"), null);
  assert.equal(lerMarcadorNumeros("@@GEAP_NUMEROS {quebrado"), null);
});

test("nunca apaga nem troca número já gravado", () => {
  const atuais = { numero_guia_prestador: "3525260", numero_lote: null, numero_protocolo: null };
  assert.deepEqual(numerosParaGravar({ numero_guia_prestador: null, numero_lote: "718908" }, atuais), {
    numero_lote: "718908",
  });
  assert.deepEqual(numerosParaGravar({ numero_guia_prestador: "9999999" }, atuais), {});
  assert.deepEqual(numerosParaGravar({ numero_guia_prestador: "3525260" }, atuais), {
    numero_guia_prestador: "3525260",
  });
  assert.deepEqual(numerosParaGravar(null, atuais), {});
});

test("trava anti-duplicação antes de abrir o robô", () => {
  assert.equal(mensagemRetomada({ numero_guia_prestador: null }), null);
  assert.equal(
    mensagemRetomada({ numero_guia_prestador: "3525260" }),
    "Guia já criada no portal (número 3525260). Precisa conferência manual antes de reprocessar."
  );
});

test("resultado depois do marcador", () => {
  const out = 'log\n@@GEAP_NUMEROS {"numero_lote":"1"}\n\n=== RESULTADO ===\n{\n  "status": "erro",\n  "passo": "recibo"\n}\n';
  assert.deepEqual(lerResultado(out), { status: "erro", passo: "recibo" });
  assert.equal(lerResultado("sem resultado"), null);
});

test("passo provável e extensão", () => {
  assert.equal(passoProvavel({}), "criar_guia");
  assert.equal(passoProvavel({ numero_guia_prestador: "1" }), "finalizar_guia");
  assert.equal(passoProvavel({ numero_guia_prestador: "1", numero_lote: "2", numero_protocolo: "3" }), "recibo");
  assert.equal(extensaoDoArquivo("guia.PNG"), ".png");
  assert.equal(extensaoDoArquivo("guia"), ".jpg");
});
