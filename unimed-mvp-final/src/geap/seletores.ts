/**
 * Onde cada coisa está no portal da GEAP.
 *
 * Primeira versão escrita SEM ver o HTML do portal: cada campo é achado pelo
 * rótulo impresso ao lado (trecho sem acento, para não depender da
 * codificação) e as tabelas pelo título da coluna. O modo ensaio grava o HTML
 * de cada tela em ensaio/dumps/; com ele, os campos que falharem ganham aqui o
 * `id`/`name` real (campo `css`), que tem prioridade sobre o rótulo.
 */

export interface Alvo {
  /** Trecho do rótulo impresso ao lado do campo. */
  rotulo: string;
  /** Seletor CSS real (id/name), quando já conhecido. Tem prioridade. */
  css?: string;
}

export const LOGIN = {
  usuario: { rotulo: "digo Geap ou CPF" } as Alvo,
  senha: { rotulo: "Senha", css: "input[type='password']" } as Alvo,
  botaoEntrar: /^\s*Entrar\s*$/i,
  cardPortalTiss: /Portal\s+TISS/i,
};

export const MENU_GUIA_SPSADT = ["TISS", "Digitação TISS", "Guia de SP/SADT"];
export const MENU_LOTE = ["TISS", "Digitação TISS", "Lote de Faturamento"];
export const MENU_RECIBO = ["TISS", /2.?\s*via\s+recibo\s+entrega/i] as const;
export const MENU_ANEXO = ["TISS", /Anexo\s+Conta\s+M[eé]dica/i] as const;

/** Campos da guia SP/SADT pelo número TISS. */
export const GUIA = {
  dataAutorizacao: { rotulo: "Data da Autoriza" } as Alvo, // 4
  senha: { rotulo: "5 - Senha" } as Alvo, // 5
  numeroCarteira: { rotulo: "mero da Carteira" } as Alvo, // 8
  nomeBeneficiario: { rotulo: "10 - Nome" } as Alvo, // 10 (o portal preenche)
  codigoOperadoraSolicitante: { rotulo: "13 - C" } as Alvo, // 13
  nomeSolicitante: { rotulo: "Nome do Profissional Solicitante" } as Alvo, // 15
  conselho: { rotulo: "Conselho Profissional" } as Alvo, // 16 (select)
  numeroConselho: { rotulo: "mero no Conselho" } as Alvo, // 17
  uf: { rotulo: "18 - UF" } as Alvo, // 18 (select)
  cbo: { rotulo: "digo CBO" } as Alvo, // 19
  carater: { rotulo: "Car" } as Alvo, // 21 (select) "Caráter do Atendimento"
  dataSolicitacao: { rotulo: "Data da Solicita" } as Alvo, // 22
  tabelaSolicitacao: { rotulo: "24 - Tabela" } as Alvo, // 24 (select)
  codigoProcedimento: { rotulo: "25 - C" } as Alvo, // 25
  descricao: { rotulo: "26 - Descri" } as Alvo, // 26
  qtdeSolicitada: { rotulo: "Qtde Solic" } as Alvo, // 27
  qtdeAutorizada: { rotulo: "Qtde Autoriz" } as Alvo, // 28
  codigoOperadoraExecutante: { rotulo: "29 - C" } as Alvo, // 29
  cnes: { rotulo: "CNES" } as Alvo, // 31
  tipoAtendimento: { rotulo: "Tipo de Atendimento" } as Alvo, // 32 (select)
  indicacaoAcidente: { rotulo: "Indica" } as Alvo, // 33 (select) "Indicação de Acidente"
  regime: { rotulo: "Regime de atendimento" } as Alvo, // 91 (select)
  totalGeral: { rotulo: "Total Geral" } as Alvo, // 65
};

/** Títulos das colunas da tabela "Dados da Execução" (uma linha por data). */
export const EXECUCAO = {
  secao: "Dados da Execu",
  colData: /\bData\b/i, // 37
  colTabela: /Tabela/i, // 40
  colCodigo: /C[oó]d\.?\s*Proc/i, // 41
  colDescricao: /Descri/i, // 42
  colQtde: /Qtde/i, // 43
  colFator: /Fator/i, // 46
  colValor: /Valor\s+Unit/i, // 47
  incluirProcedimento: /Incluir\s+Procedimento/i,
};

/** Ícones da barra azul (por title/alt/src). */
export const BARRA = {
  salvar: /salvar|gravar|disquete|save/i,
  finalizar: /finaliz|l[aá]pis|edit|conclu/i,
  executar: /executar|engrenagem|gear/i,
};

export const LOTE = {
  abaNovaRemessa: /Nova\s+Remessa/i,
  abaPesquisarRemessas: /Pesquisar\s+Remessas/i,
  intercambio: { rotulo: "Interc" } as Alvo, // "Intercâmbio" (select)
  colNumeroGuia: /N[º°o.]*\s*Guia/i,
  colNumeroLote: /N[º°o.]*\s*Lote/i,
  colSituacao: /Situa/i,
  situacaoLiberado: /Liberado\s+para\s+Emiss/i,
  botaoEnviar: /^\s*Enviar\s*$/i,
};

export const RECIBO = {
  referencia: { rotulo: "Refer" } as Alvo, // "Referência" (select)
  colProtocolos: /Protocolo/i,
  proximo: /Pr[oó]ximo/i,
  botaoExecutar: /^\s*Executar\s*$/i,
  tituloAceito: /Recibo\s+de\s+Entrega\s+de\s+Arquivo\s*-\s*Aceito/i,
  semErros: /N[aã]o\s+houve\s+ocorr[eê]ncia\s+de\s+erros/i,
};

export const ANEXO = {
  referencia: { rotulo: "Refer" } as Alvo,
  avisoNrs: /Lista\s+de\s+Nrs\s+obtida/i,
  nr: { rotulo: "NR" } as Alvo,
  avisoContas: /Lista\s+de\s+Contas\s+obtida/i,
  conta: { rotulo: "Conta" } as Alvo,
  tipoAnexo: { rotulo: "Tipo Anexo" } as Alvo,
  tipoAutorizacao: "AUTORIZAÇÃO PRÉVIA",
  descricao: { rotulo: "Descri" } as Alvo, // "Descrição Novo Anexo"
  textoDescricao: "autorização",
  inputArquivo: "input[type='file']",
  botaoProcessar: /^\s*Processar\s*$/i,
  avisoSalvo: /Dados\s+Salvos\s+com\s+sucesso/i,
};
