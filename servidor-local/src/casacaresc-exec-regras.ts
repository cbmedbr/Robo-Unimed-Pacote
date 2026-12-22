// casacaresc-exec-regras.ts — regras puras do executor CASACARESC no servidor
// (testes em casacaresc-exec-regras.test.ts). O robô em si valida o resto.

export const MARCADOR_NUMEROS_CASA = "@@CASACARESC_NUMEROS";

const EXTENSOES_ANEXO = ["doc", "jpeg", "docx", "pdf", "png", "jpg", "zip"];
const TAMANHO_MAXIMO_ANEXO = 15 * 1024 * 1024;

/** Número da guia de cobrança de uma linha "@@CASACARESC_NUMEROS {...}" do stdout; null se não for. */
export function lerNumeroCobranca(linha: string): string | null {
  const i = linha.indexOf(MARCADOR_NUMEROS_CASA);
  if (i < 0) return null;
  try {
    const v = JSON.parse(linha.slice(i + MARCADOR_NUMEROS_CASA.length).trim())?.numero_guia_cobranca;
    return v !== null && v !== undefined && String(v).trim() ? String(v).trim() : null;
  } catch {
    return null;
  }
}

/** Trava anti-duplicação (antes de abrir o robô): job com guia de cobrança já criada não roda. */
export function mensagemRetomadaCasa(numero: string | null | undefined): string | null {
  const n = String(numero ?? "").trim();
  if (!n) return null;
  return `Guia de cobrança já criada no portal (número ${n}). Precisa conferência manual antes de reprocessar.`;
}

/** Extensão do arquivo para o temporário; "" se não for um tipo que o portal aceita. */
export function extensaoAnexoCasa(nome: string | null | undefined): string {
  const m = String(nome ?? "").toLowerCase().match(/\.([a-z0-9]+)$/);
  return m && EXTENSOES_ANEXO.includes(m[1]) ? `.${m[1]}` : "";
}

/** Problemas do arquivo baixado (tipo e tamanho); null se pode enviar. */
export function problemaDoAnexoCasa(nome: string | null | undefined, bytes: number): string | null {
  if (!extensaoAnexoCasa(nome)) return "O arquivo da guia assinada não é de um tipo que o portal aceita (DOC, DOCX, JPEG, JPG, PNG, PDF ou ZIP).";
  if (!(bytes > 0)) return "O arquivo da guia assinada está vazio.";
  if (bytes > TAMANHO_MAXIMO_ANEXO) return "O arquivo da guia assinada passa de 15 MB, o limite do portal.";
  return null;
}

/**
 * No PC de teste (SOMENTE_GEAP=true) as rotas dos robôs Unimed e SC Saúde são
 * recusadas. As rotas /geap/executar e /casacaresc/executar NÃO entram: o robô
 * de execução da Casacaresc tem credencial própria e roda neste PC.
 */
const ROTAS_OUTROS_ROBOS = ["/executar", "/executar-sessao", "/verificar-em-analise", "/verificar"];
export function rotaBloqueadaSomenteGeap(metodo: string, caminho: string): boolean {
  if (metodo !== "POST") return false;
  return ROTAS_OUTROS_ROBOS.some((r) => caminho === r || caminho.startsWith(`${r}/`));
}
