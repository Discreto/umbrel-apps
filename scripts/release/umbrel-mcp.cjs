// Calls one tool on the Umbrel MCP server: node mcp.cjs <tool> '<json args>'
// Where the Umbrel MCP server is, in order:
//  1. UMBREL_MCP_URL (cloud environment variable). The token is then added by the environment's network secret
//     for that host (the proxy adds the Authorization header), or, failing that, taken from UMBREL_MCP_TOKEN.
//  2. The "umbrel" MCP server in the Claude Code config (~/.claude.json), as set up on the owner's computer.
// The token is never printed and never stored in this repository.
function config() {
  if (process.env.UMBREL_MCP_URL) {
    const t = process.env.UMBREL_MCP_TOKEN;
    return { url: process.env.UMBREL_MCP_URL, auth: t ? (/^Bearer /i.test(t) ? t : `Bearer ${t}`) : null };
  }
  let cfg;
  try {
    cfg = require(process.env.CLAUDE_CONFIG || `${require("node:os").homedir()}/.claude.json`).mcpServers.umbrel;
  } catch {}
  if (!cfg || !cfg.url) {
    console.error("No Umbrel MCP server: set UMBREL_MCP_URL (see docs/HANDOVER.md) or add the \"umbrel\" server to Claude Code.");
    process.exit(2);
  }
  return { url: cfg.url, auth: (cfg.headers && cfg.headers.Authorization) || null };
}
const { url: U, auth } = config();
const [tool, argJson = "{}"] = process.argv.slice(2);
let sid = null;
async function rpc(body) {
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
  if (auth) headers.Authorization = auth;
  if (sid) headers["Mcp-Session-Id"] = sid;
  const r = await fetch(U, { method: "POST", headers, body: JSON.stringify(body) });
  sid = r.headers.get("mcp-session-id") || sid;
  const text = await r.text();
  const line = text.split("\n").find((l) => l.startsWith("data: "));
  return line ? JSON.parse(line.slice(6)) : text ? (() => { try { return JSON.parse(text); } catch { return { raw: text.slice(0, 500), status: r.status }; } })() : null;
}
(async () => {
  await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "1" } } });
  await rpc({ jsonrpc: "2.0", method: "notifications/initialized" });
  if (tool === "--list") {
    const r = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    for (const t of r.result.tools) if (!process.argv[3] || process.argv[3].split(",").includes(t.name)) console.log(JSON.stringify({ name: t.name, description: t.description, input: t.inputSchema, annotations: t.annotations }, null, 1));
    return;
  }
  const r = await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: tool, arguments: JSON.parse(argJson) } });
  if (r && r.result) {
    const c = r.result.structuredContent ?? (r.result.content || []).map((x) => x.text).join("\n");
    console.log(typeof c === "string" ? c : JSON.stringify(c, null, 1));
    if (r.result.isError) process.exitCode = 1;
  } else console.log(JSON.stringify(r).slice(0, 2000));
})();
