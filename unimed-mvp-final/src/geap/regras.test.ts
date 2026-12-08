import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatarValorBR, lerValorBR, precisaDigitarDescricao, nomesConferem, escolherReferenciaMaisRecente,
  extrairProtocolo, extrairNumeroGuiaGerada, extrairNumeroGuiaFinalizada, extrairNumeroLote,
  opcaoUfPorSigla, totalEsperado, mensagemRetomada, problemasDoPayload, agoraIsoBrasilia,
} from "./regras";
import { PayloadGeap } from "./tipos";
import { linhaSenhaSemAspasComCerquilha } from "./config";

test("valor no formato do portal: vírgula, duas casas, sem milhar", () => {
  assert.equal(formatarValorBR(66), "66,00");
  assert.equal(formatarValorBR(99), "99,00");
  assert.equal(formatarValorBR(1200), "1200,00");
  assert.equal(formatarValorBR(66.5), "66,50");
  assert.equal(formatarValorBR(0.1 + 0.2), "0,30");
  assert.throws(() => formatarValorBR(Number.NaN));
  assert.equal(lerValorBR("1.200,00"), 1200);
  assert.equal(lerValorBR("R$ 198,00"), 198);
  assert.equal(lerValorBR(""), null);
});

test("descrição: típico o portal preenche; ABA e neuro digitam", () => {
  assert.equal(precisaDigitarDescricao("tipico"), false);
  assert.equal(precisaDigitarDescricao("aba"), true);
  assert.equal(precisaDigitarDescricao("neuro"), true);
});

test("referência mais recente pela data, não pela posição", () => {
  assert.equal(escolherReferenciaMaisRecente(["", "12/2026", "11/2026", "10/2026"]), "12/2026");
  assert.equal(escolherReferenciaMaisRecente(["11/2026", "01/2027", "12/2026"]), "01/2027");
  assert.equal(escolherReferenciaMaisRecente(["Selecione", "13/2026", ""]), null);
  assert.equal(escolherReferenciaMaisRecente([]), null);
});

test("protocolo extraído do texto do alerta", () => {
  const alerta = "Lote enviado com sucesso para análise da Operadora!\nGuarde o número.\nProtocolo nº.203118385";
  assert.equal(extrairProtocolo(alerta), "203118385");
  assert.equal(extrairProtocolo("Protocolo n.º 203118385"), "203118385");
  assert.equal(extrairProtocolo("Protocolo: 203118385"), "203118385");
  assert.equal(extrairProtocolo("Lote enviado com sucesso"), null);
});

test("números de guia e lote das mensagens do portal", () => {
  assert.equal(extrairNumeroGuiaGerada("Guia 3525260 gerada com sucesso."), "3525260");
  assert.equal(extrairNumeroGuiaFinalizada("Guia 3525260 finalizada com sucesso."), "3525260");
  assert.equal(extrairNumeroLote("Lote(s) 718908, gerado(s) com sucesso"), "718908");
  assert.equal(extrairNumeroGuiaGerada("Erro ao gravar"), null);
});

test("nome do portal confere com o da guia sem acento, caixa e espaços", () => {
  assert.equal(nomesConferem("JOÃO  DA SILVA ", "Joao da Silva"), true);
  assert.equal(nomesConferem("MARIA SOUZA", "MARIA SOUSA"), false);
  assert.equal(nomesConferem("", ""), false);
});

test("UF pela sigla no fim da opção", () => {
  const ops = ["", "41 - Paraná PR", "42 - Santa Catarina SC", "43 - Rio Grande do Sul RS"];
  assert.equal(opcaoUfPorSigla(ops, "sc"), "42 - Santa Catarina SC");
  assert.equal(opcaoUfPorSigla(ops, "SP"), null);
  assert.equal(opcaoUfPorSigla(ops, "S"), null);
});

test("total esperado = datas × valor", () => {
  assert.equal(totalEsperado(["11/11/2026", "18/11/2026", "25/11/2026"], 66), 198);
});

test("trava anti-duplicação: com número de guia, não cria outra", () => {
  assert.equal(mensagemRetomada({ numero_guia_prestador: null }), null);
  assert.equal(mensagemRetomada({ numero_guia_prestador: "  " }), null);
  assert.equal(mensagemRetomada(null), null);
  assert.equal(
    mensagemRetomada({ numero_guia_prestador: "3525260" }),
    "Guia já criada no portal (número 3525260). Precisa conferência manual antes de reprocessar."
  );
});

const payloadOk = (): PayloadGeap => ({
  job_id: "00000000-0000-0000-0000-000000000000",
  operadora: "GEAP",
  tipo_robo: "execucao",
  guia: {
    data_autorizacao: "01/10/2026", senha: "123", numero_carteira: "0000000000000000",
    nome_beneficiario: "PACIENTE TESTE", codigo_operadora: "20055633",
    profissional_solicitante: { nome: "MEDICO TESTE", conselho: "CRM", numero_conselho: "1", uf: "SC" },
    data_solicitacao: "01/10/2026", codigo_procedimento: "50001183", qtde_solicitada: 4, qtde_autorizada: 4,
  },
  procedimento: { tipo: "tipico", codigo: "50001183", descricao: null, valor_unitario: 66 },
  datas_execucao: ["11/11/2026", "18/11/2026"],
  anexo_guia: { storage_bucket: "documentos", storage_path: "x/guia.jpg", nome_arquivo: "guia.jpg" },
});

