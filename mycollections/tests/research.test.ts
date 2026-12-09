import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { fetchableUrl, fetchPage, htmlToText, privateAddress } from "../server/src/ai/research/page.js";
import { checkClaims, rateHistory, sourceId, rateProvenance, rateVisual, readObservation, tidyDescription, type Source } from "../server/src/ai/research/pipeline.js";
import { excerpt, keywords, sourceTier } from "../server/src/ai/research/sources.js";

describe("reading source pages safely [A01-4]", () => {
  it("refuses private, loopback, link-local, CGNAT, metadata and odd addresses", () => {
    for (const ip of ["127.0.0.1", "10.21.0.5", "172.17.0.1", "192.168.1.10", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1"])
      expect(privateAddress(ip), ip).toBe(true);
    for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700::1111"]) expect(privateAddress(ip), ip).toBe(false);
    for (const u of ["file:///etc/passwd", "ftp://example.com/", "http://user:pw@example.com/", "http://example.com:8080/", "http://localhost/", "http://ollama_ollama_1:11434/",
      "http://umbrel.local/", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "http://10.0.0.1/", "javascript:alert(1)", "not a url"])
      expect(fetchableUrl(u), u).toBeNull();
    expect(fetchableUrl("https://www.olympics.com/en/rio-2016")?.hostname).toBe("www.olympics.com");
  });

  it("never connects to a name that resolves to this machine, even through a redirect", async () => {
    // a local server: reachable by address, but every URL to it must be refused before connecting
    let hits = 0;
    const server = http.createServer((_req, res) => { hits++; res.writeHead(200, { "content-type": "text/html" }); res.end("<p>secret</p>"); });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const { port } = server.address() as AddressInfo;
    try {
      expect(await fetchPage(`http://127.0.0.1:${port}/`)).toBeNull();
      expect(await fetchPage("http://localtest.me/")).toBeNull();          // a public name that resolves to 127.0.0.1 (or doesn't resolve here at all)
      expect(hits).toBe(0);
    } finally { server.close(); }
  });

  it("turns HTML into plain text without scripts, styles or tags", () => {
    const t = htmlToText("<html><head><style>p{}</style><script>alert('x')</script></head><body><nav>Menu</nav><h1>Rio&nbsp;2016</h1><p>Teal &amp; gold <b>lanyard</b>&#33;</p><footer>©</footer></body></html>");
    expect(t).toBe("Rio 2016\nTeal & gold lanyard !");
    expect(t).not.toMatch(/alert|Menu|<|>/);
  });
});

describe("ranking sources and choosing what the model reads", () => {
  const subjects = [{ name: "Rio 2016 Olympic Games", type: "event" as const }, { name: "Coca-Cola", type: "brand" as const }, { name: "Câmara Municipal de Lisboa", type: "organisation" as const }];
  it("follows the owner's priority from the address alone", () => {
    const tier = (u: string) => sourceTier(u, subjects).tier;
    expect(tier("https://www.gov.uk/x")).toBe(1);
    expect(tier("https://www.portugal.gov.pt/x")).toBe(1);
    expect(tier("https://www.britishmuseum.org/collection/x")).toBe(2);
    expect(tier("https://www.nationalarchives.gov.uk/x")).toBe(1);   // a government archive counts as official
    expect(tier("https://archive.org/details/x")).toBe(3);
    expect(tier("https://www.coca-cola.com/pt/x")).toBe(4);
    expect(tier("https://www.olympics.com/en/x")).toBe(5);
    expect(tier("https://whc.unesco.org/x")).toBe(6);
    expect(tier("https://pt.wikipedia.org/wiki/x")).toBe(7);
    expect(tier("https://colnect.com/pt/x")).toBe(8);
    expect(tier("https://www.ebay.com/itm/1")).toBe(9);
    expect(tier("https://someblog.example.net/x")).toBe(9);
  });
  it("finds \"Rio 2016\" in pages for the \"Rio2016\" printed on the item", () => {
    expect(keywords(["Rio2016", "Atos"])).toEqual(["rio2016", "rio", "2016", "atos"]);
    expect(excerpt("Atos was the IT partner of the Rio 2016 Games, running results for every venue.", keywords(["Rio2016"]), 200)).not.toBe("");
  });
  it("reads source ids however the model writes them", () => {
    expect(["S1", "s2", "[S3]", "Source 4", 5, "6", " S 7 ", "source #8"].map(sourceId)).toEqual(["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"]);
    expect(["", "S", "https://s1.example", "S1 and S2", null, {}, 123].map(sourceId)).toEqual(["", "", "", "", "", "", ""]);
  });
  it("keeps the paragraphs that speak about the item, within the limit, in page order", () => {
    const page = ["Cookie banner: we use cookies to improve this website for you.", "The Rio 2016 lanyard came in teal with gold waves for volunteers.", "Unrelated paragraph about shipping costs and returns policy here.", "Teal lanyards were also handed to media at Rio 2016 venues."].join("\n");
    const e = excerpt(page, ["rio", "2016", "lanyard", "teal"], 200);
    expect(e).toBe("The Rio 2016 lanyard came in teal with gold waves for volunteers.\nTeal lanyards were also handed to media at Rio 2016 venues.");
    expect(excerpt(page, ["rio", "2016", "lanyard", "teal"], 70)).toBe("The Rio 2016 lanyard came in teal with gold waves for volunteers.");
  });
});

describe("checking claims and rating confidence (deterministic)", () => {
  const o = readObservation({ category: "lanyard", text: [{ text: "RIO 2016", clear: true }], logos: ["Rio 2016"], subjects: [{ name: "Rio 2016", type: "event", basis: "observed" }] });
  const src = (id: string, url: string, tier: number, text: string): Source => ({ id, url, title: id, tier, kind: "", excerpt: text, full: text });
  const sources = [src("S1", "https://museum.example.org/a", 2, "This lanyard was issued to volunteers in 2016."), src("S2", "https://olympics.com/b", 5, "The Games were held in Rio de Janeiro in August 2016.")];

  it("needs a sentence of a source that says the claim, its numbers, and an object source for object facts", () => {
    const r = checkClaims({ claims: [
      { claim: "The lanyard was issued to volunteers.", about: "object", sources: ["S1"], quote: "This lanyard was issued to volunteers" },
      { claim: "The lanyard was issued to volunteers in 2015.", about: "object", sources: ["S1"], quote: "This lanyard was issued to volunteers" },
      { claim: "The Games were held in August 2016 in Rio de Janeiro.", about: "subject", sources: ["s2"], quote: "The Games were held in Rio de Janeiro in August 2016" },
      { claim: "The lanyard was made for the Games held in Rio de Janeiro.", about: "object", sources: ["S2"], quote: "The Games were held in Rio de Janeiro" },
      { claim: "Volunteers kept them.", about: "subject", sources: ["S1"], quote: "issued" },
      { claim: "<b>x</b>", about: "subject", sources: ["S1", "S1", "S7"], quote: "This lanyard was issued to volunteers in 2016" },
      { claim: "The Games were held in Rio de Janeiro in August 2016.", about: "object", sources: ["S2"], quote: "" },
      "not an object",
    ] }, sources, o);
    expect(r.claims.map((c) => [c.status, c.why])).toEqual([
      ["verified", ""],
      ["unverified", "The source doesn't give 2015."],
      ["verified", ""],                                                   // source ids in any case
      ["unverified", "The source speaks about the subject, not about this object."],   // no sentence about the Games names a lanyard
      ["unverified", "No sentence of the sources says this."],
      ["unverified", "The claim is too vague to check."],
      ["unverified", "The source speaks about the subject, not about this object."],
    ]);
    expect(r.claims[5]!.claim).toBe("x");
    expect(r.claims[0]!.quote).toBe("This lanyard was issued to volunteers in 2016.");   // the source's words are kept
    expect(checkClaims(null, sources, o)).toEqual({ identity: "", claims: [], disagreements: [] });
  });

  // What a 3B model really answers: paraphrased quotes, no quote, ids as numbers or "[S1]", the wrong source cited,
  // renamed fields. The facts the sources hold must still verify; what they don't hold must not.
  it("verifies paraphrased claims a source holds, and nothing it doesn't (Rio 2016 / Atos lanyard)", () => {
    const atos = src("S1", "https://olympics.com/ioc/news/atos", 5, "Atos, the Worldwide IT Partner of the International Olympic Committee, is at the centre of the technology effort behind the Olympic Games Rio 2016. The company has provided IT solutions to the Olympic Games since 1992 and has been a member of The Olympic Partner programme since 2001.\nRio 2016 was the first Summer Games to run key applications in the cloud, including accreditation for over 300,000 people.");
    const games = src("S2", "https://en.wikipedia.org/wiki/2016_Summer_Olympics", 7, "The 2016 Summer Olympics, commonly known as Rio 2016, were held from 5 to 21 August 2016 in Rio de Janeiro, Brazil.");
    const shop = src("S3", "https://shop.example.com/rio-lanyard", 9, "Official Rio 2016 lanyard made by Atos, teal with gold waves. Buy now.");
    const ob = readObservation({ category: "lanyard", text: [{ text: "Rio2016", clear: true }, { text: "Atos", clear: true }], logos: ["Olympic rings"] });
    const r = checkClaims({ identity: "Rio 2016 Atos lanyard", facts: [
      { text: "Atos was the Worldwide IT Partner of the Olympic Games Rio 2016.", about: "subject", source: "S1", quote: "Atos is the Worldwide IT Partner of the International Olympic Committee" },
      { claim: "Atos has provided IT solutions to the Olympic Games since 1992.", about: "subject", sources: [1], quote: "" },
      { claim: "Rio 2016 was held in Rio de Janeiro, Brazil, from 5 to 21 August 2016.", about: "subject", sources: ["Source 1"], quote: "" },
      { claim: "Rio 2016 ran accreditation for over 300,000 people in the cloud.", about: "subject", sources: ["[S1]"], quote: "first Summer Games to run key applications in the cloud" },
      { claim: "Atos has provided IT solutions to the Olympic Games since 1988.", about: "subject", sources: ["S1"], quote: "" },
      { claim: "Atos designed this lanyard for Rio 2016 staff.", about: "subject", sources: ["S1"], quote: "Atos, the Worldwide IT Partner" },
      { claim: "This is an official Rio 2016 lanyard made by Atos.", about: "object", sources: ["S3"], quote: "Official Rio 2016 lanyard made by Atos" },
      { claim: "Atos sponsored the Rio 2016 opening ceremony fireworks.", about: "subject", sources: ["S1"], quote: "" },
    ] }, [atos, games, shop], ob);
    expect(r.claims.map((c) => [c.status, c.why, c.sources.join()])).toEqual([
      ["verified", "", "S1"],
      ["verified", "", "S1"],                                             // cited as a number
      ["verified", "", "S2"],                                             // cited the wrong source: the one that says it counts
      ["verified", "", "S1"],
      ["unverified", "The source doesn't give 1988.", "S1"],
      ["unverified", "No sentence of the sources says this.", "S1"],
      ["unverified", "Only shops, forums or unranked websites say this.", "S3"],
      ["unverified", "No sentence of the sources says this.", "S1"],
    ]);
    expect(r.identity).toBe("Rio 2016 Atos lanyard");
    expect(rateHistory(r.claims, [atos, games, shop], 0, true).level).toBe("high");
    expect(rateHistory([], [atos, games], 0, true).why).toBe("The model found no facts in the 2 sources it read.");
  });

  it("rates from counts, never above what the evidence allows", () => {
    expect(rateVisual(o).level).toBe("high");
    expect(rateVisual(readObservation({ category: "keychain" })).level).toBe("low");
    expect(rateVisual(readObservation({})).level).toBe("unverified");
    const v = (about: "object" | "subject", s: string) => ({ claim: "c", about, sources: [s], quote: "", status: "verified" as const, why: "" });
    const three = [v("subject", "S1"), v("subject", "S2"), v("subject", "S2")];
    expect(rateHistory(three, sources, 0, true).level).toBe("high");
    expect(rateHistory(three, sources, 1, true).level).toBe("medium");     // sources disagree: at most medium
    expect(rateHistory([], sources, 0, true).level).toBe("unverified");
    expect(rateHistory(three, sources, 0, false).level).toBe("unverified");
    expect(rateProvenance([v("object", "S1"), v("object", "S2")], sources, true).level).toBe("high");
    expect(rateProvenance([v("object", "S1")], sources, true).level).toBe("medium");
    expect(rateProvenance([v("object", "S1")], [{ ...sources[0]!, tier: 8 }], true).level).toBe("low");
    expect(rateProvenance([], sources, true).why).toContain("branding alone doesn't prove");
  });

  it("keeps descriptions to the facts: no addresses, no numbers from elsewhere, at most 200 words", () => {
    expect(tidyDescription("Made in 1999 by hand. A teal lanyard from Rio 2016. Visit https://x.example/a.b for more.", "Rio 2016 teal lanyard")).toBe("A teal lanyard from Rio 2016.");
    const long = Array.from({ length: 40 }, (_, i) => `Sentence ${["one", "two"][i % 2]} has six words.`).join(" ");
    expect(tidyDescription(long, "").split(/\s+/).length).toBeLessThanOrEqual(200);
  });
});
