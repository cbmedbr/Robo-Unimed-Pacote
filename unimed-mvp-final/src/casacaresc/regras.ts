/**
 * Regras puras do robô de execução da CASACARESC (sem navegador).
 * Testes em regras.test.ts. Nada aqui lê dado real: tudo vem por parâmetro.
 */
import { NumerosCasacaresc, PayloadCasacaresc, ProfissionalExecutanteCasacaresc } from "./tipos";

export const MARCADOR_NUMEROS = "@@CASACARESC_NUMEROS";

/** Tabela de procedimentos: o código só vale com o valor unitário daqui. */
export const TABELA_PROCEDIMENTOS: Record<string, { tipo: "tipico" | "tea"; valor: number }> = {
  "50000470": { tipo: "tipico", valor: 83.66 },
  "225000286": { tipo: "tea", valor: 110.0 },
};

/** CBO que vai em cada linha de execução: 251510 - Psicólogo clínico. */
export const CBO_CODIGO = "251510";

export const EXECUTANTE_PADRAO = "luciano";
export const EXECUTANTE_SEM_CADASTRO = "luciano (psicóloga sem cadastro)";

/** Anexo: tipos aceitos pelo portal e tamanho máximo (15 MB). */
export const EXTENSOES_ANEXO = ["doc", "jpeg", "docx", "pdf", "png", "jpg", "zip"];
export const TAMANHO_MAXIMO_ANEXO = 15 * 1024 * 1024;

/** Texto sem acento, sem caixa e com espaços normalizados. */
export function normalizarTexto(texto: string): string {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Valor com vírgula decimal e duas casas, sem milhar: 83.66 vira "83,66". */
export function formatarValorBR(valor: number): string {
  if (!Number.isFinite(valor) || valor < 0) throw new Error(`Valor unitário inválido: ${valor}`);
  return (Math.round(valor * 100) / 100).toFixed(2).replace(".", ",");
}

/** "1.200,00" ou "R$ 83,66" de volta para número; null se não der. */
export function lerValorBR(texto: string): number | null {
  const limpo = String(texto ?? "").replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".");
  if (!limpo) return null;
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

/** Data de hoje em Brasília (dd/mm/aaaa), para a regra "nenhuma data no futuro". */
export function hojeBrasilia(agora: Date = new Date()): string {
  const local = new Date(agora.getTime() - 3 * 60 * 60 * 1000);
  const [a, m, d] = local.toISOString().slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

/** dd/mm/aaaa → número aaaammdd (para comparar); null se não existir no calendário. */
export function dataParaNumero(data: string): number | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(data ?? "").trim());
  if (!m) return null;
  const d = Number(m[1]);
  const mes = Number(m[2]);
  const a = Number(m[3]);
  const t = new Date(Date.UTC(a, mes - 1, d));
  if (t.getUTCFullYear() !== a || t.getUTCMonth() !== mes - 1 || t.getUTCDate() !== d) return null;
  return a * 10000 + mes * 100 + d;
}

/** Extensão (minúscula, sem ponto) do nome do arquivo; "" se não tiver. */
export function extensaoDoArquivo(nome: string | null | undefined): string {
  const m = String(nome ?? "").toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : "";
}

/** Problemas do arquivo do anexo (tipo e tamanho). Lista vazia = pode enviar. */
export function problemasDoAnexo(nomeArquivo: string | null | undefined, bytes: number): string[] {
  const out: string[] = [];
  const ext = extensaoDoArquivo(nomeArquivo);
  if (!EXTENSOES_ANEXO.includes(ext)) {
    out.push(
      `O arquivo da guia assinada tem tipo "${ext || "sem extensão"}", que o portal não aceita (aceita: ${EXTENSOES_ANEXO.map((e) => e.toUpperCase()).join(", ")}).`
    );
  }
  if (!(bytes > 0)) out.push("O arquivo da guia assinada está vazio.");
  else if (bytes > TAMANHO_MAXIMO_ANEXO) {
    out.push(`O arquivo da guia assinada tem ${(bytes / 1024 / 1024).toFixed(1)} MB; o portal aceita até 15 MB.`);
  }
  return out;
}

