import { Tela } from "./portal";

/**
 * Tabelas do portal (linhas de execução, lote, remessas, recibo).
 *
 * Nada aqui usa posição na TELA: a tabela é achada pelos títulos das colunas,
 * a coluna pelo título (contando colspan) e a linha pela ordem entre as linhas
 * que têm campo, ou pelo texto de outra coluna (nº da guia, do lote...). O
 * elemento achado recebe `data-robo-alvo` e o Playwright age sobre ele. Como
 * o portal recria a tela a cada recarregamento, isto é refeito a cada uso.
 */

type Re = { source: string; flags: string };
const re = (r: RegExp): Re => ({ source: r.source, flags: r.flags });

export type ElementoCelula = "input" | "checkbox" | "radio" | "acao" | "texto";

export interface BuscaNaTabela {
  /** Títulos que a linha de cabeçalho precisa ter (todos). */
  exige: RegExp[];
  /** Coluna do elemento procurado (ignorada para "acao", que olha a linha toda). */
  coluna?: RegExp;
  /** Linha: a i-ésima (0 = primeira) entre as que têm campo editável... */
  indiceComCampo?: number;
  /** ...ou a linha cuja coluna `coluna` tem exatamente este texto... */
  ondeColuna?: { coluna: RegExp; igual: string };
  /** ...e, opcionalmente, também contém este texto em qualquer célula. */
  linhaContem?: RegExp;
  elemento: ElementoCelula;
  /** Para "acao": texto do link/botão (ex.: /^Enviar$/). */
  textoAcao?: RegExp;
}

/**
 * Marca o elemento achado com `data-robo-alvo=marca`. Devolve o texto da
 * célula (para "texto") ou "ok"; null se não achou.
 */
export async function marcarNaTabela(page: Tela, busca: BuscaNaTabela, marca: string): Promise<string | null> {
  const arg = {
    exige: busca.exige.map(re),
    coluna: busca.coluna ? re(busca.coluna) : null,
    indiceComCampo: busca.indiceComCampo ?? null,
    ondeColuna: busca.ondeColuna ? { coluna: re(busca.ondeColuna.coluna), igual: busca.ondeColuna.igual } : null,
    linhaContem: busca.linhaContem ? re(busca.linhaContem) : null,
    elemento: busca.elemento,
    textoAcao: busca.textoAcao ? re(busca.textoAcao) : null,
    marca,
  };
  return page
    .evaluate((a) => {
      const R = (r: { source: string; flags: string }) => new RegExp(r.source, r.flags);
      const limpa = (t: string | null | undefined) => (t || "").replace(/\s+/g, " ").trim();
      document.querySelectorAll(`[data-robo-alvo="${a.marca}"]`).forEach((e) => e.removeAttribute("data-robo-alvo"));

      const linhasDe = (t: HTMLTableElement) =>
        Array.from(t.rows).filter((tr) => tr.closest("table") === t);
      const celulasLogicas = (tr: HTMLTableRowElement) => {
        const out: { cel: HTMLTableCellElement; ini: number; fim: number }[] = [];
        let pos = 0;
        for (const c of Array.from(tr.cells)) {
          const span = Math.max(1, c.colSpan || 1);
          out.push({ cel: c, ini: pos, fim: pos + span - 1 });
          pos += span;
        }
        return out;
      };
      const exige = a.exige.map(R);
      let melhor: { tabela: HTMLTableElement; cab: HTMLTableRowElement; aninhadas: number } | null = null;
      for (const t of Array.from(document.querySelectorAll("table"))) {
        for (const tr of linhasDe(t)) {
          const txt = limpa(tr.textContent);
          if (exige.every((r) => r.test(txt)) && tr.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea").length === 0) {
            const aninhadas = t.querySelectorAll("table").length;
            if (!melhor || aninhadas < melhor.aninhadas) melhor = { tabela: t, cab: tr, aninhadas };
            break;
          }
        }
      }
      if (!melhor) return null;
      const { tabela, cab } = melhor;
      const cabCels = celulasLogicas(cab);
      const colunaDe = (r: { source: string; flags: string } | null) => {
        if (!r) return -1;
        const rx = R(r);
        const achada = cabCels.find((c) => rx.test(limpa(c.cel.textContent)));
        return achada ? achada.ini : -1;
      };
      const celulaNa = (tr: HTMLTableRowElement, col: number) =>
        celulasLogicas(tr).find((c) => col >= c.ini && col <= c.fim)?.cel ?? null;

      const linhas = linhasDe(tabela).filter((tr) => tr !== cab && tr.rowIndex > cab.rowIndex);
      let alvo: HTMLTableRowElement | null = null;
      if (a.indiceComCampo !== null) {
        const comCampo = linhas.filter((tr) => tr.querySelector("input:not([type=hidden]), select, textarea"));
        alvo = comCampo[a.indiceComCampo] ?? null;
      } else if (a.ondeColuna) {
        const col = colunaDe(a.ondeColuna.coluna);
        if (col < 0) return null;
        alvo =
          linhas.find((tr) => {
            const cel = celulaNa(tr, col);
            if (!cel || limpa(cel.textContent) !== a.ondeColuna!.igual) return false;
            return a.linhaContem ? R(a.linhaContem).test(limpa(tr.textContent)) : true;
          }) ?? null;
      }
      if (!alvo) return null;

      let el: Element | null = null;
      let texto = "ok";
      if (a.elemento === "acao") {
        const rx = a.textoAcao ? R(a.textoAcao) : /./;
        el =
          Array.from(alvo.querySelectorAll("a, button, input[type=button], input[type=submit], input[type=image]")).find(
            (e) => rx.test(limpa((e as HTMLInputElement).value || e.textContent || e.getAttribute("title") || ""))
          ) ?? null;
      } else {
        const col = colunaDe(a.coluna);
        const cel = col >= 0 ? celulaNa(alvo, col) : null;
        if (!cel && a.elemento !== "checkbox" && a.elemento !== "radio") return null;
        const raiz = cel ?? alvo;
        if (a.elemento === "input") el = raiz.querySelector("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea");
        if (a.elemento === "checkbox") el = raiz.querySelector("input[type=checkbox]") ?? alvo.querySelector("input[type=checkbox]");
        if (a.elemento === "radio") el = raiz.querySelector("input[type=radio]") ?? alvo.querySelector("input[type=radio]");
        if (a.elemento === "texto") {
          el = raiz;
          texto = limpa(raiz.textContent);
        }
      }
      if (!el) return null;
      el.setAttribute("data-robo-alvo", a.marca);
      return texto;
    }, arg)
    .catch(() => null);
}

/** Quantas linhas com campo editável a tabela tem (0 se não achou). */
export async function contarLinhasComCampo(page: Tela, exige: RegExp[]): Promise<number> {
  let n = 0;
  while (n < 200) {
    const achou = await marcarNaTabela(page, { exige, indiceComCampo: n, elemento: "texto", coluna: exige[0] }, "contagem");
    if (achou === null) break;
    n++;
  }
  return n;
}
