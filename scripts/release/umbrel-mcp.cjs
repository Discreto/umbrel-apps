// Calls one tool on the Umbrel MCP server: node mcp.cjs <tool> '<json args>'
// The Umbrel MCP server's address and token are read from the Claude Code config (the "umbrel" MCP server),
// never printed and never stored in this repository.
const cfg = require(process.env.CLAUDE_CONFIG || `${require("node:os").homedir()}/.claude.json`).mcpServers.umbrel;
const U = cfg.url;
const auth = cfg.headers.Authorization;
const [tool, argJson = "{}"] = process.argv.slice(2);
let sid = null;
async function rpc(body) {
  const headers = { Authorization: auth, "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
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
