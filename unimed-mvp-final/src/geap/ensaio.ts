#!/usr/bin/env node
/**
 * MODO ENSAIO do robô GEAP: `npm run geap:ensaio`.
 *
 * Lê ensaio/payload.json (fora do git: tem dado de paciente), faz login e
 * preenche a guia INTEIRA (passos 1 e 2, com todas as linhas de execução e a
 * conferência do total), tira o print e PARA ANTES DO DISQUETE. Não salva
 * nada no portal e não toca no Supabase. Grava o HTML de cada tela em
 * ensaio/dumps/ para ajustar os seletores (geap/seletores.ts).
 *
 * Outro arquivo: `npm run geap:ensaio -- caminho/do/payload.json`.
 * Janela aberta depois do fim: GEAP_ENSAIO_ESPERA_MS (padrão 15000).
 */
import fs from "fs";
import path from "path";
import { executarGeap } from "./executar";
import { PayloadGeap } from "./tipos";

async function main() {
  const arquivo = path.resolve(process.argv[2] || path.join("ensaio", "payload.json"));
  if (!fs.existsSync(arquivo)) {
    console.log(`Não achei ${arquivo}. Copie ensaio/payload.exemplo.json para ensaio/payload.json e preencha com uma guia real.`);
    process.exit(1);
  }
  let payload: PayloadGeap;
  try {
    payload = JSON.parse(fs.readFileSync(arquivo, "utf-8"));
  } catch {
    console.log(`O arquivo ${arquivo} não é um JSON válido.`);
    process.exit(1);
  }
  const dumps = path.resolve("ensaio", "dumps");
  const espera = parseInt(process.env.GEAP_ENSAIO_ESPERA_MS || "15000", 10);

  const resultado = await executarGeap(
    { payload, anexo_local_path: null },
    {
      ensaio: true,
      dumpTelasDir: dumps,
      screenshotEnsaio: path.resolve("ensaio", "ensaio-final.png"),
      onNumeros: () => {},
      esperaAntesDeFecharMs: espera,
    }
  );
  console.log("\n=== RESULTADO DO ENSAIO ===");
  console.log(JSON.stringify(resultado, null, 2));
  process.exit(resultado.status === "ensaio_ok" ? 0 : 1);
}

main().catch((err) => {
  console.log(`Ensaio parou com erro inesperado: ${(err as Error)?.message ?? err}`);
  process.exit(1);
});
