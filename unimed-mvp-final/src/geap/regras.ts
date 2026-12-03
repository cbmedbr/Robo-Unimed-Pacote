/**
 * Regras puras do robô GEAP (sem navegador). Testes em regras.test.ts.
 */
import { NumerosGeap, PayloadGeap, TipoProcedimentoGeap } from "./tipos";

/** Código do prestador na GEAP: login, campo 13 e campo 29. */
export const CODIGO_GEAP = "20055633";
/** CNES da clínica (campo 31). O portal põe 9999999 sozinho. */
export const CNES_CLINICA = "9378715";
/** CBO do médico solicitante (campo 19): "Médico clínico". */
export const CBO_MEDICO = "225125";

/**
 * Valor em reais no formato que o portal aceita: vírgula decimal, duas casas,
 * SEM separador de milhar ("66,00", "99,00", "1200,00").
 */
export function formatarValorBR(valor: number): string {
  if (!Number.isFinite(valor) || valor < 0) {
    throw new Error(`Valor unitário inválido: ${valor}`);
  }
  return (Math.round(valor * 100) / 100).toFixed(2).replace(".", ",");
}

/** Valor do portal ("1.200,00", "R$ 66,00") de volta para número. */
export function lerValorBR(texto: string): number | null {
  const limpo = String(texto ?? "").replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".");
  if (!limpo) return null;
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

/**
 * Campos 26 e 42 (descrição do procedimento): na sessão típica o portal
 * preenche sozinho a partir do código; em ABA e neuro é preciso digitar a
 * descrição exatamente como veio do CRM.
 */
export function precisaDigitarDescricao(tipo: TipoProcedimentoGeap): boolean {
  return tipo !== "tipico";
}

