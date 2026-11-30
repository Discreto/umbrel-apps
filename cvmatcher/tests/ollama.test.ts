import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkOllamaUrl, OllamaClient } from "../server/src/ai/ollama.js";
import { fixture, honestAnswer, setUp, startApp, type Client, type TestApp } from "./helpers.js";

/** A fake Ollama: /api/tags, /api/chat (answers with the tool's JSON) and /api/pull (streamed progress). */
function fakeOllama() {
  const models = ["qwen2.5:3b"];
  const chats: any[] = [];
  const state = { hold: false, waiting: [] as (() => void)[] };
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const send = (o: unknown, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
      if (req.method === "GET" && req.url === "/api/tags") return send({ models: models.map((name) => ({ name, size: 1_900_000_000, details: { parameter_size: "3.1B" } })) });
      if (req.method === "POST" && req.url === "/api/chat" && state.hold) { state.waiting.push(() => { state.hold = false; req.emit("end"); }); return; }
      if (req.method === "POST" && req.url === "/api/chat") {
        const b = JSON.parse(body);
        chats.push(b);
        if (!models.includes(b.model)) return send({ error: `model "${b.model}" not found` }, 404);
        const user = b.messages.find((m: any) => m.role === "user").content;
        // one requirement per question (format asks for "rating" at the top): a slightly reworded quote
        const answer = b.format?.properties?.rating
          ? { evidence: ["7 years experience building APIs in TypeScript and Node.js"], rating: "3", confidence: 85, rationale: "Shown directly.", injection_suspected: false } // the format a small model bends
          : honestAnswer({ system: "", user, tool: { name: "x", description: "", input_schema: {} }, maxTokens: 1 });
        if (!b.stream) return send({ model: b.model, message: { role: "assistant", content: JSON.stringify(answer) }, done: true, done_reason: "stop" });
        // like Ollama: one JSON object per line, a few characters each, then a final "done"
        const text = JSON.stringify(answer);
        res.writeHead(200, { "content-type": "application/x-ndjson" });
        for (let i = 0; i < text.length; i += 7) res.write(JSON.stringify({ message: { role: "assistant", content: text.slice(i, i + 7) }, done: false }) + "\n");
        res.end(JSON.stringify({ message: { role: "assistant", content: "" }, done: true, done_reason: "stop" }) + "\n");
        return;
      }
      if (req.method === "POST" && req.url === "/api/pull") {
        const b = JSON.parse(body);
        res.writeHead(200, { "content-type": "application/x-ndjson" });
        res.write(JSON.stringify({ status: "pulling manifest" }) + "\n");
        res.write(JSON.stringify({ status: "downloading", total: 100, completed: 50 }) + "\n");
        models.push(b.model);
        res.end(JSON.stringify({ status: "success" }) + "\n");
        return;
      }
      send({ error: "not found" }, 404);
    });
  });
  return new Promise<{ url: string; chats: any[]; close: () => void; hold: boolean; release: () => void }>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve({
      url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, chats, close: () => { server.closeAllConnections(); server.close(); },
      set hold(v: boolean) { state.hold = v; }, get hold() { return state.hold; },
      release: () => { for (const w of state.waiting.splice(0)) w(); },
    })),
  );
}

let app: TestApp;
let client: Client;
let ollama: Awaited<ReturnType<typeof fakeOllama>>;
beforeEach(async () => {
  ollama = await fakeOllama();
  app = await startApp({ realAiFactory: true });
  ({ client } = await setUp(app));
});
afterEach(async () => { await app.close(); ollama.close(); });

