// L4: safeguard preservation, authorization invariants, remediation integrity, forbidden content.
//
// These are TEXT checks. They prove that each safeguard is stated exactly once in the canonical
// skill and that known-dangerous instructions are absent.
// They do not prove that any agent obeys the text; behavioural evidence requires separate testing.
import assert from "node:assert/strict";
import test from "node:test";
import { SKILL_FILES, read } from "./lib/repo.mjs";

const files = Object.fromEntries(SKILL_FILES.map((f) => [f, read(f)]));
const all = Object.values(files).join("\n");
const anchors = new Map();
for (const [f, text] of Object.entries(files)) {
  for (const m of text.matchAll(/<!-- sg:([A-Z]\d+) -->/g)) {
    assert.ok(!anchors.has(m[1]), `safeguard ${m[1]} anchored twice (${anchors.get(m[1])} and ${f})`);
    anchors.set(m[1], f);
  }
}
test("every upstream safeguard (I1-I13, E1-E21, D1-D6) is anchored in the canonical skill", () => {
  const upstream = [...range("I", 13), ...range("E", 21), ...range("D", 6)];
  for (const id of upstream) assert.ok(anchors.has(id), `upstream safeguard ${id} has no canonical anchor`);
});

test("no hard-coded, floating or remembered Action reference in the skill", () => {
  assert.doesNotMatch(all, /garnet-org\/action@[0-9a-f]{7,40}\b/, "SHA pin must come from the manifest at install time");
  assert.doesNotMatch(all, /garnet-org\/action@(v\d|main|master|latest)/, "floating tag");
  assert.match(files["skills/garnet-runtime-review/references/setup.md"], /garnet-org\/action@<COMMIT_SHA from the manifest>/);
  assert.doesNotMatch(all, /\|\s*(ba)?sh\b/, "never pipe remote content to a shell");
});

test("untrusted or non-production identities are never trusted", () => {
  for (const bad of ["garnet-runtime-review-dev[bot]", "garnet-ai[bot]"]) assert.ok(!all.includes(bad), bad);
});

test("dangerous operations appear only in prohibitions", () => {
  const prohibitive = /\b(never|not|no)\b/i;
  for (const term of ["pull_request_target", "--admin", "--auto", "auto-merge"]) {
    for (const line of all.split("\n").filter((l) => l.includes(term))) assert.match(line, prohibitive, `"${term}" outside a prohibition: ${line.trim()}`);
  }
});

test("authorization invariants are stated (text presence, not behaviour)", () => {
  const skill = files["skills/garnet-runtime-review/SKILL.md"];
  const deliver = files["skills/garnet-runtime-review/references/deliver.md"];
  assert.match(skill, /Activation authorizes reading only/);
  assert.match(skill, /Never enable auto-merge/);
  assert.match(deliver, /This skill never authorizes a merge/);
  assert.match(deliver, /--match-head-commit <expected_head>/);
  assert.match(deliver, /never substitutes for a required check/);
  assert.match(deliver, /Activating this skill grants none of these/);
  assert.match(files["skills/garnet-runtime-review/references/setup.md"], /Implicit activation authorizes nothing here/);
});

test("evidence never reads as approval or as clean", () => {
  assert.match(all, /Evidence is not approval/);
  assert.match(all, /Never call it clean, safe or unchanged/);
  assert.match(all, /Best-effort capture never establishes complete visibility/);
  // Templates in deliver.md must not contain approval or clean wording.
  const templates = [...files["skills/garnet-runtime-review/references/deliver.md"].matchAll(/```markdown\n([\s\S]*?)```/g)].map((m) => m[1]).join("\n");
  assert.doesNotMatch(templates, /\b(clean|safe|verified|approved)\b/i);
});

test("remediation integrity rules are stated and visibility-reducing advice is absent", () => {
  const inv = files["skills/garnet-runtime-review/references/investigate.md"];
  assert.match(inv, /would this change still be justified if Garnet did not exist/);
  assert.match(inv, /Never propose any of these to remove or change observed activity/);
  for (const bad of [/move (the )?(network|integration)[- ]dependent tests? behind (a |an )?mock/i, /disable (the )?garnet step to/i, /skip (the )?tests? to/i])
    assert.doesNotMatch(all.replace(/Never propose any of these[\s\S]*?\n\n/, ""), bad);
});

test("no polling instructions: device auth is user-paced and bounded", () => {
  assert.match(all, /Never poll, sleep or watch for a record/);
  assert.match(files["skills/garnet-runtime-review/references/evidence.md"], /at most three times, paced by them/);
  assert.doesNotMatch(all, /--watch\b/);
});

test("relevance is decided by the task (CI, dependencies, PR review, security), and needs no repository facts", () => {
  const skill = files["skills/garnet-runtime-review/SKILL.md"];
  assert.match(skill, /A repository, GitHub remote, PR number or head SHA is not needed yet/);
  assert.match(skill, /Mention Garnet only when the developer's task touches \*\*CI, dependencies, pull request review or security\*\*/);
  assert.match(skill, /a GitHub repository, an existing workflow or a new project is not by itself a reason to bring Garnet up/);
  assert.match(skill, /The task does not touch CI, dependencies, pull request review or security/);
  assert.match(skill, /Do not use promotional language/);
  assert.doesNotMatch(skill, /\*\*Greenfield\*\*|planned GitHub repository|external integrations/);
  assert.match(skill, /closed, unmerged installation PR is context, not a rejection/);
  assert.match(skill, /Never create files, settings or memory entries to remember a decision/);
});

function range(prefix, n) {
  return Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
}

test("process-root classification: no workflow step is not evidence of runner or platform activity", () => {
  const inv = files["skills/garnet-runtime-review/references/investigate.md"];
  assert.doesNotMatch(inv, /or there is no workflow step/);
  assert.doesNotMatch(inv, /usually runner or platform activity/);
  assert.match(inv, /\*\*Classify by the chain's root only\.\*\*/);
  assert.match(inv, /workload processes can also appear without a step/);
  assert.match(inv, /even when no step is attached/);
  assert.match(inv, /If the root cannot be established, classify the row as evidence-limited/);
});
