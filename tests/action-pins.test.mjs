// CI supply chain: Action pinning, the Garnet pin manifest, workflow permissions and triggers.
// Offline. The live comparison with https://garnet.ai/pins.txt runs in .github/workflows/action-pins.yml.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { comparePins, parsePins, redirectAllowed, workflowPins } from "../scripts/check-action-pins.mjs";
import { ROOT } from "./lib/repo.mjs";

// The manifest as served on 2026-12-12 (FETCHED_AT and comments trimmed).
const LIVE = `# garnet-action-pin format=1
FORMAT=1
OK=1
REPO=garnet-org/action
RELEASE_TAG=v2.6.1
COMMIT_SHA=800806fc092862eab406a1e7fab048a3608cfbef
RELEASE_NAME=v2.6.1
uses: garnet-org/action@800806fc092862eab406a1e7fab048a3608cfbef  # GitHub Release v2.6.1
`;
const dir = join(ROOT, ".github", "workflows");
const workflows = Object.fromEntries(readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))
  .map((f) => [`.github/workflows/${f}`, readFileSync(join(dir, f), "utf8")]));
const pins = parsePins(LIVE);

test("pins.txt: the live format parses; malformed or unofficial manifests are refused", () => {
  assert.deepEqual(pins, { tag: "v2.6.1", sha: "800806fc092862eab406a1e7fab048a3608cfbef", problems: [] });
  const bad = (edit) => parsePins(LIVE.split("\n").map(edit).join("\n")).problems.length > 0;
  assert.ok(bad((l) => l.replace("OK=1", "OK=0")));
  assert.ok(bad((l) => l.replace("REPO=garnet-org/action", "REPO=attacker/action")));
  assert.ok(bad((l) => l.replace(/^COMMIT_SHA=.*/, "COMMIT_SHA=800806f")));
  assert.ok(bad((l) => l.replace("RELEASE_TAG=v2.6.1", "RELEASE_TAG=v2.7.0-rc.1")));
  assert.ok(bad((l) => l.replace("FORMAT=1", "FORMAT=2")));
  assert.ok(redirectAllowed("https://www.garnet.ai/pins.txt"));
  for (const loc of ["http://www.garnet.ai/pins.txt", "https://evil.example/pins.txt", "https://www.garnet.ai/other.txt", null]) assert.ok(!redirectAllowed(loc), loc);
});

test("every garnet-org/action use in this repository matches pins.txt by SHA and version comment", () => {
  assert.deepEqual(comparePins(pins, workflowPins(workflows)), []);
});

test("a proposal that does not match pins.txt is refused, whoever made it", () => {
  const sha = "800806fc092862eab406a1e7fab048a3608cfbef", other = "1111111111111111111111111111111111111111";
  const one = (line) => comparePins(pins, workflowPins({ "ci.yml": line }));
  assert.deepEqual(one(`      - uses: garnet-org/action@${sha} # v2.6.1`), []);
  assert.ok(one(`      - uses: garnet-org/action@${other} # v2.6.2`).length === 2, "newer tag not yet in pins.txt (Dependabot bump)");
  assert.ok(one(`      - uses: garnet-org/action@${sha} # v2.6.2`).length === 1, "comment drift");
  assert.ok(one("      - uses: garnet-org/action@v2.6.1").length === 2, "floating tag");
  assert.ok(one(`      - uses: garnet-org/action@${sha}`).length === 1, "missing version comment");
});

test("every Action in every workflow is pinned to a full commit SHA", () => {
  for (const [file, text] of Object.entries(workflows)) {
    for (const m of text.matchAll(/^\s*(?:-\s*)?uses:\s*([^\s#]+)/gm)) {
      if (m[1].startsWith("./")) continue;
      assert.match(m[1], /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, `${file}: ${m[1]}`);
    }
  }
});

test("workflows default to read-only tokens, avoid privileged PR triggers, and grant OIDC only to jobs that need it", () => {
  for (const [file, text] of Object.entries(workflows)) {
    assert.match(text, /^permissions:\n  contents: read\n/m, `${file}: top-level permissions must be contents: read`);
    assert.doesNotMatch(text, /pull_request_target|workflow_run:[\s\S]*pull_request_target/, `${file}: no pull_request_target`);
    assert.doesNotMatch(text, /\$\{\{\s*github\.event\.(pull_request|issue|comment|review)\.[a-z_.]*(title|body|head_ref|label)/, `${file}: untrusted PR text never interpolated`);
    for (const job of text.split(/\n(?=  [a-z][a-z-]*:\n)/).slice(1)) {
      const name = /^  ([a-z-]+):/.exec(job)[1];
      if (/id-token: write/.test(job))
        assert.ok(/garnet-org\/action@|attest-build-provenance@/.test(job), `${file}/${name}: id-token: write without OIDC use`);
    }
  }
});

test("where Garnet records a job, it runs right after checkout and before any setup, install or test", () => {
  for (const [file, text] of Object.entries(workflows)) {
    for (const job of text.split(/\n(?=  [a-z][a-z-]*:\n)/).slice(1)) {
      if (!/garnet-org\/action@/.test(job)) continue;
      const steps = [...job.matchAll(/^ {6}- (?:name: [^\n]+\n {8})?(uses|run):\s*([^\n]+)/gm)].map((m) => m[2]);
      assert.match(steps[0], /^actions\/checkout@/, `${file}: first step is checkout`);
      assert.match(steps[1], /^garnet-org\/action@/, `${file}: Garnet immediately after checkout`);
      assert.match(job, /permissions:\n {6}contents: read\n {6}id-token: write\n/, `${file}: job-level OIDC for Garnet`);
    }
  }
});
