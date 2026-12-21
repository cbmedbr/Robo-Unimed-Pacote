import { Page } from "playwright";
import { Config, InputAutorizacao } from "./types";
import { logger } from "./utils/logger";
import { capturarScreenshot } from "./utils/screenshot";
import { preencherMedicoSolicitante } from "./medico";
import { lerIndicacaoClinica, preencherIndicacaoClinica } from "./indicacao_clinica";
import { renovacaoEhDoMesSeguinte } from "./utils/ciclo";
import { garantirItemGenerico } from "./item_generico";

/** Seletores do campo "Nome do profissional solicitante", na ordem em que o SGU já apareceu. */
const SELETORES_SOLICITANTE = [
  "#NM_PROFISSIONAL",
  'input[name="NM_PROFISSIONAL"]',
  "#NM_SOLIC",
  'input[name="NM_SOLIC"]',
];

/**
 * Quanto esperar pela tela "Operação realizada com sucesso" depois do clique em
 * Finalizar (além dos até 30s de networkidle e 5s fixos que já vêm antes).
 * Longa de propósito: desistir cedo de um portal lento que grava depois deixaria
 * a guia na Unimed sem registro no CRM. Cabe no ROBO_TIMEOUT_MS (180s) do servidor:
 * uma autorização normal leva ~80s.
 */
const ESPERA_TELA_SUCESSO_MS = 40_000;

/**
 * O portal não mostrou a tela de sucesso: a guia NÃO vai para o CRM.
 *
 * Não dá para afirmar que nada foi gravado (o portal pode ter gravado depois),
 * então a mensagem manda conferir antes de repetir. O número em #NR_GUIA vai na
 * mensagem só como pista: é a RESERVA que o SGU faz ao abrir o formulário, não
 * prova de guia criada.
 */
export async function falharGuiaNaoConfirmada(page: Page, config: Config): Promise<never> {
  const reserva = (
    await page.locator("#NR_GUIA").first().inputValue({ timeout: 2000 }).catch(() => "")
  ).trim();

  // Só a faixa VISÍVEL: o portal pode deixar faixas escondidas no HTML.
  const faixa = (
    await page
      .evaluate(() =>
        Array.from(document.querySelectorAll("td.MagnetoErrorDataTD"))
          .filter((el) => el.getClientRects().length > 0)
          .map((el) => (el as HTMLElement).innerText || "")
          .join(" ")
      )
      .catch(() => "")
  )
    .replace(/\s+/g, " ")
    .trim();

  try {
    const fs = await import("fs");
    const pathMod = await import("path");
    fs.writeFileSync(pathMod.resolve("./dump-finalizacao.html"), await page.content(), "utf-8");
    await page.screenshot({ path: pathMod.resolve("./dump-finalizacao.png"), fullPage: true });
  } catch {
    // o dump é diagnóstico; não pode esconder o erro principal
  }

  const screenshot = await capturarScreenshot(page, "guia_nao_confirmada", config.screenshotDir);

  logger.error(
    { reserva, faixa, url: page.url(), screenshot },
    "portal não mostrou 'Operação realizada com sucesso' — guia NÃO confirmada"
  );

  throw new Error(
    "GUIA_NAO_CONFIRMADA: cliquei em Finalizar e o portal não mostrou \"Operação realizada com " +
      "sucesso\". A guia NÃO foi registrada no CRM. " +
      (faixa
        ? `O portal mostrou: "${faixa}". `
        : "Nenhuma mensagem de erro apareceu na tela. ") +
      "Antes de repetir, procure o paciente pelo nome em Utilitários → Consulta Solicitações" +
      (reserva ? ` (o formulário tinha reservado o número ${reserva})` : "") +
      ": se a guia estiver lá, cadastre no CRM à mão em vez de repetir. " +
      `Print: ${screenshot}`
  );
}

/** Lê o nome do solicitante que está no formulário, "" se o campo estiver vazio ou ausente. */
export async function lerSolicitante(page: Page): Promise<string> {
  for (const sel of SELETORES_SOLICITANTE) {
    const valor = await page.locator(sel).first().inputValue().catch(() => null);
    if (valor !== null) return valor.trim();
  }
  return "";
}

/**
 * Garante que o médico solicitante está preenchido antes de finalizar.
 *
 * Se o SGU apagou o campo (acontece ao clicar Atualizar no procedimento),
 * refaz a busca do médico. Se ainda assim ficar vazio, para aqui com uma
 * mensagem legível em vez de deixar o portal recusar com HTML no meio do erro.
 */
