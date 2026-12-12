#!/usr/bin/env node
// Sets up the MyFlights e-mail import on Cloudflare, idempotently:
//   1. an Access service token for the Worker and an Access app for just the webhook path that lets only that
//      token in (the rest of the host keeps its own Access login), when Access protects the host;
//   2. the Email Worker (worker.js) with its settings;
//   3. Email Routing on the zone and a rule "<address> -> Worker".
// The webhook secret is read from the file named by SECRET_FILE (64+ hex characters; made with mode 0600 if
// missing). The same value goes to MyFlights as INBOUND_EMAIL_SECRET. Nothing secret is printed.
//
//   SECRET_FILE=/tmp/x NODE_USE_ENV_PROXY=1 node deploy.mjs flights@example.com https://myflights.example.com
//
// The Cloudflare API token is never here: the session's network proxy adds it to requests to api.cloudflare.com
// (Workers Scripts: Edit, Access: Apps and Policies + Service Tokens: Edit, Email Routing Rules: Edit,
// Zone Settings: Edit, Zone: Read).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API = "https://api.cloudflare.com/client/v4";
const WORKER = process.env.WORKER_NAME || "myflights-email";
const [address, appUrl] = process.argv.slice(2);
const fail = (m) => { console.error(`deploy: ${m}`); process.exit(1); };
if (!/^[a-z0-9._-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(address ?? "")) fail("give the import address, e.g. flights@example.com");
let app;
try { app = new URL(appUrl); } catch { fail("give MyFlights' public https address"); }
if (app.protocol !== "https:" || app.pathname !== "/") fail("the public address must be https://host with no path");
const secretFile = process.env.SECRET_FILE || fail("set SECRET_FILE");
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
const secret = fs.readFileSync(secretFile, "utf8").trim();
if (!/^[0-9a-f]{64,128}$/i.test(secret)) fail("SECRET_FILE must hold 64 to 128 hex characters");
const zoneName = address.split("@")[1];
const host = app.host;
const hookPath = "/api/inbound/email";

async function cf(method, p, body, form) {
  const res = await fetch(API + p, { method, headers: { Authorization: "Bearer proxy-injected", ...(form ? {} : { "Content-Type": "application/json" }) }, body: form ?? (body ? JSON.stringify(body) : undefined), signal: AbortSignal.timeout(30_000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.success) fail(`${method} ${p.split("?")[0].replace(/[0-9a-f]{32}/g, "…")} failed (${res.status}): ${(j.errors || []).map((e) => e.message).join("; ") || "no details"}`);
  return j.result;
}

const zone = (await cf("GET", `/zones?name=${encodeURIComponent(zoneName)}`))[0] ?? fail(`zone ${zoneName} not found`);
const acc = zone.account.id;

// 1. Access, only if an Access app covers the host
const apps = await cf("GET", `/accounts/${acc}/access/apps`);
const covers = apps.some((a) => (a.self_hosted_domains ?? [a.domain]).some((d) => d === host || d === `${host}/*` || d === `${host}/`));
let access = null;
if (covers) {
  const tokenName = `${WORKER} worker`;
  const tokens = await cf("GET", `/accounts/${acc}/access/service_tokens`);
  let tok = tokens.find((t) => t.name === tokenName);
  // a token's secret is only shown when it is made or rotated: rotate to get it again
  const made = tok ? await cf("POST", `/accounts/${acc}/access/service_tokens/${tok.id}/rotate`) : await cf("POST", `/accounts/${acc}/access/service_tokens`, { name: tokenName, duration: "8760h" });
  tok = { id: made.id ?? tok.id, client_id: made.client_id, client_secret: made.client_secret };
  access = { id: tok.client_id, secret: tok.client_secret };
  const domain = `${host}${hookPath}`;
  const want = { name: "MyFlights e-mail webhook", type: "self_hosted", domain, destinations: [{ type: "public", uri: domain }], session_duration: "1h", app_launcher_visible: false,
    policies: [{ name: "Email Worker only", decision: "non_identity", include: [{ service_token: { token_id: tok.id } }] }] };
  const existing = apps.find((a) => a.domain === domain);
  if (existing) await cf("PUT", `/accounts/${acc}/access/apps/${existing.id}`, want);
  else await cf("POST", `/accounts/${acc}/access/apps`, want);
  console.log(`access  ok        ${domain}: only the Worker's service token`);
}

// 2. the Worker
const here = path.dirname(fileURLToPath(import.meta.url));
const form = new FormData();
const bindings = [
  { type: "plain_text", name: "WEBHOOK_URL", text: `${app.origin}${hookPath}` },
  { type: "secret_text", name: "WEBHOOK_SECRET", text: secret },
  ...(access ? [{ type: "secret_text", name: "ACCESS_CLIENT_ID", text: access.id }, { type: "secret_text", name: "ACCESS_CLIENT_SECRET", text: access.secret }] : []),
];
form.append("metadata", new Blob([JSON.stringify({ main_module: "worker.js", compatibility_date: "2026-12-01", bindings })], { type: "application/json" }));
form.append("worker.js", new Blob([fs.readFileSync(path.join(here, "worker.js"))], { type: "application/javascript+module" }), "worker.js");
await cf("PUT", `/accounts/${acc}/workers/scripts/${WORKER}`, null, form);
console.log(`worker  ok        ${WORKER} -> ${app.origin}${hookPath}`);

// 3. Email Routing and the rule
const routing = await cf("GET", `/zones/${zone.id}/email/routing`);
if (!routing.enabled) { await cf("POST", `/zones/${zone.id}/email/routing/enable`, {}); console.log(`routing enabled   ${zoneName}`); }
else console.log(`routing ok        ${zoneName}`);
const rules = await cf("GET", `/zones/${zone.id}/email/routing/rules?per_page=50`);
const rule = { name: "MyFlights import", enabled: true, matchers: [{ type: "literal", field: "to", value: address }], actions: [{ type: "worker", value: [WORKER] }] };
const same = rules.find((r) => r.matchers?.some((m) => m.type === "literal" && m.value === address));
if (same) await cf("PUT", `/zones/${zone.id}/email/routing/rules/${same.id}`, rule);
else await cf("POST", `/zones/${zone.id}/email/routing/rules`, rule);
console.log(`rule    ok        ${address} -> ${WORKER}`);