/** Texto sem acento, sem caixa e com espaços normalizados. */
export function normalizarTexto(texto: string): string {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** O nome que o portal mostrou (campo 10) é o do paciente da guia? */
export function nomesConferem(nomePortal: string, nomeGuia: string): boolean {
  const a = normalizarTexto(nomePortal);
  const b = normalizarTexto(nomeGuia);
  return a.length > 0 && a === b;
}

/**
 * Referência mais recente (formato "MM/AAAA") pela DATA, não pela posição na
 * lista. Opções vazias ou fora do formato são ignoradas. Null se não houver.
 */
export function escolherReferenciaMaisRecente(opcoes: string[]): string | null {
  let melhor: { texto: string; chave: number } | null = null;
  for (const op of opcoes) {
    const m = String(op ?? "").match(/(\d{1,2})\s*\/\s*(\d{4})/);
    if (!m) continue;
    const mes = Number(m[1]);
    const ano = Number(m[2]);
    if (mes < 1 || mes > 12) continue;
    const chave = ano * 100 + mes;
    if (!melhor || chave > melhor.chave) melhor = { texto: op, chave };
  }
  return melhor ? melhor.texto : null;
}

/**
 * Número do protocolo no texto do alerta do envio do lote, ex.:
 * "Lote enviado com sucesso para análise da Operadora! ... Protocolo nº.203118385".
 */
export function extrairProtocolo(texto: string): string | null {
  const m = String(texto ?? "").match(/protocolo\s*(?:n\s*[º°o.]*\s*)?[.:\s]*(\d{4,})/i);
  return m ? m[1] : null;
}

/** "Guia 3525260 gerada com sucesso." → "3525260". */
export function extrairNumeroGuiaGerada(texto: string): string | null {
  const m = String(texto ?? "").match(/guia\s*(?:n\s*[º°o.]*\s*)?(\d+)\s*gerada\s+com\s+sucesso/i);
  return m ? m[1] : null;
}

/** "Guia 3525260 finalizada com sucesso." → "3525260". */
export function extrairNumeroGuiaFinalizada(texto: string): string | null {
  const m = String(texto ?? "").match(/guia\s*(?:n\s*[º°o.]*\s*)?(\d+)\s*finalizada\s+com\s+sucesso/i);
  return m ? m[1] : null;
}

/** "Lote(s) 718908, gerado(s) com sucesso" → "718908". */
export function extrairNumeroLote(texto: string): string | null {
  const m = String(texto ?? "").match(/lote\(?s?\)?\s*(\d+)\s*,?\s*gerado/i);
  return m ? m[1] : null;
}

/**
 * Opção de UF (campo 18) pela sigla no fim do texto, ex. "42 - Santa Catarina SC".
 * Null se nenhuma ou mais de uma bater.
 */
export function opcaoUfPorSigla(opcoes: string[], uf: string): string | null {
  const sigla = normalizarTexto(uf);
  if (!/^[A-Z]{2}$/.test(sigla)) return null;
  const achadas = opcoes.filter(o => normalizarTexto(o).endsWith(` ${sigla}`));
  return achadas.length === 1 ? achadas[0] : null;
}

/** Total esperado (campo 65): quantidade de datas × valor unitário. */
export function totalEsperado(datas: string[], valorUnitario: number): number {
  return Math.round(datas.length * valorUnitario * 100) / 100;
}

/**
 * TRAVA ANTI-DUPLICAÇÃO. Job que já tem número de guia no portal não pode
 * criar outra: devolve a mensagem do erro "retomada", ou null se pode seguir.
 */
export function mensagemRetomada(numeros: Partial<NumerosGeap> | null | undefined): string | null {
  const numero = String(numeros?.numero_guia_prestador ?? "").trim();
  if (!numero) return null;
  return `Guia já criada no portal (número ${numero}). Precisa conferência manual antes de reprocessar.`;
}

const DATA_BR = /^\d{2}\/\d{2}\/\d{4}$/;

/** Confere o payload antes de abrir o navegador. Lista de problemas (vazia = ok). */
export function problemasDoPayload(p: PayloadGeap | null | undefined, agora: Date = new Date()): string[] {
  if (!p) return ["Payload vazio."];
  const prob: string[] = [];
  const g = p.guia;
  if (!g) return ["Payload sem os dados da guia."];
  if (!DATA_BR.test(g.data_autorizacao ?? "")) prob.push("Data da autorização (campo 4) fora do formato dd/mm/aaaa.");
  if (!String(g.senha ?? "").trim()) prob.push("Sem senha da guia (campo 5).");
  if (!/^\d+$/.test(String(g.numero_carteira ?? ""))) prob.push("Número da carteira (campo 8) precisa ter só dígitos.");
  if (!String(g.nome_beneficiario ?? "").trim()) prob.push("Sem nome do beneficiário (campo 10).");
  const prof = g.profissional_solicitante;
  if (!prof?.nome || !prof?.numero_conselho || !prof?.uf) prob.push("Profissional solicitante incompleto (campos 15, 17 e 18).");
  if (!DATA_BR.test(g.data_solicitacao ?? "")) prob.push("Data da solicitação (campo 22) fora do formato dd/mm/aaaa.");
  if (!p.procedimento?.codigo) prob.push("Sem código do procedimento (campo 25).");
  if (p.procedimento && precisaDigitarDescricao(p.procedimento.tipo) && !String(p.procedimento.descricao ?? "").trim()) {
    prob.push("ABA e neuro precisam da descrição do procedimento (campos 26 e 42).");
  }
  if (!Number.isFinite(p.procedimento?.valor_unitario) || (p.procedimento?.valor_unitario ?? 0) <= 0) {
    prob.push("Valor unitário (campo 47) inválido.");
  }
  if (!Array.isArray(p.datas_execucao) || p.datas_execucao.length === 0) {
    prob.push("Sem datas de execução.");
  } else if (p.datas_execucao.some(d => !DATA_BR.test(d))) {
    prob.push("Data de execução fora do formato dd/mm/aaaa.");
  }
  if (Number(g.qtde_autorizada) > 0 && (p.datas_execucao?.length ?? 0) > Number(g.qtde_autorizada)) {
    prob.push(`Mais datas de execução (${p.datas_execucao.length}) do que sessões autorizadas (${g.qtde_autorizada}).`);
  }
  // O portal recusa data depois de hoje ("Data inválida. A data não deve ser
  // superior ao dia de hoje.") e apaga o campo. Primeiro teste real (03/12/2026):
  // a guia veio com data da autorização em 2027 — leitura errada da foto.
  const hoje = hojeBrasilia(agora);
  const futura = (d: string | undefined) => DATA_BR.test(d ?? "") && chaveData(d!) > hoje;
  if (futura(g.data_autorizacao)) {
    prob.push(
      `A data da autorização (campo 4) está no futuro: ${g.data_autorizacao}. O portal não aceita. Confira na foto da guia (pode ter sido lida a validade da senha, campo 6) e corrija a guia no CRM.`
    );
  }
  if (futura(g.data_solicitacao)) {
    prob.push(`A data da solicitação (campo 22) está no futuro: ${g.data_solicitacao}. Confira na foto da guia e corrija no CRM.`);
  }
  const execFuturas = (p.datas_execucao ?? []).filter(futura);
  if (execFuturas.length) {
    prob.push(`Data de sessão no futuro: ${execFuturas.join(", ")}. Só dá para executar sessão que já aconteceu.`);
  }
  return prob;
}

/** "dd/mm/aaaa" → número aaaammdd, para comparar datas. */
export function chaveData(d: string): number {
  const [dd, mm, aaaa] = d.split("/").map(Number);
  return aaaa * 10000 + mm * 100 + dd;
}

/** Hoje em Brasília como aaaammdd. */
export function hojeBrasilia(agora: Date = new Date()): number {
  const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora); // aaaa-mm-dd
  return Number(iso.replace(/-/g, ""));
}

/** Data e hora de agora em ISO com o fuso de Brasília (-03:00). */
export function agoraIsoBrasilia(agora: Date = new Date()): string {
  const local = new Date(agora.getTime() - 3 * 60 * 60 * 1000);
  return local.toISOString().replace(/\.\d{3}Z$/, "-03:00");
}

/** Resumo da página "Server Error" do portal (texto da página); "" se não for uma. */
export function resumirErroServidor(corpo: string): string {
  if (!/Server Error in/i.test(corpo ?? "")) return "";
  const msg = (corpo.match(/Exception Details:\s*[\w.]+:\s*([^\n]+)/i)?.[1] ?? corpo.match(/Server Error in[^\n]*\n+([^\n]+)/i)?.[1] ?? "")
    .trim()
    .slice(0, 160);
  const onde = corpo.match(/UserControls\.(\w+)\.GetBind/)?.[1];
  return `Erro do servidor do portal: "${msg}"${onde ? ` (em ${onde})` : ""}.`;
}
