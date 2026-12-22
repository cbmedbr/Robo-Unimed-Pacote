import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import {
  MARCADOR_NUMEROS, escolherExecutante, escolherOpcao, formatarValorBR, hojeBrasilia, lerDetalhesGuia, lerMarcadorNumeros,
  linhaComCerquilhaSemAspas, mapearColunas, mensagemRetomada, problemaDaGuiaPesquisada, problemaDasLinhasDoPortal,
  problemaDosDetalhes, problemasDoAnexo, problemasDoPayload, problemasDoResumo, valorConfere,
} from "./regras";
import { PayloadCasacaresc } from "./tipos";

// Todos os dados abaixo são FICTÍCIOS.
const agora = new Date("2026-12-22T15:00:00Z");
const payload = (): PayloadCasacaresc => ({
  job_id: "job-1",
  operadora: "CASACARESC",
  tipo_robo: "execucao",
  guia: { senha: "ABC123", numero_carteira: "0001234567890", nome_beneficiario: "FULANO DE TESTE" },
  procedimento: { tipo: "tipico", codigo: "50000470", valor_unitario: 83.66 },
  profissional_executante: null,
  datas_execucao: ["01/12/2026", "08/12/2026"],
  anexo_guia: { storage_bucket: "b", storage_path: "p/guia.pdf", nome_arquivo: "guia.pdf" },
});

test("payload válido não tem problemas", () => {
  assert.deepEqual(problemasDoPayload(payload(), agora), []);
});

test("código e valor têm que bater com a tabela", () => {
  const a = payload();
  a.procedimento.valor_unitario = 110;
  assert.ok(problemasDoPayload(a, agora).some((x) => x.includes("não bate com o do código")));
  const b = payload();
  b.procedimento = { tipo: "tea", codigo: "225000286", valor_unitario: 110 };
  assert.deepEqual(problemasDoPayload(b, agora), []);
  b.procedimento.codigo = "999";
  assert.ok(problemasDoPayload(b, agora).some((x) => x.includes("desconhecido")));
});

test("datas: formato, futuro, inexistente e repetida", () => {
  const p = payload();
  p.datas_execucao = ["23/12/2026", "31/02/2026", "2026-12-01", "01/12/2026", "01/12/2026"];
  const out = problemasDoPayload(p, agora).join(" | ");
  assert.match(out, /23\/12\/2026 está no futuro/);
  assert.match(out, /31\/02\/2026/);
  assert.match(out, /2026-12-01/);
  assert.match(out, /01\/12\/2026 repetida/);
  const hoje = payload();
  hoje.datas_execucao = [hojeBrasilia(agora)];
  assert.deepEqual(problemasDoPayload(hoje, agora), []);
});

test("sem a senha o pedido é recusado; o Nº Guia Prestador é opcional", () => {
  const p = payload();
  assert.deepEqual(problemasDoPayload(p, agora), []);
  p.guia.numero_guia_prestador = "333444";
  assert.deepEqual(problemasDoPayload(p, agora), []);
  p.guia.senha = " ";
  assert.match(problemasDoPayload(p, agora).join(" "), /A guia está sem a senha no CRM\. Confira a guia autorizada\./);
});

test("sem anexo, sem datas e executante sem nome", () => {
  const p = payload();
  p.anexo_guia = { storage_bucket: "", storage_path: "", nome_arquivo: "" };
  p.datas_execucao = [];
  p.profissional_executante = { nome: " ", conselho: "CRP", numero_conselho: "1", uf: "SC" };
  const out = problemasDoPayload(p, agora).join(" | ");
  assert.match(out, /anexo_guia/);
  assert.match(out, /sem datas/);
  assert.match(out, /sem nome/);
});

test("anexo: tipo e tamanho", () => {
  assert.deepEqual(problemasDoAnexo("guia.PDF", 1000), []);
  assert.deepEqual(problemasDoAnexo("a.zip", 15 * 1024 * 1024), []);
  assert.equal(problemasDoAnexo("a.exe", 1000).length, 1);
  assert.equal(problemasDoAnexo("a.pdf", 15 * 1024 * 1024 + 1).length, 1);
  assert.equal(problemasDoAnexo("a.pdf", 0).length, 1);
});

