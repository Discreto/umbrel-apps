/**
 * The AI report in European Portuguese. The report is kept as English markdown (research/pipeline.ts reportOf),
 * so reports already saved with items read the same way. Its fixed parts are put into Portuguese here, line by
 * line: headings, field names, levels, subject types, source kinds and the fixed reasons. What the model or a web
 * page wrote (the summary, claims, names) stays as written. The report is marked translate="no", so the page
 * translator never mixes the two languages word by word.
 */
import { findPlace } from "./places.js";

const HEADINGS: Record<string, string> = {
  "Confidence": "Confiança",
  "Layer 1: object identity (A. visually observed)": "Camada 1: identificação do objeto (A. observado nas fotografias)",
  "Details found (checked in the sources)": "Detalhes encontrados (confirmados nas fontes)",
  "Details (not researched: no web search)": "Detalhes (não pesquisados: sem pesquisa na web)",
  "Layer 2: subject history (C. verified subject history)": "Camada 2: história do tema (C. história do tema verificada)",
  "Layer 3: verified object connection (B. verified object facts)": "Camada 3: ligação verificada ao objeto (B. factos verificados sobre o objeto)",
  "D. Unverified (not used in the description)": "D. Não verificado (não usado na descrição)",
  "D. Unverified (not used)": "D. Não verificado (não usado)",
  "Removed from the description": "Retirado da descrição",
  "Sources disagree": "As fontes não estão de acordo",
  "Similar items found": "Itens semelhantes encontrados",
  "Sources": "Fontes",
};

const LABELS: Record<string, string> = {
  "Category": "Categoria", "Inscriptions": "Inscrições", "Dates printed": "Datas impressas", "Marks and small print": "Marcas e inscrições pequenas",
  "Numbers": "Números", "Logos": "Logótipos", "Colours": "Cores", "Materials": "Materiais", "Features": "Características",
  "Language of the text": "Língua do texto", "Country shown": "País indicado no item", "Country on the motif": "País no motivo", "Brand from": "Origem da marca", "Shown on the item": "Indicado no item",
  "Possible interpretation, not shown on the item": "Interpretação possível, não indicada no item", "Research identification": "Identificação pela pesquisa", "Image search found": "A pesquisa por imagem encontrou",
  "Recognised, not written on the item": "Reconhecido, não escrito no item", "Title on a web page, not on the item": "Título numa página web, não no item",
  "Year or period": "Ano ou período", "Maker or issuer": "Fabricante ou emissor", "Series or edition": "Série ou edição",
  "Catalogue reference": "Referência de catálogo", "Rarity": "Raridade", "Value": "Valor", "Searched for": "Pesquisas feitas",
  "Other prices seen (not used: another currency, or not a sold listing or price guide)": "Outros preços encontrados (não usados: outra moeda, ou não é uma venda concluída nem um guia de preços)",
  "Other prices seen (not counted in the value)": "Outros preços encontrados (não contam para o valor)",
};

