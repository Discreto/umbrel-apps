#!/usr/bin/env node
// Puts worker.js on Cloudflare for https://<dashboard host>/site.webmanifest, and nothing else on that host.
// Idempotent. If the Worker's daily allowance runs out, requests go straight to the Umbrel, as without it.
//
//   NODE_USE_ENV_PROXY=1 node scripts/dashboard-install/deploy.mjs dashboard.example.com [--dry-run | --remove]
//
// The Cloudflare API token is never here: the session's network proxy adds it to requests to api.cloudflare.com
// (Workers Scripts: Edit, Workers Routes: Edit, Zone: Read).
import fs from "node:fs";

const API = "https://api.cloudflare.com/client/v4", WORKER = "dashboard-install";
const [host, ...flags] = process.argv.slice(2);
const dry = flags.includes("--dry-run"), remove = flags.includes("--remove");
const fail = (m) => { console.error(`dashboard-install: ${m}`); process.exit(1); };
if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host ?? "")) fail("give the dashboard's host name, e.g. dashboard.example.com");
if (flags.some((f) => !["--dry-run", "--remove"].includes(f))) fail("the only options are --dry-run and --remove");

async function cf(method, p, body) {
  const form = body instanceof FormData;
  const res = await fetch(API + p, { method, headers: { Authorization: "Bearer proxy-injected", ...(form ? {} : { "Content-Type": "application/json" }) }, body: form ? body : body && JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.success) fail(`${method} ${p.split("?")[0].replace(/[0-9a-f]{32}/g, "…")} failed (${res.status}): ${(j.errors || []).map((e) => e.message).join("; ") || "no details"}`);
  return j.result;
}

const zoneName = host.split(".").slice(1).join(".");
const zone = (await cf("GET", `/zones?name=${encodeURIComponent(zoneName)}`))[0] ?? fail(`zone ${zoneName} not found`);
const script = `/accounts/${zone.account.id}/workers/scripts/${WORKER}`, routes = `/zones/${zone.id}/workers/routes`;
const pattern = `${host}/site.webmanifest`;
const existing = (await cf("GET", routes)).find((r) => r.pattern === pattern);
if (existing && existing.script !== WORKER) fail(`${pattern} already goes to another Worker (${existing.script}); not changing it`);

if (remove) {
  if (!existing) console.log("nothing to remove");
  else if (dry) console.log(`would remove the route ${pattern}`);
  else { await cf("DELETE", `${routes}/${existing.id}`); console.log(`removed the route ${pattern} (the Worker stays, unused)`); }
} else if (dry) {
  console.log(`would upload the Worker ${WORKER}${existing ? "" : ` and add the route ${pattern}`}`);
} else {
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify({ main_module: "worker.js", compatibility_date: "2026-12-01", bindings: [] })], { type: "application/json" }));
  form.append("worker.js", new Blob([fs.readFileSync(new URL("worker.js", import.meta.url))], { type: "application/javascript+module" }), "worker.js");
  await cf("PUT", script, form);
  if (!existing) await cf("POST", routes, { pattern, script: WORKER, request_limit_fail_open: true });
  console.log(`ok  ${pattern} -> ${WORKER}`);
}
