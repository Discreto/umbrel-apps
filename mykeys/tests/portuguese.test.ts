import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SERVICES } from "../server/src/shared/services.js";
import { RELEASES } from "../web/src/lib/changelog.js";
import { PT } from "../web/src/lib/pt.js";

const root = path.join(import.meta.dirname, "..");
const files = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");
/** The kit has its own dictionary for the shared screens. */
const kit = read("web/src/lib/i18n.tsx");
const has = (s: string) => s in PT || kit.includes(`${JSON.stringify(s)}:`);

describe("Portuguese", () => {
  it("has every service and release note", () => {
    const texts = [...SERVICES.flatMap((s) => [s.group, s.what, s.how, s.shape]), ...RELEASES.flatMap((r) => [r.title, r.summary, ...r.items])];
    expect(texts.filter((x) => !has(x))).toEqual([]);
  });
  it("has every text the screens ask for", () => {
    const missing = new Set<string>();
    for (const f of files("web/src").filter((x) => /\.tsx?$/.test(x) && !/components\/(ui|kit)\/|lib\/(i18n|pt)\./.test(x)))
      for (const m of read(f).matchAll(/\b(?:t|plural)\((?:[\w.]+(?:\(.*?\))?, )?("(?:[^"\\]|\\.)*")(?:, ("(?:[^"\\]|\\.)*"))?/g)) for (const x of [m[1], m[2]]) if (x) { const s = JSON.parse(x) as string; if (!has(s)) missing.add(s); }
    expect([...missing]).toEqual([]);
  });
  it("has the messages about keys", () => {
    const missing = new Set<string>();
    for (const f of ["server/src/keys.ts", "server/src/routes/keys.ts"])
      for (const m of read(f).matchAll(/HttpError\(\d+, "\w+", ("[^"]+")(?: : ("[^"]+"))?/g)) for (const x of [m[1], m[2]]) if (x && !has(JSON.parse(x) as string)) missing.add(x);
    expect([...missing]).toEqual([]);
  });
});