const RATINGS: Record<string, string> = { "Visual identification": "Identificação visual", "Historical verification": "Verificação histórica", "Object provenance": "Proveniência do objeto" };
const LEVELS: Record<string, string> = { HIGH: "ALTA", MEDIUM: "MÉDIA", LOW: "BAIXA", UNVERIFIED: "NÃO VERIFICADA" };
const TYPES: Record<string, string> = { organisation: "organização", event: "evento", place: "local", brand: "marca", work: "obra", person: "pessoa" };
const KINDS: Record<string, string> = {
  "Official organisation": "Organização oficial", "Museum": "Museu", "Historical archive": "Arquivo histórico", "Manufacturer or brand": "Fabricante ou marca",
  "Official event website": "Site oficial do evento", "Cultural institution": "Instituição cultural", "Reputable publication": "Publicação de referência",
  "Collector database": "Base de dados de colecionadores", "Other website": "Outro site",
};
/** Whole lines, and reasons after " – ". */
const SENTENCES: Record<string, string> = {
  "The pages it cites name the brand, not this item's own inscription.": "As páginas que cita nomeiam a marca, não a inscrição própria deste item.",
  "No summary.": "Sem resumo.",
  "Nothing verified.": "Nada verificado.",
  "No evidence connects this exact object to its subject. Its origin and official status are unverified.": "Nenhuma prova liga este objeto em concreto ao seu tema. A origem e o estatuto oficial não estão verificados.",
  "No page about this exact item gave its year, maker, series, catalogue number or value.": "Nenhuma página sobre este item em concreto indicou o ano, o fabricante, a série, o número de catálogo ou o valor.",
  "The source speaks about the subject, not about this object.": "A fonte fala do tema, não deste objeto.",
  "The source isn't about this item.": "A fonte não é sobre este item.",
  "No sentence of the sources says this.": "Nenhuma frase das fontes diz isto.",
  "Only shops, forums or unranked websites say this.": "Só lojas, fóruns ou sites sem classificação dizem isto.",
  "The claim is too vague to check.": "A afirmação é demasiado vaga para ser verificada.",
  "It only repeats the text on the item.": "Limita-se a repetir o texto do item.",
  "No source was found.": "Não foi encontrada nenhuma fonte.",
  "Nothing on the item names what it shows, so this can't be about it.": "Nada no item indica o que representa, por isso isto não pode ser sobre ele.",
  "It names a country that no fact or the photo gives.": "Indica um país que nenhum facto nem a fotografia indicam.",
  "It says who made, issued or licensed it, or that it is official, and no page about this item says so.": "Diz quem o fez, emitiu ou licenciou, ou que é oficial, e nenhuma página sobre este item o diz.",
  "It says what the item means or commemorates, and no verified fact says so.": "Diz o que o item significa ou comemora, e nenhum facto verificado o diz.",
  "It describes the back, and no photo shows the back.": "Descreve o verso, e nenhuma fotografia mostra o verso.",
  "The English text lost this claim: it wasn't backed by a fact.": "O texto em inglês perdeu esta afirmação: nenhum facto a sustentava.",
};
const VALUES: [RegExp, string][] = [
  [/^not found$/, "não encontrado"], [/^not researched$/, "não pesquisado"],
  [/^Unknown$/, "Desconhecido"], [/^Unknown \(the photo, the image search and the pages disagree\)$/, "Desconhecido (a fotografia, a pesquisa por imagem e as páginas não estão de acordo)"], [/^Unknown \(not researched\)$/, "Desconhecido (não pesquisado)"],
];

/** A reason or rating explanation: fixed sentences here, then the app's own dictionary (with numbers), passed in. */
let translateShown: (s: string) => string | null = () => null;
/** Reasons with a number or a name in them (1.11.0: the sentence check of the descriptions). */
const PATTERNS: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^The source doesn't give (.+)\.$/, (m) => `A fonte não indica ${m[1]}.`],
  [/^It gives (.+), which no fact holds\.$/, (m) => `Indica ${m[1]}, que nenhum facto contém.`],
  [/^It names “(.+)”, which no fact or the photo gives\.$/, (m) => `Indica “${m[1]}”, que nenhum facto nem a fotografia indicam.`],
];
const patterned = (s: string) => { for (const [re, f] of PATTERNS) { const m = re.exec(s.trim()); if (m) return f(m); } return null; };
const reason = (s: string) => SENTENCES[s.trim()] ?? patterned(s)
  ?? translateShown(s) ?? s;

/** A reason as a whole first (the app's dictionary keeps two-sentence reasons together), then sentence by sentence. */
const reasonText = (s: string) => { const t = reason(s); return t !== s ? t : s.split(/(?<=\.)\s+/).map(reason).join(" "); };
/** The language of a search (1.9.0), "(in Portuguese)" → "(em português)". */
const LANGS: Record<string, string> = { Portuguese: "português", English: "inglês", Spanish: "espanhol", French: "francês", Dutch: "neerlandês", German: "alemão", Italian: "italiano", Polish: "polaco", Japanese: "japonês" };
const COLOURS: Record<string, string> = {
  black: "preto", white: "branco", red: "vermelho", blue: "azul", green: "verde", yellow: "amarelo", orange: "laranja", purple: "roxo",
  pink: "cor-de-rosa", brown: "castanho", grey: "cinzento", gray: "cinzento", gold: "dourado", silver: "prateado", beige: "bege",
  navy: "azul-marinho", "navy blue": "azul-marinho", "light blue": "azul-claro", "dark blue": "azul-escuro", cream: "creme", bronze: "bronze", copper: "cobre",
  transparent: "transparente", multicoloured: "multicolor", multicolored: "multicolor",
};