async function garantirSolicitantePreenchido(
  page: Page,
  config: Config,
  input: InputAutorizacao
): Promise<void> {
  const antes = await lerSolicitante(page);

  if (antes) {
    logger.info({ solicitante: antes }, "campo solicitante OK");
    return;
  }

  logger.warn(
    { medico: input.medico_solicitante.nome },
    "campo do médico solicitante foi apagado pelo SGU — re-preenchendo antes de finalizar"
  );

  try {
    await preencherMedicoSolicitante(page, input, config);
  } catch (err) {
    throw new Error(
      `FINALIZACAO_FALHOU: o SGU apagou o médico solicitante e não consegui re-preenchê-lo: ${(err as Error).message}`
    );
  }

  const depois = await lerSolicitante(page);
  if (!depois) {
    throw new Error(
      "FINALIZACAO_FALHOU: o SGU apagou o médico solicitante e o campo continuou vazio após " +
        `re-preencher (${input.medico_solicitante.nome}, CRM ${input.medico_solicitante.numero_crm}). ` +
        "A guia NÃO foi salva — sem isto o portal recusaria a finalização."
    );
  }

  logger.info({ solicitante: depois }, "médico solicitante re-preenchido com sucesso");
}

/**
 * Garante que a indicação clínica está preenchida antes de finalizar.
 *
 * Mesmo caso do médico solicitante: o campo é preenchido na etapa 5 e o SGU
 * pode esvaziá-lo depois, ao recarregar pedaços do formulário. Enquanto o
 * campo era opcional isso passava despercebido — a guia era gerada sem
 * indicação clínica e vinha a glosa. Agora é obrigatório para "Outras
 * Terapias", então confere e, se preciso, preenche de novo.
 */
async function garantirIndicacaoClinicaPreenchida(
  page: Page,
  input: InputAutorizacao
): Promise<void> {
  const antes = await lerIndicacaoClinica(page);

  // null = o campo não existe nesta tela. Não inventa erro: quem valida a
  // obrigatoriedade é o portal, e a etapa 5 já teria falhado se ele faltasse.
  if (antes === null) {
    logger.warn("campo Indicação clínica não existe nesta tela — nada a conferir");
    return;
  }

  if (antes) {
    logger.info({ indicacaoClinica: antes }, "campo Indicação clínica OK");
    return;
  }

  logger.warn(
    { cid: input.cid },
    "campo Indicação clínica foi apagado pelo SGU — re-preenchendo antes de finalizar"
  );

  try {
    await preencherIndicacaoClinica(page, input.indicacao_clinica_formatada);
  } catch (err) {
    throw new Error(
      "FINALIZACAO_FALHOU: o SGU apagou a indicação clínica e não consegui re-preenchê-la " +
        `(CID ${input.cid}): ${(err as Error).message}. A guia NÃO foi salva — sem este campo ` +
        "o portal recusa a finalização e a guia seria glosada."
    );
  }

  logger.info("indicação clínica re-preenchida com sucesso");
}

/**
 * Finaliza a autorização: clica Finalizar > Gerar autorização > captura número.
 */
