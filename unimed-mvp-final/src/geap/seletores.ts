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

/**
 * Telas do TISS pelo `data-href` do item de menu (confirmado no HTML do
 * portal em 03/12/2026). Digitação TISS abre em iframe; Contas Médicas não.
 */
export const TELA = {
  guiaSpsadt: "DigitacaoTiss/GuiaSPSADT", // TISS > Digitação TISS > Guia de SP/SADT
  lote: "DigitacaoTiss/LoteFaturamento", // TISS > Digitação TISS > Lote de Faturamento
  recibo: "ContasMedicas/SegundaViaRecibo", // TISS > 2a via recibo entrega
  anexo: "ContasMedicas/AnexoContaMedica", // TISS > Anexo Conta Medica
};

/**
 * Campos da guia SP/SADT pelo número TISS. Ids reais lidos do HTML do portal
 * no ensaio de 03/12/2026 (iframe principal2, ASP.NET WebForms).
 */
export const GUIA = {
  dataAutorizacao: { rotulo: "4-Data da Autoriza", css: "#SPSADTCabecalhoGuiaUC_txtDataAutorizacao_txtData" } as Alvo,
  senha: { rotulo: "5-Senha", css: "#SPSADTCabecalhoGuiaUC_txtSenha" } as Alvo,
  numeroCarteira: { rotulo: "8-N", css: "#SPSADTBeneficiarioUC1_txtNumeroCarteira" } as Alvo,
  nomeBeneficiario: { rotulo: "10-Nome", css: "#SPSADTBeneficiarioUC1_txtNomeBeneficiario" } as Alvo,
  codigoOperadoraSolicitante: { rotulo: "13-C", css: "#SPSADTDadosSolicitanteUC_txtCodigoPrestadorNaOperadora" } as Alvo,
  nomeSolicitante: { rotulo: "15-Nome", css: "#SPSADTDadosSolicitanteUC_txtNomeProfissionalSolicitante" } as Alvo,
  conselho: { rotulo: "16-Conselho", css: "#SPSADTDadosSolicitanteUC_ddlConselhoProfissionalSolicitante" } as Alvo,
  numeroConselho: { rotulo: "17-N", css: "#SPSADTDadosSolicitanteUC_txtNumeroConselhoProfissionalSolicitante" } as Alvo,
  uf: { rotulo: "18-UF", css: "#SPSADTDadosSolicitanteUC_ddlUfProfissionalSolicitante" } as Alvo,
  cbo: { rotulo: "19-C", css: "#SPSADTDadosSolicitanteUC_BuscaCBOS1_txtCBOSCodigo" } as Alvo,
  /** Onde o portal mostra o nome do CBO ("Médico clínico") depois do código. */
  cboNome: { rotulo: "19-C", css: "#SPSADTDadosSolicitanteUC_BuscaCBOS1_txtCBOSNome" } as Alvo,
  carater: { rotulo: "21-Car", css: "#DadosSolicitacaoUC1_ddlCaraterAtendimento" } as Alvo,
  dataSolicitacao: { rotulo: "22-Data", css: "#DadosSolicitacaoUC1_calDataSolicitacaoProc_txtData" } as Alvo,
  tabelaSolicitacao: { rotulo: "24-Tabela", css: "#DadosSolicitacaoUC1_dtlExamesSolicitados_ucProcedimento_0_ddlTabela_0" } as Alvo,
  codigoProcedimento: { rotulo: "25-C", css: "#DadosSolicitacaoUC1_dtlExamesSolicitados_ucProcedimento_0_txtCodigoProcedimento_0" } as Alvo,
  descricao: { rotulo: "26-Descri", css: "#DadosSolicitacaoUC1_dtlExamesSolicitados_ucProcedimento_0_txtDescricaoProcedimento_0" } as Alvo,
  qtdeSolicitada: { rotulo: "27-Qtde", css: "#DadosSolicitacaoUC1_dtlExamesSolicitados_txtQtdeSolicitacao_0" } as Alvo,
  qtdeAutorizada: { rotulo: "28-Qtde", css: "#DadosSolicitacaoUC1_dtlExamesSolicitados_txtQtdeAutorizacao_0" } as Alvo,
  codigoOperadoraExecutante: { rotulo: "29-C", css: "#ContratadoExecutanteUC1_txtCodigoPrestadorNaOperadora" } as Alvo,
  cnes: { rotulo: "31-CNES", css: "#ContratadoExecutanteUC1_CNESUC_txtCNES" } as Alvo,
  tipoAtendimento: { rotulo: "32-Tipo", css: "#DadosAtendimentoUC1_ddlTipoAtendimento" } as Alvo,
  indicacaoAcidente: { rotulo: "33-Indica", css: "#DadosAtendimentoUC1_ddlIndicacaoAcidente" } as Alvo,
  regime: { rotulo: "91-Regime", css: "#DadosAtendimentoUC1_ddlRegimeAtendimento" } as Alvo,
  totalGeral: { rotulo: "65-Total Geral", css: "#TotalGuiaUC1_txtTotalGeral" } as Alvo,
  botaoCriarGuia: "#TabContainerGuia_TPNovaGuia_NovaGuiaButton",
};

