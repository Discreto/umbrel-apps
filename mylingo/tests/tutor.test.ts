import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkOllamaUrl, keyFits } from "../server/src/ai.js";
import { forgetQueue } from "../server/src/ai/queue.js";
import { MAX_WAV } from "../server/src/routes/chats.js";
import { streaks } from "../server/src/routes/me.js";
import { EXPLAIN, LANGUAGES } from "../server/src/shared/languages.js";
import { SCENARIO_GROUPS, SCENARIOS } from "../server/src/shared/scenarios.js";
import { readReply } from "../server/src/tutor.js";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";

const KEY = "AIza" + "x".repeat(35);
const ME = { target: "nl", level: "A2", explain: "en-GB", dailyGoal: 2, about: "I like cycling", tz: "Europe/Amsterdam" };

interface Sent { url: string; headers: Record<string, string>; body: any }
let sent: Sent[] = [];
/** What the fake AI answers next: an object (its answer), or a status code. */
let answers: (Record<string, unknown> | number)[] = [];
let hold: Promise<void> | null = null;
const fakeAi = (async (url: string, init: RequestInit) => {
  const body = init.body ? JSON.parse(String(init.body)) : null;
  sent.push({ url: String(url), headers: init.headers as Record<string, string>, body });
  expect(init.redirect).toBe("error");
  if (hold) await hold;
  const a = answers.shift() ?? { reply: "Hoi!" };
  if (typeof a === "number") return new Response(JSON.stringify({ error: { message: `secret detail ${KEY}` } }), { status: a });
  if (String(url).includes("generativelanguage")) return Response.json({ candidates: [{ content: { parts: [{ text: "thinking", thought: true }, { text: JSON.stringify(a) }] }, finishReason: "STOP" }] });
  if (String(url).includes("anthropic")) return Response.json({ stop_reason: "tool_use", content: [{ type: "tool_use", name: "answer", input: a }] });
  return Response.json({ message: { content: JSON.stringify(a) } });
}) as unknown as typeof fetch;

let app: TestApp, client: Client;
beforeEach(async () => {
  sent = []; answers = []; hold = null; forgetQueue();
  app = await startApp({ aiFetch: fakeAi });
  client = (await setUp(app)).client;
});
afterEach(() => app.close());

const useGemini = async () => { expect((await client.put("/api/settings/apis/gemini", { key: KEY })).status).toBe(200); await client.put("/api/me", ME); };
async function finished(c: Client, job: { id: string }) {
  for (let i = 0; i < 200; i++) { const j = (await c.get(`/api/jobs/${job.id}`)).data.job; if (j.state !== "running") return j; await new Promise((r) => setTimeout(r, 5)); }
  throw new Error("the job never ended");
}
async function start(scenario = "cafe", c = client) {
  const r = await c.post("/api/chats", { scenario });
  expect(r.status).toBe(201);
  await finished(c, r.data.job);
  return r.data.chat.id as string;
}
const chat = async (id: string, c = client) => (await c.get(`/api/chats/${id}`)).data.chat;
const wav = (seconds: number, rate = 16_000) => {
  const n = Math.round(seconds * 32_000), b = Buffer.alloc(44 + n);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
};