export async function finalizarGuia(
  page: Page,
  config: Config,
  input: InputAutorizacao
): Promise<{
  numero_guia: string;
  data_autorizacao: string;
  screenshot_comprovante_path: string | null;
  senha_autorizacao: string | null;
  situacao: "APROVADO" | "EM_ANALISE" | "NEGADA";
  quantidade_solicitada: number | null;
  quantidade_autorizada: number | null;
}> {
  logger.info("iniciando finalização da guia");

  // O SGU limpa o "Nome do profissional solicitante" ao clicar em Atualizar na
  // linha do procedimento (etapa 7), DEPOIS de o médico já ter sido preenchido
  // na etapa 6. O portal então recusa a finalização com "O valor do campo Nome
  // do profissional solicitante é obrigatório" e a guia não é salva.
  //
  // Isto aqui só avisava ("precisaria re-preencher o médico") e seguia para o
  // clique em Finalizar, ou seja: detectava a falha e ia em frente assim mesmo.
  // Era a causa do FINALIZACAO_FALHOU, o erro mais frequente do robô.
  //
  // Agora re-preenche de fato. Não é mudança de sequência do SOP — o médico
  // continua sendo preenchido na etapa 6; isto é o conserto de um campo que o
  // portal apagou sozinho depois.
  await garantirSolicitantePreenchido(page, config, input);

  // Mesmo problema, campo vizinho: a indicação clínica também pode ter sido
  // esvaziada pelo portal depois de preenchida. Ela virou obrigatória para
  // "Outras Terapias" e foi o que gerou a glosa relatada em 30/09/2026.
  await garantirIndicacaoClinicaPreenchida(page, input);

  // Garante profissional executante (psicólogo do paciente ou Luciano como default)
  await garantirProfissionalExecutante(page, config, input);

  // ÚLTIMA CONFERÊNCIA, já com o dedo no botão.
  //
  // As garantias acima rodam ANTES de mexer no executante — e mexer no
  // executante preenche data e troca o psicólogo, que é o tipo de interação
  // que faz o SGU recarregar o bloco de cima e apagar o médico solicitante
  // (ver "Problemas conhecidos", item 1). Protegíamos o campo e, logo depois,
  // fazíamos o que pode desprotegê-lo.
  //
  // HONESTIDADE SOBRE A EVIDÊNCIA: quando isto entrou, em 17/11/2026, atribuí
  // a ele 24 falhas de "Nome do profissional solicitante é obrigatório". Era
  // falso — aquelas 24 eram erro de classificação do robô (ele lia o atributo
  // `msg-required` do HTML; ver o bloco de detecção mais abaixo), e em pelo
  // menos um caso conferido o campo estava preenchido na tela. Não há caso
  // medido que esta repetição tenha corrigido.
  //
  // Fica porque as duas funções são idempotentes e saem na hora quando o
  // campo já está certo: custa quase nada e fecha a janela entre a proteção e
  // o clique. É precaução barata, não conserto de bug conhecido.
  await garantirSolicitantePreenchido(page, config, input);
  await garantirIndicacaoClinicaPreenchida(page, input);
  // Item genérico (código ABA novo): mesma precaução, os campos ficam no bloco que o SGU recarrega.
  await garantirItemGenerico(page, input.procedimento.codigo);

  // Clica "Finalizar e Gerar guia"
  logger.info("clicando 'Finalizar e Gerar guia'");
  await page.locator('#Botao_Finalizar, input[name="Botao_Finalizar"], input[value="Finalizar"]')
    .first()
    .click({ timeout: 60000 });

  // Portal pode demorar até 30s pra processar a finalização
  await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});

  // Aguarda tela de confirmação de sucesso
  // Sinais de sucesso: ícone verde + "Nº Guia: XXXXXXXX"
  logger.info("aguardando tela de sucesso com número da guia");

  // Aguarda o portal processar
  await new Promise((r) => setTimeout(r, 5000));

  // PRIMEIRO: detecta se há erro de validação visível.
  // Se houver, o número de #NR_GUIA é apenas RESERVA, não confirmação.
  //
  // ONDE OLHAR — e por que isto já esteve errado.
  //
  // Até 17/11/2026 os padrões abaixo rodavam contra `page.content()`, o HTML
  // CRU. Só que o SGU carrega, em CADA campo obrigatório do formulário, um
  // atributo com o texto do erro que ELE MOSTRARIA se o campo estivesse vazio:
  //
  //   <input name="NM_PROFISSIONAL" value="GIOVANNA ..."
  //          msg-required="O valor do campo Nome do profissional solicitante
  //                        é obrigatório.">
  //
  // Esse atributo está lá sempre — com o campo preenchido ou não. Resultado: o
  // padrão /valor do campo .* obrigat/ casava SEMPRE, e qualquer falha nesta
  // tela era reportada como "campo obrigatório", com um trecho de HTML no
  // lugar da mensagem. Foi assim que 4 tentativas seguidas de uma guia em
  // 17/11 viraram "O valor do campo Nome do profissional solicitante é
  // obrigatório" quando o campo estava preenchido e o erro real, na faixa
  // vermelha, era outro: exceção na comunicação com o Autorizador.
  //
  // O próprio portal marca a faixa de erro com `td.MagnetoErrorDataTD` — o JS
  // dele testa `$('.MagnetoErrorDataTD').is(":visible")`. É daí que lemos.
  // Sem faixa, caímos no texto VISÍVEL da página (innerText), nunca no HTML
  // cru: innerText não contém atributos, então nenhum `msg-required` entra.
  const conteudoInicial = await page.content();

  const faixaErro = (
    await page
      .locator("td.MagnetoErrorDataTD")
      .allInnerTexts()
      .catch(() => [] as string[])
  )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  const textoVisivel = await page
    .evaluate(() => document.body.innerText || "")
    .catch(() => "");

  const ondeProcurar = faixaErro || textoVisivel.replace(/\s+/g, " ").trim();

  const padroesErro: { regex: RegExp; nome: string }[] = [
    // "Erro na comunicação com o servidor de validação / Ocorreu uma exceção na
    // comunicação com o Autorizador."
    //
    // O Autorizador é o serviço que o SGU CHAMA para validar a guia; não é o
    // portal. Essa tela significa que ESSA chamada estourou — e isso convive
    // com o portal funcionando normalmente no resto, inclusive no mesmo
    // minuto, para outros pacientes. **Não presuma indisponibilidade geral**:
    // em 17/11/2026 a colaboradora viu essa tela e o portal estava normal.
    //
    // NÃO SE SABE A CAUSA. Já descartados, com dados: não é o portal fora do
    // ar (outras guias passaram nos mesmos minutos); não é intercâmbio (a
    // mesma operadora da carteira tem 53 guias aprovadas em 60 dias); não é o
    // médico solicitante (4 aprovações com o mesmo CRM). O que se observa é
    // que falhas opacas assim já se resolveram sozinhas na 2ª ou 3ª tentativa,
    // para o mesmo paciente, no mesmo dia.
    //
    // Vem PRIMEIRO na lista porque senão os padrões genéricos abaixo a
    // capturam e a classificam como "campo obrigatório".
    {
      regex: /comunica[çc][ãa]o com o (?:servidor de valida[çc][ãa]o|Autorizador)/i,
      nome: "AUTORIZADOR_INDISPONIVEL",
    },
    { regex: /N[ãa]o é permitido/i, nome: "não é permitido" },
    { regex: /valor do campo .* (?:é inv|invalid|obrigat)/i, nome: "campo inválido/obrigatório" },
    { regex: /preench(?:a|er) (?:o|os) campo/i, nome: "preencher campo" },
    { regex: /campo.*obrigatório/i, nome: "campo obrigatório" },
    { regex: /Existem erros/i, nome: "existem erros" },
  ];

  for (const { regex, nome } of padroesErro) {
    const match = ondeProcurar.match(regex);
    if (match) {
      // Com faixa, a mensagem É a faixa inteira — é exatamente o que a
      // colaboradora lê na tela. Sem faixa, recortamos o contexto ao redor.
      const idx = match.index || 0;
      const trecho = faixaErro
        ? faixaErro
        : ondeProcurar.substring(Math.max(0, idx - 100), idx + 400).trim();

      logger.error(
        { tipoErro: nome, trecho, origem: faixaErro ? "faixa-de-erro" : "texto-visivel" },
        "erro de validação detectado pelo portal"
      );

      // Dump pra inspeção
      try {
        const fs = await import("fs");
        const pathMod = await import("path");
        const dumpPath = pathMod.resolve("./dump-finalizacao.html");
        fs.writeFileSync(dumpPath, conteudoInicial, "utf-8");
        const screenshotPath = pathMod.resolve("./dump-finalizacao.png");
        await page.screenshot({ path: screenshotPath, fullPage: true });
        logger.info({ dumpPath, screenshotPath }, "dump da tela de erro salvo");
      } catch {
        // ignora
      }

      // Não é "portal rejeitou o preenchimento": a validação externa estourou.
      // Não manda esperar — pode ser só desta guia, não do portal inteiro. E
      // não afirma que nada foi gravado: o primeiro passo é conferir, para não
      // duplicar. (No caso de 17/11 o HTML trazia cdGuia vazio: nada gravado.)
      if (nome === "AUTORIZADOR_INDISPONIVEL") {
        throw new Error(
          "AUTORIZADOR_INDISPONIVEL: o SGU não conseguiu falar com o Autorizador (o serviço que " +
            "valida a guia). Isso não é erro de preenchimento — e pode acontecer só nesta guia, " +
            "com o portal funcionando normalmente no resto. Casos assim já passaram na 2ª ou 3ª " +
            "tentativa, então vale repetir — mas ANTES confira na lista de guias se esta já foi " +
            "criada, para não gerar duplicada. Se insistir em cair aqui, faça a guia à mão: se a " +
            "mesma faixa aparecer para você, é chamado na Unimed citando a carteira do paciente. " +
            `Mensagem do portal: "${trecho}".`
        );
      }

      throw new Error(`FINALIZACAO_FALHOU: portal rejeitou a finalização. Mensagem: "${trecho}". A guia NÃO foi salva.`);
    }
  }
  let numeroGuia: string | null = null;
  let senhaAutorizacao: string | null = null;
  // Se a leitura da situação falhar, fica EM_ANALISE: pedir revisão é melhor
  // do que liberar sessão contra uma guia que pode não estar aprovada.
  let situacaoGuia: "APROVADO" | "EM_ANALISE" | "NEGADA" = "EM_ANALISE";

  // SÓ É SUCESSO COM A TELA DE SUCESSO.
  //
  // Quando o portal grava a guia, ele vai para /exames/novo/lista_impressao.do e mostra
  // "Operação realizada com sucesso!" com a tabela Nº Guia | Situação | Senha de Autorização.
  //
  // Até 18/12/2026, se essa tela não aparecia em 5s, o robô procurava um número em
  // outros lugares — o campo #NR_GUIA do formulário e um regex solto no texto — e,
  // achando, declarava APROVADO. Só que o SGU preenche #NR_GUIA com um número RESERVADO
  // assim que o formulário abre, inclusive quando depois recusa a guia (o dump de
  // 03/09 tem NR_GUIA=50144371407 ao lado de "EXCEDEU O LIMITE DE SESSÕES DE
  // PSICOTERAPIA"). Mensagens de recusa que não estão em `padroesErro` passavam
  // direto, e o CRM recebia guia ativa, sem senha, que não existe na Unimed. Foi o
  // caso de uma paciente em 17 e 18/12/2026 (duas guias que só existiam no CRM).
  //
  // Por isso não há mais plano B: sem a tela de sucesso, o job falha com
  // GUIA_NAO_CONFIRMADA e nada vai para o CRM. A espera é longa porque um portal
  // lento que grava depois, com o robô já desistido, geraria o erro oposto
  // (guia na Unimed sem registro no CRM) — e a mensagem manda conferir antes de repetir.
  const confirmou = await page
    .waitForFunction(
      () => /Opera[çc][ãa]o realizada com sucesso/i.test(document.body.innerText || ""),
      undefined,
      { timeout: ESPERA_TELA_SUCESSO_MS }
    )
    .then(() => true)
    .catch(() => false);

  if (!confirmou) {
    await falharGuiaNaoConfirmada(page, config);
  }

  try {
    logger.info("tela 'Operação realizada com sucesso' detectada");

    // Tenta capturar número da guia por múltiplos seletores
    // 1) Link com id #linkNrGuia (guias autorizadas/em execução)
    let numero = await page
      .locator('#linkNrGuia')
      .first()
      .textContent({ timeout: 3000 })
      .catch(() => null);

    // 2) Link com classe MagnetoDataLink na tabela de resultados
    if (!numero || !/^\d{8,}$/.test(numero.trim())) {
      numero = await page
        .locator('td.MagnetoDataTD a.MagnetoDataLink')
        .first()
        .textContent({ timeout: 2000 })
        .catch(() => null);
    }

    // 3) TD com número de 8+ dígitos (guias em estudo — sem link, só texto no TD)
    if (!numero || !/^\d{8,}$/.test(numero.trim())) {
      const tds = await page.locator('td.MagnetoDataTD').allTextContents().catch(() => []);
      for (const td of tds) {
        const clean = td.trim();
        if (/^\d{8,}$/.test(clean)) {
          numero = clean;
          break;
        }
      }
    }

    if (numero && /^\d{8,}$/.test(numero.trim())) {
      numeroGuia = numero.trim();
      logger.info({ numeroGuia, fonte: "tabela sucesso" }, "número da guia capturado");
    }

    // Captura senha de autorização também (5ª td da linha de dados)
    if (numeroGuia) {
      try {
        // Senha aparece como número de 7 dígitos numa td logo após "SP/SADT"
        const conteudoSucesso = await page.content();
        const matchSenha = conteudoSucesso.match(/SP\/SADT[\s\S]*?<td[^>]*>(\d{6,8})/i);
        if (matchSenha) {
          senhaAutorizacao = matchSenha[1];
          logger.info({ senha: senhaAutorizacao }, "senha de autorização capturada");
        }

        // Detecta situação da guia.
        // Coluna "Situação" aparece logo após o número da guia. Pode conter:
        //   "Em execução" → guia aprovada (status APROVADO)
        //   "Em estudo" ou "Em análise" → guia gerada mas aguardando análise (status EM_ANALISE)
        //   "Negado" → guia negada pela Unimed (status NEGADA)
        // Buscamos o trecho próximo ao linkNrGuia ou no conteúdo geral da tabela.

        // Primeiro: detectar NEGADO (prioridade — evita cadastrar guia ativa por engano)
        const matchNegado = conteudoSucesso.match(
          /(?:linkNrGuia[\s\S]{0,500}?)?<span>\s*(Negad[ao]|Recusad[ao]|N[ãa]o\s+autorizad[ao]|Cancelad[ao])\s*<\/span>/i
        ) || conteudoSucesso.match(
          /Situa[çc][ãa]o[\s\S]{0,200}?(Negad[ao]|Recusad[ao])/i
        );
        if (matchNegado) {
          situacaoGuia = "NEGADA";
          logger.error(
            { texto_situacao: matchNegado[1] },
            "guia NEGADA pela Unimed"
          );
        } else {
          // Segundo: detectar EM ANÁLISE
          const matchEmAnalise = conteudoSucesso.match(
            /(?:linkNrGuia[\s\S]{0,500}?)?<span>\s*(Em\s+(?:estudo|an[áa]lise))\s*<\/span>/i
          ) || conteudoSucesso.match(
            /Situa[çc][ãa]o[\s\S]{0,200}?(Em\s+(?:estudo|an[áa]lise))/i
          );
          if (matchEmAnalise) {
            situacaoGuia = "EM_ANALISE";
            logger.warn(
              { texto_situacao: matchEmAnalise[1] },
              "guia ficou EM ANÁLISE — Unimed precisa aprovar manualmente"
            );
          } else {
            const matchEmExecucao = conteudoSucesso.match(
              /linkNrGuia[\s\S]{0,500}?<span>\s*Em\s+execu[çc][ãa]o\s*<\/span>/i
            );
            if (matchEmExecucao) {
              situacaoGuia = "APROVADO";
              logger.info("guia autorizada — situação EM EXECUÇÃO");
            } else {
              // Não achou nenhum — assumir EM_ANALISE por segurança (melhor pedir revisão do que liberar indevidamente)
              situacaoGuia = "EM_ANALISE";
              logger.warn("situação da guia não detectada no HTML, assumindo EM_ANALISE por segurança");
            }
          }
        }
      } catch {
        // ignora se não achar senha/situação
      }
    }
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "falha ao ler a tabela da tela de sucesso");
  }

  // === DUMP da tela de sucesso (SEMPRE, para diagnóstico da situação) ===
  try {
    const fs = await import("fs");
    const pathMod = await import("path");
    const html = await page.content();
    const dumpPath = pathMod.resolve("./dump-sucesso.html");
    fs.writeFileSync(dumpPath, html, "utf-8");
    const screenshotPath = pathMod.resolve("./dump-sucesso.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });
    logger.info({ dumpPath, screenshotPath, situacaoGuia, numeroGuia }, "dump da tela de sucesso salvo");
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "falha ao dumpar tela de sucesso");
  }

  // === DUMP adicional se falhou capturar número ===
  if (!numeroGuia) {
    try {
      const fs = await import("fs");
      const pathMod = await import("path");
      const html = await page.content();
      const dumpPath = pathMod.resolve("./dump-finalizacao.html");
      fs.writeFileSync(dumpPath, html, "utf-8");
      const screenshotPath = pathMod.resolve("./dump-finalizacao.png");
      await page.screenshot({ path: screenshotPath, fullPage: true });
      logger.info({ dumpPath, screenshotPath }, "dump da finalização salvo");
    } catch (err) {
      logger.warn({ err: (err as Error).message }, "falha ao dumpar finalização");
    }
  }

  if (!numeroGuia) {
    // Aqui a Unimed CONFIRMOU a guia — só não achamos o número na tabela.
    // Repetir geraria duplicada.
    const screenshotErro = await capturarScreenshot(
      page,
      "numero_nao_capturado",
      config.screenshotDir
    );
    throw new Error(
      "NUMERO_GUIA_NAO_CAPTURADO: o portal mostrou \"Operação realizada com sucesso\", então a guia " +
        "FOI criada na Unimed, mas não consegui ler o número dela. NÃO repita (geraria guia duplicada): " +
        "procure a guia do paciente em Utilitários → Consulta Solicitações e cadastre no CRM à mão. " +
        `Print: ${screenshotErro}`
    );
  }

  logger.info({ numeroGuia }, "guia gerada com sucesso");

  // Captura screenshot do comprovante
  const screenshotPath = await capturarScreenshot(
    page,
    `sucesso_${numeroGuia}`,
    config.screenshotDir
  );

  const dataAutorizacao = new Date().toISOString().split("T")[0];

  // Quanto a Unimed REALMENTE autorizou — pode ser menos que o pedido
  const { solicitada, autorizada } = await lerQuantidades(page);

  return {
    numero_guia: numeroGuia,
    data_autorizacao: dataAutorizacao,
    screenshot_comprovante_path: screenshotPath,
    senha_autorizacao: senhaAutorizacao,
    situacao: situacaoGuia,
    quantidade_solicitada: solicitada,
    quantidade_autorizada: autorizada,
  };
}

