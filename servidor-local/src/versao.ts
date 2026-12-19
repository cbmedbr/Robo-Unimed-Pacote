// versao.ts — qual versão do código este servidor está rodando.
//
// Em 18/12/2026 um PC abriu o robô à tarde e continuou recusando o código ABA novo: o
// `git pull` do iniciar.bat não tinha atualizado aquela pasta, e não havia como saber,
// nem na janela nem no Supabase, que versão cada PC rodava. Agora a versão aparece:
//   - na janela do servidor, ao iniciar;
//   - no GET /health (campo `codigo`);
//   - no `worker_id` de cada job de autorização (`local-<pid>@<commit>`), o que permite
//     ver pelo Supabase qual versão atendeu cada pedido.

import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));

export interface VersaoCodigo {
  /** Commit curto (ex.: "2361365"), ou "desconhecida" fora de um clone git. */
  commit: string;
  /** Data do commit, AAAA-MM-DD, ou "" se não deu para ler. */
  data: string;
}

function lerVersao(): VersaoCodigo {
  try {
    const saida = execFileSync("git", ["log", "-1", "--format=%h|%cs"], {
      cwd: AQUI,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
      windowsHide: true,
    }).trim();
    const [commit, data] = saida.split("|");
    if (commit) return { commit, data: data || "" };
  } catch {
    // Sem git no PATH ou pasta que não é clone: segue sem versão, nunca impede o servidor.
  }
  return { commit: "desconhecida", data: "" };
}

export const versaoCodigo: VersaoCodigo = lerVersao();

export function versaoTexto(): string {
  return versaoCodigo.data ? `${versaoCodigo.commit} (${versaoCodigo.data})` : versaoCodigo.commit;
}
