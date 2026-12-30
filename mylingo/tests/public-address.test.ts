import http from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanPublicAddress } from "../server/src/security/public-address.js";
import { setUp, startApp, type Client, type TestApp } from "./helpers.js";

describe("public address", () => {
  it("accepts only a plain https address", () => {
    expect(cleanPublicAddress("https://App.Example.com/")).toBe("https://app.example.com");
    expect(cleanPublicAddress("app.example.com")).toBe("https://app.example.com");
    expect(cleanPublicAddress("")).toBe("");
    for (const bad of ["http://app.example.com", "https://app.example.com/path", "https://user:pw@app.example.com", "https://app.example.com:8443", "https://app.example.com/?x=1", "https://localhost", "javascript:alert(1)", "https://" + "a".repeat(300) + ".com"])
      expect(cleanPublicAddress(bad), bad).toBeNull();
  });

  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  /** A browser opening a page: plain node:http, so the headers are exactly these (fetch adds its own sec-fetch-mode). */
  const open = (path: string, headers: Record<string, string> = {}, method = "GET") => new Promise<{ status: number; headers: { get: (n: string) => string | null } }>((ok, fail) => {
    const u = new URL(app.base);
    const req = http.request({ host: u.hostname, port: u.port, path, method, headers: { host: "192.168.178.56:3961", "sec-fetch-mode": "navigate", accept: "text/html", ...headers } }, (res) => {
      res.resume();
      ok({ status: res.statusCode ?? 0, headers: { get: (n: string) => { const v = res.headers[n.toLowerCase()]; return Array.isArray(v) ? v.join(",") : v ?? null; } } });
    });
    req.on("error", fail);
    req.end();
  });

  it("sends page opens to the public address, and nothing else", async () => {
    expect((await open("/")).status).not.toBe(302); // not set yet
    const r = await client.put("/api/settings/public-address", { url: "https://app.example.com", redirect: true });
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ url: "https://app.example.com", redirect: true });
    const go = await open("/settings?tab=1");
    expect(go.status).toBe(302);
    expect(go.headers.get("location")).toBe("https://app.example.com/settings?tab=1");
    expect((await open("//evil.example/")).headers.get("location") ?? "").not.toContain("evil"); // never another host
    expect((await open("/?local")).status).not.toBe(302); // escape hatch
    expect((await open("/", { "cf-ray": "8abc-AMS" })).status).not.toBe(302); // came through Cloudflare: no loop
    expect((await open("/", { host: "app.example.com" })).status).not.toBe(302); // already there
    expect((await open("/api/settings", { accept: "application/json", "sec-fetch-mode": "cors" })).status).not.toBe(302);
    expect((await open("/", { "sec-fetch-mode": "cors" })).status).not.toBe(302); // not a page open
    expect((await open("/health")).status).not.toBe(302);
    expect((await open("/", {}, "POST")).status).not.toBe(302);
    // switched off, or removed: stays local
    await client.put("/api/settings/public-address", { url: "https://app.example.com", redirect: false });
    expect((await open("/")).status).not.toBe(302);
    expect((await client.put("/api/settings/public-address", { url: "", redirect: true })).data).toEqual({ url: "", redirect: false });
  });

  it("refuses bad addresses, and needs a recent password", async () => {
    expect((await client.put("/api/settings/public-address", { url: "http://app.example.com", redirect: true })).status).toBe(400);
    expect((await client.put("/api/settings/public-address", { url: "https://app.example.com/x", redirect: true })).status).toBe(400);
    expect((await client.put("/api/settings/public-address", { url: "https://app.example.com", redirect: "yes" })).status).toBe(400);
    app.db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now() - 6 * 60 * 1000);
    const r = await client.put("/api/settings/public-address", { url: "https://app.example.com", redirect: true });
    expect(r.status).toBe(401);
    expect(r.data.error).toBe("reauth");
  });
});
