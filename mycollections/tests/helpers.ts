import { groundPacing } from "../server/src/ai/chat.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp, type AppOptions } from "../server/src/app.js";
import { openDatabase, type DB } from "../server/src/db.js";
import { deriveKey, loadSecretKey } from "../server/src/security/crypto.js";
export const PASSWORD = "plum tractor violet harbour";

export interface TestApp {
  base: string;
  db: DB;
  dataDir: string;
  settingsKey: Buffer;
  close(): Promise<void>;
}

/**
 * Fake AI and web search: records calls and answers like Ollama, Anthropic and Tavily would, for a Rio 2016
 * lanyard. The answers hold things the app must clean, refuse or not believe: HTML, a control character, an
 * extra key, a made-up quote, an event's history passed off as the object's, a shop's claim, a source that
 * doesn't exist, URLs and invented years in the descriptions.
 */
export const aiCalls: { url: string; body: unknown; headers?: Record<string, string> }[] = [];
export const pageCalls: string[] = [];
/** A made-up Tavily key, built at run time and low in entropy so secret scanners don't take it for a real one. */
export const TAVILY_TEST_KEY = "tvly-" + "t".repeat(24);
/** Made-up keys for the other search services, built the same way. */
export const RAPIDAPI_TEST_KEY = "r".repeat(50), BRAVE_TEST_KEY = "b".repeat(31), SERPER_TEST_KEY = "s".repeat(40);
const OBSERVATION = { category: "lanyard", name: "Rio 2016 <b>lanyard</b>", summary: "A teal fabric lanyard with gold wave patterns and a metal clip.\u0007",
  text: [{ text: "RIO 2016", clear: true }, { text: "OLYMPI", clear: false }], logos: ["Rio 2016"], colours: ["teal", "gold"], materials: ["fabric", "metal"],
  features: ["gold wave pattern", "metal lobster clip"], subjects: [{ name: "Rio 2016 Olympic Games", type: "event", basis: "observed" }, { name: "International Olympic Committee", type: "organisation", basis: "interpreted" }],
  condition: "very good", queries: ["Rio 2016 lanyard"], run: "rm -rf /" };
