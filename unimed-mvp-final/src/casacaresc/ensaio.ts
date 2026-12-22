#!/usr/bin/env node
/**
 * MODO ENSAIO do robô de execução da CASACARESC: `npm run casacaresc:ensaio`.
 *
 * Lê ensaio/casacaresc-payload.json (fora do git: pode ter dado de paciente),
 * entra no portal, acha a guia, preenche tudo até o Resumo e PARA ANTES DO
 * SALVAR. Nunca clica em Salvar e não toca no Supabase. Mostra: guia achada,
 * linhas preenchidas, linhas apagadas, executante escolhido e se o botão
 * Salvar seria achado. HTML de cada tela vai para ensaio/casacaresc-dumps/.
 *
 * Roda com o mesmo tsx do servidor (ver package.json).
 * Outro arquivo: `npm run casacaresc:ensaio -- caminho/do/payload.json`.
 */
import fs from "fs";
import path from "path";
import { executarCasacaresc } from "./executar";
import { PayloadCasacaresc } from "./tipos";

async function main() {
  const arquivo = path.resolve(process.argv[2] || path.join("ensaio", "casacaresc-payload.json"));
  if (!fs.existsSync(arquivo)) {
    console.log(`Não achei ${arquivo}. Copie ensaio/casacaresc-payload.exemplo.json para ensaio/casacaresc-payload.json e preencha, ou monte de um job real com "npm run casacaresc:montar-ensaio -- <id do job>" na pasta servidor-local.`);
    process.exit(1);
  }
  let payload: PayloadCasacaresc;
  try {
    payload = JSON.parse(fs.readFileSync(arquivo, "utf-8"));
  } catch {
    console.log(`O arquivo ${arquivo} não é um JSON válido.`);
    process.exit(1);
  }
  const resultado = await executarCasacaresc(
    { payload, anexo_local_path: null },
    {
      ensaio: true,
      dumpTelasDir: path.resolve("ensaio", "casacaresc-dumps"),
      screenshotEnsaio: path.resolve("ensaio", "casacaresc-ensaio-final.png"),
      onNumeros: () => {},
      esperaAntesDeFecharMs: parseInt(process.env.CASACARESC_ENSAIO_ESPERA_MS || "15000", 10),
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
