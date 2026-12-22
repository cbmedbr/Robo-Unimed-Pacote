/**
 * Tipos do robô de EXECUÇÃO (faturamento) de guias SP/SADT da CASACARESC
 * (portal Benner Conecta). O payload é o da coluna
 * `casacaresc_execucao_jobs.payload`, gravado pelo CRM.
 */

export type TipoProcedimentoCasacaresc = "tipico" | "tea";

export interface ProfissionalExecutanteCasacaresc {
  nome: string;
  conselho: string;
  numero_conselho: string;
  uf: string;
}

export interface PayloadCasacaresc {
  job_id: string;
  operadora: "CASACARESC";
  tipo_robo: "execucao";
  guia: {
    /** SENHA da guia (campo 5 da guia TISS). Obrigatória: vai no campo "Nº Guia Operadora/Senha" da pesquisa. */
    senha: string;
    /** Opcional: se vier, a coluna Nº Guia Prestador da lista tem que bater. */
    numero_guia_prestador?: string;
    numero_carteira: string;
    nome_beneficiario: string;
  };
  procedimento: {
    tipo: TipoProcedimentoCasacaresc;
    codigo: string;
    valor_unitario: number;
  };
  /** Null = quem executa é o Luciano (padrão do portal). */
  profissional_executante: ProfissionalExecutanteCasacaresc | null;
  datas_execucao: string[]; // dd/mm/aaaa
  anexo_guia: { storage_bucket: string; storage_path: string; nome_arquivo: string };
}

/** O que o servidor entrega ao robô: o payload + onde ficou a guia assinada baixada. */
export interface InputCasacaresc {
  payload: PayloadCasacaresc;
  /** Caminho local do arquivo da guia assinada (baixado pelo servidor). Null no ensaio. */
  anexo_local_path: string | null;
  /** Número da guia de cobrança que o job JÁ tinha no banco (trava anti-duplicação). */
  numeros_atuais?: Partial<NumerosCasacaresc>;
}

export type PassoCasacaresc =
  | "retomada"
  | "validacao"
  | "login"
  | "pesquisar_guia"
  | "gerar_cobranca"
  | "atendimento"
  | "itens"
  | "executante"
  | "anexos_tela"
  | "resumo"
  | "salvar"
  | "detalhes_guia"
  | "anexo";

/** O que o portal devolve de número. É a trava contra duplicação. */
export interface NumerosCasacaresc {
  numero_guia_cobranca: string | null;
}

export interface ResultadoSucessoCasacaresc {
  status: "concluida";
  numero_guia_cobranca: string;
  anexo_enviado: true;
  linhas_preenchidas: number;
  executante: string;
  concluido_em: string; // ISO com fuso -03:00
}

export interface ResultadoErroCasacaresc extends NumerosCasacaresc {
  status: "erro";
  passo: PassoCasacaresc;
  mensagem: string;
  anexo_enviado?: boolean;
  screenshot_path?: string | null;
  html_path?: string | null;
}

export type ResultadoCasacaresc = ResultadoSucessoCasacaresc | ResultadoErroCasacaresc;

/** Erro com o passo em que aconteceu e mensagem em português simples. */
export class ErroCasacaresc extends Error {
  constructor(
    public passo: PassoCasacaresc,
    mensagem: string
  ) {
    super(mensagem);
    this.name = "ErroCasacaresc";
  }
}
