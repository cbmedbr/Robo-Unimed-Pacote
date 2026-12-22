// Regras puras da passada única das senhas antigas da Casacaresc (sem banco, sem portal).

export interface ResultadoLeitura {
  job_id: string;
  numero_prestador: string;
  achou: boolean;
  senha: string | null;
  validade_senha: string | null;
}

export interface JobAtual {
  id: string;
  senha_autorizacao: string | null;
  validade_senha: string | null;
}

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Só vale senha com ao menos 4 caracteres e algum dígito (descarta palavra solta). */
export function senhaValida(s: string | null | undefined): s is string {
  const t = String(s ?? "").trim();
  return t.length >= 4 && /\d/.test(t) && /^[A-Za-z0-9]+$/.test(t);
}

/**
 * O que gravar num job. Nunca sobrescreve: senha só entra se a atual está vazia;
 * validade só entra se a atual está vazia. Devolve null se não há nada a gravar.
 */
export function atualizacaoDoJob(atual: JobAtual, lido: ResultadoLeitura): Record<string, string> | null {
  const upd: Record<string, string> = {};
  if (senhaValida(lido.senha) && !String(atual.senha_autorizacao ?? "").trim()) {
    upd.senha_autorizacao = lido.senha.trim();
    if (DATA_ISO.test(lido.validade_senha ?? "") && !atual.validade_senha) upd.validade_senha = lido.validade_senha!;
  }
  return Object.keys(upd).length ? upd : null;
}

export function resumoDaLeitura(rs: ResultadoLeitura[]): { total: number; achadas: number; senhasLidas: number } {
  return { total: rs.length, achadas: rs.filter((r) => r.achou).length, senhasLidas: rs.filter((r) => senhaValida(r.senha)).length };
}
