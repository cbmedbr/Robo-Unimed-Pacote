// geap-regras.ts — regras puras do executor GEAP no servidor (testes em geap-regras.test.ts)

export const MARCADOR_NUMEROS = "@@GEAP_NUMEROS";

export interface NumerosGeap {
  numero_guia_prestador: string | null;
  numero_lote: string | null;
  numero_protocolo: string | null;
}

const CAMPOS: (keyof NumerosGeap)[] = ["numero_guia_prestador", "numero_lote", "numero_protocolo"];

/** Números de uma linha "@@GEAP_NUMEROS {...}" do stdout do robô; null se não for. */
export function lerMarcadorNumeros(linha: string): Partial<NumerosGeap> | null {
  const i = linha.indexOf(MARCADOR_NUMEROS);
  if (i < 0) return null;
  try {
    const obj = JSON.parse(linha.slice(i + MARCADOR_NUMEROS.length).trim());
    const out: Partial<NumerosGeap> = {};
    for (const c of CAMPOS) {
      const v = obj?.[c];
      if (v !== null && v !== undefined && String(v).trim()) out[c] = String(v).trim();
    }
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  }
}

/**
 * Só os números que têm valor: NUNCA apaga um número já gravado. Também não
 * troca um número já gravado por outro diferente (isso seria sinal de erro).
 */
export function numerosParaGravar(
  novos: Partial<NumerosGeap> | null | undefined,
  atuais: Partial<NumerosGeap> | null | undefined
): Partial<NumerosGeap> {
  const out: Partial<NumerosGeap> = {};
  for (const c of CAMPOS) {
    const v = novos?.[c];
    if (v === null || v === undefined || !String(v).trim()) continue;
    const atual = atuais?.[c];
    if (atual && String(atual).trim() && String(atual).trim() !== String(v).trim()) continue;
    out[c] = String(v).trim();
  }
  return out;
}

/** Trava anti-duplicação do lado do servidor (antes de abrir o robô). */
export function mensagemRetomada(atuais: Partial<NumerosGeap> | null | undefined): string | null {
  const n = String(atuais?.numero_guia_prestador ?? "").trim();
  if (!n) return null;
  return `Guia já criada no portal (número ${n}). Precisa conferência manual antes de reprocessar.`;
}

/** Resultado JSON depois de "=== RESULTADO ===" no stdout. */
export function lerResultado(stdout: string): any | null {
  const i = stdout.lastIndexOf("=== RESULTADO ===");
  if (i < 0) return null;
  const trecho = stdout.slice(i);
  const a = trecho.indexOf("{");
  const b = trecho.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(trecho.slice(a, b + 1));
  } catch {
    return null;
  }
}

/** Passo provável quando o robô morreu sem resultado, pelos números já obtidos. */
export function passoProvavel(n: Partial<NumerosGeap>): string {
  if (n.numero_protocolo) return "recibo";
  if (n.numero_lote) return "enviar_lote";
  if (n.numero_guia_prestador) return "finalizar_guia";
  return "criar_guia";
}

/** Extensão da foto da guia, para o arquivo temporário. */
export function extensaoDoArquivo(nome: string | null | undefined): string {
  const m = String(nome ?? "").toLowerCase().match(/\.(jpe?g|png|pdf)$/);
  return m ? `.${m[1]}` : ".jpg";
}