export const SEARCH_RESULTS = [
  { url: "https://www.olympics.com/en/olympic-games/rio-2016", title: "Rio 2016", content: "Rio 2016 Olympic Games", raw_content: "The Games of the XXXI Olympiad were held in Rio de Janeiro, Brazil, from 5 to 21 August 2016. They were the first Olympic Games held in South America." },
  { url: "https://shop.example.com/rio-lanyard", title: "Rio lanyard for sale", content: "Buy now", raw_content: "Official Rio 2016 lanyard made by Acme in 2015. Price € 12,50. Free shipping on this lanyard." },
  { url: "https://en.wikipedia.org/wiki/2016_Summer_Olympics", title: "2016 Summer Olympics", content: "The 2016 Summer Olympics", raw_content: "The 2016 Summer Olympics were held in Rio de Janeiro. More than 11,000 athletes from 207 nations took part in the Rio 2016 Games." },
  { url: "javascript:alert(1)", title: "bad", content: "x" },
  { url: "https://museum.example.org/collection/rio-lanyard", title: "Rio 2016 volunteer lanyard", content: "Museum record" },
  { url: "https://colnect.com/en/lanyards/item/412345-Rio_2016_Volunteer_Lanyard", title: "Rio 2016 Volunteer Lanyard - Colnect", content: "Colnect catalogue",
    raw_content: "Rio 2016 Volunteer Lanyard\nIssued: 2016. Series: Rio 2016 volunteers. Maker: Acme. Catalogue value: € 4,50.\nA teal lanyard with gold waves for the Rio 2016 Games." },
];
const id = (prompt: string, title: string) => prompt.match(new RegExp(`\\[(S\\d)\\] ${title.replace(/[()]/g, ".")} \\(`))?.[1] ?? "S0";
function answer(prompt: string, images: boolean): string {
  if (images && prompt.startsWith("Compare the pictures")) return JSON.stringify(fakePictures.answer);
  if (images) return JSON.stringify(OBSERVATION);
  // reading one source at a time: what a small model answers for each page
  const page = prompt.match(/^SOURCE \[S\d\] (.*) \(/m)?.[1];
  const none = { year: "", maker: "", series: "", catalogue: "", price: "", sold: false, rarity: "" };
  if (page === "Rio 2016") return JSON.stringify({ same_item: false, claims: [
    { claim: "The Rio 2016 Games were held in Rio de Janeiro from 5 to 21 August 2016.", about: "subject", quote: "were held in Rio de Janeiro, Brazil, from 5 to 21 August 2016" },
    { claim: "The lanyard dates from the Games held in August 2016.", about: "object", quote: "held in Rio de Janeiro, Brazil, from 5 to 21 August 2016" },
    { claim: "The Games had a famous mascot.", about: "subject", sources: ["S9"], quote: "a famous mascot called Vinicius" },
  ], item: none });
  if (page === "2016 Summer Olympics") return JSON.stringify({ same_item: false, claims: [
    { claim: "More than 11,000 athletes from 207 nations took part.", about: "subject", quote: "More than 11,000 athletes from 207 nations took part" },
    { claim: "Rio 2016 had 50,000 volunteers.", about: "subject", quote: "The Games had 50,000 volunteers helping" },
  ], item: none });
  if (page === "Rio 2016 volunteer lanyard") return JSON.stringify({ same_item: true, identity: "Rio 2016 volunteer lanyard", claims: [
    { claim: "This lanyard was issued to accredited volunteers at the Rio 2016 Games.", about: "object", quote: "This lanyard was issued to accredited volunteers at the Rio 2016 Games" },
  ], item: { ...none, year: "2016" } });
  if (page === "Rio lanyard for sale") return JSON.stringify({ same_item: true, identity: "Official Acme lanyard", claims: [
    { claim: "It is an official Rio 2016 lanyard made by Acme.", about: "object", quote: "Official Rio 2016 lanyard made by Acme in 2015" },
  ], item: { ...none, year: "2015", maker: "Acme", price: "€ 12,50" } });
  if (page === "Rio 2016 Volunteer Lanyard - Colnect") return JSON.stringify({ same_item: true, claims: [], item: { ...none, year: "2016", maker: "Acme", series: "Rio 2016 volunteers", price: "€ 4,50", sold: true, rarity: "legendary" } });
  // agentic research (1.19.0): the searches, then every result read together
  if (prompt.includes("short web searches")) return JSON.stringify({ queries: ["Rio 2016 lanyard Acme", "lanyard (site:ebay.com) OR pins", "olympic volunteer lanyard", "Rio 2016 lanyard colnect"], series: "Rio 2016 volunteers" });
  if (prompt.includes("Read ALL the web search results")) {
    if (fakeSynth.noPrices) return JSON.stringify({ relevant: [], ignored: [], identity: "", fields: {}, prices: [], facts: [] });
    const r = (title: string) => prompt.match(new RegExp(`\\[(R\\d+)\\] ${title.replace(/[()]/g, ".")} \\(`))?.[1] ?? "R0";
    const col = r("Rio 2016 Volunteer Lanyard"), shop = r("Rio lanyard for sale"), games = r("Rio 2016"), wiki = r("2016 Summer Olympics");
    return JSON.stringify({ relevant: [col, shop, games], ignored: [{ id: wiki, why: "general article" }], identity: "Rio 2016 Volunteer Lanyard",
      fields: { year: { value: "2016", sources: [col] }, maker: { value: "Acme", sources: [col, shop] }, series: { value: "used by Simone Manuel", sources: [col] }, country: { value: "Brasil", sources: [games] },
        rarity: { value: "common", sources: [col] }, catalogue: { value: "#412345", sources: [col] } },
      prices: [{ text: "€ 4,50", source: col, pack: "", sold: false, exact: true }, { text: "€ 12,50", source: shop, pack: "", sold: false, exact: true }, { text: "€ 99,00", source: shop, pack: "", sold: false, exact: true }],
      facts: [{ claim: "The Rio 2016 Games were held in Rio de Janeiro, Brazil, from 5 to 21 August 2016.", about: "subject", sources: [games], quote: "held in Rio de Janeiro" },
        { claim: "The lanyard was made on the Moon.", about: "object", sources: [col], quote: "" }] });
  }
  if (prompt.includes("catalogue description")) return JSON.stringify({
    pt: { what: "Fita de pescoço azul-petróleo dos Jogos Rio 2016, da Acme.", represents: "Os Jogos decorreram de 5 a 21 de agosto de 2016. Foi fabricada em 1999. Veja https://evil.example/x.", details: "Tem um padrão de ondas douradas." },
    en: { what: "A teal <b>Rio 2016</b> lanyard by Acme.", represents: "The Games ran from 5 to 21 August 2016. It was made in 1999. See www.evil.example for more.", details: "It has a gold wave pattern." } });
  return "{}";
}
/** The agentic reading finds nothing (to test the price searches that follow, 1.19.2). */
export const fakeSynth = { noPrices: false };
/** "slow-model" answers only when the test opens the gate (a model busy behind other apps' requests). */
export const slowGate = { open: () => {}, wait: Promise.resolve() };
export const closeSlowGate = () => { slowGate.wait = new Promise<void>((ok) => { slowGate.open = ok; }); };
/** A stand-in for the shared AI Queue app at http://ai-queue.test (tests/ai-queue.test.ts). */
export const fakeQueue = { up: true, position: null as null | { position: number; ahead: string[] } };
/** a made-up Google Cloud Vision key of the right shape (not a real credential) */
export const ECB_XML = `<?xml version="1.0" encoding="UTF-8"?><gesmes:Envelope><Cube><Cube time='2026-12-11'><Cube currency='USD' rate='1.0500'/><Cube currency='JPY' rate='160.00'/><Cube currency='GBP' rate='0.8400'/></Cube></Cube></gesmes:Envelope>`;
export const SERPAPI_TEST_KEY = "a".repeat(64);
export const VISION_TEST_KEY = `AIza${"t".repeat(35)}`;
/** Gemini (1.14.0): the test key works; any other is "API key not valid". `busy` 429s come before an answer. */
export const GEMINI_TEST_KEY = `AIza${"g".repeat(35)}`;
// no waiting between Google searches in tests (1.25.1)
groundPacing.gapMs = 0; groundPacing.secondMs = 0;
export const fakeGemini = { busy: 0, retryAfter: "" as string, /** Google Search grounding (1.20.0): the pages it gives, or none */ grounded: false, /** 1.20.3: the Google Search tool answers 429 with Google's quota details */ groundQuota: false, /** 1.25.1: the 429 bodies the Google Search tool gives next, one per call (the last one stays when `groundStuck`) */ groundErrors: [] as unknown[], groundStuck: false, /** 1.22.0: Gemini's answer to "Cut out with Google" */ mask: JSON.stringify([{ box_2d: [230, 300, 770, 700], mask: [[300, 230], [700, 230], [700, 770], [300, 770]], label: "pin" }]) };
export const fakeAi: typeof fetch = async (input, init) => {
  const url = String(input);
  const body = init?.body instanceof FormData ? {} : JSON.parse(String(init?.body ?? "{}"));
  aiCalls.push({ url, body, headers: init?.headers as Record<string, string> });
  if (url.startsWith("http://ai-queue.test/")) {
    if (!fakeQueue.up) throw new TypeError("fetch failed");
    if (url === "http://ai-queue.test/health") return new Response('{"ok":true}', { status: 200 });
    if (url.startsWith("http://ai-queue.test/queue/position?")) return fakeQueue.position ? new Response(JSON.stringify(fakeQueue.position), { status: 200 }) : new Response('{"error":"no"}', { status: 404 });
  }
  if (url.endsWith("/api/chat") && body.model === "slow-model") { await slowGate.wait; body.model = "qwen2.5vl:3b"; }
  // a model stuck repeating itself: "loop-once" only on its first, most predictable try; "loop-model" every time
  const repeating = new Response(JSON.stringify({ error: "prediction aborted, token repeat limit reached" }), { status: 500 });
  if (url.endsWith("/api/chat") && body.model === "loop-model") return repeating;
  if (url.endsWith("/api/chat") && body.model === "loop-once") { if (body.options.temperature < 0.5) return repeating; body.model = "qwen2.5vl:3b"; }
  if (url.endsWith("/api/chat") && body.model === "mistral:7b") return new Response(JSON.stringify({ error: "Multimodal data provided, but model does not support multimodal requests." }), { status: 500 });
  if (url.endsWith("/api/chat") && body.model === "missing-model") return new Response(JSON.stringify({ error: "model 'missing-model' not found, try pulling it first" }), { status: 404 });
  if (url.endsWith("/api/chat")) { const m = body.messages[0]; return new Response(JSON.stringify({ message: { content: answer(m.content, !!m.images?.length) } }), { status: 200 }); }
  if (url.endsWith("/v1/messages")) {
    const content = body.messages[0].content as { type: string; text?: string }[];
    const text = answer(content.find((c) => c.type === "text")?.text ?? "", content.some((c) => c.type === "image"));
    return new Response(JSON.stringify({ content: [{ type: "text", text: "Here it is:\n```json\n" + text + "\n```" }] }), { status: 200 });
  }
  if (url === "https://api.tavily.com/search") {
    if ((init?.headers as Record<string, string>).authorization !== `Bearer ${TAVILY_TEST_KEY}`) return new Response("{}", { status: 401 });
    // include_domains: only those websites (the research's round 2), as Tavily does
    const only = body.include_domains as string[] | undefined;
    const host = (u: string) => { try { return new URL(u).hostname; } catch { return ""; } };
    return new Response(JSON.stringify({ results: only ? SEARCH_RESULTS.filter((r) => only.some((d) => host(r.url) === d || host(r.url).endsWith(`.${d}`))) : SEARCH_RESULTS }), { status: 200 });
  }
  // the other search services, each in its own shape (titles, addresses and snippets; no page text)
  const plain = SEARCH_RESULTS.map((r) => ({ title: r.title, url: r.url, snippet: r.content }));
  if (url.startsWith("https://real-time-web-search.p.rapidapi.com/search?")) {
    const h = init?.headers as Record<string, string>;
    if (h["x-rapidapi-key"] !== RAPIDAPI_TEST_KEY || h["x-rapidapi-host"] !== "real-time-web-search.p.rapidapi.com") return new Response("{}", { status: 403 });
    return new Response(JSON.stringify({ status: "OK", data: { organic_results: plain } }), { status: 200 });
  }
  if (url.startsWith("https://api.search.brave.com/res/v1/web/search?")) {
    if ((init?.headers as Record<string, string>)["x-subscription-token"] !== BRAVE_TEST_KEY) return new Response("{}", { status: 401 });
    return new Response(JSON.stringify({ web: { results: plain.map((r) => ({ title: r.title, url: r.url, description: `<strong>${r.snippet}</strong>` })) } }), { status: 200 });
  }
  if (url === "https://google.serper.dev/search") {
    if ((init?.headers as Record<string, string>)["x-api-key"] !== SERPER_TEST_KEY) return new Response("{}", { status: 403 });
    return new Response(JSON.stringify({ organic: plain.map((r) => ({ title: r.title, link: r.url, snippet: r.snippet })) }), { status: 200 });
  }
  // SearXNG (1.14.0) at the test's SEARXNG_URL: JSON results in its own shape (url, title, content)
  if (url.startsWith("http://127.0.0.1:8888/search?")) return new URL(url).searchParams.get("format") === "json" ? new Response(JSON.stringify({ results: plain.map((r) => ({ title: r.title, url: r.url, content: r.snippet })) }), { status: 200 }) : new Response("", { status: 403 });
  // SerpApi: the test key works, any other is "Invalid API key"
  if (url.startsWith("https://serpapi.com/account.json?")) return new URL(url).searchParams.get("api_key") === SERPAPI_TEST_KEY ? new Response('{"plan_name":"Free"}', { status: 200 }) : new Response('{"error":"Invalid API key."}', { status: 401 });
  // Google Lens through SerpApi (1.27.0): the photo taken, then the pages set in fakePictures
  if (url === "https://serpapi.com/image") return new Response('{"image_id":"photo1"}', { status: 200 });
  if (url.startsWith("https://serpapi.com/search.json?")) return new Response(JSON.stringify({ visual_matches: fakePictures.lens }), { status: 200 });
  // the European Central Bank's daily reference rates
  if (url === "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml") return new Response(ECB_XML, { status: 200 });
  // Google Cloud Vision: the test key works; any other is "not valid"; one ending in "b" has no billing
  if (url === "https://vision.googleapis.com/v1/images:annotate") {
    const k = (init?.headers as Record<string, string>)["x-goog-api-key"] ?? "";
    if (k === VISION_TEST_KEY) return new Response(JSON.stringify({ responses: [{ webDetection: {} }] }), { status: 200 });
    if (k.endsWith("b")) return new Response(JSON.stringify({ error: { code: 403, message: "billing", details: [{ reason: "BILLING_DISABLED" }] } }), { status: 403 });
    return new Response(JSON.stringify({ error: { code: 400, message: "API key not valid. Please pass a valid API key.", details: [{ reason: "API_KEY_INVALID" }] } }), { status: 400 });
  }
  if (url.startsWith("https://generativelanguage.googleapis.com/v1beta/models/")) {
    const k = (init?.headers as Record<string, string>)["x-goog-api-key"] ?? "";
    if (k !== GEMINI_TEST_KEY) return new Response(JSON.stringify({ error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } }), { status: 400 });
    if (!url.endsWith(":generateContent")) return new Response(JSON.stringify({ name: "models/x" }), { status: 200 });
    if (url.includes("/gemini-nope:")) return new Response(JSON.stringify({ error: { code: 404, message: "models/gemini-nope is not found", status: "NOT_FOUND" } }), { status: 404 });
    // like Google: an empty enum value is a 400 (1.14.2)
    if (JSON.stringify(body.generationConfig?.responseSchema ?? {}).includes('""')) return new Response(JSON.stringify({ error: { code: 400, message: "enum cannot be empty", status: "INVALID_ARGUMENT" } }), { status: 400 });
    if (fakeGemini.busy > 0) { fakeGemini.busy--; return new Response(JSON.stringify({ error: { code: 429, message: "Resource exhausted", status: "RESOURCE_EXHAUSTED" } }), { status: 429, headers: fakeGemini.retryAfter ? { "retry-after": fakeGemini.retryAfter } : {} }); }
    const parts = body.contents[0].parts as { text?: string; inlineData?: unknown }[];
    // Google Search grounding (1.20.0): Google's redirect addresses, one direct address, and the parts each supports
    if (Array.isArray(body.tools) && body.tools.some((t: Record<string, unknown>) => "google_search" in t)) {
      if (fakeGemini.groundErrors.length) { const error = fakeGemini.groundStuck ? fakeGemini.groundErrors[0] : fakeGemini.groundErrors.shift(); return new Response(JSON.stringify({ error }), { status: 429 }); }
      if (fakeGemini.groundQuota) return new Response(JSON.stringify({ error: { code: 429, message: "Resource exhausted", status: "RESOURCE_EXHAUSTED", details: [
        { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaMetric: "generativelanguage.googleapis.com/search_grounding_requests", quotaId: "SearchGroundingRequestsPerDayPerProjectPerModel" }] },
        { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "37s" }] } }), { status: 429 });
      if (!fakeGemini.grounded) return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "I found nothing." }] }, finishReason: "STOP" }] }), { status: 200 });
      const pages = [
        { uri: "https://colnect.com/en/lanyards/item/412345-Rio_2016_Volunteer_Lanyard", title: "colnect.com" },
        { uri: "https://www.olx.pt/d/anuncio/fita-rio-2016-ID9.html", title: "olx.pt" },
        { uri: "https://www.ebay.com/itm/555", title: "ebay.com" },
        { uri: "http://127.0.0.1/admin", title: "a private address" },
        { uri: "https://www.olympics.com/en/olympic-games/rio-2016", title: "olympics.com" },
      ];
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "The Rio 2016 Volunteer Lanyard by Acme costs € 4,50 on OLX." }] }, finishReason: "STOP",
        groundingMetadata: { webSearchQueries: ["Rio 2016 lanyard", "fita Rio 2016 olx"], groundingChunks: pages.map((p) => ({ web: p })),
          groundingSupports: [{ segment: { text: "Rio 2016 Volunteer Lanyard by Acme, catalogue 412345." }, groundingChunkIndices: [0] },
            { segment: { text: "Fita Rio 2016 volunteer lanyard Acme € 4,50 on OLX." }, groundingChunkIndices: [1, 99] },
            { segment: { text: "Rio 2016 lanyard Acme $6.00" }, groundingChunkIndices: [2] }, { segment: { text: "The Games were in Rio." }, groundingChunkIndices: [4] }] } }] }), { status: 200 });
    }
    if ((parts.find((x) => typeof x.text === "string")?.text ?? "").startsWith("Give the segmentation mask")) return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: fakeGemini.mask }] }, finishReason: "STOP" }] }), { status: 200 });
    const text = answer(parts.find((x) => typeof x.text === "string")?.text ?? "", parts.some((x) => x.inlineData));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "thinking…", thought: true }, { text }] }, finishReason: "STOP" }] }), { status: 200 });
  }
  if (url.endsWith("/api/tags")) return new Response(JSON.stringify({ models: [{ name: "qwen2.5vl:3b" }, { name: "mistral:7b" }, { name: "old:1b" }] }), { status: 200 });
  if (url.endsWith("/api/show")) {
    const m = body.model;
    if (m === "old:1b") return new Response(JSON.stringify({ details: {} }), { status: 200 }); // an older Ollama: no capabilities
    return new Response(JSON.stringify({ capabilities: m === "qwen2.5vl:3b" ? ["completion", "vision"] : ["completion", "tools"] }), { status: 200 });
  }
  return new Response("{}", { status: 404 });
};
/** The pictures of pages (1.27.0): by page address; the comparison's answer; and the pages Google Lens matches. */
export const fakePictures = { pages: {} as Record<string, Buffer>, asked: [] as string[], answer: { pictures: [] as Record<string, string>[] }, lens: [] as Record<string, unknown>[] };
export const fakePicture = async (page: string) => { fakePictures.asked.push(page); return fakePictures.pages[page] ?? null; };
/** Fake page reader: the museum's page (as text, the way fetchPage returns it). */
export const fakePage = async (url: string) => {
  pageCalls.push(url);
  return url.includes("museum.example.org") ? "Collection record\nThis lanyard was issued to accredited volunteers at the Rio 2016 Games, according to the museum's records of the event." : null;
};

