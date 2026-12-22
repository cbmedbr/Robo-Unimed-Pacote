// casacaresc-guia.ts — como a guia autorizada pelo robô Casacaresc entra no CRM
//
// Decisão da gestão (22/12/2026): o número da guia no CRM (`guias.codigo_guia`)
// é o "Nº Guia no Prestador", o que vem impresso no topo, à direita, da guia
// SP/SADT (ex.: 12345678). É também por ele que a checagem de 4h pesquisa no
// portal. A senha e o "Nº da Guia atribuído pela operadora" só vão na observação.
//
// Por que existe: de 17 a 26/11/2026 o robô autorizou guias sem ler o número.
// A guia ia como `ativa` sem código, o banco recusava (guias_ativa_requer_codigo)
// e o pedido ficava como "sucesso": 13 guias autorizadas sumiram do CRM. De
// 19/11 em diante, sem achar o Nº Guia no Prestador, o robô gravava qualquer
// número da tela (um id interno do portal), e a checagem nunca achava a guia.

export interface ResultadoCasacaresc {
  numero_guia?: string | null;
  numero_operadora?: string | null;
  senha_autorizacao?: string | null;
}

export interface GuiaCasacaresc {
  /** Nº Guia no Prestador, ou null quando o robô não leu. */
  codigo: string | null;
  /** Sem número a guia não pode ser `ativa`: entra em análise com o recado. */
  forcarEmAnalise: boolean;
  /** Código no job para a tela do CRM mostrar o que fazer (null = nada a avisar). */
  erroCodigo: "NUMERO_NAO_LIDO" | null;
  /** Linhas para a observação da guia (vazio = nada). */
  notas: string[];
}

const limpo = (v: string | null | undefined) => {
  const s = String(v ?? "").replace(/\D/g, "");
  return s.length >= 4 ? s : null;
};

export const RECADO_NUMERO_NAO_LIDO =
  "Autorizada pelo robô, mas ele não leu o Nº Guia no Prestador. Pegue o número no topo, " +
  "à direita, da guia impressa (ou no portal) e preencha a guia aqui. Não peça de novo.";

export function guiaCasacarescDoResultado(r: ResultadoCasacaresc, negada = false): GuiaCasacaresc {
  const codigo = limpo(r.numero_guia);
  const operadora = limpo(r.numero_operadora);
  const senha = limpo(r.senha_autorizacao);
  const notas: string[] = [];
  if (operadora || senha) {
    notas.push(
      "Casacaresc: " +
        [operadora && `Nº da guia na operadora ${operadora}`, senha && `senha ${senha}`].filter(Boolean).join(", ") +
        "."
    );
  }
  if (negada) return { codigo, forcarEmAnalise: false, erroCodigo: null, notas };
  if (!codigo) {
    notas.unshift(RECADO_NUMERO_NAO_LIDO);
    return { codigo: null, forcarEmAnalise: true, erroCodigo: "NUMERO_NAO_LIDO", notas };
  }
  return { codigo, forcarEmAnalise: false, erroCodigo: null, notas };
}

// ── Checagem de 4h (22/12/2026) ─────────────────────────────────────────────

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Dia (AAAA-MM-DD) em Brasília de um instante; o PC pode estar em outro fuso. */
export function diaBrasilia(instante: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(instante);
}

/**
 * Data que vai no filtro "Data da Solicitação" (De) da Pesquisa de Guias: o dia
 * do pedido em Brasília, menos um dia de folga. Antes ia o dia em UTC, e pedido
 * feito depois das 21h caía no dia seguinte, depois da guia.
 */
export function dataBuscaDoJob(createdAt: string): string {
  const dia = diaBrasilia(new Date(createdAt));
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Data de emissão da guia autorizada na checagem. A ordem é: data da autorização
 * lida na guia; senão a data da solicitação da linha da pesquisa (a linha não
 * tem link para abrir a guia); senão hoje. As duas últimas viram recado.
 */
export function emissaoDaChecagem(
  r: { data_autorizacao?: string | null; data_solicitacao?: string | null },
  hoje: string
): { emissao: string; recado: string | null } {
  if (DATA_ISO.test(r.data_autorizacao ?? "")) return { emissao: r.data_autorizacao!, recado: null };
  if (DATA_ISO.test(r.data_solicitacao ?? "")) {
    return { emissao: r.data_solicitacao!, recado: "data da autorização não lida (usada a data da solicitação)" };
  }
  return { emissao: hoje, recado: "data da autorização não lida (usado o dia da checagem)" };
}
