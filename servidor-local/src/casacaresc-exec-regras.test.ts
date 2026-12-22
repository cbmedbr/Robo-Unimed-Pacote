import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  extensaoAnexoCasa, lerNumeroCobranca, mensagemRetomadaCasa, problemaDoAnexoCasa, rotaBloqueadaSomenteGeap,
} from "./casacaresc-exec-regras.js";

test("marcador do número da guia de cobrança", () => {
  assert.equal(lerNumeroCobranca('@@CASACARESC_NUMEROS {"numero_guia_cobranca":"778899"}'), "778899");
  assert.equal(lerNumeroCobranca('@@CASACARESC_NUMEROS {"numero_guia_cobranca":null}'), null);
  assert.equal(lerNumeroCobranca("[casacaresc x] login ok"), null);
  assert.equal(lerNumeroCobranca("@@CASACARESC_NUMEROS {quebrado"), null);
});

test("trava: job com guia de cobrança não roda de novo", () => {
  assert.equal(mensagemRetomadaCasa(null), null);
  assert.match(mensagemRetomadaCasa("778899")!, /778899.*conferência manual/);
});

test("anexo: tipo e tamanho", () => {
  assert.equal(extensaoAnexoCasa("Guia.PDF"), ".pdf");
  assert.equal(extensaoAnexoCasa("a.exe"), "");
  assert.equal(problemaDoAnexoCasa("a.pdf", 1000), null);
  assert.ok(problemaDoAnexoCasa("a.exe", 1000));
  assert.ok(problemaDoAnexoCasa("a.pdf", 16 * 1024 * 1024));
  assert.ok(problemaDoAnexoCasa("a.pdf", 0));
});

test("SOMENTE_GEAP não bloqueia a rota da Casacaresc nem a da GEAP", () => {
  assert.equal(rotaBloqueadaSomenteGeap("POST", "/casacaresc/executar"), false);
  assert.equal(rotaBloqueadaSomenteGeap("POST", "/geap/executar"), false);
  assert.equal(rotaBloqueadaSomenteGeap("POST", "/executar"), true);
  assert.equal(rotaBloqueadaSomenteGeap("POST", "/verificar/abc"), true);
  assert.equal(rotaBloqueadaSomenteGeap("GET", "/executar"), false);
});

test("nenhum arquivo do servidor tem caractere de controle escondido", () => {
  const pasta = new URL(".", import.meta.url);
  for (const nome of readdirSync(pasta).filter((n) => n.endsWith(".ts"))) {
    const texto = readFileSync(new URL(nome, pasta), "utf-8");
    // eslint-disable-next-line no-control-regex
    assert.equal(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(texto), false, `${nome} tem caractere de controle`);
  }
});
