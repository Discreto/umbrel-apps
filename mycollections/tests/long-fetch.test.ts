import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { longFetch } from "../server/src/ai/long-fetch.js";

// a fake Ollama: echoes POST bodies, streams lines, redirects, or answers only after a while
let server: http.Server; let base = "";
beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/echo") { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ method: req.method, body: b, type: req.headers["content-type"] })); }); return; }
    if (req.url === "/stream") { res.writeHead(200); res.write("one\n"); setTimeout(() => res.end("two\n"), 30); return; }
    if (req.url === "/redirect") { res.writeHead(302, { location: "http://169.254.169.254/" }); res.end(); return; }
    if (req.url === "/slow") { setTimeout(() => { res.writeHead(200); res.end("late"); }, 400); return; }
    res.writeHead(404); res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.closeAllConnections(); server.close(); });

describe("longFetch (Ollama calls without Node's five-minute header wait)", () => {
  it("sends the body and reads JSON and streamed answers", async () => {
    const r = await longFetch(`${base}/echo`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "m" }) });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ method: "POST", body: '{"model":"m"}', type: "application/json" });
    expect(await (await longFetch(`${base}/stream`)).text()).toBe("one\ntwo\n");
    expect((await longFetch(`${base}/nope`)).status).toBe(404);
  });

  it("sends a form with a file as multipart, like fetch() (the image search upload, 1.5.11)", async () => {
    const form = new FormData();
    form.append("image", new Blob([new Uint8Array([0x66, 0x6f, 0x6f])], { type: "image/jpeg" }), "photo.jpg");
    form.append("api_key", "k");
    const j = (await (await longFetch(`${base}/echo`, { method: "POST", body: form })).json()) as { type: string; body: string };
    expect(j.type).toMatch(/^multipart\/form-data; boundary=/);
    expect(j.body).toContain('name="image"; filename="photo.jpg"');
    expect(j.body).toContain("Content-Type: image/jpeg\r\n\r\nfoo\r\n");
    expect(j.body).toContain('name="api_key"\r\n\r\nk\r\n');
  });

  it("waits for a late answer, refuses redirects and other schemes, and stops on the caller's signal", async () => {
    expect(await (await longFetch(`${base}/slow`)).text()).toBe("late");
    await expect(longFetch(`${base}/redirect`)).rejects.toThrow(/Redirect/);
    await expect(longFetch("file:///etc/passwd")).rejects.toThrow(/http/);
    const e = await longFetch(`${base}/slow`, { signal: AbortSignal.timeout(50) }).catch((x: unknown) => x);
    expect((e as Error).name).toBe("TimeoutError");
    await expect(longFetch("http://127.0.0.1:1/")).rejects.toThrow();
  });
});
