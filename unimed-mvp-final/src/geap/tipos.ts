/**
 * Tipos do robô de EXECUÇÃO de guias SP/SADT da GEAP.
 *
 * O payload é o da coluna `geap_execucao_jobs.payload`, gravado pelo CRM. O
 * contrato está em docs/DOCUMENTACAO_ROBO.md (seção GEAP) e no
 * `docs/robo-geap-contrato.md` do CRM.
 */

export type TipoProcedimentoGeap = "tipico" | "aba" | "neuro";

export interface ProfissionalSolicitanteGeap {
  nome: string;
  conselho: string;
  numero_conselho: string;
  uf: string;
}

export interface GuiaGeap {
  data_autorizacao: string; // dd/mm/aaaa
  senha: string;
  numero_carteira: string;
  nome_beneficiario: string;
  codigo_operadora: string;
  profissional_solicitante: ProfissionalSolicitanteGeap;
  data_solicitacao: string; // dd/mm/aaaa
  codigo_procedimento: string;
  qtde_solicitada: number;
  qtde_autorizada: number;
}

export interface PayloadGeap {
  job_id: string;
  operadora: "GEAP";
  tipo_robo: "execucao";
  guia: GuiaGeap;
  procedimento: {
    tipo: TipoProcedimentoGeap;
    codigo: string;
    descricao: string | null;
    valor_unitario: number;
  };
  datas_execucao: string[]; // dd/mm/aaaa, na ordem
  anexo_guia: { storage_bucket: string; storage_path: string; nome_arquivo: string };
}

/** O que o servidor entrega ao robô: o payload + onde ficou a foto baixada. */
export interface InputGeap {
  payload: PayloadGeap;
  /** Caminho local da foto da guia (baixada pelo servidor). Null no ensaio. */
  anexo_local_path: string | null;
  /** Números que o job JÁ tinha no banco (trava anti-duplicação). */
  numeros_atuais?: Partial<NumerosGeap>;
  /**
   * Retomada pedida pela gestão no CRM: segue dos números já gravados e NUNCA
   * cria guia nova. Sem isto, job com número de guia é recusado ("retomada").
   */
  retomar?: boolean;
}

export type PassoGeap =
  | "retomada"
  | "login"
  | "criar_guia"
  | "salvar_guia"
  | "finalizar_guia"
  | "gerar_lote"
  | "enviar_lote"
  | "recibo"
  | "anexo";

/** Números que o portal devolve ao longo do caminho. */
export interface NumerosGeap {
  numero_guia_prestador: string | null;
  numero_lote: string | null;
  numero_protocolo: string | null;
}

export interface ResultadoSucessoGeap {
  status: "concluida";
  numero_guia_prestador: string;
  numero_lote: string;
  numero_protocolo: string;
  recibo_aceito: true;
  anexo_enviado: true;
  concluido_em: string; // ISO com fuso -03:00
}

export interface ResultadoErroGeap extends NumerosGeap {
  status: "erro";
  passo: PassoGeap;
  mensagem: string;
  screenshot_path?: string | null;
  html_path?: string | null;
}

export type ResultadoGeap = ResultadoSucessoGeap | ResultadoErroGeap;

/** Erro com o passo em que aconteceu e mensagem em português simples. */
export class ErroGeap extends Error {
  constructor(
    public passo: PassoGeap,
    mensagem: string
  ) {
    super(mensagem);
    this.name = "ErroGeap";
  }
}
