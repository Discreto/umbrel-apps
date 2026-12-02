import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDatabase, setSetting } from "../server/src/db.js";
import { aiTiming, expectedAiSeconds, recordAiRun, timingKey } from "../server/src/ai/timing.js";

const db = () => openDatabase(fs.mkdtempSync(path.join(os.tmpdir(), "cvm-timing-")));

describe("how long the AI usually takes (for the countdown)", () => {
  it("is the median of the last 8 finished runs, per kind and model", () => {
    const d = db(), k = timingKey("assess", "ollama", "qwen2.5:7b");
    expect(expectedAiSeconds(d, k)).toBeNull();
    expect(expectedAiSeconds(d, k, 300)).toBe(300);
    for (const s of [100, 300, 200]) recordAiRun(d, k, s * 1000);
    expect(expectedAiSeconds(d, k)).toBe(200);
    for (let i = 0; i < 8; i++) recordAiRun(d, k, 60_000);   // only the last 8 count
    expect(expectedAiSeconds(d, k)).toBe(60);
    expect(expectedAiSeconds(d, timingKey("tips", "ollama", "qwen2.5:7b"))).toBeNull();
  });
  it("ignores nonsense and survives a damaged value", () => {
    const d = db(), k = "x";
    recordAiRun(d, k, -5); recordAiRun(d, k, NaN); recordAiRun(d, k, 7 * 3600e3);
    expect(expectedAiSeconds(d, k)).toBeNull();
    setSetting(d, "ai_timing", "{not json");
    expect(expectedAiSeconds(d, k, 9)).toBe(9);
    setSetting(d, "ai_timing", JSON.stringify({ x: ["a", 5, null, -1] }));
    expect(expectedAiSeconds(d, k)).toBe(5);
  });
  it("starts from a sensible guess for the AI chosen in Settings", () => {
    const d = db();
    expect(aiTiming(d, "assess").expected).toBe(40);       // Claude, nothing measured yet
    setSetting(d, "ai_provider", "ollama"); setSetting(d, "ollama_model", "qwen2.5:7b");
    expect(aiTiming(d, "assess").expected).toBe(420);      // a local model on a CPU
    recordAiRun(d, aiTiming(d, "assess").key, 250_000);
    expect(aiTiming(d, "assess").expected).toBe(250);
  });
});