describe("local AI with Ollama", () => {
  it("lists the downloaded models, refuses one that isn't downloaded, then uses the local model", async () => {
    const m = await client.post("/api/settings/ollama/models", { url: ollama.url });
    expect(m.status).toBe(200);
    expect(m.data.models.map((x: any) => x.name)).toEqual(["qwen2.5:3b"]);
    expect((await client.put("/api/settings/ai/ollama", { url: ollama.url, model: "llama3.2:3b" })).status).toBe(400);
    const ok = await client.put("/api/settings/ai/ollama", { url: ollama.url, model: "qwen2.5:3b" });
    expect(ok.status).toBe(200);
    expect(ok.data).toMatchObject({ provider: "ollama", ollamaModel: "qwen2.5:3b", ollamaUrl: ollama.url });
    // the job feed says which model scores postings (and that nothing leaves the network)
    expect((await client.get("/api/jobfeed")).data.ai).toEqual({ provider: "ollama", model: "qwen2.5:3b" });
    const events = app.db.prepare("SELECT detail FROM security_events WHERE event = 'settings_change'").all() as { detail: string }[];
    expect(events.some((e) => JSON.parse(e.detail).provider === "ollama")).toBe(true);
  });

  it("downloads a model in the background and shows its progress", async () => {
    const start = await client.post("/api/settings/ollama/pull", { url: ollama.url, model: "llama3.2:3b" });
    expect(start.status).toBe(202);
    let pull: any = null;
    for (let i = 0; i < 100 && pull?.status !== "done"; i++) { await new Promise((r) => setTimeout(r, 20)); pull = (await client.get("/api/settings/ollama/pull")).data.pull; }
    expect(pull).toMatchObject({ model: "llama3.2:3b", status: "done", totalBytes: 100 });
    expect((await client.post("/api/settings/ollama/models", { url: ollama.url })).data.models.map((x: any) => x.name)).toContain("llama3.2:3b");
  });

  /** Waits until the background work for this CV and job is finished. */
  const workDone = async (jobId: string, cvId: string) => {
    let w: any = null;
    for (let i = 0; i < 200 && !(w && (w.status === "done" || w.status === "failed")); i++) {
      await new Promise((ok) => setTimeout(ok, 20));
      w = (await client.get(`/api/jobs/${jobId}/candidates`)).data.work.find((x: any) => x.cvId === cvId && x.kind === "assess");
    }
    return w;
  };

  it("runs an assessment with the local model in the background; the page asks until it's done", async () => {
    await client.put("/api/settings/ai/ollama", { url: ollama.url, model: "qwen2.5:3b" });
    const job = await client.post("/api/jobs", { title: "Backend developer" });
    await client.put(`/api/jobs/${job.data.id}`, { title: "Backend developer", postingText: "", criteria: [{ text: "TypeScript and Node.js", weight: 3, mustHave: false }] });
    const cand = await client.upload(fixture("cv-example.txt"), "cv.txt");
    const r = await client.post(`/api/jobs/${job.data.id}/candidates/${cand.data.id}/assess`);
    expect(r.status).toBe(202);
    expect(r.data).toEqual({ pending: true });
    const st = await workDone(job.data.id, cand.data.id);
    expect(st.status).toBe("done");
    // the CV list says nothing is running any more (it would, while the run was busy)
    expect((await client.get(`/api/jobs/${job.data.id}/candidates`)).data.busy).toBeNull();
    const a = await client.get(`/api/assessments/${st.id}`);
    expect(a.status).toBe(200);
    expect(a.data.model).toBe("qwen2.5:3b");
    // asked about the one requirement, CV first (so Ollama can reuse its reading of the CV)
    const user = ollama.chats.at(-1).messages.find((m: any) => m.role === "user").content;
    expect(user.indexOf("<cv_document>")).toBe(0);
    expect(user).toContain('Requirement: "TypeScript and Node.js"');
    // the model's quote missed a word ("7 years experience"): the real CV passage is used, marked as a close match
    const c = a.data.result.criteria[0];
    expect(c.rating).toBe(3);
    expect(c.evidence[0]).toMatchObject({ verified: true, approximate: true, quote: "7 years of experience building APIs in TypeScript and Node.js" });
    expect(c.confidence).toBeGreaterThan(0.5); // 85 read as 85%
    // your own rating: the score is worked out again; unknown requirements and ratings outside 0-4 are refused
    const before = a.data.aiScore;
    const set = await client.put(`/api/assessments/${st.id}/ratings`, { ratings: { [c.id]: 4 } });
    expect(set.status).toBe(200);
    expect(set.data.score).toBe(100);
    expect(set.data.score).not.toBe(before);
    const after = await client.get(`/api/assessments/${st.id}`);
    expect(after.data.aiScore).toBe(100);
    expect(after.data.result.criteria[0]).toMatchObject({ rating: 4, setByYou: true, aiRating: 3 });
    expect((await client.put(`/api/assessments/${st.id}/ratings`, { ratings: { nope: 2 } })).status).toBe(400);
    expect((await client.put(`/api/assessments/${st.id}/ratings`, { ratings: { [c.id]: 5 } })).status).toBe(400);
    // structured output: the tool's JSON schema is sent as Ollama's "format", temperature 0
    expect(ollama.chats[0].format).toMatchObject({ type: "object" });
    expect(ollama.chats[0].options.temperature).toBe(0);
    expect(ollama.chats[0].stream).toBe(true); // streamed, so a slow CPU answer isn't cut off after 5 minutes
    expect(ollama.chats[0].options.num_gpu).toBe(0); // CPU only unless "Use the graphics card" is on
  });

  it("a running local assessment is shown in the CV list after coming back; others wait in line, nothing starts twice", async () => {
    await client.put("/api/settings/ai/ollama", { url: ollama.url, model: "qwen2.5:3b" });
    const job = await client.post("/api/jobs", { title: "Backend developer" });
    await client.put(`/api/jobs/${job.data.id}`, { title: "Backend developer", postingText: "", criteria: [{ text: "TypeScript and Node.js", weight: 3, mustHave: false }] });
    const a = await client.upload(fixture("cv-example.txt"), "a.txt", "Sam A");
    const b = await client.upload(Buffer.from(fixture("cv-example.txt").toString("utf8").replace("Alex", "Sam")), "b.txt", "Sam B");
    ollama.hold = true; // the fake model takes its time
    expect((await client.post(`/api/jobs/${job.data.id}/candidates/${a.data.id}/assess`)).status).toBe(202);
    const list = await client.get(`/api/jobs/${job.data.id}/candidates`);
    expect(list.data.busy).toMatchObject({ what: "assess", cvId: a.data.id, jobId: job.data.id, label: "Sam A" });
    expect((await client.post(`/api/jobs/${job.data.id}/candidates/${a.data.id}/assess`)).status).toBe(202); // already running: not added again
    expect((await client.post(`/api/jobs/${job.data.id}/candidates/${b.data.id}/assess`)).status).toBe(202); // waits in line
    const work = (await client.get(`/api/jobs/${job.data.id}/candidates`)).data.work;
    expect(work).toHaveLength(2);
    expect(work.find((w: any) => w.cvId === b.data.id)).toMatchObject({ status: "queued", position: 1 });
    ollama.release();
    expect((await workDone(job.data.id, a.data.id)).status).toBe("done");
    expect((await workDone(job.data.id, b.data.id)).status).toBe("done");
  });

  it("refuses addresses that are never an Ollama server (negative)", async () => {
    for (const url of ["file:///etc/passwd", "http://169.254.169.254", "http://user:pw@127.0.0.1:11434", `${ollama.url}/api/tags`, `${ollama.url}?x=1`, "http://0.0.0.0:11434", "not a url"]) {
      expect((await client.post("/api/settings/ollama/models", { url })).status, url).toBe(400);
    }
    expect((await client.post("/api/settings/ollama/pull", { url: ollama.url, model: "bad model name!" })).status).toBe(400);
    await expect(checkOllamaUrl("http://[fe80::1]:11434")).rejects.toThrow();
  });

  it("needs a signed-in session (negative)", async () => {
    client.cookie = "";
    expect((await client.post("/api/settings/ollama/models", { url: ollama.url })).status).toBe(401);
    expect((await client.put("/api/settings/ai/ollama", { url: ollama.url, model: "qwen2.5:3b" })).status).toBe(401);
    expect((await client.get("/api/settings/ollama/pull")).status).toBe(401);
  });

  it("passes Ollama's own error on, with a hint for a graphics card it can't use", async () => {
    const gpuFail = http.createServer((req, res) => { res.writeHead(500, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "llama-server process has terminated: exit status 1: error loading model: Unsupported device" })); });
    await new Promise<void>((r) => gpuFail.listen(0, "127.0.0.1", () => r()));
    const url = `http://127.0.0.1:${(gpuFail.address() as AddressInfo).port}`;
    await expect(new OllamaClient(url, "qwen2.5:3b", true).callTool({ system: "s", user: "u", tool: { name: "t", description: "d", input_schema: { type: "object" } }, maxTokens: 10 }))
      .rejects.toThrow(/graphics card.*Unsupported device/);
    gpuFail.close();
  });

  it("reports a model that isn't downloaded clearly", async () => {
    await expect(new OllamaClient(ollama.url, "missing:1b").callTool({ system: "s", user: "u", tool: { name: "t", description: "d", input_schema: { type: "object" } }, maxTokens: 10 }))
      .rejects.toThrow(/isn't downloaded/);
  });
});
