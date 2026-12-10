#!/usr/bin/env node
// Ask a local `codex app-server` (stdio JSON-RPC) what it loaded for an installed plugin:
// plugin/read (skills, MCP servers), mcpServerStatus/list (live MCP connection and tools) and
// hooks/list (plugin hooks Codex discovered and their trust status).
// Read-only. Requires CODEX_HOME to point at an isolated home with the plugin installed.
// Usage: node scripts/codex-probe.mjs <absolute path to .claude-plugin/marketplace.json> <plugin name>
import { spawn } from "node:child_process";

const [marketplacePath, pluginName = "garnet-runtime-review"] = process.argv.slice(2);
const proc = spawn("codex", ["app-server"], { stdio: ["pipe", "pipe", "inherit"], env: process.env });
let buf = "";
let next = 0;
const pending = new Map();
proc.stdout.on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\n")) >= 0;) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.id !== undefined && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  }
});
const request = (method, params) => new Promise((resolve) => {
  const id = ++next;
  pending.set(id, resolve);
  proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
});
const timer = setTimeout(() => { console.error("codex-probe: timeout"); proc.kill(); process.exit(2); }, 90_000);

await request("initialize", { clientInfo: { name: "garnet-verify-platforms", version: "0" } });
proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "initialized" }) + "\n");
const plugin = await request("plugin/read", { pluginName, marketplacePath });
const status = await request("mcpServerStatus/list", { detail: null });
const hooks = await request("hooks/list", {});
clearTimeout(timer);
proc.kill();

const p = plugin.result?.plugin;
const garnet = (status.result?.data ?? []).find((s) => s.name === "garnet");
console.log(JSON.stringify({
  installed: p?.summary?.installed ?? false,
  enabled: p?.summary?.enabled ?? false,
  version: p?.summary?.localVersion ?? null,
  skills: (p?.skills ?? []).map((s) => ({ name: s.name, path: s.path, enabled: s.enabled })),
  mcpServers: p?.mcpServers ?? [],
  hooks: (hooks.result?.data ?? []).flatMap((d) => d.hooks ?? []).filter((h) => h.pluginId?.startsWith(`${pluginName}@`))
    .map((h) => ({ eventName: h.eventName, matcher: h.matcher, async: h.async, trustStatus: h.trustStatus })),
  hookErrors: (hooks.result?.data ?? []).flatMap((d) => [...(d.errors ?? []), ...(d.warnings ?? [])]),
  mcpStatus: garnet ? { pluginId: garnet.pluginId, httpOrigin: garnet.httpOrigin, serverInfo: garnet.serverInfo, tools: Object.keys(garnet.tools ?? {}).sort() } : null,
}, null, 2));
