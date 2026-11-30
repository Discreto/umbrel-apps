#!/usr/bin/env node
// Publishes an Umbrel app through the Cloudflare tunnel: adds "<name>.<zone> -> http://<umbrel ip>:<port>" to
// the tunnel's routes (before the catch-all) and a proxied CNAME "<name>" -> "<tunnel id>.cfargotunnel.com".
// Idempotent: an existing, identical route or record is left alone; a different one is reported, never
// overwritten. Every other route and record is kept exactly as it is.
//
//   NODE_USE_ENV_PROXY=1 node scripts/tunnel-route.mjs <name> <port> [--dry-run]   e.g. ... myparcels 3961
// (NODE_USE_ENV_PROXY=1 makes Node send the request through the session proxy that adds the token.)
//
// Settings (environment, all optional): CF_ZONE (default pinheiroferreira.com), CF_TUNNEL (tunnel name, default:
// the account's only tunnel), UMBREL_ORIGIN (default: the host the existing routes point at).
// The API token is never in this file or the environment: the session's network proxy adds it to requests to
// api.cloudflare.com (Cloudflare Tunnel: Edit, Zone: Read, DNS: Edit, Account Settings: Read).
const API = "https://api.cloudflare.com/client/v4";
const [name, portArg, ...flags] = process.argv.slice(2);
const dry = flags.includes("--dry-run");
const zoneName = process.env.CF_ZONE || "pinheiroferreira.com";

const fail = (msg) => { console.error(`tunnel-route: ${msg}`); process.exit(1); };
if (!name || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) fail("give a lowercase name (letters, digits, dashes), e.g. myparcels");
const port = Number(portArg);
if (!Number.isInteger(port) || port < 1 || port > 65535) fail("give the app's Umbrel port, e.g. 3961");

async function cf(method, path, body) {
  // "proxy-injected" is a placeholder; the network proxy replaces the Authorization header with the real token.
  const res = await fetch(API + path, { method, headers: { Authorization: "Bearer proxy-injected", "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.success) fail(`${method} ${path.split("?")[0]} failed (${res.status}): ${(j.errors || []).map((e) => e.message).join("; ") || "no details"}`);
  return j.result;
}

const zone = (await cf("GET", `/zones?name=${encodeURIComponent(zoneName)}`))[0] ?? fail(`zone ${zoneName} not found (the token needs Zone: Read)`);
const account = zone.account.id;
const tunnels = await cf("GET", `/accounts/${account}/cfd_tunnel?is_deleted=false`);
const tunnel = process.env.CF_TUNNEL ? tunnels.find((t) => t.name === process.env.CF_TUNNEL) : tunnels.length === 1 ? tunnels[0] : null;
if (!tunnel) fail(process.env.CF_TUNNEL ? `tunnel "${process.env.CF_TUNNEL}" not found` : `found ${tunnels.length} tunnels; set CF_TUNNEL to the one to use`);
if (!tunnel.remote_config) fail(`tunnel "${tunnel.name}" is configured locally (config.yml), not from the dashboard; add the route there`);

const hostname = `${name}.${zoneName}`;
const config = (await cf("GET", `/accounts/${account}/cfd_tunnel/${tunnel.id}/configurations`)).config ?? {};
const ingress = config.ingress ?? [];
const origin = process.env.UMBREL_ORIGIN || (() => {
  const hosts = ingress.map((r) => { try { return new URL(r.service).hostname; } catch { return ""; } }).filter(Boolean);
  return hosts.sort((a, b) => hosts.filter((h) => h === b).length - hosts.filter((h) => h === a).length)[0];
})();
if (!origin) fail("couldn't tell the Umbrel address from the existing routes; set UMBREL_ORIGIN, e.g. 192.168.178.56");
const service = `http://${origin}:${port}`;

// 1. route
const existing = ingress.find((r) => r.hostname === hostname);
if (existing && existing.service === service) console.log(`route   ok        ${hostname} -> ${service}`);
else if (existing) fail(`route for ${hostname} already points at ${existing.service}; change it in the dashboard if that's wrong`);
else {
  const at = ingress.findIndex((r) => !r.hostname);
  const next = [...ingress];
  next.splice(at === -1 ? next.length : at, 0, { hostname, service, originRequest: {} });
  if (at === -1) next.push({ service: "http_status:404" });
  if (dry) console.log(`route   would add ${hostname} -> ${service}`);
  else { await cf("PUT", `/accounts/${account}/cfd_tunnel/${tunnel.id}/configurations`, { config: { ...config, ingress: next } }); console.log(`route   added     ${hostname} -> ${service}`); }
}

// 2. DNS
const target = `${tunnel.id}.cfargotunnel.com`;
const records = await cf("GET", `/zones/${zone.id}/dns_records?name=${encodeURIComponent(hostname)}`);
const cname = records.find((r) => r.type === "CNAME");
if (cname && cname.content === target) console.log(`dns     ok        ${hostname} -> tunnel${cname.proxied ? "" : " (not proxied!)"}`);
else if (records.length) fail(`DNS for ${hostname} already exists (${records.map((r) => `${r.type} ${r.content}`).join(", ")}); not changing it`);
else if (dry) console.log(`dns     would add ${hostname} -> tunnel`);
else { await cf("POST", `/zones/${zone.id}/dns_records`, { type: "CNAME", name: hostname, content: target, proxied: true, comment: "Umbrel app via tunnel (tunnel-route.mjs)" }); console.log(`dns     added     ${hostname} -> tunnel`); }

console.log(`\nhttps://${hostname}  (in the app: Settings → Public address; in Umbrel: switch off "Require Umbrel login" for it)`);
