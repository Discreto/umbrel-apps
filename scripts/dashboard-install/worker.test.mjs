// node --test scripts/dashboard-install/worker.test.mjs
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import worker from "./worker.js";

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
const ask = (body, init = {}, method = "GET") => {
  globalThis.fetch = async () => new Response(body, { status: 200, headers: { "content-type": "application/manifest+json", etag: "x", "x-kept": "1" }, ...init });
  return worker.fetch(new Request("https://dashboard.example.com/site.webmanifest", { method }));
};

test("fills in what umbrelOS leaves empty and keeps the rest", async () => {
  const icons = [{ src: "/favicon/android-chrome-512x512.png", sizes: "512x512", type: "image/png" }];
  const r = await ask(JSON.stringify({ name: "", short_name: "", icons, display: "standalone" }));
  assert.deepEqual(await r.json(), { id: "/", name: "Umbrel", short_name: "Umbrel", start_url: "/", scope: "/", icons, display: "standalone" });
  assert.equal(r.headers.get("etag"), null, "an old copy isn't confirmed as still valid");
  assert.equal(r.headers.get("x-kept"), "1");
});
test("keeps umbrelOS's own values once it has them", async () => {
  const m = await (await ask(JSON.stringify({ name: "umbrelOS", start_url: "/home" }))).json();
  assert.equal(m.name, "umbrelOS"); assert.equal(m.start_url, "/home");
});
test("anything unexpected goes back untouched: not JSON, not an object, an error, another method", async () => {
  assert.equal(await (await ask("<h1>login</h1>")).text(), "<h1>login</h1>");
  assert.equal(await (await ask("[1]")).text(), "[1]");
  const down = await ask("down", { status: 502 });
  assert.equal(down.status, 502); assert.equal(await down.text(), "down");
  assert.equal(await (await ask("{}", {}, "POST")).text(), "{}");
});