/**
 * Valida o payload ANTES de abrir o navegador. Devolve a lista de problemas
 * (vazia = pode seguir). `agora` é injetável para teste.
 */
export function problemasDoPayload(p: PayloadCasacaresc | null | undefined, agora: Date = new Date()): string[] {
  const out: string[] = [];
  if (!p) return ["Pedido vazio."];
  if (p.operadora !== "CASACARESC") out.push(`Operadora do pedido é "${p.operadora}", não CASACARESC.`);
  if (p.tipo_robo !== "execucao") out.push(`tipo_robo do pedido é "${p.tipo_robo}", não execucao.`);

  if (!String(p.guia?.senha ?? "").trim()) out.push("Pedido sem a senha da guia autorizada (guia.senha): é a chave da pesquisa.");
  if (!String(p.guia?.numero_carteira ?? "").replace(/\D/g, "")) out.push("Pedido sem a carteirinha do beneficiário (guia.numero_carteira).");

  const codigo = String(p.procedimento?.codigo ?? "").trim();
  const tabela = TABELA_PROCEDIMENTOS[codigo];
  if (!tabela) {
    out.push(`Código de procedimento "${codigo}" desconhecido (esperado: ${Object.keys(TABELA_PROCEDIMENTOS).join(" ou ")}).`);
  } else {
    const valor = Number(p.procedimento?.valor_unitario);
    if (!Number.isFinite(valor) || Math.abs(valor - tabela.valor) > 0.001) {
      out.push(`Valor unitário ${p.procedimento?.valor_unitario} não bate com o do código ${codigo} (${formatarValorBR(tabela.valor)}).`);
    }
    if (p.procedimento?.tipo !== tabela.tipo) {
      out.push(`Tipo "${p.procedimento?.tipo}" não bate com o código ${codigo} (${tabela.tipo}).`);
    }
  }

  const datas = Array.isArray(p.datas_execucao) ? p.datas_execucao : [];
  if (!datas.length) out.push("Pedido sem datas de execução.");
  const hoje = dataParaNumero(hojeBrasilia(agora))!;
  const vistas = new Set<string>();
  for (const d of datas) {
    const n = dataParaNumero(d);
    if (n === null) out.push(`Data "${d}" fora do formato dd/mm/aaaa ou inexistente.`);
    else if (n > hoje) out.push(`Data ${d} está no futuro: o robô só lança sessão já realizada.`);
    if (vistas.has(d)) out.push(`Data ${d} repetida no pedido.`);
    vistas.add(d);
  }

  const a = p.anexo_guia;
  if (!a?.storage_bucket || !a?.storage_path) out.push("Pedido sem a guia assinada (anexo_guia).");

  const e = p.profissional_executante;
  if (e !== null && e !== undefined && !String(e.nome ?? "").trim()) {
    out.push("profissional_executante veio sem nome (use null para o Luciano).");
  }
  return out;
}

/** Números de uma linha "@@CASACARESC_NUMEROS {...}" do stdout do robô; null se não for. */
export function lerMarcadorNumeros(linha: string): Partial<NumerosCasacaresc> | null {
  const i = linha.indexOf(MARCADOR_NUMEROS);
  if (i < 0) return null;
  try {
    const obj = JSON.parse(linha.slice(i + MARCADOR_NUMEROS.length).trim());
    const v = obj?.numero_guia_cobranca;
    if (v !== null && v !== undefined && String(v).trim()) return { numero_guia_cobranca: String(v).trim() };
    return null;
  } catch {
    return null;
  }
}

/** Trava anti-duplicação: guia de cobrança já criada não é criada de novo. */
export function mensagemRetomada(atuais: Partial<NumerosCasacaresc> | null | undefined): string | null {
  const n = String(atuais?.numero_guia_cobranca ?? "").trim();
  if (!n) return null;
  return `Guia de cobrança já criada no portal (número ${n}). Precisa conferência manual antes de reprocessar.`;
}

