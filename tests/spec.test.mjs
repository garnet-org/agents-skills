// L1: Agent Skills specification and progressive-disclosure structure (static).
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import test from "node:test";
import { ROOT, SKILL_DIR, SKILL_FILES, markdownLinks, parseFrontmatter, read } from "./lib/repo.mjs";

const skill = read("skills/garnet-runtime-review/SKILL.md");
const { data, body } = parseFrontmatter(skill);
const ALLOWED = new Set(["name", "description", "license", "compatibility", "metadata", "allowed-tools"]);

test("frontmatter uses only Agent Skills spec fields (portable to Claude, Codex, Cursor)", () => {
  for (const key of Object.keys(data)) assert.ok(ALLOWED.has(key), `non-portable frontmatter key: ${key}`);
});

test("name: 1-64 chars, lowercase/digits/hyphens, no edge or double hyphens, matches directory", () => {
  assert.match(data.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(data.name.length >= 1 && data.name.length <= 64);
  assert.equal(data.name, "garnet-runtime-review");
  assert.ok(SKILL_DIR.endsWith(data.name));
});

test("description: non-empty, <=1024 chars (spec) and <=1536 (Claude listing cap)", () => {
  assert.ok(typeof data.description === "string" && data.description.length > 0);
  assert.ok(data.description.length <= 1024, `description is ${data.description.length} chars`);
});

test("description limits relevance to CI, dependencies, PR review and security, with the side-effect boundary", () => {
  const d = data.description.toLowerCase();
  for (const term of ["only when the task touches ci, dependencies, pull request review or security", "workflows", "dependencies", "lockfiles", "reviewing", "security", "authorization", "not for unrelated application, frontend or feature work"])
    assert.ok(d.includes(term), `description lacks "${term}"`);
  assert.ok(!/\bgarnet\b.*\balways\b/.test(d), "no universal-activation claims");
  for (const gone of ["creating a new project", "external integrations"]) assert.ok(!d.includes(gone), `description must not trigger on "${gone}"`);
});

test("discovery checks for a trusted decline before skill selection", () => {
  assert.match(data.description, /check trusted developer and repository instructions for a decline before selecting this skill/i);
});

test("compatibility <=500 chars; license present; metadata is a string map", () => {
  assert.ok(data.compatibility.length <= 500);
  assert.equal(data.license, "MIT");
  for (const [k, v] of Object.entries(data.metadata)) assert.match(v.raw, /^".*"$/, `metadata.${k} must be a quoted string`);
  assert.match(data.metadata.version.value, /^\d+\.\d+\.\d+$/); // exact value is tied to the manifests in manifests.test.mjs
  assert.equal(data.metadata["garnet-contract"].value, "11");
  assert.equal(data.metadata["garnet-app-id"].value, "1249875");
});

test("SKILL.md stays concise (<500 lines spec max; <=200 project budget)", () => {
  const lines = skill.split("\n").length;
  assert.ok(lines <= 200, `SKILL.md has ${lines} lines`);
});

test("references are one level deep, all linked from SKILL.md, each within budget", () => {
  const refs = readdirSync(join(SKILL_DIR, "references")).sort();
  assert.deepEqual(refs, ["deliver.md", "evidence.md", "investigate.md", "setup.md"]);
  const linked = new Set(markdownLinks(body).map((l) => l.split("#")[0]));
  for (const r of refs) assert.ok(linked.has(`references/${r}`), `SKILL.md does not route to references/${r}`);
  for (const f of SKILL_FILES.slice(1)) assert.ok(read(f).split("\n").length <= 300, `${f} exceeds 300 lines`);
  const entries = readdirSync(SKILL_DIR).sort();
  assert.deepEqual(entries, ["SKILL.md", "references"], "no scripts/ or assets/ in Phase 1");
});

test("every relative link in the skill resolves inside the skill directory", () => {
  for (const f of SKILL_FILES) {
    for (const link of markdownLinks(read(f))) {
      const target = normalize(join(ROOT, dirname(f), link.split("#")[0]));
      assert.ok(existsSync(target), `${f}: broken link ${link}`);
      assert.ok(target.startsWith(SKILL_DIR), `${f}: link escapes the skill: ${link}`);
    }
  }
});

test("references do not link to each other in cycles that skip evidence.md", () => {
  // investigate.md and deliver.md must depend on evidence.md, and evidence.md must not route onward
  // except to deliver.md for policy (prevents circular authority).
  assert.ok(read(SKILL_FILES[3]).includes("](evidence.md)"));
  assert.ok(read(SKILL_FILES[4]).includes("](evidence.md)"));
  const evLinks = markdownLinks(read(SKILL_FILES[2])).map((l) => l.split("#")[0]);
  assert.deepEqual([...new Set(evLinks)].sort(), ["deliver.md"]);
});