test("valor no formato do portal e comparação de campos", () => {
  assert.equal(formatarValorBR(83.66), "83,66");
  assert.equal(formatarValorBR(110), "110,00");
  assert.ok(valorConfere("83,66", "83,66"));
  assert.ok(valorConfere("1,00", "1"));
  assert.ok(valorConfere("01/12/2026", "01/12/2026"));
  assert.ok(!valorConfere("02/12/2026", "01/12/2026"));
  assert.ok(!valorConfere("83,60", "83,66"));
});

test("marcador do número da guia de cobrança e trava anti-duplicação", () => {
  assert.equal(MARCADOR_NUMEROS, "@@CASACARESC_NUMEROS");
  assert.deepEqual(lerMarcadorNumeros('@@CASACARESC_NUMEROS {"numero_guia_cobranca":"778899"}'), { numero_guia_cobranca: "778899" });
  assert.equal(lerMarcadorNumeros('@@CASACARESC_NUMEROS {"numero_guia_cobranca":null}'), null);
  assert.equal(lerMarcadorNumeros("[casacaresc x] login ok"), null);
  assert.equal(lerMarcadorNumeros("@@CASACARESC_NUMEROS {quebrado"), null);
  assert.equal(mensagemRetomada({ numero_guia_cobranca: null }), null);
  assert.match(mensagemRetomada({ numero_guia_cobranca: "778899" })!, /778899/);
});

test("pesquisa: exatamente 1 guia, Autorizada, SP/SADT, carteirinha certa", () => {
  const p = payload();
  const boa = { celulas: ["", "01/12/2026", "333444", "555666", "Autorizada", "Solicit. SP/SADT", "FULANO DE TESTE", "0001234567890"] };
  assert.equal(problemaDaGuiaPesquisada([boa], p), null);
  // Nº Guia Prestador opcional: se vier, tem que bater com a coluna da lista.
  assert.equal(problemaDaGuiaPesquisada([boa], { ...p, guia: { ...p.guia, numero_guia_prestador: "333444" } }), null);
  assert.match(problemaDaGuiaPesquisada([boa], { ...p, guia: { ...p.guia, numero_guia_prestador: "999000" } })!, /Guia Prestador/);
  assert.match(problemaDaGuiaPesquisada([{ celulas: ["777888", "Autorizada", "Solicit. SP/SADT", "0001234567890"] }], { ...p, guia: { ...p.guia, numero_guia_prestador: "333444" } })!, /Guia Prestador/);
  assert.match(problemaDaGuiaPesquisada([], p)!, /nenhuma guia/);
  assert.match(problemaDaGuiaPesquisada([boa, boa], p)!, /2 guias/);
  assert.match(problemaDaGuiaPesquisada([{ celulas: ["333444", "Em análise", "Solicit. SP/SADT", "0001234567890"] }], p)!, /não está "Autorizada"/);
  assert.match(problemaDaGuiaPesquisada([{ celulas: ["333444", "Autorizada", "Consulta", "0001234567890"] }], p)!, /SP\/SADT/);
  assert.match(problemaDaGuiaPesquisada([{ celulas: ["333444", "Autorizada", "Solicit. SP/SADT", "9999999"] }], p)!, /outra carteirinha/);
});

test("linhas do portal: suficientes e do procedimento", () => {
  const p = payload();
  assert.equal(problemaDasLinhasDoPortal([{ codigo: "50000470 Sessão" }, { codigo: "50000470 Sessão" }, { codigo: "50000470" }], p), null);
  assert.match(problemaDasLinhasDoPortal([{ codigo: "50000470" }], p)!, /1 linha/);
  assert.match(problemaDasLinhasDoPortal([{ codigo: "50000470" }, { codigo: "225000286" }], p)!, /não são do procedimento/);
});

test("colunas da tabela de itens pelo cabeçalho", () => {
  const c = mapearColunas(["", "CBO", "Data Realização", "Quantidade", "Fator", "Vlr. Unit.", "Vlr. Unit. Inform.", "Vlr. Inform. Total", ""]);
  assert.deepEqual(c, { cbo: 1, data: 2, quantidade: 3, fator: 4, valorUnitario: 6, valorTotal: 7 });
});

