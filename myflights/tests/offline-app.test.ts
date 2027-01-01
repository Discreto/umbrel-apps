import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";

/** The service worker that keeps the app itself on the device (the same file and test in MyTrips and MyVouchers). */
const SW = fs.readFileSync(path.join(import.meta.dirname, "..", "web", "public", "sw.js"), "utf8");
const HOST = "https://app.example";
type Reply = { body: string; type?: string; status?: number; redirected?: boolean };

let site: Record<string, Reply>, kept: Map<string, Response>, online: boolean, on: Record<string, (e: unknown) => void>;
const pathOf = (x: string | { url: string }) => (typeof x === "string" ? x : new URL(x.url).pathname);

beforeEach(() => {
  online = true; kept = new Map(); on = {};
  site = {
    "/": { body: '<div id="root"></div><script src="/assets/index-AAAAAAAA.js"></script><link href="/icon.svg">', type: "text/html" },
    "/assets/index-AAAAAAAA.js": { body: 'm=["assets/writer-BBBBBBBB.js"];import("./writer-BBBBBBBB.js");x="./not-a-file.js"', type: "text/javascript" },
    "/assets/writer-BBBBBBBB.js": { body: 'u="/assets/code_writer-CCCC-1_7.wasm"', type: "text/javascript" },
    "/assets/code_writer-CCCC-1_7.wasm": { body: "wasm", type: "application/wasm" },
    "/icon.svg": { body: "<svg/>", type: "image/svg+xml" },
    "/api/secret": { body: "{}", type: "application/json" },
  };
  const cache = {
    match: async (k: string | { url: string }) => kept.get(pathOf(k))?.clone(), put: async (k: string, r: Response) => void kept.set(k, r),
    keys: async () => [...kept.keys()].map((k) => ({ url: HOST + k })), delete: async (k: { url: string }) => kept.delete(pathOf(k)),
  };
  vm.runInNewContext(SW, {
    self: { addEventListener: (n: string, f: (e: unknown) => void) => { on[n] = f; }, skipWaiting() {}, clients: { claim() {} } },
    caches: { open: async () => cache, match: cache.match, keys: async () => ["app-v1"], delete: async () => true },
    location: { origin: HOST }, URL, Response, Promise, Set, Error, setTimeout: () => 0,
    fetch: async (x: string | { url: string }) => {
      const r = site[pathOf(x)];
      if (!online) throw new TypeError("offline");
      if (!r) return new Response('<div id="root">', { headers: { "content-type": "text/html" } }); // the server's answer for any unknown path
      const res = new Response(r.body, { status: r.status ?? 200, headers: { "content-type": r.type ?? "" } });
      if (r.redirected) Object.defineProperty(res, "redirected", { value: true });
      return res;
    },
  });
});
const save = () => new Promise<string>((done) => on.message!({ data: "save-app", ports: [{ postMessage: done }], waitUntil() {} }));
/** What the worker answers a request with; "network" when it leaves it alone. */
const ask = async (p: string, mode = "cors", method = "GET") => {
  let out: Promise<Response> | "network" = "network";
  on.fetch!({ request: { url: HOST + p, mode, method }, respondWith: (r: Promise<Response>) => { out = r; }, waitUntil() {} });
  return out === "network" ? out : (await (out as Promise<Response>)).text();
};

describe("the app without internet", () => {
  it("keeps the page and every part of it, also those loaded later, and opens from them", async () => {
    expect(await save()).toBe("ok");
    expect([...kept.keys()].sort()).toEqual(["/", "/assets/code_writer-CCCC-1_7.wasm", "/assets/index-AAAAAAAA.js", "/assets/writer-BBBBBBBB.js", "/icon.svg"]);
    online = false;
    expect(await ask("/", "navigate")).toContain('id="root"');
    expect(await ask("/assets/code_writer-CCCC-1_7.wasm")).toBe("wasm");
  });
  it("never touches API answers, /health or anything but reading", async () => {
    await save();
    expect(await ask("/api/secret")).toBe("network");
    expect(await ask("/api/auth/oidc/callback", "navigate")).toBe("network");
    expect(await ask("/health")).toBe("network");
    expect(await ask("/", "cors", "POST")).toBe("network");
    expect([...kept.keys()].some((k) => k.startsWith("/api/"))).toBe(false);
  });
  it("never keeps a sign-in page, a redirect or an error in the app's place", async () => {
    await save();
    const good = await kept.get("/")!.clone().text();
    for (const bad of [{ body: "<form>Umbrel login</form>", type: "text/html" }, { ...site["/"]!, redirected: true }, { ...site["/"]!, status: 502 }]) {
      site["/"] = bad;
      expect(await save()).toBe("failed");
      expect(await kept.get("/")!.clone().text()).toBe(good);
    }
  });
  it("fails as a whole when a part is missing, instead of keeping the page in its place", async () => {
    delete site["/assets/writer-BBBBBBBB.js"];
    expect(await save()).toBe("failed");
    expect(kept.has("/")).toBe(false);
    expect(kept.has("/assets/writer-BBBBBBBB.js")).toBe(false);
  });
});