/**
 * Lê "Qt. Solic." e "Qt. Autoriz." da tela que o portal mostra depois de gerar
 * a guia. A Unimed pode autorizar menos do que foi pedido, e com pedidos de
 * 9-13 sessões isso deixa de ser raro — gravar o pedido como se fosse o
 * autorizado faria o CRM liberar sessão contra saldo inexistente.
 *
 * Duas formas de leitura, porque a tela varia:
 *   1. campos de formulário (`QT_AUTORIZADA_1`), como no fluxo de execução;
 *   2. células da tabela de procedimentos, quando a tela é somente leitura —
 *      aí a quantidade vem em `<td>`, localizada pela posição do cabeçalho
 *      "Qt. Autoriz.", não por índice fixo (a tabela tem colunas variáveis).
 *
 * Devolve `null` quando não encontra. Isso é esperado em guia "em análise",
 * que ainda não tem quantidade autorizada — quem chama decide o que fazer.
 */
export async function lerQuantidades(
  page: Page
): Promise<{ solicitada: number | null; autorizada: number | null }> {
  const numero = (v: string | null | undefined): number | null => {
    if (!v) return null;
    const n = parseInt(String(v).replace(/\D/g, ""), 10);
    return Number.isFinite(n) ? n : null;
  };

  // 1. Campos de formulário
  try {
    const solic = numero(await page.inputValue('input[name="QT_SOLIC_1"]').catch(() => null));
    const autoriz = numero(await page.inputValue('input[name="QT_AUTORIZADA_1"]').catch(() => null));
    if (autoriz !== null || solic !== null) {
      logger.info({ solicitada: solic, autorizada: autoriz, via: "input" }, "quantidades lidas");
      return { solicitada: solic, autorizada: autoriz };
    }
  } catch {
    // segue para a tabela
  }

  // 2. Células da tabela, pela posição do cabeçalho
  try {
    const achado = await page.evaluate(() => {
      const limpar = (s: string) => s.replace(/ /g, " ").replace(/\s+/g, " ").trim();
      for (const tabela of Array.from(document.querySelectorAll("table"))) {
        const linhas = Array.from(tabela.querySelectorAll("tr"));
        const iCab = linhas.findIndex((tr) =>
          Array.from(tr.querySelectorAll("td,th")).some((c) => /Qt\.?\s*Autoriz/i.test(limpar(c.textContent || "")))
        );
        if (iCab < 0) continue;

        const cabecalho = Array.from(linhas[iCab].querySelectorAll("td,th")).map((c) => limpar(c.textContent || ""));
        const colAutoriz = cabecalho.findIndex((t) => /Qt\.?\s*Autoriz/i.test(t));
        const colSolic = cabecalho.findIndex((t) => /Qt\.?\s*Solic/i.test(t));

        for (const tr of linhas.slice(iCab + 1)) {
          const celulas = Array.from(tr.querySelectorAll("td")).map((c) => limpar(c.textContent || ""));
          if (celulas.length !== cabecalho.length) continue;
          const autoriz = colAutoriz >= 0 ? celulas[colAutoriz] : "";
          const solic = colSolic >= 0 ? celulas[colSolic] : "";
          if (/^\d+$/.test(autoriz) || /^\d+$/.test(solic)) {
            return { solicitada: solic, autorizada: autoriz };
          }
        }
      }
      return null;
    });

    if (achado) {
      const r = { solicitada: numero(achado.solicitada), autorizada: numero(achado.autorizada) };
      logger.info({ ...r, via: "tabela" }, "quantidades lidas");
      return r;
    }
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "falha ao ler quantidades na tabela");
  }

  // Não achar não é erro, mas precisa aparecer: se passar a acontecer sempre,
  // o CRM volta a gravar o pedido como se fosse o autorizado.
  logger.warn("não consegui ler Qt. Autoriz. na tela — o servidor vai usar a quantidade solicitada");
  return { solicitada: null, autorizada: null };
}

