/**
 * Time "Suggest from the photo" on your own items, from a terminal (1.9.0). Nothing is saved to the items: it only
 * prints, per item, how long each step took and what was found. It uses the AI and the web search chosen in
 * Settings, so it spends search credits (the week-long search cache answers repeated runs for free).
 *
 *   node server/dist/cli/research.js --limit 5            the 5 most recently added items with a photo
 *
 * Inside the Umbrel app container: docker exec -it mycollections_web_1 node server/dist/cli/research.js --limit 5
 * Reads DATA_DIR (and SECRET_KEY when set) like the app; prints no keys, tokens or photos [A09-2].
 */
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../config.js";
import { openDatabase } from "../db.js";
import { loadSecretKey, settingsEncryption } from "../security/crypto.js";
import { describeItem, MAX_AI_PHOTOS } from "../ai.js";
import { longFetch } from "../ai/long-fetch.js";
import type { Stage } from "../ai/research/pipeline.js";

export function parseArgs(argv: string[]): { limit: number } {
  let limit = 5;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--limit") { const n = Number(argv[++i]); if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error("--limit takes a whole number from 1 to 50"); limit = n; }
    else if (a.startsWith("--limit=")) { const n = Number(a.slice(8)); if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error("--limit takes a whole number from 1 to 50"); limit = n; }
    else throw new Error(`Unknown option: ${a.slice(0, 40)}`);
  }
  return { limit };
}

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cfg = loadConfig();
  const db = openDatabase(cfg.DATA_DIR);
  const key = settingsEncryption(loadSecretKey(cfg.DATA_DIR, cfg.SECRET_KEY));
  const photoDir = path.join(cfg.DATA_DIR, "photos");
  const items = db.prepare(`SELECT i.id, i.name, c.name AS collection FROM items i JOIN collections c ON c.id = i.collection_id
    WHERE EXISTS (SELECT 1 FROM photos p WHERE p.item_id = i.id) ORDER BY i.created_at DESC LIMIT ?`).all(args.limit) as { id: string; name: string; collection: string }[];
  if (!items.length) { console.log("No items with a photo."); return; }
  const totals: number[] = [];
  {
    for (const [n, it] of items.entries()) {
      const rows = db.prepare("SELECT stored_name, mime FROM photos WHERE item_id = ? ORDER BY position, created_at LIMIT ?").all(it.id, MAX_AI_PHOTOS) as { stored_name: string; mime: string }[];
      const photos = rows.filter((r) => /^[0-9a-f]{32}\.bin$/.test(r.stored_name)).map((r) => ({ bytes: fs.readFileSync(path.join(photoDir, r.stored_name)), mime: r.mime }));
      const began = Date.now(), steps = new Map<Stage, number>();
      let at = began, cur: Stage | null = null;
      const mark = (s: Stage | null) => { const now = Date.now(); if (cur) steps.set(cur, (steps.get(cur) ?? 0) + now - at); cur = s; at = now; };
      console.log(`\n[${n + 1}/${items.length}] ${it.collection.slice(0, 40)} › ${it.name.slice(0, 60) || "(no name)"} – ${photos.length} photo(s)`);
      try {
        const out = await describeItem(db, key, photos, it.collection, { ai: longFetch, onStage: (s) => { if (s !== cur) mark(s); } });
        mark(null);
        const s = out.suggestion, total = Date.now() - began;
        totals.push(total);
        console.log(`  ${secs(total)} in all: ${[...steps.entries()].map(([k, v]) => `${k} ${secs(v)}`).join(", ")}`);
        console.log(`  name: ${s.name} | year: ${s.year || "Unknown"} | maker: ${s.maker || "Unknown"} | series: ${s.series || "Unknown"} | catalogue: ${s.catalogueRef || "Unknown"} | value: ${typeof s.valueAvgCents === "number" ? `€ ${(s.valueAvgCents / 100).toFixed(2)}` : "Unknown"}`);
        console.log(`  ${s.research?.sources ?? 0} sources, ${s.research?.verified ?? 0} verified facts; image search: ${s.research?.imageSearch ?? "off"}; model ${out.model}`);
        // the run's trace (1.11.0): what was read, searched and matched, and each sentence the check took out
        const tr = out.trace;
        console.log(`  read: ${tr.reading.category || "?"}; ${tr.reading.inscriptions.map((x) => `"${x}"`).join(", ") || "no text"}; country ${tr.reading.country || "none"}${tr.countryNote ? ` (Unknown: ${tr.countryNote})` : ""}`);
        for (const q of tr.queries) console.log(`  search: ${q}`);
        for (const p of tr.pages) console.log(`  page: ${p.used ? "read" : "skipped"}, ${p.why} (rank ${p.tier}) ${p.url}`);
        for (const f of tr.fields) console.log(`  field: ${f.field} "${f.value}" [${f.source}] ${f.kept ? "kept" : "rejected"}: ${f.why}`);
        console.log(`  name from ${tr.nameFrom}; image search names ${tr.lensInPrompt ? "used" : "not used"} in the writing; ${tr.kept} part(s) kept`);
        for (const d of tr.dropped) console.log(`  dropped (${d.lang}): ${d.sentence} – ${d.why}`);
      } catch (e) {
        mark(null);
        console.log(`  failed after ${secs(Date.now() - began)}: ${e instanceof Error ? e.message.slice(0, 200) : "error"}`);
      }
    }
  }
  if (totals.length) console.log(`\n${totals.length} item(s): ${secs(totals.reduce((a, b) => a + b, 0) / totals.length)} on average, ${secs(Math.min(...totals))} to ${secs(Math.max(...totals))}.`);
}

if (process.argv[1] && /cli[\\/]research\.(js|ts)$/.test(process.argv[1])) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
