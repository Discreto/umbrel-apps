/**
 * The HTTP API (Hono). Runs on the Umbrel (Node, data in files) and, unchanged, inside the browser
 * for the preview (data in localStorage). Errors come back as { detail }.
 */
import type { FileEntry, PublicSettings, SavedState } from "@tax/shared";
import { Hono } from "hono";
import { DEFAULT_MODEL, migrateState, type Store, type StoredSettings } from "./store";

export interface AppOptions {
  store: Store;
  /** false in the preview: documents can't be sent to Claude from there. */
  canExtract?: boolean;
  /** Network access for the Anthropic API (tests pass a fake). */
  fetchImpl?: typeof fetch;
  newId?: () => string;
  /** Path the routes live under. "/api" for the standalone app; "" when the host mounts the
   *  router itself, e.g. host.route("/api/tax", createApp({ store, basePath: "" })). */
  basePath?: string;
}

class HttpError extends Error { constructor(public status: 400 | 404 | 413 | 502, message: string) { super(message); } }
const bad = (msg: string) => new HttpError(400, msg);
const MAX_UPLOAD = 25 * 1024 * 1024;

const PROMPT = `You read Dutch personal finance documents (salary statements "jaaropgaaf", bank or investment annual statements "jaaroverzicht", mortgage interest statements, WOZ decisions "WOZ-beschikking", tax assessments "aanslag inkomstenbelasting", gift receipts, CSV exports) to help fill in the Dutch income tax return.
Return ONLY a JSON object, no prose and no code fences:
{"document_type": short English description, "tax_year": integer tax year these figures belong to or null, "fields": {"bank_balance": number|null, "other_assets": number|null, "debts": number|null, "interest_received": number|null, "dividends": number|null, "value_change": number|null, "rental_income": number|null, "costs": number|null, "interest_paid": number|null, "box3_tax_assessed": number|null, "wage": number|null, "benefits": number|null, "wage_tax_withheld": number|null, "woz_value": number|null, "mortgage_interest": number|null, "dividend_tax_withheld": number|null, "gifts": number|null, "medical_costs": number|null, "total_tax_assessed": number|null}, "notes": one or two plain sentences on what you found or what is uncertain}
Rules: amounts in euros as plain numbers (Dutch "1.234,56" means 1234.56). Balances are values on 1 January of tax_year; a balance dated 31 December belongs to the NEXT year's 1 January (tax_year = that year + 1), while income during a calendar year belongs to that year. If a statement gives start and end values for investments, set other_assets to the 1 January value and value_change = end value - start value - deposits + withdrawals. bank_balance is for savings and current accounts; other_assets for investments, crypto, loans given. box3_tax_assessed: only the box 3 tax amount (inkomen uit sparen en beleggen) if an assessment shows it. wage: "fiscaal loon" / "loon voor de loonbelasting" from a jaaropgaaf; benefits: uitkering or pension on a jaaropgaaf; wage_tax_withheld: "ingehouden loonheffing". woz_value: the WOZ value for the tax year (a WOZ decision dated year X with value date 1 January X-1 belongs to tax year X). mortgage_interest: interest paid on the home mortgage in the year. total_tax_assessed: on a final income tax assessment, the total income tax and national insurance after tax credits (before deducting wage tax withheld and provisional assessments). Use null for anything not in the document. Never guess.`;

const toBase64 = (bytes: Uint8Array) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const publicSettings = (s: StoredSettings, canExtract: boolean): PublicSettings => ({ hasKey: Boolean(s.apiKey), keyHint: s.apiKey ? `…${s.apiKey.slice(-4)}` : "", model: s.model || DEFAULT_MODEL, canExtract, ...(s.managed ? { managed: true } : {}) });

