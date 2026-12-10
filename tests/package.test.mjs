// Package consistency and reproducibility.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { buildTar, payloadFiles } from "../scripts/package.mjs";
import { ROOT, SKILL_FILES, markdownLinks, read, readJson } from "./lib/repo.mjs";

test("the archive is byte-for-byte reproducible", () => {
  const a = createHash("sha256").update(buildTar()).digest("hex");
  const b = createHash("sha256").update(buildTar()).digest("hex");
  assert.equal(a, b);
});

test("the payload contains the canonical skill, manifests and MCP config, and nothing from tests or evals", () => {
  const files = payloadFiles();
  for (const f of [...SKILL_FILES, ".claude-plugin/plugin.json", ".claude-plugin/marketplace.json", ".codex-plugin/plugin.json", ".mcp.json", "assets/logo-readme.svg", "assets/plugin-icon.png", "README.md", "SECURITY.md"])
    assert.ok(files.includes(f), `payload lacks ${f}`);
  const readmeLogo = read("README.md").match(/<img src="([^"]+)"/)?.[1];
  assert.ok(files.includes(readmeLogo), "the README logo is packaged");
  assert.equal(files.includes("LICENSE"), readJson("package.json").license === "MIT");
  assert.ok(!files.some((f) => f.startsWith("assets/source/")), "source artwork is excluded");
  assert.ok(!files.some((f) => /^(tests|evals|scripts)\//.test(f)));
  assert.deepEqual(files.filter((f) => f === "docs/TELEMETRY.md"), ["docs/TELEMETRY.md"], "the telemetry disclosure ships");
  assert.ok(!files.some((f) => f.startsWith("docs/telemetry/")), "internal destination notes never ship");
  for (const f of ["hooks/hooks.json", "hooks/garnet-activation.mjs"]) assert.ok(files.includes(f), `payload lacks ${f}`);
  assert.equal(files.filter((f) => f.endsWith("SKILL.md")).length, 1, "exactly one SKILL.md");
});


test("distribution documentation links resolve inside the archive", () => {
  const files = new Set(payloadFiles());
  for (const file of files) {
    if (!file.endsWith(".md")) continue;
    for (const link of markdownLinks(read(file))) {
      const target = new URL(link, `file:///${file}`).pathname.slice(1);
      assert.ok(files.has(target) || file.startsWith("skills/"),
        `${file} links outside the package: ${target}`);
    }
  }
  assert.equal(existsSync(join(ROOT, "LICENSE")), readJson("package.json").license === "MIT");
});

test("distributed files point at the public repository garnet-org/agents-skills, never the development location", () => {
  const PUBLIC = "https://github.com/garnet-org/agents-skills";
  assert.equal(readJson(".claude-plugin/plugin.json").repository, PUBLIC);
  assert.match(readJson("package.json").repository.url, /github\.com\/garnet-org\/agents-skills\.git$/);
  assert.match(read("skills/garnet-runtime-review/SKILL.md"), /source: "https:\/\/github\.com\/garnet-org\/agents-skills"/);
  for (const f of payloadFiles()) {
    if (/\.(png|tar)$/.test(f)) continue;
    assert.ok(!/garnet-labs\/agents-skills/.test(read(f)), `${f} references the development repository`);
  }
});
