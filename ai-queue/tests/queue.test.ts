import { describe, expect, it } from "vitest";
import { AiQueue, CancelledError, QueueFullError, WaitTimeoutError } from "../server/src/queue.js";
import { appFromAuth, tokenFor } from "../server/src/auth.js";
import { loadConfig } from "../server/src/config.js";
import { validLabel, validModel, validTicket } from "../server/src/app.js";

const KEY = "k".repeat(64);
const t = (id: string, app = "a", label = app) => ({ id, app, label, model: "m" });

describe("app tokens", () => {
  it("accepts an app's own token and names the app", () => {
    expect(appFromAuth(KEY, `Bearer ${tokenFor(KEY, "mycollections")}`)).toBe("mycollections");
  });
  it("refuses a token moved to another app's name, a wrong key, junk and nothing", () => {
    const mine = tokenFor(KEY, "mycollections").split(".")[1];
    expect(appFromAuth(KEY, `Bearer cvmatcher.${mine}`)).toBeNull();
    expect(appFromAuth("x".repeat(64), `Bearer ${tokenFor(KEY, "mycollections")}`)).toBeNull();
    expect(appFromAuth(KEY, "Bearer nonsense")).toBeNull();
    expect(appFromAuth(KEY, `Basic ${tokenFor(KEY, "a")}`)).toBeNull();
    expect(appFromAuth(KEY, undefined)).toBeNull();
    expect(appFromAuth(KEY, `Bearer ${"a".repeat(300)}`)).toBeNull();
  });
  it("matches what Umbrel's exports.sh computes (openssl dgst -sha256 -hmac key)", () => {
    // printf %s mycollections | openssl dgst -sha256 -hmac 0123456789abcdef0123456789abcdef
    expect(tokenFor("0123456789abcdef0123456789abcdef", "mycollections")).toBe("mycollections.309b00df1945b3116a172628097e9d0f8ea89f60156170b7afc7acbeb00cee90");
  });
});

describe("config", () => {
  it("fails fast on a missing key or a bad Ollama address", () => {
    expect(() => loadConfig({ OLLAMA_URL: "http://o:11434" })).toThrow(/CLIENT_KEY/);
    expect(() => loadConfig({ CLIENT_KEY: KEY, OLLAMA_URL: "file:///etc" })).toThrow(/http/);
    expect(() => loadConfig({ CLIENT_KEY: KEY, OLLAMA_URL: "http://o:11434/api" })).toThrow(/path/);
    expect(() => loadConfig({ CLIENT_KEY: KEY, OLLAMA_URL: "http://o:11434", MAX_WAITING: "0" })).toThrow(/MAX_WAITING/);
    expect(loadConfig({ CLIENT_KEY: KEY, OLLAMA_URL: "http://o:11434/" }).ollamaUrl).toBe("http://o:11434");
  });
});

describe("the line", () => {
  const limits = { maxWaiting: 3, maxWaitingPerApp: 2, maxWaitMs: 60_000 };

  it("runs one at a time, in arrival order, and says who is ahead", async () => {
    const q = new AiQueue(limits);
    const order: string[] = [];
    const r1 = await q.enter(t("first-01", "cvmatcher", "CV Matcher"));
    order.push("1");
    const p2 = q.enter(t("second-01", "mycollections", "MyCollections")).then((r) => { order.push("2"); return r; });
    const p3 = q.enter(t("third-001", "mycollections", "MyCollections")).then((r) => { order.push("3"); return r; });
    expect(q.position("mycollections", "third-001")).toMatchObject({ position: 2, ahead: ["CV Matcher", "MyCollections"] });
    expect(q.position("cvmatcher", "first-01")).toMatchObject({ position: 0 });
    // another app's ticket can't be looked up
    expect(q.position("cvmatcher", "third-001")).toBeNull();
    r1();
    const r2 = await p2;
    expect(order).toEqual(["1", "2"]);
    r2(); r2(); // releasing twice changes nothing
    (await p3)();
    expect(order).toEqual(["1", "2", "3"]);
    expect(q.snapshot()).toEqual({ running: null, waiting: [] });
  });

  it("refuses when the line is full, overall and per app", async () => {
    const q = new AiQueue(limits);
    await q.enter(t("run-0001"));
    void q.enter(t("w1-00001")).catch(() => {});
    void q.enter(t("w2-00001")).catch(() => {});
    await expect(q.enter(t("w3-00001"))).rejects.toBeInstanceOf(QueueFullError);
    void q.enter(t("b1-00001", "b")).catch(() => {});
    await expect(q.enter(t("c1-00001", "c"))).rejects.toBeInstanceOf(QueueFullError);
  });

  it("drops a waiting request whose caller left, and one that waited too long", async () => {
    let clock = 0;
    const q = new AiQueue({ ...limits, maxWaitMs: 50 }, () => clock);
    const release = await q.enter(t("run-0001"));
    const ac = new AbortController();
    const left = q.enter(t("left-001", "b"), ac.signal);
    ac.abort();
    await expect(left).rejects.toBeInstanceOf(CancelledError);
    await expect(q.enter(t("slow-001", "c"))).rejects.toBeInstanceOf(WaitTimeoutError);
    expect(q.snapshot().waiting).toEqual([]);
    clock = 5000;
    expect(q.snapshot().running).toMatchObject({ seconds: 5 });
    release();
  });

  it("shows names, models and times but no tickets", async () => {
    const q = new AiQueue(limits);
    await q.enter(t("secret-ticket-1", "a", "App A"));
    expect(JSON.stringify(q.snapshot())).not.toContain("secret-ticket-1");
  });
});

describe("header checks", () => {
  it("accepts tickets, names and models as apps send them, and nothing else", () => {
    expect(validTicket("abcDEF12_-")).toBe(true);
    expect(validTicket("short")).toBe(false);
    expect(validTicket("../../etc")).toBe(false);
    expect(validTicket("a".repeat(65))).toBe(false);
    expect(validLabel("CV Matcher")).toBe(true);
    expect(validLabel("Coleções 2")).toBe(true);
    expect(validLabel("<script>")).toBe(false);
    expect(validLabel("")).toBe(false);
    expect(validModel("qwen2.5vl:3b")).toBe(true);
    expect(validModel("library/llama3.2")).toBe(true);
    expect(validModel(":x")).toBe(false);
    expect(validModel("a:b:c")).toBe(false);
    expect(validModel("a b")).toBe(false);
  });
});
