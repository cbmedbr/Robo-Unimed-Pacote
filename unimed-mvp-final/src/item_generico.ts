import { Page } from "playwright";
import { logger } from "./utils/logger";
import { CODIGO_ABA_NOVO } from "./utils/codigoAba";

/**
 * "Item genérico" na linha do procedimento (21/12/2026).
 *
 * Alguns códigos estão cadastrados no SGU como item genérico. Para eles, depois que o código é
 * aceito, o portal mostra mais dois campos obrigatórios na linha 1:
 *   Ds. Genérico  → #DS_ITEM_GENERICO_1 (texto, até 80 caracteres)
 *   Vl. Genérico  → #VL_ITEM_GENERICO_1 (decimal, "0,00")
 * Ficam ocultos e desabilitados para os códigos comuns. Sem eles, o portal recusa a finalização
 * com "O valor do campo Descrição do item genérico é obrigatório." e a guia não é criada.
 *
 * O código ABA novo (2250005286) é item genérico; o antigo (2250005103) não era. Os valores
 * abaixo foram definidos pelo responsável em 21/12/2026, a partir de uma guia feita à mão.
 * O robô não inventa texto: código genérico que não está aqui faz o job falhar antes de
 * finalizar, sem criar guia nenhuma.
 */
export const ITEM_GENERICO_POR_CODIGO: Record<string, { descricao: string; valor: string }> = {
  [CODIGO_ABA_NOVO]: { descricao: "TerapiaABA", valor: "0,01" },
};

const SELETOR_DESCRICAO = "#DS_ITEM_GENERICO_1";
const SELETOR_VALOR = "#VL_ITEM_GENERICO_1";
/** Tempo de cada clique/digitação: campo que não responde nisso está travado, não lento. */
const ESPERA_ACAO_MS = 10_000;

/** Só os dígitos: "0,01" e "0.01" e "001" viram "001". */
function digitos(texto: string): string {
  return texto.replace(/\D/g, "");
}

/** Valor do portal confere com o pedido? Compara os dígitos sem zeros à esquerda ("0,01" = "0.01"). */
function valorConfere(lido: string, esperado: string): boolean {
  const a = digitos(lido).replace(/^0+/, "");
  const b = digitos(esperado).replace(/^0+/, "");
  return a !== "" && a === b;
}

/** O portal está pedindo os campos de item genérico nesta linha? (visíveis e habilitados) */
export async function itemGenericoPedido(page: Page): Promise<boolean> {
  const campo = page.locator(SELETOR_DESCRICAO).first();
  if ((await campo.count()) === 0) return false;
  const visivel = await campo.isVisible().catch(() => false);
  const habilitado = await campo.isEnabled().catch(() => false);
  return visivel && habilitado;
}

async function lerCampos(page: Page): Promise<{ descricao: string; valor: string }> {
  const ler = (seletor: string) =>
    page.locator(seletor).first().inputValue().catch(() => "");
  return { descricao: (await ler(SELETOR_DESCRICAO)).trim(), valor: (await ler(SELETOR_VALOR)).trim() };
}

async function escreverValor(page: Page, valor: string): Promise<string> {
  const campo = page.locator(SELETOR_VALOR).first();

  // 1ª tentativa: o texto como a equipe digita ("0,01").
  await campo.click({ timeout: ESPERA_ACAO_MS });
  await campo.fill("", { timeout: ESPERA_ACAO_MS });
  await campo.pressSequentially(valor, { delay: 50, timeout: ESPERA_ACAO_MS });
  await campo.dispatchEvent("change").catch(() => {});
  await campo.blur().catch(() => {});
  let lido = (await campo.inputValue().catch(() => "")).trim();
  if (valorConfere(lido, valor)) return lido;

  // 2ª tentativa: o campo é "decimal" e pode ter máscara que monta a vírgula sozinha
  // a partir dos dígitos ("001" → "0,01"). Nunca testado no portal: por isso a conferência.
  logger.warn({ lido, valor }, "Vl. Genérico não ficou como digitado — tentando só com os dígitos");
  await campo.click({ timeout: ESPERA_ACAO_MS });
  await campo.fill("", { timeout: ESPERA_ACAO_MS });
  await campo.pressSequentially(digitos(valor), { delay: 50, timeout: ESPERA_ACAO_MS });
  await campo.dispatchEvent("change").catch(() => {});
  await campo.blur().catch(() => {});
  lido = (await campo.inputValue().catch(() => "")).trim();
  return lido;
}

/**
 * Preenche Ds. Genérico e Vl. Genérico se o portal pedir. Idempotente: se os campos já estão
 * com os valores certos, não mexe. Chamado depois do "Atualizar" da linha do procedimento e de
 * novo logo antes de Finalizar (o SGU às vezes apaga campos ao recarregar o bloco).
 */
export async function garantirItemGenerico(page: Page, codigo: string): Promise<void> {
  const regra = ITEM_GENERICO_POR_CODIGO[codigo];

  if (!(await itemGenericoPedido(page))) {
    if (regra) {
      logger.warn(
        { codigo },
        "código cadastrado como item genérico, mas o portal não mostrou os campos — seguindo"
      );
    }
    return;
  }

  if (!regra) {
    throw new Error(
      `ITEM_GENERICO_SEM_REGRA: o portal pede "Ds. Genérico" e "Vl. Genérico" para o código ${codigo}, ` +
        "e o robô não sabe o que escrever nesses campos para ele. A guia NÃO foi criada. " +
        "Faça esta guia à mão e peça ao responsável pelo robô para cadastrar os valores deste código."
    );
  }

  const atual = await lerCampos(page);
  if (atual.descricao === regra.descricao && valorConfere(atual.valor, regra.valor)) {
    logger.info(atual, "item genérico já preenchido");
    return;
  }

  logger.info({ codigo, ...regra }, "preenchendo item genérico (Ds. Genérico / Vl. Genérico)");

  const falhar = (detalhe: string): never => {
    throw new Error(
      "ITEM_GENERICO_NAO_PREENCHIDO: não consegui preencher os campos de item genérico do código " +
        `${codigo} (esperado "${regra.descricao}" e ${regra.valor}; ${detalhe}). A guia NÃO foi criada.`
    );
  };

  let valorLido = "";
  try {
    const campoDescricao = page.locator(SELETOR_DESCRICAO).first();
    await campoDescricao.click({ timeout: ESPERA_ACAO_MS });
    await campoDescricao.fill("", { timeout: ESPERA_ACAO_MS });
    await campoDescricao.pressSequentially(regra.descricao, { delay: 50, timeout: ESPERA_ACAO_MS });
    await campoDescricao.dispatchEvent("change").catch(() => {});

    valorLido = await escreverValor(page, regra.valor);
  } catch (err) {
    falhar(`o portal não deixou digitar: ${(err as Error).message.split("\n")[0]}`);
  }

  const depois = await lerCampos(page);
  if (depois.descricao !== regra.descricao || !valorConfere(valorLido, regra.valor)) {
    falhar(`ficou "${depois.descricao}" e "${valorLido}"`);
  }

  logger.info(depois, "item genérico preenchido");
}