/** Texto de uma opção sem o prefixo de código ("23 - Terapias" → "TERAPIAS"). */
function semPrefixo(opcao: string): string {
  return normalizarTexto(opcao).replace(/^\d+\s*[-–.]\s*/, "");
}

/**
 * Escolhe a opção de um campo de lista pelo texto pedido ("Terapias").
 * Aceita "23 - Terapias". Exatamente uma opção tem que servir: igual ao alvo
 * (sem o prefixo) ou, na falta, que contenha o alvo. Devolve o índice ou null.
 */
export function escolherOpcao(opcoes: string[], alvo: string): number | null {
  const a = normalizarTexto(alvo);
  const iguais = opcoes.map((o, i) => (semPrefixo(o) === a ? i : -1)).filter((i) => i >= 0);
  if (iguais.length === 1) return iguais[0];
  if (iguais.length > 1) return null;
  const contem = opcoes.map((o, i) => (normalizarTexto(o).includes(a) ? i : -1)).filter((i) => i >= 0);
  return contem.length === 1 ? contem[0] : null;
}

/**
 * Executante: procura o profissional (nome e/ou número do conselho) entre as
 * opções do campo. Só vale se exatamente UMA opção servir; senão null (o robô
 * mantém o Luciano e registra "luciano (psicóloga sem cadastro)").
 */
export function escolherExecutante(opcoes: string[], prof: ProfissionalExecutanteCasacaresc): number | null {
  const nome = normalizarTexto(prof.nome);
  const numero = String(prof.numero_conselho ?? "").replace(/\D/g, "");
  const idx = (f: (o: string) => boolean) => opcoes.map((o, i) => (f(normalizarTexto(o)) ? i : -1)).filter((i) => i >= 0);
  const porNome = nome ? idx((o) => o.includes(nome)) : [];
  if (porNome.length === 1) return porNome[0];
  if (porNome.length > 1 && numero) {
    const refinado = porNome.filter((i) => normalizarTexto(opcoes[i]).replace(/\D/g, "").includes(numero));
    if (refinado.length === 1) return refinado[0];
  }
  if (porNome.length === 0 && numero.length >= 4) {
    const soNumero = idx((o) => o.replace(/\D/g, "").includes(numero));
    if (soNumero.length === 1) return soNumero[0];
  }
  return null;
}

/** Uma linha da lista de pesquisa de guias, como o robô a leu. */
export interface LinhaPesquisa {
  celulas: string[];
}

/**
 * Passo "pesquisar_guia": tem que haver exatamente 1 guia, Autorizada, tipo
 * Solicit. SP/SADT, do beneficiário (carteirinha) do pedido. Devolve a
 * mensagem de erro ou null se está tudo certo.
 */
export function problemaDaGuiaPesquisada(linhas: LinhaPesquisa[], p: PayloadCasacaresc): string | null {
  if (linhas.length === 0) {
    return `A pesquisa pelo número da guia da operadora não trouxe nenhuma guia (senha do pedido, datas limpas).`;
  }
  if (linhas.length > 1) {
    return `A pesquisa trouxe ${linhas.length} guias; esperava exatamente 1. Parei para não escolher a errada.`;
  }
  const cel = linhas[0].celulas.map(normalizarTexto);
  const texto = cel.join(" ");
  if (!cel.some((c) => c === "AUTORIZADA")) {
    const situacao = cel.find((c) => /AUTORIZ|NEGAD|ANALISE|PENDENT|CANCEL|EXECUT|FATUR|PAGA/.test(c)) ?? "não identificada";
    return `A guia achada não está "Autorizada" (situação: ${situacao}).`;
  }
  if (!/SOLICIT/.test(texto) || !/SP\s*\/?\s*SADT/.test(texto)) {
    return 'A guia achada não é do tipo "Solicit. SP/SADT".';
  }
  const pedidoPrestador = String(p.guia.numero_guia_prestador ?? "").replace(/\D/g, "");
  if (pedidoPrestador && !cel.some((c) => c.replace(/\D/g, "") === pedidoPrestador)) {
    return "O Nº Guia Prestador da lista não bate com o do pedido.";
  }
  const carteira = String(p.guia.numero_carteira).replace(/\D/g, "");
  if (!texto.replace(/\D/g, "").includes(carteira)) {
    return "A guia achada é de outra carteirinha: o beneficiário não bate com o pedido.";
  }
  return null;
}

