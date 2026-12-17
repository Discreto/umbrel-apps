import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Report } from "../web/src/components/report.js";

const html = (text: string) => renderToStaticMarkup(createElement(Report, { text }));

describe("the AI report on the page (model output is untrusted)", () => {
  it("shows headings, bold, lists and http(s) links", () => {
    const h = html("## Sources\n- [Numista](https://en.numista.com/x) and **bold**\n- see https://colnect.com/en/pins here");
    expect(h).toContain("<h4");
    expect(h).toContain('<a href="https://en.numista.com/x" target="_blank" rel="noopener noreferrer nofollow"');
    expect(h).toContain("<strong");
    expect(h).toContain('href="https://colnect.com/en/pins"');
  });
  it("never makes a link of other schemes and never passes HTML through", () => {
    const h = html("[click](javascript:alert(1)) <img src=x onerror=alert(1)> [x](data:text/html,hi)");
    expect(h).not.toContain("<a");
    expect(h).not.toContain("<img");
    expect(h).toContain("&lt;img");
  });
  it("copes with a long hostile line quickly", () => {
    const t0 = Date.now();
    html("[".repeat(50_000) + "**".repeat(50_000) + "http://" + "a".repeat(50_000));
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe("the AI report in Portuguese (1.5.2)", async () => {
  const { reportLinePt } = await import("../web/src/lib/report-pt.js");
  it("puts the fixed parts into European Portuguese and leaves what the model wrote as it is", () => {
    expect(reportLinePt("## Layer 1: object identity (A. visually observed)")).toBe("## Camada 1: identificação do objeto (A. observado nas fotografias)");
    expect(reportLinePt("**Shown on the item:** The Last Ship (work), Sting (person)")).toBe("**Indicado no item:** The Last Ship (obra), Sting (pessoa)");
    expect(reportLinePt("**Inscriptions:** “THE LAST SHIP”, “OLYMPI” (partly legible)")).toBe("**Inscrições:** “THE LAST SHIP”, “OLYMPI” (parcialmente legível)");
    expect(reportLinePt("**Colours:** —")).toBe("**Cores:** —");
    expect(reportLinePt("- **Year or period:** not found")).toBe("- **Ano ou período:** não encontrado");
    expect(reportLinePt("- **Year or period:** Unknown")).toBe("- **Ano ou período:** Desconhecido");
    expect(reportLinePt("- **Value:** Unknown (not researched)")).toBe("- **Valor:** Desconhecido (não pesquisado)");
    expect(reportLinePt("- **Value:** € 3,00 to € 5,50 [S1, S3] (price guides and sold listings)")).toBe("- **Valor:** € 3,00 a € 5,50 [S1, S3] (guias de preços e vendas concluídas)");
    expect(reportLinePt("- **Value:** € 14,13 on average (3 prices, € 12,29 to € 16,10) [S1, S2] (asking prices in shops and listings) (converted from USD at the European Central Bank rate of 2026-12-11)"))
      .toBe("- **Valor:** € 14,13 em média (3 preços, € 12,29 a € 16,10) [S1, S2] (preços pedidos em lojas e anúncios) (convertido de USD à taxa do Banco Central Europeu de 2026-12-11)");
    expect(reportLinePt("**Searched for:** “Image search (Google Lens) – 8 pages with this picture”")).toBe("**Pesquisas feitas:** “Pesquisa por imagem (Google Lens) – 8 páginas com esta imagem”");
    expect(reportLinePt("- **Year or period:** 2021 [S6] (one shop or listing only, not verified)")).toBe("- **Ano ou período:** 2021 [S6] (apenas uma loja ou anúncio, não verificado)");
    expect(reportLinePt("**Other prices seen (not counted in the value):** € 400,00 [S3]")).toBe("**Outros preços encontrados (não contam para o valor):** € 400,00 [S3]");
    expect(reportLinePt("- S4: [Colnect](https://colnect.com/x) – Collector database")).toBe("- S4: [Colnect](https://colnect.com/x) – Base de dados de colecionadores");
    expect(reportLinePt("- THE LAST SHIP BY STING THE MUSICAL. [S1] – It only repeats the text on the item.")).toBe("- THE LAST SHIP BY STING THE MUSICAL. [S1] – Limita-se a repetir o texto do item.");
    expect(reportLinePt("- Rio 2016 had 50,000 volunteers. [S3] – The source doesn't give 50,000.")).toBe("- Rio 2016 had 50,000 volunteers. [S3] – A fonte não indica 50,000.");
    expect(reportLinePt("- **Visual identification: HIGH** – lanyard: clearly legible text and at least one logo or named subject seen on it.").startsWith("- **Identificação visual: ALTA** – ")).toBe(true);
    expect(reportLinePt("Nothing verified.")).toBe("Nada verificado.");
    expect(reportLinePt("**Searched for:** “Image search (Google Cloud Vision) – 3 pages with this picture”")).toBe("**Pesquisas feitas:** “Pesquisa por imagem (Google Cloud Vision) – 3 páginas com esta imagem”");
    expect(reportLinePt("**Image search found:** “nicolas pin”, Nicolas")).toBe("**A pesquisa por imagem encontrou:** “nicolas pin”, Nicolas");
    expect(reportLinePt("**Searched for:** “EXPO 98 pin (collector catalogues and listings) – 1 result”; “pin expo 98 (local marketplaces: olx.pt) – 4 results”"))
      .toBe("**Pesquisas feitas:** “EXPO 98 pin (catálogos de colecionadores e anúncios) – 1 resultado”; “pin expo 98 (mercados locais: olx.pt) – 4 resultados”");
    expect(reportLinePt("**Searched for:** “EXPO 98 pin (collector catalogues: pinpics.com, colnect.com) – 1 result”; “pin expo 98 lisboa (in Portuguese) – 2 results”; “EXPO 98 pin (marketplaces, for prices: olx.pt, ebay.com) – 0 results”"))
      .toBe("**Pesquisas feitas:** “EXPO 98 pin (catálogos de colecionadores: pinpics.com, colnect.com) – 1 resultado”; “pin expo 98 lisboa (em português) – 2 resultados”; “EXPO 98 pin (mercados, para preços: olx.pt, ebay.com) – 0 resultados”");
    expect(reportLinePt("**Colours:** black, red, navy blue, teal")).toBe("**Cores:** preto, vermelho, azul-marinho, teal");
    const two = "No source documents this exact object. Its branding alone doesn't prove it.";
    expect(reportLinePt(`- **Object provenance: UNVERIFIED** – ${two}`, (s) => (s === two ? "Frase inteira." : null))).toBe("- **Proveniência do objeto: NÃO VERIFICADA** – Frase inteira.");
    expect(reportLinePt("A lanyard with 'The Last Ship' written repeatedly.")).toBe("A lanyard with 'The Last Ship' written repeatedly.");   // the model's words
  });
  it("translates set and currency notes on other prices (1.19.3)", () => {
    expect(reportLinePt("**Other prices seen (not counted in the value):** € 12,00 (a set or lot) [S1]; ¥500 (in JPY, no rate to euros) [S2]"))
      .toBe("**Outros preços encontrados (não contam para o valor):** € 12,00 (um conjunto ou lote) [S1]; ¥500 (em JPY, sem taxa para euros) [S2]");
  });
  it("translates similar-item and other-year notes (1.19.4)", () => {
    expect(reportLinePt("**Other prices seen (not counted in the value):** 3,00 € (a similar item) [S2]; 6,50 € (another year: 1988) [S4]"))
      .toBe("**Outros preços encontrados (não contam para o valor):** 3,00 € (um artigo semelhante) [S2]; 6,50 € (outro ano: 1988) [S4]");
  });
  it("translates Google's searches through Gemini (1.20.0)", () => {
    expect(reportLinePt("**Searched for:** “Rio 2016 lanyard (Google, through Gemini) – 3 results”")).toBe("**Pesquisas feitas:** “Rio 2016 lanyard (Google, através do Gemini) – 3 resultados”");
  });
  it("translates why Google Search added nothing (1.20.2)", () => {
    expect(reportLinePt("**Searched for:** “Google Search through Gemini (Gemini answered without searching Google (no grounding data; finish reason STOP)) – 0 results”"))
      .toBe("**Pesquisas feitas:** “Pesquisa Google através do Gemini (o Gemini respondeu sem pesquisar no Google (sem dados da pesquisa; motivo de fim STOP)) – 0 resultados”");
  });
});
