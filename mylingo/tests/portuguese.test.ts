import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LANGUAGES, LEVEL_TEXT } from "../server/src/shared/languages.js";
import { SCENARIO_GROUPS, SCENARIOS } from "../server/src/shared/scenarios.js";
import { RELEASES } from "../web/src/lib/changelog.js";
import { PT } from "../web/src/lib/pt.js";

const root = path.join(import.meta.dirname, "..");
const files = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");
/** The kit has its own dictionary for the shared screens. */
const kit = read("web/src/lib/i18n.tsx");
const has = (s: string) => s in PT || kit.includes(`${JSON.stringify(s)}:`);

describe("Portuguese", () => {
  it("has every roleplay, language, level and release note", () => {
    const texts = [...SCENARIO_GROUPS, ...SCENARIOS.flatMap((s) => [s.title, s.situation, ...s.goals]), ...LANGUAGES.map((l) => l.name), ...Object.values(LEVEL_TEXT), ...RELEASES.flatMap((r) => [r.title, r.summary, ...r.items])];
    expect(texts.filter((x) => !has(x))).toEqual([]);
  });
  it("has every text the screens ask for", () => {
    const missing = new Set<string>();
    for (const f of files("web/src").filter((x) => /\.tsx?$/.test(x) && !/components\/(ui|kit)\/|lib\/(i18n|pt)\./.test(x)))
      for (const m of read(f).matchAll(/\b(?:t|plural)\((?:[\w.]+(?:\(.*?\))?, )?("(?:[^"\\]|\\.)*")(?:, ("(?:[^"\\]|\\.)*"))?/g)) for (const x of [m[1], m[2]]) if (x) { const s = JSON.parse(x) as string; if (!has(s)) missing.add(s); }
    expect([...missing]).toEqual([]);
  });
  it("has the messages of the AI, conversations and words", () => {
    const missing = new Set<string>();
    for (const f of ["server/src/ai.ts", "server/src/jobs.ts", "server/src/routes/chats.ts", "server/src/routes/words.ts"])
      for (const m of read(f).matchAll(/HttpError\(\d+, "\w+", (?:who === "ollama" \? )?("[^"]+")(?: : ("[^"]+"))?/g)) for (const x of [m[1], m[2]]) if (x && !has(JSON.parse(x) as string)) missing.add(x);
    expect([...missing]).toEqual([]);
  });
});