/** O que o robô leu de uma linha da tela "Itens Executados". */
export interface LinhaItem {
  codigo: string;
}

/** O portal tem que trazer linhas suficientes, todas do procedimento do pedido. */
export function problemaDasLinhasDoPortal(linhas: LinhaItem[], p: PayloadCasacaresc): string | null {
  const n = p.datas_execucao.length;
  if (linhas.length < n) {
    return `O portal trouxe ${linhas.length} linha(s) de sessão e o pedido tem ${n} data(s). Não dá para lançar todas: parei.`;
  }
  const erradas = linhas.filter((l) => !l.codigo.includes(p.procedimento.codigo)).length;
  if (erradas > 0) {
    return `${erradas} linha(s) do portal não são do procedimento ${p.procedimento.codigo}. Parei sem mexer.`;
  }
  return null;
}

/** O que o robô leu do Resumo. */
export interface ResumoLido {
  /** Uma entrada por linha de execução do resumo. */
  linhas: { data: string; codigo: string }[];
  totalGeral: number | null;
}

/**
 * Passo "resumo": confere linhas, datas, procedimento e Total Geral. Lista
 * vazia = pode salvar. Qualquer coisa fora do pedido impede o Salvar.
 */
export function problemasDoResumo(r: ResumoLido, p: PayloadCasacaresc): string[] {
  const out: string[] = [];
  const n = p.datas_execucao.length;
  if (r.linhas.length !== n) out.push(`o resumo tem ${r.linhas.length} linha(s) e o pedido tem ${n} data(s)`);
  const lidas = r.linhas.map((l) => l.data).sort();
  const pedidas = [...p.datas_execucao].sort();
  if (lidas.length === pedidas.length && lidas.some((d, i) => d !== pedidas[i])) {
    out.push(`as datas do resumo (${lidas.join(", ")}) não são as do pedido (${pedidas.join(", ")})`);
  }
  if (r.linhas.some((l) => !l.codigo.includes(p.procedimento.codigo))) {
    out.push(`há linha que não é do procedimento ${p.procedimento.codigo}`);
  }
  const esperado = Math.round(n * p.procedimento.valor_unitario * 100) / 100;
  if (r.totalGeral === null) out.push("não consegui ler o Total Geral do resumo");
  else if (Math.abs(r.totalGeral - esperado) > 0.005) {
    out.push(`Total Geral ${formatarValorBR(r.totalGeral)} diferente de ${n} × ${formatarValorBR(p.procedimento.valor_unitario)} = ${formatarValorBR(esperado)}`);
  }
  return out;
}

/** O que a tela "Detalhes da Guia" mostra. */
export interface DetalhesGuia {
  numeroPrestador: string | null;
  numeroSolicitacao: string | null;
  temDadosPagamento: boolean;
}

/** Lê o texto da tela "Detalhes da Guia" depois do Salvar. */
export function lerDetalhesGuia(texto: string): DetalhesGuia {
  const t = String(texto ?? "");
  const pega = (rx: RegExp) => rx.exec(t)?.[1]?.trim() ?? null;
  return {
    numeroPrestador: pega(/N[º°o]?\.?\s*(?:da\s+)?Guia\s+(?:no\s+|do\s+)?Prestador\s*[:\-]?\s*(\d{3,})/i),
    numeroSolicitacao: pega(/N[º°o]?\.?\s*(?:da\s+)?Guia\s+(?:de\s+)?Solicita[çc][ãa]o\s*[:\-]?\s*(\d{3,})/i),
    temDadosPagamento: /Dados\s+do\s+Pagamento/i.test(t),
  };
}