async function garantirProfissionalExecutante(page: Page, config: Config, input: InputAutorizacao): Promise<void> {
  if (!input.psicologo_executante_nome) {
    throw new Error(
      "FINALIZACAO_FALHOU: psicologo_executante_nome não informado. " +
      "Não é permitido usar fallback para Luciano — o psicólogo correto deve ser selecionado no CRM."
    );
  }
  const nomeBusca = input.psicologo_executante_nome;
  logger.info({ nomeBusca }, "garantindo profissional executante");

  // "Data do Atendimento" — só preenche em autorização retroativa (dia 1).
  // Primeira guia e renovação do mês seguinte usam data de hoje, que já vem preenchida.
  const hoje = new Date();
  const ehRetroativo = !input.is_primeira_guia && !renovacaoEhDoMesSeguinte(hoje);

  if (ehRetroativo) {
    const dataAtend = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
    const dd = String(dataAtend.getDate()).padStart(2, "0");
    const mm = String(dataAtend.getMonth() + 1).padStart(2, "0");
    const dataAtendFormatada = `${dd}/${mm}/${dataAtend.getFullYear()} 00:00`;

    const seletoresDataAtend = [
      '#DT_ATENDIMENTO', 'input[name="DT_ATENDIMENTO"]',
      '#DT_ATEND', 'input[name="DT_ATEND"]',
      '#DT_INI_FATURAMENTO', 'input[name="DT_INI_FATURAMENTO"]',
    ];
    let preenchido = false;
    for (const sel of seletoresDataAtend) {
      try {
        const elem = page.locator(sel).first();
        if (await elem.isVisible({ timeout: 1000 })) {
          await page.evaluate((s) => {
            const el = document.querySelector(s) as HTMLInputElement | null;
            if (el) el.removeAttribute('readonly');
          }, sel);
          await elem.fill(dataAtendFormatada);
          await elem.press("Tab");
          logger.info({ seletor: sel, data: dataAtendFormatada }, "campo Data do Atendimento preenchido (retroativo)");
          preenchido = true;
          break;
        }
      } catch { /* próximo */ }
    }
    if (!preenchido) {
      try {
        const elem = page.locator('td:has-text("Data do Atendimento") input, td:has-text("Data do atendimento") input').first();
        if (await elem.isVisible({ timeout: 2000 })) {
          await elem.evaluate((el: HTMLInputElement) => el.removeAttribute('readonly'));
          await elem.fill(dataAtendFormatada);
          await elem.press("Tab");
          logger.info({ data: dataAtendFormatada }, "campo Data do Atendimento preenchido via label (retroativo)");
          preenchido = true;
        }
      } catch { /* ignora */ }
    }
    if (!preenchido) {
      logger.warn("campo Data do Atendimento não encontrado — continuando sem preencher");
    }
  } else {
    logger.info("Data do Atendimento não alterada (primeira guia ou últimos 7 dias — campo usa data atual)");
  }

  // Normaliza acentos (CRM pode ter "Débora", SGU tem "DEBORA")
  const stripAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  const termosNormalizados = stripAccents(nomeBusca).split(/\s+/);

  // Busca por PALAVRAS COMPLETAS (não substring) com prioridade para match exato.
  // score 3 = match exato (mesma qtde de palavras), score 2 = poucas extras, score 1 = contém todas.
  // "ANA SILVA" NÃO casa com "MARIANA SILVA" porque "ANA" !== "MARIANA" (word boundary).
  const resultado = await page.evaluate(`
    (function(termos) {
      var strip = function(s) { return s.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toUpperCase(); };
      var selects = document.querySelectorAll('select');
      var melhorMatch = null;
      var melhorScore = 0;
      for (var i = 0; i < selects.length; i++) {
        var sel = selects[i];
        if (sel.options.length < 2) continue;
        for (var j = 0; j < sel.options.length; j++) {
          var o = sel.options[j];
          if (!o.value || o.value === '' || o.value === '0') continue;
          var textoNorm = strip(o.text);
          var palavrasOpcao = textoNorm.split(/\\s+/).filter(function(w) { return w.length > 0; });
          var todosTermosCasam = true;
          for (var k = 0; k < termos.length; k++) {
            var termoCasou = false;
            for (var m = 0; m < palavrasOpcao.length; m++) {
              if (palavrasOpcao[m] === termos[k]) { termoCasou = true; break; }
            }
            if (!termoCasou) { todosTermosCasam = false; break; }
          }
          if (!todosTermosCasam) continue;
          var score = 1;
          if (palavrasOpcao.length === termos.length) score = 3;
          else if (palavrasOpcao.length <= termos.length + 2) score = 2;
          if (score > melhorScore) {
            melhorScore = score;
            melhorMatch = { name: sel.getAttribute('name'), id: sel.getAttribute('id'), value: o.value, text: o.text, score: score };
          }
          if (score === 3) return melhorMatch;
        }
      }
      return melhorMatch;
    })(${JSON.stringify(termosNormalizados)})
  `);

  if (!resultado) {
    // Loga todas as opções disponíveis para diagnóstico
    const opcoes = await page.evaluate(`
      (function() {
        var selects = document.querySelectorAll('select');
        var todas = [];
        for (var i = 0; i < selects.length; i++) {
          var sel = selects[i];
          if (sel.options.length < 2) continue;
          for (var j = 0; j < sel.options.length; j++) {
            var o = sel.options[j];
            if (!o.value || o.value === '' || o.value === '0') continue;
            todas.push({ select: sel.getAttribute('name') || sel.getAttribute('id'), text: o.text, value: o.value });
          }
        }
        return todas;
      })()
    `);
    logger.error({ nomeBusca, termos: termosNormalizados, opcoesDisponiveis: opcoes }, "profissional NÃO encontrado — opções disponíveis logadas");

    throw new Error(
      `FINALIZACAO_FALHOU: profissional executante "${nomeBusca}" não encontrado no select do SGU. ` +
      `Verifique se o psicólogo está cadastrado como profissional na Unimed.`
    );
  }

  logger.info({ resultado }, "select do profissional executante encontrado");
  const seletor = resultado.id
    ? `#${resultado.id}`
    : `select[name="${resultado.name}"]`;
  await page.locator(seletor).selectOption({ value: resultado.value });
  logger.info({ seletor, value: resultado.value, text: resultado.text, score: resultado.score }, "profissional executante selecionado");

  // Aguarda Botao_Finalizar aparecer (fica oculto até escolher executante)
  await page.waitForFunction(
    () => {
      const btn = document.querySelector('#Botao_Finalizar') as HTMLInputElement | null;
      if (!btn) return false;
      const rect = btn.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    },
    { timeout: 10000 }
  ).catch(() => {
    logger.warn("Botao_Finalizar não apareceu após selecionar executante");
  });
}
