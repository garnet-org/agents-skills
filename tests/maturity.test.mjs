// Maturity matrix (docs/MATURITY.md) and the claims other surfaces make about it.
// Text checks: they keep the documents consistent. They do not show that any integration works.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { PAYLOAD } from "../scripts/package.mjs";
import { ROOT, read, readJson } from "./lib/repo.mjs";

const TIERS = ["GA", "Beta", "Research Preview"];
const doc = read("docs/MATURITY.md");
const section = (md, heading) => md.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0] ?? "";
const rows = (md) => md.split("\n").filter((l) => /^\| [^-|]/.test(l)).slice(1)
  .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
const tierOf = (cell) => TIERS.find((t) => cell.startsWith(`**${t}**`));
const surfaces = Object.fromEntries(rows(section(doc, "Surfaces")).map((r) => [r[0], { tier: tierOf(r[1]), cells: r }]));

test("the matrix lists every surface issue #9 names, each in exactly one defined tier", () => {
  for (const s of ["Claude Code plugin", "Codex plugin", "Skill only (Skills CLI or manual copy)", "Devin plugin", "Cursor",
    "Hosted PR reviewers (Devin Review, Greptile, CodeRabbit, Qodo, Cursor Bugbot)", "Custom review harnesses", "In-session recording (\"Session Receipt\")"])
    assert.ok(surfaces[s]?.tier, `missing or untiered: ${s}`);
  for (const t of TIERS) assert.match(section(doc, "Tiers"), new RegExp(`\\| \\*\\*${t}\\*\\* \\|`));
  for (const [, s] of Object.entries(surfaces)) assert.equal(s.cells.length, 6, "Surface, Tier, Installation, Evidence access, E2E, Limitations");
});

test("no surface is presented as GA while its gates are open, and a manifest or install alone is never GA evidence", () => {
  assert.match(doc, /A manifest, a passing static test, a successful install or a synthetic agent test is not enough for GA\./);
  for (const [name, s] of Object.entries(surfaces)) {
    if (s.tier !== "GA") continue;
    assert.match(s.cells[1], /\(target; gates open\)/, `${name}: GA is a target until the gates close`);
  }
  assert.match(doc, /\*\*Gates still open for GA\*\*/);
  assert.match(doc, /Clean-room end-to-end testing from this repository across all record states \(issue #10\)/);
});

test("Beta and Research Preview surfaces are not shipped or advertised on this branch", () => {
  const notGA = (re) => Object.entries(surfaces).filter(([n, s]) => re.test(n) && s.tier !== "GA").length > 0;
  if (notGA(/Devin/)) assert.ok(!existsSync(join(ROOT, ".devin-plugin")), "Devin manifest belongs on next until Devin is GA");
  if (notGA(/Cursor/)) assert.ok(!existsSync(join(ROOT, ".cursor-plugin")), "Cursor manifest belongs on next until Cursor is GA");
  const manifests = [readJson(".claude-plugin/plugin.json").description, readJson(".codex-plugin/plugin.json").description,
    readJson(".claude-plugin/marketplace.json").plugins[0].description].join(" ");
  assert.doesNotMatch(manifests, /Devin|Cursor|Greptile|CodeRabbit|Qodo|Bugbot/i);
  const install = read("README.md").split("\n## Install")[1]?.split("\n## ")[0] ?? "";
  assert.doesNotMatch(install, /Devin|Cursor/, "README install section offers GA surfaces only");
});

test("the README table agrees with the matrix", () => {
  const readme = read("README.md");
  for (const r of rows(section(readme, "Maturity"))) {
    const tier = tierOf(r[1]);
    assert.ok(tier, r.join(" | "));
    for (const [name, s] of Object.entries(surfaces))
      if (r[0].toLowerCase().includes(name.split(" ")[0].toLowerCase()) && /plugin|only|Devin|Cursor/.test(name) && !/Hosted|harness/.test(name))
        assert.equal(s.tier, tier, `${name}: README says ${tier}, matrix says ${s.tier}`);
  }
  assert.match(readme, /\[maturity and tested versions\]\(docs\/MATURITY\.md\)/);
  assert.ok(PAYLOAD.includes("docs/MATURITY.md"), "the matrix ships in the release archive");
});

test("terminology: 'receipt' is reserved for the in-session preview; no marketplace or audit approval is claimed", () => {
  const docs = ["README.md", "CHANGELOG.md", "SECURITY.md", ...readdirSync(join(ROOT, "docs")).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`),
    ...readdirSync(join(ROOT, "skills/garnet-runtime-review/references")).map((f) => `skills/garnet-runtime-review/references/${f}`),
    "skills/garnet-runtime-review/SKILL.md"].filter((f) => existsSync(join(ROOT, f)) && PAYLOAD.includes(f));
  for (const f of docs) {
    const text = read(f).replaceAll('In-session recording ("Session Receipt")', "");
    assert.doesNotMatch(text, /\breceipt/i, `${f}: use Runtime Review / Execution Profile for CI records`);
    assert.doesNotMatch(text, /\b(approved|certified|verified) (by|on|in) (Snyk|skills\.sh|Anthropic|OpenAI|Cognition|Cursor)\b|officially listed|marketplace[- ]approved/i, `${f}: unsupported approval claim`);
  }
});

test("tested versions agree between the README and the matrix", () => {
  const v = /Claude Code (\S+), Codex CLI (\S+ and \S+), (?:and )?Skills CLI (\S+?)\.?(?:\s|$)/;
  const b = v.exec(section(doc, "Tested versions"))?.slice(1);
  assert.ok(b, "tested versions present in the matrix");
  if (!/Tested with/.test(read("README.md"))) return; // the README variant without a versions line links to the matrix
  const a = v.exec(read("README.md"))?.slice(1);
  assert.ok(a, "README tested-versions line parses");
  assert.deepEqual(a, b);
});