test("payload: válido passa; ABA sem descrição e datas demais não", () => {
  assert.deepEqual(problemasDoPayload(payloadOk()), []);
  const aba = payloadOk();
  aba.procedimento.tipo = "aba";
  assert.ok(problemasDoPayload(aba).some(p => p.includes("descrição")));
  const demais = payloadOk();
  demais.datas_execucao = ["01/11/2026", "02/11/2026", "03/11/2026", "04/11/2026", "05/11/2026"];
  assert.ok(problemasDoPayload(demais).some(p => p.includes("autorizadas")));
});

test("ISO com fuso -03:00", () => {
  assert.equal(agoraIsoBrasilia(new Date("2026-12-03T15:30:00Z")), "2026-12-03T12:30:00-03:00");
});

test("senha com # sem aspas no .env é avisada (o dotenv corta no #)", () => {
  assert.equal(linhaSenhaSemAspasComCerquilha("X=1\nGEAP_SENHA=abc#\n"), true);
  assert.equal(linhaSenhaSemAspasComCerquilha('GEAP_SENHA="abc#"'), false);
  assert.equal(linhaSenhaSemAspasComCerquilha("GEAP_SENHA='abc#'"), false);
  assert.equal(linhaSenhaSemAspasComCerquilha("GEAP_SENHA=abc"), false);
  assert.equal(linhaSenhaSemAspasComCerquilha("GEAP_SENHA="), false);
});

test("valor do campo confere com o que o portal formatou", async () => {
  const { valorConfere } = await import("./portal");
  assert.equal(valorConfere("1,00", "1"), true);
  assert.equal(valorConfere("66,00", "66,00"), true);
  assert.equal(valorConfere("2,00", "1"), false);
  assert.equal(valorConfere("11/11/2026", "11/11/2026"), true);
  assert.equal(valorConfere("000011112222333", "000011112222333"), true);
  assert.equal(valorConfere("000011112222334", "000011112222333"), false);
  assert.equal(valorConfere("PACIENTE X", "paciente  x"), true);
});

test("data no futuro é barrada antes do portal (o portal recusa e apaga o campo)", () => {
  const agora = new Date("2026-12-03T15:00:00Z"); // 03/12/2026 em Brasília
  const p = payloadOk();
  assert.deepEqual(problemasDoPayload(p, agora), []);
  const futuro = payloadOk();
  futuro.guia.data_autorizacao = "15/02/2027";
  const prob = problemasDoPayload(futuro, agora);
  assert.equal(prob.length, 1);
  assert.ok(prob[0].includes("campo 4") && prob[0].includes("15/02/2027") && prob[0].includes("futuro"));
  const sol = payloadOk();
  sol.guia.data_solicitacao = "04/12/2026";
  assert.ok(problemasDoPayload(sol, agora).some(x => x.includes("campo 22")));
  const exec = payloadOk();
  exec.datas_execucao = ["11/11/2026", "10/12/2026"];
  assert.ok(problemasDoPayload(exec, agora).some(x => x.includes("10/12/2026")));
  const hoje = payloadOk();
  hoje.guia.data_autorizacao = "03/12/2026";
  assert.deepEqual(problemasDoPayload(hoje, agora), []);
});

test("ícones da barra acham os títulos reais do portal (Salvar, Finalizar, Executar)", async () => {
  const { BARRA } = await import("./seletores");
  assert.ok(BARRA.salvar.test("Salvar Salvar"));
  assert.ok(BARRA.finalizar.test("Finalizar Finalizar"));
  assert.ok(BARRA.executar.test("Executar Executar"));
  assert.ok(!BARRA.salvar.test("Limpar Limpar"));
  // Nenhum caractere de controle escondido nos padrões (já aconteceu: ^H no lugar de \b).
  for (const r of Object.values(BARRA)) assert.ok(!/[\x00-\x08]/.test(r.source), r.source);
});

test("página de erro do servidor do portal vira mensagem curta", async () => {
  const { resumirErroServidor } = await import("./regras");
  const pagina = "Server Error in '/PortalTISS' Application.\nInput string was not in a correct format.\nDescription: ...\nException Details: System.FormatException: Input string was not in a correct format.\n[FormatException]\n System.Convert.ToInt32(String value) +48\n PortalTISS.V4_03_00.Digitacao.UserControls.ContratadoExecutanteUC.GetBind(ctm obj) +733";
  assert.equal(resumirErroServidor(pagina), 'Erro do servidor do portal: "Input string was not in a correct format." (em ContratadoExecutanteUC).');
  assert.equal(resumirErroServidor("Guia 1 gerada com sucesso."), "");
});

test("retomada: situação da guia pela linha da pesquisa", async () => {
  const { situacaoDaLinha } = await import("./retomada");
  assert.equal(situacaoDaLinha("1234567 PACIENTE X 000 SP/SADT Em Digitação 03/12/2026").situacao, "em_digitacao");
  assert.equal(situacaoDaLinha("1234567 PACIENTE X 000 SP/SADT Digitação Concluída 03/12/2026").situacao, "digitacao_concluida");
  const outra = situacaoDaLinha("1234567 PACIENTE X SP/SADT Enviada 03/12/2026");
  assert.equal(outra.situacao, "outra");
  assert.equal(outra.texto, "ENVIADA");
});
