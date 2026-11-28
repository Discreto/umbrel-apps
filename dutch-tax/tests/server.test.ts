/** API checks with an in-memory store, the same way the preview runs it. */
import { describe, expect, it } from "vitest";
import { createApp } from "../server/src/app";
import { DEFAULT_MODEL, emptyState, type Store, type StoredSettings } from "../server/src/store";
import type { FileEntry, SavedState } from "@tax/shared";

function memoryStore(initial?: Partial<SavedState>): Store & { blobs: Map<string, Uint8Array> } {
  let state: SavedState = { ...emptyState(), ...(initial as SavedState) };
  let settings: StoredSettings = { apiKey: "", model: DEFAULT_MODEL };
  let files: FileEntry[] = [];
  const blobs = new Map<string, Uint8Array>();
  return {
    blobs,
    readState: async () => state, writeState: async (s) => { state = s; },
    readSettings: async () => settings, writeSettings: async (s) => { settings = s; },
    readFiles: async () => files, writeFiles: async (l) => { files = l; },
    putBlob: async (id, b) => { blobs.set(id, b); }, getBlob: async (id) => blobs.get(id) ?? null, deleteBlob: async (id) => { blobs.delete(id); },
  };
}
const req = (app: ReturnType<typeof createApp>, path: string, init?: RequestInit) => app.fetch(new Request(`http://test/api${path}`, init));
const json = (body: unknown) => ({ method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
let n = 0; const newId = () => `file-${String(++n).padStart(8, "0")}`;

describe("state", () => {
  it("upgrades an old (version 1) state and keeps the figures", async () => {
    const app = createApp({ store: memoryStore({ version: 1, cur: 2022, onboarded: true, years: { 2022: { bank: "40000" } as never } } as never) });
    const d = await (await req(app, "/state")).json();
    expect(d.state.version).toBe(2);
    expect(d.state.years["2022"].bank).toBe("40000");
    expect(d.state.income).toEqual({});
  });
  it("saves and reads back", async () => {
    const app = createApp({ store: memoryStore() });
    expect((await req(app, "/state", json({ cur: 2024, onboarded: true, name: "Alexandre", years: {}, income: { 2024: { me: { wage: "50000" } } } }))).status).toBe(200);
    const d = await (await req(app, "/state")).json();
    expect(d.state.name).toBe("Alexandre");
    expect(d.state.income["2024"].me.wage).toBe("50000");
  });
  it("rejects nonsense", async () => {
    const app = createApp({ store: memoryStore() });
    const r = await req(app, "/state", json({ hello: 1 }));
    expect(r.status).toBe(400);
    expect((await r.json()).detail).toBeTruthy();
  });
});

describe("documents", () => {
  it("uploads, renames year, reads back and deletes", async () => {
    const store = memoryStore();
    const app = createApp({ store, newId });
    const up = await (await req(app, "/files", { method: "POST", headers: { "content-type": "text/plain", "x-file-name": encodeURIComponent("jaaropgaaf 2024.txt") }, body: "Fiscaal loon 50.000" })).json();
    expect(up.name).toBe("jaaropgaaf 2024.txt");
    expect(await (await req(app, `/files/${up.id}`)).text()).toBe("Fiscaal loon 50.000");
    expect((await (await req(app, `/files/${up.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ year: 2024 }) })).json()).year).toBe(2024);
    expect((await req(app, `/files/${up.id}`, { method: "DELETE" })).status).toBe(200);
    expect(store.blobs.size).toBe(0);
  });
  it("reads figures with Claude using the saved key", async () => {
    const store = memoryStore();
    const fake = (async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toContain("/v1/messages");
      expect((init?.headers as Record<string, string>)["x-api-key"]).toBe("sk-ant-test");
      return new Response(JSON.stringify({ content: [{ type: "text", text: '{"document_type":"Salary statement","tax_year":2024,"fields":{"wage":50000,"wage_tax_withheld":11900},"notes":"ok"}' }] }), { status: 200 });
    }) as typeof fetch;
    const app = createApp({ store, fetchImpl: fake, newId });
    await req(app, "/settings", json({ apiKey: "sk-ant-test" }));
    const up = await (await req(app, "/files", { method: "POST", headers: { "content-type": "text/plain", "x-file-name": "j.txt" }, body: "x" })).json();
    const f = await (await req(app, `/files/${up.id}/extract`, { method: "POST" })).json();
    expect(f.extracted.fields.wage).toBe(50000);
    expect(f.year).toBe(2024);
  });
  it("never returns the API key, also not in the export", async () => {
    const app = createApp({ store: memoryStore() });
    const s = await (await req(app, "/settings", json({ apiKey: "sk-ant-secret-1234" }))).json();
    expect(s.keyHint).toBe("…1234");
    expect(JSON.stringify(s)).not.toContain("secret");
    expect(await (await req(app, "/export")).text()).not.toContain("secret");
  });
  it("in the preview, settings and reading are refused politely", async () => {
    const app = createApp({ store: memoryStore(), canExtract: false });
    expect((await req(app, "/settings", json({ apiKey: "x" }))).status).toBe(400);
    expect((await (await req(app, "/state")).json()).settings.canExtract).toBe(false);
  });
});