/** A tela é de guia de cobrança e a solicitação é a guia pesquisada? Devolve o problema ou null. */
export function problemaDosDetalhes(d: DetalhesGuia, numerosDaGuia: (string | undefined)[]): string | null {
  if (!d.numeroPrestador) return 'Não achei o "Nº Guia Prestador" na tela Detalhes da Guia.';
  if (!d.temDadosPagamento) return 'A tela não mostra "Dados do Pagamento": não parece uma guia de cobrança.';
  const pedidas = numerosDaGuia.map((n) => String(n ?? "").replace(/\D/g, "")).filter(Boolean);
  if (pedidas.length && d.numeroSolicitacao && !pedidas.includes(d.numeroSolicitacao.replace(/\D/g, ""))) {
    return `O "Nº Guia de Solicitação" da tela (${d.numeroSolicitacao}) não é a guia pesquisada.`;
  }
  return null;
}

/** Agora em ISO com fuso de Brasília (-03:00). */
export function agoraIsoBrasilia(agora: Date = new Date()): string {
  const local = new Date(agora.getTime() - 3 * 60 * 60 * 1000);
  return local.toISOString().replace(/\.\d{3}Z$/, "-03:00");
}

/** Em .env: a senha tem "#" e está sem aspas? O dotenv a corta no "#". */
export function linhaComCerquilhaSemAspas(textoEnv: string, chave: string): boolean {
  const rx = new RegExp(`^\\s*${chave}\\s*=`);
  const linha = textoEnv.split(/\r?\n/).find((l) => rx.test(l));
  if (!linha) return false;
  const valor = linha.replace(rx, "").trim();
  if (/^["'`]/.test(valor)) return false;
  return valor.includes("#");
}

/** Mensagem curta do aviso/erro da tela, sem espaços repetidos. */
export function resumirAvisos(avisos: string[], max = 400): string {
  const limpos = avisos.map((a) => a.replace(/\s+/g, " ").trim()).filter(Boolean);
  return Array.from(new Set(limpos)).join(" | ").slice(0, max);
}

/** Colunas da tabela de itens executados, pelo texto do cabeçalho. -1 = não achou. */
export interface ColunasItens {
  cbo: number;
  data: number;
  quantidade: number;
  fator: number;
  valorUnitario: number;
  valorTotal: number;
}

export function mapearColunas(cabecalhos: string[]): ColunasItens {
  const achar = (rx: RegExp) => cabecalhos.findIndex((h) => rx.test(normalizarTexto(h)));
  return {
    cbo: achar(/\bCBO/),
    data: achar(/DATA\s+REALIZ/),
    quantidade: achar(/\bQUANT|\bQTD|\bQTDE/),
    fator: achar(/FATOR/),
    // "Vlr. Unit. Inform." e não "Vlr. Unit." sozinho (valor de tabela, só leitura).
    valorUnitario: (() => {
      const inform = achar(/UNIT.*INFORM/);
      return inform >= 0 ? inform : achar(/UNIT/);
    })(),
    valorTotal: achar(/TOTAL/),
  };
}

/** Valor lido de um campo confere com o esperado? Data, número com vírgula ou texto. */
export function valorConfere(atual: string, esperado: string): boolean {
  const ehData = (t: string) => /\d{2}\/\d{2}\/\d{4}/.test(t);
  if (ehData(atual) || ehData(esperado)) {
    return atual.replace(/\D/g, "") === esperado.replace(/\D/g, "");
  }
  const numerico = (t: string) => /^\s*(R\$)?\s*\d[\d.,]*\s*$/.test(t);
  if (numerico(atual) && numerico(esperado)) {
    const a = lerValorBR(atual);
    const b = lerValorBR(esperado);
    if (a !== null && b !== null) return Math.abs(a - b) < 0.005;
  }
  return normalizarTexto(atual).replace(/[^A-Z0-9]/g, "") === normalizarTexto(esperado).replace(/[^A-Z0-9]/g, "");
}