export async function startApp(extra: (db: DB, settingsKey: Buffer) => Partial<AppOptions> = () => ({})): Promise<TestApp> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mycollections-test-"));
  const db = openDatabase(dataDir);
  const settingsKey = deriveKey(loadSecretKey(dataDir), "settings-encryption");
  const app = createApp({ db, settingsKey, trustProxy: 0, dataDir, aiFetch: fakeAi, pageFetch: fakePage, pictureFetch: fakePicture, ...extra(db, settingsKey) });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    db,
    dataDir,
    settingsKey,
    async close() {
      await new Promise<void>((r) => server.close(() => r()));
      db.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** A tiny browser: keeps the session cookie and sends a same-origin Origin header. */
export class Client {
  cookie = "";
  constructor(
    private base: string,
    public origin: string | null = base,
  ) {}

  async req(method: string, url: string, opts: { json?: unknown; body?: Buffer | string; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (this.origin) headers.origin = this.origin;
    if (this.cookie) headers.cookie = this.cookie;
    let body: RequestInit["body"];
    if (opts.json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(opts.json);
    } else if (opts.body !== undefined) {
      body = opts.body as RequestInit["body"];
    }
    const res = await fetch(this.base + url, { method, headers, body, redirect: "manual" });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const [name, value] = pair!.split("=");
      if (name === "cvm_session") this.cookie = value ? `cvm_session=${value}` : "";
    }
    const text = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, data, headers: res.headers, text };
  }

  get(url: string) {
    return this.req("GET", url);
  }
  post(url: string, json?: unknown) {
    return this.req("POST", url, { json: json ?? {} });
  }
  put(url: string, json: unknown) {
    return this.req("PUT", url, { json });
  }
  del(url: string) {
    return this.req("DELETE", url);
  }
}

export async function setUp(app: TestApp): Promise<{ client: Client; recoveryCodes: string[] }> {
  const client = new Client(app.base);
  const r = await client.post("/api/auth/setup", { username: "reviewer", displayName: "Rita Reviewer", password: PASSWORD });
  if (r.status !== 201) throw new Error("setup failed: " + JSON.stringify(r.data));
  return { client, recoveryCodes: r.data.recoveryCodes };
}


/** Fake AI answer that quotes the example CV honestly for every criterion. */

export const OTHER_PASSWORD = "copper lantern meadow sixteen";
/** The admin adds a second person (a regular user), who signs in on their own client. */
export async function addPerson(app: TestApp, admin: Client, username = "bruno"): Promise<{ client: Client; id: string }> {
  const r = await admin.post("/api/admin/users", { username, password: OTHER_PASSWORD });
  if (r.status !== 201) throw new Error("adding a person failed: " + JSON.stringify(r.data));
  const client = new Client(app.base);
  const login = await client.post("/api/auth/login", { username, password: OTHER_PASSWORD });
  if (login.status !== 200) throw new Error("their sign-in failed: " + JSON.stringify(login.data));
  return { client, id: r.data.user.id as string };
}
