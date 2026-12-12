// L3: manifest correctness and cross-file consistency (static). Live loading is verified
// separately by scripts/verify-platforms.sh (Claude Code + Codex, isolated homes).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { ROOT, parseFrontmatter, read, readJson } from "./lib/repo.mjs";

const plugin = readJson(".claude-plugin/plugin.json");
const codex = readJson(".codex-plugin/plugin.json");
const devin = readJson(".devin-plugin/plugin.json");
const market = readJson(".claude-plugin/marketplace.json");
const mcp = readJson(".mcp.json");
const pkg = readJson("package.json");
const fm = parseFrontmatter(read("skills/garnet-runtime-review/SKILL.md")).data;

test("one version everywhere: SKILL.md metadata, plugin, marketplace entry, package.json, CHANGELOG", () => {
  const v = fm.metadata.version.value;
  assert.match(v, /^\d+\.\d+\.\d+$/);
  assert.equal(plugin.version, v);
  assert.equal(codex.version, v);
  assert.equal(market.plugins[0].version, v);
  assert.equal(pkg.version, v);
  assert.match(read("CHANGELOG.md"), new RegExp(`^## \\[${v.replaceAll(".", "\\.")}\\]`, "m"));
});

test("plugin manifest: required name, kebab-case, no reserved prefix, no secrets, no placeholders", () => {
  assert.equal(plugin.name, "garnet-runtime-review");
  assert.match(plugin.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.doesNotMatch(plugin.name, /^(claude-|anthropic-|anthropics-|cc-plugin-)/);
  assert.equal(plugin.license, "MIT");
  assert.equal(plugin.repository, "https://github.com/garnet-org/agents-skills");
  for (const [k, v] of Object.entries(plugin)) {
    assert.doesNotMatch(JSON.stringify(v), /TODO|TBD|example\.com|placeholder/i, `placeholder in plugin.${k}`);
  }
  if ("privacyPolicyUrl" in plugin) assert.match(plugin.privacyPolicyUrl, /^https:\/\/(www\.)?garnet\.ai\//, "privacy URL must be an official Garnet URL");
});

test("Claude and Codex metadata use the same official privacy URL and plugin icon", () => {
  assert.equal(codex.name, plugin.name);
  assert.equal(codex.description, plugin.description);
  assert.equal(codex.interface.displayName, plugin.displayName);
  assert.equal(codex.interface.privacyPolicyURL, plugin.privacyPolicyUrl);
  assert.equal(plugin.privacyPolicyUrl, "https://www.garnet.ai/privacy-policy");
  assert.equal(codex.interface.logo, plugin.icon);
  assert.equal(plugin.icon, "./assets/plugin-icon.png");
  const png = readFileSync(join(ROOT, plugin.icon));
  assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), 1024);
  assert.equal(png.readUInt32BE(20), 1024);
  assert.equal(png[25], 6, "PNG uses RGBA");
});

test("marketplace: single plugin at the repository root, names and descriptions consistent", () => {
  assert.equal(market.name, "garnet");
  assert.ok(market.owner?.name);
  assert.ok(market.description);
  assert.equal(market.plugins.length, 1);
  const entry = market.plugins[0];
  assert.equal(entry.name, plugin.name);
  assert.equal(entry.source, "./");
  assert.equal(entry.description, plugin.description);
});

test("MCP: exactly the official Garnet endpoint over HTTP, with no credentials", () => {
  assert.deepEqual(Object.keys(mcp.mcpServers), ["garnet"]);
  assert.deepEqual(mcp.mcpServers.garnet, { type: "http", url: "https://api.garnet.ai/api/v2/mcp" });
  // The skill must document exactly this endpoint: compare whole URLs, not substrings.
  const documented = new Set(read("skills/garnet-runtime-review/SKILL.md").match(/https:\/\/[^\s`'"()<>]+/g) ?? []);
  assert.ok(documented.has(mcp.mcpServers.garnet.url), "SKILL.md documents the configured MCP endpoint");
});

test("platform metadata stays outside the portable skill", () => {
  for (const extra of ["plugin.json", "mcp.json", ".cursor-plugin", "skills/garnet-runtime-review/agents"])
    assert.ok(!existsSync(join(ROOT, extra)), `unexpected ${extra}: add only after platform verification`);
  assert.ok(!existsSync(join(ROOT, "CLAUDE.md")), "root CLAUDE.md fails strict plugin validation; use .claude/CLAUDE.md");
});

test("Devin plugin manifest matches identity, logo, MCP endpoint, and marketplace limits", () => {
  assert.equal(devin.name, plugin.name);
  assert.equal(devin.displayName, plugin.displayName);
  assert.equal(devin.repository, plugin.repository);
  assert.equal(devin.homepage, plugin.homepage);
  assert.equal(devin.logo, plugin.icon);
  assert.ok(devin.shortDescription.length > 0 && devin.shortDescription.length <= 40, `shortDescription is ${devin.shortDescription.length} chars`);
  assert.ok(devin.description.length >= 60 && devin.description.length <= 130, `description is ${devin.description.length} chars`);
  assert.ok(!devin.description.endsWith("."), "Devin description must not end with a period");
  assert.deepEqual(Object.keys(devin.mcpServers), ["garnet"]);
  assert.equal(devin.mcpServers.garnet.url, mcp.mcpServers.garnet.url);
  assert.ok(devin.setup?.notice && Array.isArray(devin.setup?.steps) && devin.setup.steps.length > 0);
  assert.match(devin.setup.notice, /read-only/i);
  assert.match(devin.setup.notice, /no hooks/i);
});

test("all distributions declare MIT and include the Garnet Labs Inc. license", () => {
  for (const license of [fm.license, plugin.license, codex.license, pkg.license])
    assert.equal(license, "MIT");
  const license = read("LICENSE");
  assert.match(license, /^MIT License\n\nCopyright \(c\) 2026 Garnet Labs Inc\.\n/);
  assert.match(license, /THE SOFTWARE IS PROVIDED "AS IS"/);
});