test("resumo: linhas, datas, procedimento e total", () => {
  const p = payload();
  const ok = { linhas: [{ data: "01/12/2026", codigo: "50000470" }, { data: "08/12/2026", codigo: "50000470" }], totalGeral: 167.32 };
  assert.deepEqual(problemasDoResumo(ok, p), []);
  assert.ok(problemasDoResumo({ ...ok, totalGeral: 83.66 }, p).some((x) => x.includes("Total Geral")));
  assert.ok(problemasDoResumo({ ...ok, totalGeral: null }, p).length > 0);
  assert.ok(problemasDoResumo({ ...ok, linhas: [ok.linhas[0]] }, p).length > 0);
  assert.ok(problemasDoResumo({ ...ok, linhas: [ok.linhas[0], { data: "09/12/2026", codigo: "50000470" }] }, p).some((x) => x.includes("datas")));
});

test("Detalhes da Guia: lê o Nº Guia Prestador e confere a solicitação", () => {
  const texto = "Detalhes da Guia\nNº Guia Prestador\n778899\nNº Guia de Solicitação: 111222\nDados do Pagamento\nValor";
  const d = lerDetalhesGuia(texto);
  assert.equal(d.numeroPrestador, "778899");
  assert.equal(d.numeroSolicitacao, "111222");
  assert.equal(problemaDosDetalhes(d, ["111222"]), null);
  assert.equal(problemaDosDetalhes(d, ["000999", "111222"]), null);
  assert.match(problemaDosDetalhes(d, ["000999", undefined])!, /não é a guia pesquisada/);
  assert.match(problemaDosDetalhes({ ...d, temDadosPagamento: false }, ["111222"])!, /Dados do Pagamento/);
  assert.match(problemaDosDetalhes({ ...d, numeroPrestador: null }, ["111222"])!, /Prestador/);
});

test("opções de lista: exata sem prefixo, ou única que contém", () => {
  assert.equal(escolherOpcao(["Selecione", "23 - Terapias", "04 - Consulta"], "Terapias"), 1);
  assert.equal(escolherOpcao(["Acidente de trabalho", "Não acidente", "Outros acidentes"], "Não acidente"), 1);
  assert.equal(escolherOpcao(["Hospitalar", "Ambulatorial"], "Ambulatorial"), 1);
  assert.equal(escolherOpcao(["Terapias A", "Terapias B"], "Terapias"), null);
  assert.equal(escolherOpcao(["Consulta"], "Terapias"), null);
});

test("executante: exatamente 1 opção ou fica o Luciano", () => {
  const prof = { nome: "Maria Souza", conselho: "CRP", numero_conselho: "12/34567", uf: "SC" };
  assert.equal(escolherExecutante(["LUCIANO NOCETI E VIEIRA", "MARIA SOUZA - CRP 12/34567"], prof), 1);
  assert.equal(escolherExecutante(["LUCIANO NOCETI E VIEIRA"], prof), null);
  assert.equal(escolherExecutante(["MARIA SOUZA - CRP 12/34567", "MARIA SOUZA - CRP 12/99999"], prof), 0);
  assert.equal(escolherExecutante(["MARIA SOUZA - CRP 12/00001", "MARIA SOUZA - CRP 12/99999"], prof), null);
  assert.equal(escolherExecutante(["DRA M. S. - CRP 12/34567", "LUCIANO"], prof), 0);
});

test(".env: senha com # sem aspas é detectada", () => {
  assert.ok(linhaComCerquilhaSemAspas("SENHA=abc#def", "SENHA"));
  assert.ok(!linhaComCerquilhaSemAspas('SENHA="abc#def"', "SENHA"));
  assert.ok(!linhaComCerquilhaSemAspas("SENHA=abcdef", "SENHA"));
});

test("nenhum arquivo do robô tem caractere de controle escondido (ex.: ^H no lugar de \\b)", () => {
  const pasta = __dirname;
  for (const nome of fs.readdirSync(pasta).filter((n) => n.endsWith(".ts"))) {
    const texto = fs.readFileSync(path.join(pasta, nome), "utf-8");
    // Permite só tab (9), LF (10) e CR (13).
    // eslint-disable-next-line no-control-regex
    const achou = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.exec(texto);
    assert.equal(achou, null, `${nome} tem caractere de controle (código ${achou?.[0].charCodeAt(0)})`);
  }
});
