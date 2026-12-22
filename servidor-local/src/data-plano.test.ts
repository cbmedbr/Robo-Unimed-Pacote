import { test } from "node:test";
import assert from "node:assert/strict";
import { dataExecucaoParaPortal, dataPlanoValida } from "./data-plano.js";

test("sem data no plano: vai a da agenda, sem mexer", () => {
  assert.equal(dataExecucaoParaPortal("2026-12-10T17:00:00.000Z", null), "2026-12-10T17:00:00.000Z");
  assert.equal(dataExecucaoParaPortal("2026-12-10", undefined), "2026-12-10");
});

test("com data no plano: troca o dia e mantém o horário local da agenda", () => {
  const agenda = new Date(2026, 11, 10, 14, 30).toISOString(); // 10/12 14:30 local
  assert.equal(dataExecucaoParaPortal(agenda, "2026-12-12"), "2026-12-12T14:30:00");
});

test("agenda só com o dia ou meia-noite UTC: vai só o dia do plano", () => {
  assert.equal(dataExecucaoParaPortal("2026-12-10", "2026-12-12"), "2026-12-12");
  assert.equal(dataExecucaoParaPortal("2026-12-10T00:00:00Z", "2026-12-12"), "2026-12-12");
});

test("formato da data no plano", () => {
  assert.equal(dataPlanoValida(null), true);
  assert.equal(dataPlanoValida("2026-12-12"), true);
  assert.equal(dataPlanoValida("12/12/2026"), false);
  assert.throws(() => dataExecucaoParaPortal("2026-12-10", "12/12/2026"));
});