export function createApp({ store, canExtract = true, fetchImpl = (...a) => fetch(...a), newId = () => crypto.randomUUID(), basePath = "/api" }: AppOptions) {
  const app = basePath ? new Hono().basePath(basePath) : new Hono();
  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ detail: err.message }, err.status);
    console.error(err);
    return c.json({ detail: "Something went wrong on the server" }, 500);
  });
  const settings = async (): Promise<StoredSettings> => { const s = await store.readSettings(); return { apiKey: s?.apiKey || "", model: s?.model || DEFAULT_MODEL, ...(s?.managed ? { managed: true } : {}) }; };
  const files = () => store.readFiles();
  const findFile = async (id: string) => { const list = await files(); const f = list.find((x) => x.id === id); if (!f) throw new HttpError(404, "File not found"); return { list, f }; };

  app.get("/health", (c) => c.json({ ok: true }));

  app.get("/state", async (c) => c.json({ state: migrateState(await store.readState()), settings: publicSettings(await settings(), canExtract), files: await files() }));

  app.put("/state", async (c) => {
    const body = (await c.req.json().catch(() => null)) as SavedState | null;
    if (!body || typeof body !== "object" || typeof body.years !== "object") throw bad("Invalid state");
    await store.writeState(migrateState(body));
    return c.json({ ok: true });
  });

  app.put("/settings", async (c) => {
    if (!canExtract) throw bad("The API key is set in the app on your Umbrel. The preview keeps everything in your browser.");
    const s = await settings();
    const b = (await c.req.json().catch(() => ({}))) as { apiKey?: string; model?: string; clearKey?: boolean };
    if (b.clearKey) s.apiKey = "";
    if (typeof b.apiKey === "string" && b.apiKey.trim()) s.apiKey = b.apiKey.trim();
    if (typeof b.model === "string" && b.model.trim()) s.model = b.model.trim();
    await store.writeSettings(s);
    return c.json(publicSettings(s, canExtract));
  });

  app.post("/settings/test", async (c) => {
    const s = await settings();
    if (!s.apiKey) throw bad("No API key saved");
    try {
      const r = await fetchImpl("https://api.anthropic.com/v1/models?limit=1", { headers: { "x-api-key": s.apiKey, "anthropic-version": "2023-06-01" } });
      return c.json({ ok: r.ok, error: r.ok ? "" : `The Anthropic API answered ${r.status}` });
    } catch { return c.json({ ok: false, error: "Could not reach the Anthropic API from this server" }); }
  });

  app.post("/files", async (c) => {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (!bytes.length) throw bad("Empty file");
    if (bytes.length > MAX_UPLOAD) throw new HttpError(413, "File is larger than 25 MB");
    const name = decodeURIComponent(c.req.header("x-file-name") || "document").replace(/[\\/]/g, "_").slice(0, 200);
    const entry: FileEntry = { id: newId(), name, type: c.req.header("content-type") || "application/octet-stream", size: bytes.length, added: new Date().toISOString(), year: null, extracted: null };
    await store.putBlob(entry.id, bytes);
    await store.writeFiles([entry, ...(await files())]);
    return c.json(entry);
  });

  app.get("/files/:id", async (c) => {
    const { f } = await findFile(c.req.param("id"));
    const bytes = await store.getBlob(f.id);
    if (!bytes) throw new HttpError(404, "File not found");
    return new Response(bytes as unknown as BodyInit, { headers: { "content-type": f.type, "content-disposition": `inline; filename="${encodeURIComponent(f.name)}"` } });
  });

  app.patch("/files/:id", async (c) => {
    const { list, f } = await findFile(c.req.param("id"));
    const b = (await c.req.json().catch(() => ({}))) as Partial<FileEntry>;
    if ("year" in b) f.year = typeof b.year === "number" ? b.year : null;
    if ("applied" in b) f.applied = typeof b.applied === "number" ? b.applied : null;
    await store.writeFiles(list);
    return c.json(f);
  });

  app.delete("/files/:id", async (c) => {
    const { list, f } = await findFile(c.req.param("id"));
    await store.deleteBlob(f.id);
    await store.writeFiles(list.filter((x) => x.id !== f.id));
    return c.json({ ok: true });
  });

  app.post("/files/:id/extract", async (c) => {
    if (!canExtract) throw bad("Reading documents with Claude works when the app is installed on your Umbrel.");
    const s = await settings();
    if (!s.apiKey) throw bad("Add an Anthropic API key in Settings to read documents automatically.");
    const { list, f } = await findFile(c.req.param("id"));
    const bytes = await store.getBlob(f.id);
    if (!bytes) throw new HttpError(404, "File not found");
    const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
    const isImg = /^image\/(png|jpe?g|gif|webp)$/.test(f.type);
    const content: unknown[] = [];
    if (isPdf) content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: toBase64(bytes) } });
    else if (isImg) content.push({ type: "image", source: { type: "base64", media_type: f.type === "image/jpg" ? "image/jpeg" : f.type, data: toBase64(bytes) } });
    else content.push({ type: "text", text: `Document text (${f.name}):\n${new TextDecoder().decode(bytes).slice(0, 60000)}` });
    content.push({ type: "text", text: `${PROMPT}\n\nFile name: ${f.name}` });
    let r: Response;
    try {
      r = await fetchImpl("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": s.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: s.model || DEFAULT_MODEL, max_tokens: 1024, messages: [{ role: "user", content }] }),
      });
    } catch { throw new HttpError(502, "Could not reach the Anthropic API from this server"); }
    const data = (await r.json().catch(() => ({}))) as { error?: { message?: string }; content?: { type: string; text?: string }[] };
    if (!r.ok) throw new HttpError(502, data?.error?.message || `The Anthropic API answered ${r.status}`);
    const text = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    const m = text.match(/\{[\s\S]*\}/);
    let out: FileEntry["extracted"] = null;
    try { out = m ? JSON.parse(m[0]) : null; } catch { out = null; }
    if (!out) throw new HttpError(502, "Could not read figures from the answer");
    f.extracted = out;
    if (Number.isInteger(out.tax_year) && !f.year) f.year = out.tax_year as number;
    await store.writeFiles(list);
    return c.json(f);
  });

  /** Everything you entered, as one JSON file (without the API key). */
  app.get("/export", async (c) => {
    const s = await settings();
    return c.json({ exported: new Date().toISOString(), app: "Dutch Tax Helper", state: migrateState(await store.readState()), settings: { model: s.model, hasKey: Boolean(s.apiKey) }, files: await files() });
  });

  app.all("/*", () => { throw new HttpError(404, "Not found"); });
  return app;
}