/** One line of the report in Portuguese (markdown kept as it is). */
/** 1.20.6: the owner's limits on Google searches, wherever they are named in a line. */
const capsPt = (line: string) => line
  .replace(/Google Search through Gemini wasn't asked: /g, "A Pesquisa Google através do Gemini não foi usada: ")
  .replace(/Google Search through Gemini \(not asked: /g, "Pesquisa Google através do Gemini (não usada: ")
  .replace(/the daily limit you set \(([\d,.]+)\) is reached; it resets at midnight Pacific Time/g, (_, n: string) => `o limite diário que definiu (${n.replace(/,/g, " ")}) foi atingido; volta a zero à meia-noite da hora do Pacífico`)
  .replace(/the monthly limit you set \(([\d,.]+)\) is reached; it resets on the 1st/g, (_, n: string) => `o limite mensal que definiu (${n.replace(/,/g, " ")}) foi atingido; volta a zero no dia 1`);
const BLOCKED_PT: Record<string, string> = {
  "the limit for this key's project is 0": "o limite do projeto desta chave é 0",
  "the credits or the spending limit of this key's project are used up": "os créditos ou o limite de despesa do projeto desta chave esgotaram-se",
  "the monthly quota of this key's project ran out": "a quota mensal do projeto desta chave esgotou-se",
  "this key's project seems to have no Google Search quota (Gemini's free tier doesn't include it for the newer models) or no active billing": "o projeto desta chave parece não ter quota de Pesquisa Google (o nível gratuito do Gemini não a inclui nos modelos mais recentes) ou não ter a faturação ativa",
};
export function reportLinePt(line: string, dictionary?: (s: string) => string | null): string {
  const pics = line.match(/^\*\*Pictures compared with your photo:\*\* (\d+) \((\d+) of this same item\)$/);
  if (pics) return `**Imagens comparadas com a sua fotografia:** ${pics[1]} (${pics[2]} deste mesmo item)`;
  // 1.20.8: why Google gave no page has its own line (no longer among the searches); translated with the same wording
  const g = line.match(/^\*\*Google Search through Gemini:\*\* (.*)$/);
  if (g) {
    // 1.25.1: blocked by Google: the explanation is translated, Google's own words stay as they are
    const b = g[1]!.match(/^blocked by Google, so waiting won't help: ([^.]*)\. Google's answer: (.*)$/);
    if (b) return `**Pesquisa Google através do Gemini:** bloqueada pela Google, por isso esperar não resolve: ${BLOCKED_PT[b[1]!] ?? b[1]}. Resposta da Google: ${b[2]!.replace(", limit ", ", limite ")}`;
    const pt = capsPt(reportLinePtOf(`**Searched for:** “Google Search through Gemini (${g[1]}) – 0 results”`, dictionary));
    const m = pt.match(/“Pesquisa Google através do Gemini \((.*)\) – 0 resultados”$/);
    return `**Pesquisa Google através do Gemini:** ${m ? m[1] : g[1]}`;
  }
  return capsPt(reportLinePtOf(line, dictionary));
}
function reportLinePtOf(line: string, dictionary?: (s: string) => string | null): string {
  if (dictionary) translateShown = dictionary;
  const h = line.match(/^(#{1,4}\s+)(.*)$/);
  if (h) return h[1]! + (HEADINGS[h[2]!.trim()] ?? h[2]!);
  // - **Visual identification: HIGH** – reason
  const r = line.match(/^- \*\*(Visual identification|Historical verification|Object provenance): (HIGH|MEDIUM|LOW|UNVERIFIED)\*\* – (.*)$/);
  if (r) return `- **${RATINGS[r[1]!]}: ${LEVELS[r[2]!]}** – ${reasonText(r[3]!)}`;
  // - S1: [title](url) – Museum
  const src = line.match(/^(- S\d+: .*) – ([A-Za-z ]+)$/);
  if (src && KINDS[src[2]!]) return `${src[1]} – ${KINDS[src[2]!]}`;
  // 1.20.6: - S1: [title](url) – website (Museum)
  const src2 = line.match(/^(- S\d+: .*) \(([A-Za-z ]+)\)$/);
  if (src2 && KINDS[src2[2]!]) return `${src2[1]} (${KINDS[src2[2]!]})`;
  // **Label:** value   or   - **Label:** value
  const lab = line.match(/^(-\s+)?\*\*([^*]+):\*\*\s?(.*)$/);
  if (lab && LABELS[lab[2]!]) {
    let v = lab[3]!;
    for (const [re, pt] of VALUES) v = v.replace(re, pt);
    v = v.replace(/ \((organisation|event|place|brand|work|person)\)/g, (_, t: string) => ` (${TYPES[t]})`)
      .replace(/ \(partly legible\)/g, " (parcialmente legível)").replace(/ \(price guides and sold listings\)/, " (guias de preços e vendas concluídas)")
      .replace(/ on average \((\d+) prices, (€ [\d.,]+) to (€ [\d.,]+)\)/, " em média ($1 preços, $2 a $3)").replace(/ \(asking prices in shops and listings\)/, " (preços pedidos em lojas e anúncios)").replace(/ \(from the photo\)/, " (da fotografia)").replace(/ \(recognised from the item, not written on it\)/, " (reconhecido no item, não escrito nele)")
      .replace(/ \(read (\d+) times\)/g, " (lido $1 vezes)").replace(/ \(photo ([\d, ]+)\)/g, (_, n: string) => n.includes(",") ? ` (fotografias ${n})` : ` (fotografia ${n})`)
      .replace(/ \(uncertain: glare on a glossy, domed or foil surface\)/, " (incertas: reflexos numa superfície brilhante, abaulada ou metalizada)").replace(/ \(fine details uncertain: glare\)/, " (pormenores incertos: reflexos)")
      .replace(/ \(from the details found, not a page\)/, " (a partir dos detalhes encontrados, não de uma página)").replace(/ \(logo\)/g, " (logótipo)").replace(/ \(issuer\)/g, " (emissor)").replace(/ \(organiser of the campaign or series\)/, " (organizador da campanha ou série)").replace(/ \(made or distributed in large numbers\)/, " (feito ou distribuído em grande número)").replace(/ \(listings of the same series or campaign\)/, " (anúncios da mesma série ou campanha)").replace(/ \(one shop or listing only, not verified\)/, " (apenas uma loja ou anúncio, não verificado)").replace(/ \(one shop or listing only\)/, " (apenas uma loja ou anúncio)")
      .replace(/ \(a set or lot\)/g, " (um conjunto ou lote)").replace(/ \(a similar item\)/g, " (um artigo semelhante)").replace(/ \(another year: (\d{4})\)/g, " (outro ano: $1)").replace(/ \(in ([A-Z]{3}), no rate to euros\)/g, " (em $1, sem taxa para euros)")
      .replace(/ \(per item, packs divided\)/, " (por unidade, packs divididos)").replace(/ \(prices in search results\)/, " (preços nos resultados da pesquisa)").replace(/ \(the product or series as the pages name it\)/, " (o produto ou série como as páginas o designam)")
      .replace(/ \(years the series has been sold\)/, " (anos em que a série tem sido vendida)").replace(/ \(sold or handed out widely\)/, " (vendido ou distribuído em larga escala)")
      .replace(/ \(from the language and the issuer's websites\)/, " (pela língua e pelos sites do emissor)")
      .replace(/ \(the issuer, ([^)]+)\)/, " (do emissor, $1)")
      .replace(/ \(the issuer's; the photo was read as ([A-Z][a-z]+|no language)\)/, (_, l: string) => ` (a do emissor; na fotografia leu-se ${l === "no language" ? "nenhuma língua" : (LANGS[l] ?? l).toLowerCase()})`)
      .replace(/ \(converted from ([A-Z, ]+) at the European Central Bank rate of (\d{4}-\d{2}-\d{2})\)/, " (convertido de $1 à taxa do Banco Central Europeu de $2)").replace(/ \(converted from ([A-Z, ]+) at approximate rates\)/, " (convertido de $1 a taxas aproximadas)")
      .replace(/^(€ [\d.,]+) to (€ [\d.,]+)/, "$1 a $2").replace(/ \(collector catalogues and listings\)/g, " (catálogos de colecionadores e anúncios)").replace(/ \(Wikipedia\)/g, " (Wikipédia)")
      .replace(/ \(collector catalogues: /g, " (catálogos de colecionadores: ").replace(/ \(marketplaces, for prices: /g, " (mercados, para preços: ")
      .replace(/ \(in ([A-Z][a-z]+)\) – /g, (_, l: string) => ` (em ${LANGS[l] ?? l}) – `)
      .replace(/ \(local marketplaces: /g, " (mercados locais: ").replace(/ \(Google, through Gemini\) – /g, " (Google, através do Gemini) – ").replace(/Google Search through Gemini \((?=Gemini answered|Google searched|Google sent)/g, "Pesquisa Google através do Gemini (").replace(/Google Search through Gemini \(Google gave no pages\)/g, "Pesquisa Google através do Gemini (o Google não deu páginas)").replace(/Google Search through Gemini \(its pages couldn't be opened\)/g, "Pesquisa Google através do Gemini (não foi possível abrir as páginas)").replace(/Google Search through Gemini \(paused until (\d\d:\d\d) UTC after a rate limit\)/g, "Pesquisa Google através do Gemini (em pausa até às $1 UTC, após um limite de pedidos)").replace(/Google Search through Gemini \(paused until (\d\d:\d\d) UTC after a daily quota ran out\)/g, "Pesquisa Google através do Gemini (em pausa até às $1 UTC, após esgotar a quota diária)").replace(/Google Search through Gemini \(failed: /g, "Pesquisa Google através do Gemini (falhou: ").replace(/Gemini answered without searching Google \(no grounding data; finish reason ([A-Z_]+|none)\)/g, "o Gemini respondeu sem pesquisar no Google (sem dados da pesquisa; motivo de fim $1)").replace(/Google searched \((.*?)\) but gave no pages/g, "o Google pesquisou ($1) mas não deu páginas").replace(/Google sent grounding data with no searches and no pages \(finish reason ([A-Z_]+|none)\)/g, "o Google enviou dados sem pesquisas nem páginas (motivo de fim $1)").replace(/“Image search \(Google Cloud Vision\) – /g, "“Pesquisa por imagem (Google Cloud Vision) – ").replace(/“Image search \(Google Lens\) – /g, "“Pesquisa por imagem (Google Lens) – ").replace(/ – 1 page with this picture”/g, " – 1 página com esta imagem”")
      .replace(/ – (\d+) pages with this picture”/g, " – $1 páginas com esta imagem”").replace(/ – failed: /g, " – falhou: ").replace(/ – 1 result”/g, " – 1 resultado”").replace(/ – (\d+) results”/g, " – $1 resultados”");
    if (lab[2] === "Colours") v = v.split(", ").map((c) => COLOURS[c.trim().toLowerCase()] ?? c).join(", ");
    // 1.20.8: a country's name in Portuguese ("Brazil" → "Brasil"), as the country list shows it
    if (lab[2] === "Country shown" || lab[2] === "Country on the motif" || lab[2] === "Brand from") {
      v = v.replace(/^([^(]+?)(\s\(|$)/, (_, name: string, rest: string) => (findPlace(name, "pt-PT")?.label ?? name) + rest).replace(/; not where this item comes from\)/, "; não é a origem deste item)");
    }
    return `${lab[1] ?? ""}**${LABELS[lab[2]!]}:** ${v}`;
  }
  const whole = SENTENCES[line.trim()];
  if (whole) return whole;
  if (line.startsWith("Not researched. ")) return `Não pesquisado. ${reason(line.slice(16))}`;
  // - claim [S1] – reason   /   (said by 2 or more shops or listings)
  const cut = line.startsWith("- ") ? line.lastIndexOf(" – ") : -1;
  const head = cut > 0 ? line.slice(0, cut) : "", tail = cut > 0 ? line.slice(cut + 3) : "";
  let out = tail && (SENTENCES[tail.trim()] || patterned(tail)) ? `${head} – ${reason(tail)}` : line;
  out = out.replace(" (said by 2 or more shops or listings)", " (dito por 2 ou mais lojas ou anúncios)").replace(" (same item in the picture)", " (o mesmo item na imagem)").replace(" (looks the same in the picture)", " (parece igual na imagem)").replace(" (another design in the picture)", " (outro desenho na imagem)").replace(" (another thing in the picture)", " (outra coisa na imagem)").replace(" (general brand or product context, not this exact item)", " (contexto geral da marca ou do produto, não deste item exato)").replace(/^- Year: /, "- Ano: ").replace(/^- Series: /, "- Série: ").replace(/ \(printed on the item\)/g, " (impresso no item)");
  return out;
}