describe("a conversation", () => {
  it("needs an AI first, and sends nothing until one is chosen", async () => {
    const r = await client.post("/api/chats", { scenario: "cafe" });
    expect(r.status).toBe(409);
    expect(r.data.error).toBe("ai_off");
    expect((await client.get("/api/me")).data).toMatchObject({ profile: null, ai: { ready: false, provider: "none", listens: false } });
    expect((await client.get("/api/chats")).data.chats).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("opens in the part, answers, corrects and ticks the goals", async () => {
    await useGemini();
    answers = [{ reply: "Goedemiddag! Wat wilt u drinken?" }];
    const id = await start();
    expect((await chat(id)).messages).toMatchObject([{ who: "ai", text: "Goedemiddag! Wat wilt u drinken?", correction: null }]);
    answers = [{ correct: false, better: "Ik wil graag een koffie.", notes: [{ wrong: "een koffie graag wil", right: "wil graag een koffie", why: "The verb comes second." }], goalsDone: [1, 9, "2"], reply: "Natuurlijk! Iets erbij?" }];
    const r = await client.post(`/api/chats/${id}/messages`, { text: "Ik een koffie graag wil" });
    expect(r.status).toBe(202);
    expect(r.data.chat.messages.at(-1)).toMatchObject({ who: "me", text: "Ik een koffie graag wil" });
    expect((await finished(client, r.data.job)).state).toBe("done");
    const c = await chat(id);
    expect(c.goalsDone).toEqual([1]);
    expect(c.messages[1].correction).toEqual({ ok: false, better: "Ik wil graag een koffie.", notes: [{ wrong: "een koffie graag wil", right: "wil graag een koffie", why: "The verb comes second." }] });
    expect(c.messages[2]).toMatchObject({ who: "ai", text: "Natuurlijk! Iets erbij?" });
    // the key travels in a header, and what the person wrote as data, apart from the instructions
    const last = sent.at(-1)!;
    expect(last.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
    expect(last.headers["x-goog-api-key"]).toBe(KEY);
    expect(last.body.systemInstruction.parts[0].text).toContain("only in Dutch");
    expect(last.body.systemInstruction.parts[0].text).not.toContain("koffie graag");
    expect(JSON.parse(last.body.contents[0].parts[0].text)).toMatchObject({ lastLine: "Ik een koffie graag wil", aboutTheLearner: "I like cycling" });
    expect((await client.get("/api/me")).data).toMatchObject({ today: 1, streak: 1 });
  });

  it("keeps the message when the AI fails, says why without passing on details, and can ask again", async () => {
    await useGemini();
    const id = await start();
    answers = [429];
    const job = await finished(client, (await client.post(`/api/chats/${id}/messages`, { text: "Hallo" })).data.job);
    expect(job).toMatchObject({ state: "failed", error: { code: "ai_busy" } });
    expect(JSON.stringify(job)).not.toContain("secret");
    expect((await client.post(`/api/chats/${id}/messages`, { text: "Nog een" })).status).toBe(409);
    answers = [{ correct: true, better: "", notes: [], goalsDone: [], reply: "Hallo!" }];
    await finished(client, (await client.post(`/api/chats/${id}/retry`)).data.job);
    expect((await chat(id)).messages.map((m: any) => m.text)).toEqual(["Hoi!", "Hallo", "Hallo!"]);
    expect((await chat(id)).messages[1].correction).toEqual({ ok: true });
    expect((await client.post(`/api/chats/${id}/retry`)).status).toBe(409);
  });

  it("does one thing at a time in a conversation, and three per person", async () => {
    await useGemini();
    const ids = [await start(), await start(), await start(), await start()];
    let go = () => {};
    hold = new Promise((r) => { go = r; });
    const jobs = [];
    for (const id of ids.slice(0, 3)) { const r = await client.post(`/api/chats/${id}/messages`, { text: "Hallo" }); expect(r.status).toBe(202); jobs.push(r.data.job); }
    expect((await client.post(`/api/chats/${ids[0]}/finish`)).status).toBe(409);
    expect((await client.post(`/api/chats/${ids[3]}/messages`, { text: "Hallo" })).status).toBe(429);
    expect((await chat(ids[3]!)).messages.length).toBe(1);
    // the page can pick up a running answer after a reload
    expect((await client.get(`/api/chats/${ids[0]}`)).data.job).toMatchObject({ kind: "reply", state: "running" });
    go();
    for (const j of jobs) await finished(client, j);
  });

  it("limits how many AI requests someone makes", async () => {
    await useGemini();
    const id = await start();
    let limited = 0;
    for (let i = 0; i < 45 && !limited; i++) { const r = await client.post(`/api/chats/${id}/help`); if (r.status === 429) limited = i; else { answers = [{ lines: [{ text: "Ja", translation: "Yes" }] }]; await finished(client, r.data.job); } }
    expect(limited).toBe(39);
  });

  it("translates once, helps, explains a word and looks back", async () => {
    await useGemini();
    const id = await start(), m = (await chat(id)).messages[0].id;
    answers = [{ translation: "Hi!" }];
    const tr = await client.post(`/api/chats/${id}/messages/${m}/translate`);
    expect((await finished(client, tr.data.job)).result).toEqual({ translation: "Hi!" });
    expect((await client.post(`/api/chats/${id}/messages/${m}/translate`)).data).toEqual({ translation: "Hi!", job: null });
    // another language to explain in: asked again
    await client.put("/api/me", { ...ME, explain: "pt-PT" });
    answers = [{ translation: "Olá!" }];
    expect((await finished(client, (await client.post(`/api/chats/${id}/messages/${m}/translate`)).data.job)).result).toEqual({ translation: "Olá!" });
    expect(sent.at(-1)!.body.systemInstruction.parts[0].text).toContain("European Portuguese");

    answers = [{ lines: [{ text: "Een koffie, graag.", translation: "A coffee, please." }, { text: "" }] }];
    expect((await finished(client, (await client.post(`/api/chats/${id}/help`)).data.job)).result).toEqual({ lines: [{ text: "Een koffie, graag.", translation: "A coffee, please." }] });
    answers = [{ word: "hoi", meaning: "hi", example: "Hoi, hoe gaat het?" }];
    expect((await finished(client, (await client.post(`/api/chats/${id}/word`, { message: m, word: "Hoi" })).data.job)).result.meaning).toBe("hi");
    expect((await client.post(`/api/chats/${id}/word`, { message: m, word: "!!" })).status).toBe(400);

    expect((await client.post(`/api/chats/${id}/finish`)).status).toBe(409); // nothing said yet
    answers = [{ correct: true, reply: "Leuk!" }];
    await finished(client, (await client.post(`/api/chats/${id}/messages`, { text: "Hoi!" })).data.job);
    answers = [{ summary: "Well done.", strengths: ["a", "b", "c", "d"], improve: ["x"], words: [{ word: "de rekening", meaning: "the bill" }, { word: "x" }], level: "Z9" }];
    await finished(client, (await client.post(`/api/chats/${id}/finish`)).data.job);
    expect((await chat(id)).feedback).toEqual({ summary: "Well done.", strengths: ["a", "b", "c"], improve: ["x"], words: [{ word: "de rekening", meaning: "the bill" }], level: "A2" });
    expect((await client.post(`/api/chats/${id}/messages`, { text: "Nog iets" })).status).toBe(409);
    expect((await client.get("/api/progress")).data).toMatchObject({ streak: 1, totals: { talks: 1, messages: 1, checked: 1, right: 1 }, feedback: [{ id, title: "At a café" }] });
  });

  it("survives being deleted while the AI answers", async () => {
    await useGemini();
    const id = await start();
    let go = () => {};
    hold = new Promise((r) => { go = r; });
    const { job } = (await client.post(`/api/chats/${id}/messages`, { text: "Hallo" })).data;
    expect((await client.del(`/api/chats/${id}`)).status).toBe(200);
    go();
    expect((await finished(client, job)).state).toBe("done");
    expect((await client.get(`/api/chats/${id}`)).status).toBe(404);
  });
});

describe("the AI's answers are untrusted", () => {
  it("caps and tidies them, and never calls punctuation a mistake", () => {
    const r = readReply({ correct: false, better: "Ik ga naar huis.", notes: [], goalsDone: [1, 1, 4, -1, 1.5], reply: "x\u0000y".repeat(2000) }, "ik ga naar huis", 3);
    expect(r.correction).toEqual({ ok: true });
    expect(r.goalsDone).toEqual([1]);
    expect(r.reply.length).toBe(1500);
    expect(r.reply).not.toContain("\u0000");
    expect(readReply({ correct: "yes", better: 5, notes: "no", reply: { a: 1 } }, "x", 3)).toEqual({ reply: "", correction: { ok: true }, goalsDone: [] });
  });
  it("an answer without a reply is a failure, not an empty line", async () => {
    await useGemini();
    answers = [{ nonsense: true }];
    const r = await client.post("/api/chats", { scenario: "free" });
    expect((await finished(client, r.data.job)).error.code).toBe("ai_error");
    expect((await chat(r.data.chat.id)).messages).toEqual([]);
  });
});

describe("speaking", () => {
  const speak = (id: string, body: Buffer, type = "audio/wav") => client.req("POST", `/api/chats/${id}/listen`, { body, headers: { "content-type": type } });
  it("sends the recording to Gemini and gives back the words", async () => {
    await useGemini();
    const id = await start();
    answers = [{ text: "Een koffie graag", tip: "" }];
    const r = await speak(id, wav(1));
    expect(r.status).toBe(202);
    expect((await finished(client, r.data.job)).result).toEqual({ text: "Een koffie graag", tip: "" });
    expect(sent.at(-1)!.body.contents[0].parts[0].inlineData.mimeType).toBe("audio/wav");
    answers = [{ text: "", tip: "" }];
    expect((await finished(client, (await speak(id, wav(1))).data.job)).error.code).toBe("nothing_heard");
  });
  it("refuses what isn't a short 16 kHz recording", async () => {
    await useGemini();
    const id = await start(), n = sent.length;
    expect((await speak(id, Buffer.from("not a recording, just some text that is long enough to look at"))).status).toBe(400);
    expect((await speak(id, wav(1, 44_100))).status).toBe(400);
    expect((await speak(id, wav(0.05))).status).toBe(400);
    expect((await speak(id, wav(1), "audio/webm")).status).toBe(400);
    expect((await speak(id, Buffer.alloc(MAX_WAV + 1))).status).toBe(413);
    expect(sent.length).toBe(n);
  });
  it("only Gemini listens", async () => {
    await useGemini();
    const id = await start();
    await client.put("/api/settings/ai", { provider: "ollama", geminiModel: "gemini-3.5-flash-lite", claudeModel: "claude-haiku-5-5", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "gemma3:4b" });
    expect((await speak(id, wav(1))).data.error).toBe("cannot_listen");
  });
});

describe("whose is it", () => {
  it("another account can't see or change conversations, jobs, words or roleplays", async () => {
    await useGemini();
    const id = await start(), m = (await chat(id)).messages[0].id;
    const job = (await client.post(`/api/chats/${id}/help`)).data.job;
    const w = (await client.post("/api/words", { word: "de fiets", meaning: "bicycle" })).data.word.id;
    const s = (await client.post("/api/scenarios", { title: "Bike shop", situation: "A flat tyre.", aiRole: "a bike mechanic", goals: ["Ask the price"] })).data.scenario.id;
    const other = (await addPerson(app, client)).client;
    for (const [method, url, json] of [["GET", `/api/chats/${id}`], ["DELETE", `/api/chats/${id}`], ["POST", `/api/chats/${id}/messages`, { text: "x" }], ["POST", `/api/chats/${id}/messages/${m}/translate`], ["POST", `/api/chats/${id}/retry`], ["POST", `/api/chats/${id}/help`],
      ["POST", `/api/chats/${id}/word`, { message: m, word: "Hoi" }], ["POST", `/api/chats/${id}/finish`], ["GET", `/api/jobs/${job.id}`], ["PUT", `/api/words/${w}`, { word: "a", meaning: "b" }], ["POST", `/api/words/${w}/review`, { known: true }], ["DELETE", `/api/words/${w}`],
      ["PUT", `/api/scenarios/${s}`, { title: "a", situation: "b", aiRole: "c", goals: [] }], ["DELETE", `/api/scenarios/${s}`], ["POST", "/api/chats", { scenario: s }]] as [string, string, unknown?][])
      expect((await other.req(method, url, { json })).status, `${method} ${url}`).toBe(404);
    expect((await other.get("/api/chats")).data.chats).toEqual([]);
    expect((await other.get("/api/words")).data.words).toEqual([]);
    expect((await other.get("/api/scenarios")).data.scenarios).toEqual([]);
    // a message of another conversation isn't reachable through one's own
    const theirs = await start("free", other);
    expect((await other.post(`/api/chats/${theirs}/messages/${m}/translate`)).status).toBe(404);
  });

  it("only an admin sees or changes the AI and its keys", async () => {
    const other = (await addPerson(app, client)).client;
    for (const [method, url] of [["GET", "/api/settings/ai"], ["PUT", "/api/settings/ai"], ["GET", "/api/settings/ai/models"], ["POST", "/api/settings/ai/pull"], ["POST", "/api/settings/ai/test"], ["GET", "/api/settings/apis"], ["PUT", "/api/settings/apis/gemini"], ["DELETE", "/api/settings/apis/gemini"]] as const)
      expect((await other.req(method, url, { json: method === "GET" ? undefined : {} })).status, `${method} ${url}`).toBe(403);
  });
});

describe("the AI's settings", () => {
  it("never gives a key back, and keeps it encrypted", async () => {
    expect((await client.put("/api/settings/apis/gemini", { key: "nonsense" })).status).toBe(400);
    expect((await client.put("/api/settings/apis/tavily", { key: KEY })).status).toBe(404);
    await useGemini();
    expect((await client.get("/api/settings/apis")).text).not.toContain(KEY);
    expect((await client.get("/api/settings/ai")).text).not.toContain(KEY);
    expect(JSON.stringify(app.db.prepare("SELECT * FROM settings").all())).not.toContain(KEY);
    // the first key chooses the AI
    expect((await client.get("/api/me")).data.ai).toEqual({ ready: true, provider: "gemini", listens: true });
    await client.del("/api/settings/apis/gemini");
    expect((await client.get("/api/me")).data.ai.ready).toBe(false);
    expect(keyFits("anthropic", "sk-ant-" + "a".repeat(40))).toBe(true);
  });
  it("needs the password again after a while", async () => {
    app.db.prepare("UPDATE sessions SET reauth_at = 0").run();
    expect((await client.put("/api/settings/apis/gemini", { key: KEY })).data.error).toBe("reauth");
    expect((await client.put("/api/settings/ai", {})).data.error).toBe("reauth");
  });
  it("refuses addresses that are never Ollama", async () => {
    for (const bad of ["file:///etc/passwd", "http://169.254.169.254", "http://[::ffff:169.254.169.254]", "http://0.0.0.0:11434", "http://[fe80::1]", "http://user:pw@127.0.0.1", "http://127.0.0.1/api", "http://127.0.0.1?x=1", "ollama"])
      await expect(checkOllamaUrl(bad), bad).rejects.toMatchObject({ status: 400 });
    expect(await checkOllamaUrl("http://192.168.1.5:11434/")).toBe("http://192.168.1.5:11434");
    expect((await client.put("/api/settings/ai", { provider: "ollama", geminiModel: "gemini-3.5-flash-lite", claudeModel: "claude-haiku-5-5", ollamaUrl: "http://169.254.169.254", ollamaModel: "gemma3:4b" })).status).toBe(400);
    expect((await client.put("/api/settings/ai", { provider: "gemini", geminiModel: "gemini-x/../../y", claudeModel: "claude-haiku-5-5", ollamaUrl: "http://ollama_ollama_1:11434", ollamaModel: "gemma3:4b" })).status).toBe(400);
  });
  it("works with Ollama and with Claude too", async () => {
    await client.put("/api/me", ME);
    const s = { provider: "ollama", geminiModel: "gemini-3.5-flash-lite", claudeModel: "claude-haiku-5-5", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "gemma3:4b" };
    expect((await client.put("/api/settings/ai", s)).status).toBe(200);
    await start();
    expect(sent.at(-1)).toMatchObject({ url: "http://127.0.0.1:11434/api/chat", body: { model: "gemma3:4b", format: { type: "object" } } });
    await client.put("/api/settings/apis/anthropic", { key: "sk-ant-" + "a".repeat(40) });
    await client.put("/api/settings/ai", { ...s, provider: "anthropic" });
    await start();
    expect(sent.at(-1)).toMatchObject({ url: "https://api.anthropic.com/v1/messages", body: { model: "claude-haiku-5-5", tool_choice: { type: "tool", name: "answer" } } });
  });
});

describe("words", () => {
  it("come back at growing intervals, and at once after a mistake", async () => {
    const add = (word: string) => client.post("/api/words", { word, meaning: "bicycle", example: "Mijn fiets is rood." });
    const w = (await add("de fiets")).data.word;
    expect((await add("De Fiets")).status).toBe(409);
    const days = [];
    for (let i = 0; i < 6; i++) { const r = (await client.post(`/api/words/${w.id}/review`, { known: true })).data.word; days.push(Math.round((r.dueAt - Date.now()) / 86_400_000)); }
    expect(days).toEqual([1, 3, 7, 16, 35, 35]);
    const r = (await client.post(`/api/words/${w.id}/review`, { known: false })).data.word;
    expect(r.box).toBe(0);
    expect(r.dueAt).toBeLessThanOrEqual(Date.now());
    // only the language being practised
    await client.put("/api/me", { ...ME, target: "es" });
    expect((await client.get("/api/words")).data.words).toEqual([]);
  });
});

describe("streaks", () => {
  it("counts days in a row; today can still come", () => {
    expect(streaks(["2026-12-28", "2026-12-29"], "2026-12-30")).toEqual({ now: 2, best: 2 });
    expect(streaks(["2026-12-28", "2026-12-29", "2026-12-30"], "2026-12-30")).toEqual({ now: 3, best: 3 });
    expect(streaks(["2026-12-20", "2026-12-21", "2026-12-28"], "2026-12-30")).toEqual({ now: 0, best: 2 });
    expect(streaks([], "2026-12-30")).toEqual({ now: 0, best: 0 });
  });
});

describe("export and delete", () => {
  it("gives everything back, and removes only one's own", async () => {
    await useGemini();
    const id = await start();
    await client.post("/api/words", { word: "de fiets", meaning: "bicycle" });
    const other = (await addPerson(app, client)).client;
    await other.post("/api/words", { word: "het huis", meaning: "house" });
    const out = (await client.get("/api/export/all")).data;
    expect(out).toMatchObject({ profile: ME, conversations: [{ id }], words: [{ word: "de fiets" }], roleplays: [] });
    expect((await client.post("/api/data/delete-all", { confirm: "yes" })).status).toBe(400);
    expect((await client.post("/api/data/delete-all", { confirm: "DELETE" })).status).toBe(200);
    expect((await client.get("/api/chats")).data.chats).toEqual([]);
    expect((await other.get("/api/words")).data.words.length).toBe(1);
  });
});

describe("what comes with the app", () => {
  it("every roleplay has a group and three goals, and ids are unique", () => {
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(SCENARIOS.length);
    for (const s of SCENARIOS) { expect(SCENARIO_GROUPS).toContain(s.group); expect(s.goals.every(Boolean) && s.goals.length === 3).toBe(true); expect(s.id).toMatch(/^[a-z]{2,20}$/); }
    expect(LANGUAGES[0]!.id).toBe("nl");
    expect(EXPLAIN).toEqual(["en-GB", "pt-PT"]);
  });
});
