// Monta o payload do ensaio da Casacaresc a partir de um job REAL do banco.
//   npm run casacaresc:montar-ensaio -- <id do job>
// Grava em unimed-mvp-final/ensaio/casacaresc-payload.json (pasta FORA do git:
// tem dado de paciente). Só lê o banco; não altera nada.
import { promises as fs } from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { supabase } from "./supabase.js";

const id = process.argv[2];
if (!id) {
  console.log("Uso: npm run casacaresc:montar-ensaio -- <id do job>");
  process.exit(1);
}
const { data, error } = await supabase.from("casacaresc_execucao_jobs").select("payload").eq("id", id).maybeSingle();
if (error || !data?.payload) {
  console.log(`Não achei o job (${error?.message ?? "sem linha"}).`);
  process.exit(1);
}
const pasta = path.join(config.roboCaminho, "ensaio");
await fs.mkdir(pasta, { recursive: true });
const destino = path.join(pasta, "casacaresc-payload.json");
await fs.writeFile(destino, JSON.stringify(data.payload, null, 2));
console.log(`Payload gravado em ${destino} (fora do git). Agora: npm run casacaresc:ensaio na pasta unimed-mvp-final.`);
process.exit(0);