/**
 * "Dados da Execução": uma linha por data. O portal numera os campos da linha
 * i (0, 1, 2...) no próprio id, então cada campo é achado pelo id da linha.
 */
const LINHA = "#ProcedimentosRealizadosUC1_dtlProcedimentoRealizado";
export const EXECUCAO = {
  data: (i: number) => `${LINHA}_txtDataExame_${i}_txtData_${i}`, // 37
  tabela: (i: number) => `${LINHA}_ucProcedimento_${i}_ddlTabela_${i}`, // 40
  codigo: (i: number) => `${LINHA}_ucProcedimento_${i}_txtCodigoProcedimento_${i}`, // 41
  descricao: (i: number) => `${LINHA}_ucProcedimento_${i}_txtDescricaoProcedimento_${i}`, // 42
  qtde: (i: number) => `${LINHA}_txtQtdeExame_${i}`, // 43
  fator: (i: number) => `${LINHA}_txtPercRA_${i}`, // 46 Fator Red/Acresc
  valor: (i: number) => `${LINHA}_txtValorUnitario_${i}`, // 47
  /** O "Incluir Procedimento" de DENTRO de Dados da Execução (o outro é o da Solicitação). */
  incluirProcedimento: "#ProcedimentosRealizadosUC1_lnkIncluirProcedimento",
};

/**
 * Ícones da barra azul (iframe toolbarMvcToAsp), pelo title. Confirmado no
 * ensaio de 03/12/2026: Voltar, Limpar, Salvar (gravar.gif), Imprimir,
 * Finalizar (finalizar.gif) na guia; Executar (engrenagem) no lote.
 */
export const BARRA = {
  salvar: /\bSalvar\b/i,
  finalizar: /\bFinalizar\b/i,
  executar: /\bExecutar\b/i,
};

/** Aba "Pesquisa Guia" da Guia de SP/SADT (vista no ensaio só de olhar, 03/12/2026). */
export const PESQUISA_GUIA = {
  aba: "#__tab_TabContainerGuia_TPPesquisaGuia",
  inicioEmissao: "#TabContainerGuia_TPPesquisaGuia_IdsentificacaoGuiaUC1_txtInicioEmissao_txtData",
  fimEmissao: "#TabContainerGuia_TPPesquisaGuia_IdsentificacaoGuiaUC1_txtFimEmissao_txtData",
  situacao: "#TabContainerGuia_TPPesquisaGuia_IdsentificacaoGuiaUC1_ddlSituacao",
  /** Valores do filtro "Situação" (não existe "todas"), na ordem da retomada. */
  situacoes: ["EM_DIGITACAO", "DIGITACAO_CONCLUIDA", "ENVIADA"] as const,
};

export const LOTE = {
  abaNovaRemessa: /Nova\s+Remessa/i,
  abaPesquisarRemessas: /Pesquisar\s+Remessas/i,
  intercambio: { rotulo: "Interc" } as Alvo,
  /** Intercâmbio = botões de opção; o "Não" (value N). Confirmado no 5º teste real. */
  intercambioNao: "#TabContainerRemessa_TPNovaRemessa_chkIntercambio_0",
  colNumeroGuia: /N[º°o.]*\s*Guia/i,
  colNumeroLote: /N[º°o.]*\s*Lote/i,
  colSituacao: /Situa/i,
  situacaoLiberado: /Liberado\s+para\s+Emiss/i,
  botaoEnviar: /^\s*Enviar\s*$/i,
  pesquisaNumeroLote: "#TabContainerRemessa_PesquisaRemessa_txtNumeroLote",
};

export const RECIBO = {
  referencia: { rotulo: "Refer" } as Alvo, // "Referência" (select)
  colProtocolos: /Protocolo/i,
  proximo: /Pr[oó]ximo/i,
  botaoExecutar: /^\s*Executar\s*$/i,
  botaoExecutarId: "#btnExecutar",
  tituloAceito: /Recibo\s+de\s+Entrega\s+de\s+Arquivo\s*-\s*Aceito/i,
  semErros: /N[aã]o\s+houve\s+ocorr[eê]ncia\s+de\s+erros/i,
};

export const ANEXO = {
  referencia: { rotulo: "Refer", css: "#dropReferencia" } as Alvo,
  avisoNrs: /Lista\s+de\s+Nrs\s+obtida/i,
  nr: { rotulo: "NR", css: "#dropNr" } as Alvo,
  avisoContas: /Lista\s+de\s+Contas\s+obtida/i,
  conta: { rotulo: "Conta", css: "#dropConta" } as Alvo,
  tipoAnexo: { rotulo: "Tipo Anexo", css: "#dropTipoAnexo" } as Alvo,
  tipoAutorizacao: "AUTORIZAÇÃO PRÉVIA",
  descricao: { rotulo: "Descri", css: "#txtAnexoDesc" } as Alvo, // "Descrição Novo Anexo"
  textoDescricao: "autorização",
  inputArquivo: "input[type='file']",
  /** Cartão do arquivo no Dropzone depois do envio (o modelo escondido não tem dz-success). */
  arquivoEnviado: ".dz-preview.dz-success:not(.dz-error)",
  botaoProcessar: /^\s*Processar\s*$/i,
  avisoSalvo: /Dados\s+Salvos\s+com\s+sucesso/i,
};
