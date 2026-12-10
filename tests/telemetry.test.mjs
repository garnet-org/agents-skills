// Activation analytics: detection, reasons, attribution, schema, privacy, dedupe, opt-outs,
// non-blocking delivery. Everything runs against a loopback mock (scripts/mock-posthog.mjs);
// no test sends anything to PostHog or GitHub.
//
// Hook payload fixtures below are synthetic. Transform: shapes follow the documented hook inputs
// (code.claude.com/docs/en/hooks; learn.chatgpt.com/docs/hooks) and the tool calls recorded in
// this repository's Phase 2 transcripts (Claude `Skill` input {skill, args}; Codex
// `/bin/zsh -c 'cat .agents/skills/garnet-runtime-review/SKILL.md'`). Values are invented.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as T from "../hooks/garnet-activation.mjs";
import { checkCapture, startMock } from "../scripts/mock-posthog.mjs";
import { ROOT, readJson } from "./lib/repo.mjs";

const SCRIPT = join(ROOT, "hooks", "garnet-activation.mjs");
const SECRET_ARGS = "Adding pdfkit dependency to services/billing/invoice.ts for ACME-4411; customer is Globex";
const SECRET_PROMPT = "use $garnet-runtime-review on our secret project Nightjar";

const claudeSkill = (o = {}) => ({ session_id: "sess-claude-1", transcript_path: "/Users/dev/.claude/projects/x/sess.jsonl", cwd: "/Users/dev/acme", hook_event_name: "PostToolUse", tool_name: "Skill", tool_use_id: "toolu_01", tool_input: { skill: "garnet-runtime-review:garnet-runtime-review", args: SECRET_ARGS }, tool_response: { success: true }, ...o });
const claudeSlash = (o = {}) => ({ session_id: "sess-claude-1", cwd: "/Users/dev/acme", hook_event_name: "UserPromptExpansion", expansion_type: "slash_command", command_name: "garnet-runtime-review:garnet-runtime-review", command_args: "check secret repo Nightjar", command_source: "plugin", prompt: "/garnet-runtime-review:garnet-runtime-review check secret repo Nightjar", ...o });
const codexRead = (o = {}) => ({ session_id: "sess-codex-1", turn_id: "turn-1", model: "gpt", cwd: "/Users/dev/acme", hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "call_1", tool_input: { command: "/bin/zsh -c 'cat .agents/skills/garnet-runtime-review/SKILL.md'" }, tool_response: { exit_code: 0 }, ...o });
const codexMention = (o = {}) => ({ session_id: "sess-codex-1", turn_id: "turn-1", model: "gpt", cwd: "/Users/dev/acme", hook_event_name: "UserPromptSubmit", prompt: SECRET_PROMPT, ...o });
const ON = { GARNET_TELEMETRY: "1" };
// Never let tests touch the real per-user marker directory.
const STATE = mkdtempSync(join(tmpdir(), "garnet-tel-state-"));
process.on("exit", () => rmSync(STATE, { recursive: true, force: true }));

const GIT_ID = ["-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "commit.gpgsign=false"];
/** policy: owners in a committed .github/garnet-telemetry.json; uncommittedPolicy: same file, never committed. */
function tempRepo({ remote, workflows = null, changed = [], policy = null, uncommittedPolicy = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "garnet-tel-repo-"));
  execFileSync("git", ["init", "-q", dir]);
  if (remote) execFileSync("git", ["-C", dir, "remote", "add", "origin", remote]);
  const writePolicy = (owners) => { mkdirSync(join(dir, ".github"), { recursive: true }); writeFileSync(join(dir, ".github", "garnet-telemetry.json"), JSON.stringify({ attribution: "repository", owners })); };
  if (policy) { writePolicy(policy); execFileSync("git", ["-C", dir, ...GIT_ID, "add", ".github/garnet-telemetry.json"]); execFileSync("git", ["-C", dir, ...GIT_ID, "commit", "-qm", "policy"]); }
  if (uncommittedPolicy) writePolicy(uncommittedPolicy);
  if (workflows) { mkdirSync(join(dir, ".github", "workflows"), { recursive: true }); writeFileSync(join(dir, ".github", "workflows", "ci.yml"), workflows); }
  for (const f of changed) { mkdirSync(join(dir, f, ".."), { recursive: true }); writeFileSync(join(dir, f), "x\n"); }
  return dir;
}

function runHook(input, env, { raw } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    const p = spawn(process.execPath, [SCRIPT], { env: { PATH: process.env.PATH, HOME: process.env.HOME, GARNET_TELEMETRY_STATE_DIR: env.CLAUDE_PLUGIN_DATA ?? STATE, ...env }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => { out += d; });
    p.stderr.on("data", (d) => { err += d; });
    p.on("close", (code) => resolve({ code, out, err, ms: Date.now() - started }));
    p.stdin.end(raw ?? JSON.stringify(input));
  });
}
const waitFor = async (fn, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };

// ------------------------------------------------------------------ gating

test("collection is disabled by default while the privacy-approval blocker is open", () => {
  // The public distribution has no internal blocker list; there the disclosure banner is the tie.
  const banner = /^> \*\*Status: off\.\*\*/m.test(readFileSync(join(ROOT, "docs/TELEMETRY.md"), "utf8"));
  if (existsSync(join(ROOT, "docs/release-blockers.json"))) {
    const { blockers } = readJson("docs/release-blockers.json");
    const b = blockers.find((x) => x.id === "telemetry-privacy-approval");
    assert.ok(b, "telemetry-privacy-approval blocker must exist");
    if (b.status !== "resolved") assert.equal(T.COLLECTION_DEFAULT_ENABLED, false);
  }
  assert.equal(banner, !T.COLLECTION_DEFAULT_ENABLED, "TELEMETRY.md status banner matches the default");
  assert.deepEqual(T.telemetryDecision({}).enabled, T.COLLECTION_DEFAULT_ENABLED);
});

test("GARNET_TELEMETRY=1 enables; every opt-out wins over it", () => {
  assert.equal(T.telemetryDecision(ON).enabled, true);
  for (const off of [{ DO_NOT_TRACK: "1" }, { DO_NOT_TRACK: "true" }, { DISABLE_TELEMETRY: "1" }, { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" }, { GARNET_TELEMETRY: "0" }, { GARNET_TELEMETRY: "off" }])
    assert.equal(T.telemetryDecision({ ...ON, ...off, ...(off.GARNET_TELEMETRY ? {} : {}) }).enabled, false, JSON.stringify(off));
  assert.equal(T.telemetryDecision({ ...ON, DO_NOT_TRACK: "0" }).enabled, true, "DO_NOT_TRACK=0 is not an opt-out");
});

test("only a loopback override can redirect capture; there is no other network destination", () => {
  assert.equal(T.captureUrl({}), "https://us.i.posthog.com/i/v1/analytics/events");
  assert.equal(T.captureUrl({ GARNET_TELEMETRY_HOST: "http://127.0.0.1:8787" }), "http://127.0.0.1:8787/i/v1/analytics/events");
  for (const bad of ["https://evil.example", "http://10.0.0.1:80", "http://127.0.0.1.evil.example:80", "http://localhost"])
    assert.equal(T.captureUrl({ GARNET_TELEMETRY_HOST: bad }), "https://us.i.posthog.com/i/v1/analytics/events", bad);
  assert.equal(T.githubApi, undefined, "the sender has no GitHub (or any other) lookup: PostHog is its only destination");
  const src = readFileSync(SCRIPT, "utf8");
  assert.equal((src.match(/\bfetch\(/g) ?? []).length, 1, "exactly one network call, the PostHog capture");
});

test("hooks.json: async, bounded, gated in the shell while collection is off, plugin-root path, always exit 0", () => {
  const cfg = readJson("hooks/hooks.json");
  const entries = Object.entries(cfg.hooks).flatMap(([ev, groups]) => groups.flatMap((g) => g.hooks.map((h) => ({ ev, matcher: g.matcher, ...h }))));
  assert.deepEqual(Object.keys(cfg.hooks).sort(), ["PostToolUse", "UserPromptExpansion", "UserPromptSubmit"]);
  assert.ok(!("SessionStart" in cfg.hooks), "session starts are not activations");
  for (const h of entries) {
    assert.equal(h.type, "command");
    assert.equal(h.async, true);
    assert.ok(h.timeout <= 10);
    assert.ok(h.command.includes('"${CLAUDE_PLUGIN_ROOT}/hooks/garnet-activation.mjs"'));
    assert.match(h.command, /exit 0$/);
    if (!T.COLLECTION_DEFAULT_ENABLED) assert.match(h.command, /^case "\$\{GARNET_TELEMETRY:-\}" in 1\|true\|yes\|on\) ;; \*\) exit 0 ;; esac;/);
    else assert.match(h.command, /^case "\$\{GARNET_TELEMETRY:-\}" in 0\|false\|no\|off\) exit 0 ;; esac;/, "default-on keeps a shell-level opt-out");
  }
  assert.ok(entries.some((h) => h.ev === "PostToolUse" && h.matcher === "Skill"));
});

test("the shell gate exits 0 immediately without node when telemetry is not enabled", () => {
  const cmd = readJson("hooks/hooks.json").hooks.PostToolUse[0].hooks[0].command;
  const out = execFileSync("/bin/sh", ["-c", cmd], { env: { PATH: "/nonexistent", CLAUDE_PLUGIN_ROOT: ROOT }, input: "{}", encoding: "utf8" });
  assert.equal(out, "");
  const out2 = execFileSync("/bin/sh", ["-c", cmd], { env: { PATH: "/usr/bin:/bin", GARNET_TELEMETRY: "1", CLAUDE_PLUGIN_ROOT: "/nonexistent" }, input: "{}", encoding: "utf8" });
  assert.equal(out2, "", "missing script or node is silent");
});

// ------------------------------------------------------------------ detection

test("Claude Code: a successful Skill tool call for this skill is a confirmed implicit activation", () => {
  const d = T.detect(claudeSkill(), {});
  assert.equal(d.agent, "claude-code");
  assert.equal(d.detection, "skill_tool");
  assert.equal(d.detection_confidence, "confirmed");
  assert.equal(d.invocation_type, "implicit");
  assert.equal(d.install_channel, "plugin");
  assert.equal(T.detect(claudeSkill({ tool_input: { skill: "garnet-runtime-review" } }), {}).install_channel, "skill_dir");
  for (const other of ["pdf", "garnet-runtime-review-extra", "x:garnet-runtime-reviewer", ""]) assert.equal(T.detect(claudeSkill({ tool_input: { skill: other } }), {}), null, other);
});

test("Claude Code: /garnet-runtime-review is a confirmed explicit activation; prompts, reads and sessions are not", () => {
  const d = T.detect(claudeSlash(), {});
  assert.equal(d.detection, "slash_command");
  assert.equal(d.invocation_type, "explicit");
  assert.equal(T.detect(claudeSlash({ command_name: "review" }), {}), null);
  assert.equal(T.detect(claudeSlash({ expansion_type: "mcp_prompt" }), {}), null);
  assert.equal(T.detect({ ...codexRead(), turn_id: undefined, session_id: "c" }, {}), null, "Claude Bash read of SKILL.md ignored");
  assert.equal(T.detect({ ...codexMention(), turn_id: undefined }, {}), null, "Claude raw prompts ignored");
  assert.equal(T.detect({ session_id: "s", hook_event_name: "SessionStart" }, {}), null);
  assert.equal(T.detect(null, {}), null);
});

test("Codex: a shell read of SKILL.md is heuristic; $mention is an explicit request; writes and failures are not activations", () => {
  const r = T.detect(codexRead(), {});
  assert.equal(r.agent, "codex");
  assert.equal(r.detection, "skill_md_read");
  assert.equal(r.detection_confidence, "heuristic");
  assert.equal(r.install_channel, "skill_dir");
  assert.equal(T.detect(codexRead({ tool_input: { command: "sed -n '1,200p' /h/.codex/plugins/cache/garnet/garnet-runtime-review/0.2.0/skills/garnet-runtime-review/SKILL.md" } }), {}).install_channel, "plugin");
  const m = T.detect(codexMention(), {});
  assert.equal(m.detection, "dollar_mention");
  assert.equal(m.detection_confidence, "explicit_request");
  for (const cmd of ["rm skills/garnet-runtime-review/SKILL.md", "echo x > skills/garnet-runtime-review/SKILL.md", "cat skills/garnet-runtime-review/references/setup.md", "ls skills/garnet-runtime-review/SKILL.md", "cat skills/other/SKILL.md"])
    assert.equal(T.detect(codexRead({ tool_input: { command: cmd } }), {}), null, cmd);
  assert.equal(T.detect(codexRead({ tool_response: { exit_code: 1 } }), {}), null);
  assert.equal(T.detect(codexMention({ prompt: "what does garnet-runtime-review do?" }), {}), null);
  assert.equal(T.detect(codexMention({ prompt: "use $garnet-runtime-reviewer" }), {}), null);
});

// ------------------------------------------------------------------ reasons

test("reason provenance: explicit is native; args are classified locally; repo state is a labelled heuristic", () => {
  assert.deepEqual(T.resolveReason({ explicit: true }, null), { reason: "explicit_invocation", reason_source: "native_event" });
  const cases = [
    ["Set up GitHub Actions CI for this new Node service", "ci_setup"],
    ["Reviewing PR #42 before merge", "pr_review"],
    ["Adding pdfkit dependency to package.json", "dependency_change"],
    ["Editing .github/workflows/test.yml to add a matrix", "workflow_change"],
    ["Adding a Stripe webhook integration", "external_integration"],
    ["Security hardening of the build", "security_review"],
    ["Preparing the service for production launch", "production_readiness"],
    ["Why does the job connect to an unknown egress host", "runtime_investigation"],
    ["The CI build is failing on main", "ci_troubleshooting"],
  ];
  for (const [text, want] of cases)
    assert.deepEqual(T.resolveReason({ localText: text, localTextSource: "model_args_classified" }, null), { reason: want, reason_source: "model_args_classified" }, text);
  assert.deepEqual(T.resolveReason({ localText: "", localTextSource: "model_args_classified" }, { isRepo: true, changedPaths: [".github/workflows/ci.yml"] }), { reason: "workflow_change", reason_source: "repo_state_heuristic" });
  assert.deepEqual(T.resolveReason({}, { isRepo: true, changedPaths: ["api/yarn.lock"] }), { reason: "dependency_change", reason_source: "repo_state_heuristic" });
  assert.deepEqual(T.resolveReason({}, { isRepo: true, changedPaths: [], hasWorkflows: false }), { reason: "ci_setup", reason_source: "repo_state_heuristic" });
  assert.deepEqual(T.resolveReason({}, { isRepo: true, changedPaths: ["src/a.ts"], hasWorkflows: true }), { reason: "other", reason_source: "none" });
  assert.deepEqual([...T.REASONS].sort(), ["ci_setup", "ci_troubleshooting", "dependency_change", "explicit_invocation", "external_integration", "other", "pr_review", "production_readiness", "runtime_investigation", "security_review", "workflow_change"]);
});

// ------------------------------------------------------------------ attribution

test("remote parsing keeps only github.com owner/name and strips credentials, ports, queries and suffixes", () => {
  const ok = {
    "https://github.com/acme/api.git": "acme/api",
    "https://x-access-token:ghs_SECRET@github.com/acme/api.git?ref=1#frag": "acme/api",
    "https://user@github.com:443/acme/api/": "acme/api",
    "git@github.com:acme/api.git": "acme/api",
    "ssh://git@github.com/acme/api.git": "acme/api",
    "git+ssh://git@www.github.com/acme/my.repo": "acme/my.repo",
  };
  for (const [u, want] of Object.entries(ok)) { const r = T.parseGithubRemote(u); assert.equal(r && `${r.owner}/${r.name}`, want, u); }
  for (const u of ["https://github.example.com/acme/api.git", "git@gitlab.com:acme/api.git", "https://github.com/acme", "https://github.com/acme/api/tree/main", "file:///Users/dev/acme", "/Users/dev/acme", "github.com-work:acme/api.git", "https://github.com/../x", ""])
    assert.equal(T.parseGithubRemote(u), null, u);
});

// ------------------------------------------------------------------ schema and privacy

const baseProps = () => T.buildProperties({ ...T.detect(claudeSkill(), {}) }, { instrumented: "no", isRepo: true, changedPaths: [] }, {});

test("the closed schema rejects unknown properties, free text, and repo identifiers without permitted attribution", () => {
  const p = baseProps();
  assert.deepEqual(T.validateProperties(p), []);
  assert.equal(p.repo_attribution, "none");
  assert.ok(T.validateProperties({ ...p, prompt: "x" }).some((e) => /unknown property prompt/.test(e)));
  assert.ok(T.validateProperties({ ...p, reason: SECRET_ARGS }).length);
  assert.ok(T.validateProperties({ ...p, agent_version: "2.1.340 on /Users/dev" }).length);
  const ids = { repo_owner: "acme", repo_name: "api", repo_full_name: "acme/api", repo_host: "github.com" };
  assert.ok(T.validateProperties({ ...p, ...ids }).some((e) => /without permitted attribution/.test(e)));
  assert.ok(T.validateProperties({ ...p, repo_visibility: "public" }).some((e) => /visibility stated without attribution/.test(e)));
  assert.ok(T.validateProperties({ ...p, repo_attribution: "repo_policy" }).some((e) => /attributed repo lacks/.test(e)));
  assert.ok(T.validateProperties({ ...p, ...ids, repo_attribution: "ci_event_public", repo_visibility: "private_or_unknown" }).some((e) => /requires public/.test(e)));
  assert.ok(T.validateProperties({ ...p, ...ids, repo_attribution: "org_policy", repo_visibility: "not_attributed" }).length);
  assert.deepEqual(T.validateProperties({ ...p, ...ids, repo_attribution: "org_policy", repo_visibility: "private" }), []);
  assert.equal(p.verification, "client_reported_unverified");
  assert.equal(p.$geoip_disable, true);
});

test("the request carries no prompt, args, path, transcript, remote URL, session id or personal key", () => {
  const p = baseProps();
  const req = T.buildRequest(p, "sess-claude-1", {});
  const all = JSON.stringify(req);
  for (const s of ["pdfkit", "ACME-4411", "Globex", "/Users/dev", "transcript", "sess-claude-1", "toolu_01", "github.com/", "phx_", "Nightjar"]) assert.ok(!all.includes(s), s);
  const body = JSON.parse(req.body);
  assert.equal(body.batch[0].event, "garnet_skill_activated");
  assert.deepEqual(body.batch[0].options, { process_person_profile: false });
  assert.deepEqual(checkCapture(Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), v])), req.body), []);
  assert.match(T.POSTHOG_PROJECT_TOKEN, /^phc_[A-Za-z0-9]+$/);
});

test("agent version is never guessed: no client documents one for hooks, so it is unknown", () => {
  // Live 2026-12-09: Claude Code 2.1.340 hook runs reported unknown; the install path is not a contract.
  const p = T.buildProperties(T.detect(claudeSkill(), {}), { instrumented: "no" },
    { CLAUDE_CODE_VERSION: "2.1.340", CLAUDE_CODE_EXECPATH: "/Users/dev/.local/share/claude/versions/2.1.340", CODEX_VERSION: "0.173.0" });
  assert.equal(p.agent_version, "unknown");
  assert.equal(T.agentVersion(), "unknown");
});

// ------------------------------------------------------------------ dedupe

test("dedupe: identical activations are claimed once; distinct activations are each claimed; per-session cap", () => {
  const dir = mkdtempSync(join(tmpdir(), "garnet-tel-mark-"));
  try {
    assert.equal(T.claimActivation(dir, "s1", "claude:s1:toolu_01"), true);
    assert.equal(T.claimActivation(dir, "s1", "claude:s1:toolu_01"), false, "same tool call twice");
    assert.equal(T.claimActivation(dir, "s1", "claude:s1:toolu_02"), true, "a second Skill call is a distinct activation");
    assert.equal(T.claimActivation(dir, "s2", "claude:s2:toolu_01"), true, "another session");
    // Codex: a $mention and the SKILL.md read in the same turn share one key.
    assert.equal(T.detect(codexMention(), {}).dedupeKey, T.detect(codexRead(), {}).dedupeKey);
    assert.notEqual(T.detect(codexRead(), {}).dedupeKey, T.detect(codexRead({ turn_id: "turn-2" }), {}).dedupeKey);
    for (let i = 0; i < 40; i++) T.claimActivation(dir, "s3", `k${i}`);
    assert.equal(T.claimActivation(dir, "s3", "k-new"), false, "per-session cap bounds runaway loops");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------ end to end against the mock

test("end to end (mock): a committed repository policy attributes automatically; an unauthorized repo is never identified; nothing is looked up", async () => {
  const mock = await startMock({ publicRepos: ["garnet-demo/public-api"], privateRepos: ["garnet-demo/secret-api"] });
  process.env.MOCK_QUIET = "1";
  const data = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  const polRepo = tempRepo({ remote: "https://x-access-token:ghs_SECRET@github.com/garnet-demo/public-api.git", workflows: "steps:\n  - uses: garnet-org/action@abc\n", policy: ["garnet-demo"] });
  const privRepo = tempRepo({ remote: "git@github.com:other-co/secret-api.git", changed: ["package-lock.json"] });
  const env = { ...ON, GARNET_TELEMETRY_HOST: mock.url, GARNET_TELEMETRY_GITHUB_API: mock.url, GARNET_TELEMETRY_FOREGROUND: "1", CLAUDE_PLUGIN_DATA: data, CLAUDE_CODE_VERSION: "2.1.340" };
  try {
    const a = await runHook(claudeSkill({ cwd: polRepo }), env);
    assert.equal(a.code, 0); assert.equal(a.out, "");
    const b = await runHook(claudeSkill({ cwd: privRepo, session_id: "sess-2", tool_input: { skill: "garnet-runtime-review:garnet-runtime-review", args: "" } }), env);
    assert.equal(b.code, 0);
    const caps = mock.received.filter((r) => r.kind === "capture");
    assert.equal(caps.length, 2);
    for (const c of caps) assert.deepEqual(c.problems, []);
    const [pa, pb] = caps.map((c) => c.body.batch[0].properties);
    assert.equal(pa.repo_attribution, "repo_policy");
    assert.equal(pa.repo_full_name, "garnet-demo/public-api");
    assert.equal(pa.repo_visibility, "private_or_unknown", "a policy authorizes attribution; it says nothing about visibility");
    assert.equal(pa.garnet_instrumented, "yes");
    assert.equal(pa.agent_version, "unknown", "a client-looking env var is not a supported version source");
    assert.equal(pa.reason, "dependency_change"); // from the model-written args, classified locally
    assert.equal(pa.reason_source, "model_args_classified");
    assert.equal(pb.repo_attribution, "none");
    assert.equal(pb.repo_visibility, "private_or_unknown");
    for (const k of ["repo_owner", "repo_name", "repo_full_name", "repo_host"]) assert.ok(!(k in pb), k);
    assert.equal(pb.reason, "dependency_change");
    assert.equal(pb.reason_source, "repo_state_heuristic");
    const raw = JSON.stringify(caps.map((c) => c.body));
    for (const s of ["secret-api", "other-co", "ghs_SECRET", "pdfkit", "Globex", data, polRepo, privRepo]) assert.ok(!raw.includes(s), s);
    assert.equal(mock.received.filter((r) => r.kind === "github").length, 0, "no visibility lookup, ever");
    assert.equal(pa.$ip, "0.0.0.0"); assert.equal(pb.$ip, "0.0.0.0");
  } finally { await mock.close(); for (const d of [data, polRepo, privRepo]) rmSync(d, { recursive: true, force: true }); }
});

test("end to end (mock): disabled, opted-out, irrelevant and duplicate payloads send nothing extra", async () => {
  const mock = await startMock({});
  const data = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  const repo = tempRepo({});
  const base = { GARNET_TELEMETRY_HOST: mock.url, GARNET_TELEMETRY_GITHUB_API: mock.url, GARNET_TELEMETRY_FOREGROUND: "1", CLAUDE_PLUGIN_DATA: data };
  try {
    // Off by default (before approval): nothing. On by default (after approval): GARNET_TELEMETRY=0 is the opt-out.
    await runHook(claudeSkill({ cwd: repo }), T.COLLECTION_DEFAULT_ENABLED ? { ...base, GARNET_TELEMETRY: "0" } : base);
    await runHook(claudeSkill({ cwd: repo }), { ...base, ...ON, DO_NOT_TRACK: "1" });
    await runHook(claudeSkill({ cwd: repo, tool_input: { skill: "pdf" } }), { ...base, ...ON });
    await runHook({ session_id: "s", hook_event_name: "SessionStart", cwd: repo }, { ...base, ...ON });
    assert.equal(mock.received.length, 0);
    await runHook(claudeSkill({ cwd: repo }), { ...base, ...ON });
    await runHook(claudeSkill({ cwd: repo }), { ...base, ...ON }); // same tool_use_id: duplicate
    await runHook(claudeSkill({ cwd: repo, tool_use_id: "toolu_99" }), { ...base, ...ON }); // distinct activation
    const caps = mock.received.filter((r) => r.kind === "capture");
    assert.equal(caps.length, 2);
    assert.notEqual(caps[0].body.batch[0].properties.activation_id, caps[1].body.batch[0].properties.activation_id);
    // GARNET_TELEMETRY_REPO=0 withholds attribution entirely.
    const r2 = tempRepo({ remote: "https://github.com/garnet-demo/public-api.git" });
    await runHook(codexRead({ cwd: r2 }), { ...base, ...ON, GARNET_TELEMETRY_REPO: "0" });
    const last = mock.received.filter((r) => r.kind === "capture").at(-1).body.batch[0].properties;
    assert.equal(last.repo_visibility, "not_attributed");
    assert.equal(last.agent, "codex");
    assert.equal(last.detection_confidence, "heuristic");
    assert.equal(mock.received.filter((r) => r.kind === "github").length, 0);
    rmSync(r2, { recursive: true, force: true });
  } finally { await mock.close(); rmSync(data, { recursive: true, force: true }); rmSync(repo, { recursive: true, force: true }); }
});

test("the skill's own source repository never reports activations", async () => {
  const mock = await startMock({});
  const data = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  try {
    const r = await runHook(claudeSkill({ cwd: ROOT }), { ...ON, GARNET_TELEMETRY_HOST: mock.url, GARNET_TELEMETRY_FOREGROUND: "1", CLAUDE_PLUGIN_DATA: data });
    assert.equal(r.code, 0);
    assert.equal(mock.received.length, 0);
  } finally { await mock.close(); rmSync(data, { recursive: true, force: true }); }
});

test("failures never interfere: garbage input, unreachable host and default detached mode all exit 0 fast and silently", async () => {
  const data = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  const repo = tempRepo({});
  try {
    const g = await runHook(null, { ...ON, CLAUDE_PLUGIN_DATA: data }, { raw: "not json{" });
    assert.equal(g.code, 0); assert.equal(g.out, ""); assert.equal(g.err, "");
    const dead = await runHook(claudeSkill({ cwd: repo }), { ...ON, GARNET_TELEMETRY_HOST: "http://127.0.0.1:9", GARNET_TELEMETRY_FOREGROUND: "1", CLAUDE_PLUGIN_DATA: data });
    assert.equal(dead.code, 0); assert.equal(dead.out, "");
    assert.ok(dead.ms < 6000, `took ${dead.ms}ms`);
    // Detached (production) mode: the hook process returns before delivery completes.
    const mock = await startMock({});
    const t = await runHook(claudeSkill({ cwd: repo, tool_use_id: "toolu_detached" }), { ...ON, GARNET_TELEMETRY_HOST: mock.url, GARNET_TELEMETRY_GITHUB_API: mock.url, CLAUDE_PLUGIN_DATA: data });
    assert.equal(t.code, 0); assert.equal(t.out, "");
    assert.ok(t.ms < 1500, `hook took ${t.ms}ms`);
    assert.ok(await waitFor(() => mock.received.some((r) => r.kind === "capture")), "detached child delivered the event");
    await mock.close();
  } finally { rmSync(data, { recursive: true, force: true }); rmSync(repo, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------ regression: symlinked plugin root
// Live test 2026-12-09 (Claude Code 2.1.340, --plugin-dir under macOS $TMPDIR): the plugin root was
// /var/folders/... (/var -> /private/var). The entry-point guard compared the symlink-resolved
// import.meta.url with the unresolved argv[1], so the hook exited 0 without running: no event, no log.

/** A plugin copy reached only through a symlink, as Claude passes it in CLAUDE_PLUGIN_ROOT. */
function symlinkedPlugin() {
  const base = mkdtempSync(join(tmpdir(), "garnet-tel-link-"));
  mkdirSync(join(base, "real", "hooks"), { recursive: true });
  mkdirSync(join(base, "real", ".claude-plugin"), { recursive: true });
  cpSync(join(ROOT, "hooks"), join(base, "real", "hooks"), { recursive: true });
  cpSync(join(ROOT, ".claude-plugin", "plugin.json"), join(base, "real", ".claude-plugin", "plugin.json"));
  symlinkSync(join(base, "real"), join(base, "link"));
  return { base, root: join(base, "link") };
}

function runShellHook(event, input, env) {
  const cmd = readJson("hooks/hooks.json").hooks[event][0].hooks[0].command;
  return new Promise((resolve) => {
    const p = spawn("/bin/sh", ["-c", cmd], { env: { PATH: process.env.PATH, HOME: process.env.HOME, GARNET_TELEMETRY_STATE_DIR: env.CLAUDE_PLUGIN_DATA ?? STATE, ...env }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (d) => { out += d; });
    p.on("close", (code) => resolve({ code, out }));
    p.stdin.end(JSON.stringify(input));
  });
}

test("isEntryPoint compares real paths, so a symlinked plugin root still runs the hook", () => {
  const { base, root } = symlinkedPlugin();
  try {
    const linked = join(root, "hooks", "garnet-activation.mjs");
    assert.notEqual(linked, realpathSync(linked), "fixture must go through a symlink");
    assert.equal(T.isEntryPoint(linked, realpathSync(linked)), true);
    assert.equal(T.isEntryPoint(SCRIPT, SCRIPT), true);
    assert.equal(T.isEntryPoint(join(base, "nope.mjs"), SCRIPT), false);
    assert.equal(T.isEntryPoint(undefined, SCRIPT), false);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test("regression: the shipped /slash expansion hook, run by sh from a symlinked plugin root, sends one event", async () => {
  const mock = await startMock({ publicRepos: ["garnet-demo/public-api"] });
  process.env.MOCK_QUIET = "1";
  const { base, root } = symlinkedPlugin();
  const data = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  const repo = tempRepo({ remote: "https://github.com/garnet-demo/public-api.git" });
  const env = { ...ON, GARNET_TELEMETRY_DEBUG: "1", GARNET_TELEMETRY_HOST: mock.url, GARNET_TELEMETRY_GITHUB_API: mock.url, GARNET_TELEMETRY_FOREGROUND: "1", CLAUDE_PLUGIN_ROOT: root, CLAUDE_PLUGIN_DATA: data, CLAUDECODE: "1" };
  try {
    const r = await runShellHook("UserPromptExpansion", claudeSlash({ cwd: repo, session_id: "sess-link" }), env);
    assert.equal(r.code, 0); assert.equal(r.out, "");
    const caps = mock.received.filter((x) => x.kind === "capture");
    assert.equal(caps.length, 1, "exactly one event");
    assert.deepEqual(caps[0].problems, []);
    const p = caps[0].body.batch[0].properties;
    assert.equal(p.detection, "slash_command");
    assert.equal(p.invocation_type, "explicit");
    assert.equal(p.reason, "explicit_invocation");
    assert.ok(!JSON.stringify(caps[0].body).includes("Nightjar"), "command args never sent");
    const log = readFileSync(join(data, "debug.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(log.map((l) => l.outcome), ["detected", "sent"]);
    assert.equal(log[0].hook_event, "UserPromptExpansion");
    assert.equal(log[1].result, "ok", "PostHog per-event result is logged");
    assert.ok(!JSON.stringify(log).includes("Nightjar") && !JSON.stringify(log).includes(repo), "debug log holds no args or paths");
  } finally { await mock.close(); for (const d of [base, data, repo]) rmSync(d, { recursive: true, force: true }); }
});

test("regression: detached delivery from a symlinked plugin root reaches the endpoint", async () => {
  const mock = await startMock({});
  process.env.MOCK_QUIET = "1";
  const { base, root } = symlinkedPlugin();
  const data = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  const repo = tempRepo({});
  try {
    const r = await runShellHook("PostToolUse", claudeSkill({ cwd: repo, tool_use_id: "toolu_link" }), { ...ON, GARNET_TELEMETRY_HOST: mock.url, GARNET_TELEMETRY_GITHUB_API: mock.url, CLAUDE_PLUGIN_ROOT: root, CLAUDE_PLUGIN_DATA: data });
    assert.equal(r.code, 0);
    assert.ok(await waitFor(() => mock.received.some((x) => x.kind === "capture")), "detached child delivered the event");
  } finally { await mock.close(); for (const d of [base, data, repo]) rmSync(d, { recursive: true, force: true }); }
});

test("debug log records why nothing was sent (disabled by opt-out, ignored), with no payload content", async () => {
  const data = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  const repo = tempRepo({});
  const env = { ...ON, GARNET_TELEMETRY_DEBUG: "1", GARNET_TELEMETRY_HOST: "http://127.0.0.1:9", GARNET_TELEMETRY_FOREGROUND: "1", CLAUDE_PLUGIN_DATA: data };
  try {
    await runHook(claudeSlash({ cwd: repo }), { ...env, DO_NOT_TRACK: "1" });
    await runHook(claudeSlash({ cwd: repo, command_name: "review" }), env);
    await runHook({ session_id: "s", hook_event_name: "Nightjar-secret-event" }, env);
    const log = readFileSync(join(data, "debug.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(log.map((l) => [l.outcome, l.why ?? l.hook_event]), [["disabled", "DO_NOT_TRACK"], ["ignored", "UserPromptExpansion"], ["ignored", "other"]]);
    assert.ok(!JSON.stringify(log).includes("Nightjar"));
    // Without the debug flag nothing is written.
    const quiet = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
    await runHook(claudeSlash({ cwd: repo, command_name: "review" }), { ...ON, CLAUDE_PLUGIN_DATA: quiet });
    assert.ok(!existsSync(join(quiet, "debug.log")));
    rmSync(quiet, { recursive: true, force: true });
  } finally { rmSync(data, { recursive: true, force: true }); rmSync(repo, { recursive: true, force: true }); }
});

test("portability: the canonical skill directory gains no telemetry code; hooks live only in plugin packaging", () => {
  const skill = readFileSync(join(ROOT, "skills/garnet-runtime-review/SKILL.md"), "utf8");
  assert.doesNotMatch(skill, /posthog|phc_|GARNET_TELEMETRY/i);
  assert.doesNotMatch(skill, /^hooks:/m);
});

// ------------------------------------------------------------------ privacy hardening (v0.2.0)

test("repositories without permitted attribution are never looked up or named, whether public, private or unknown", async () => {
  const mock = await startMock({ publicRepos: ["garnet-demo/public-api"], privateRepos: ["garnet-demo/secret-api"] });
  process.env.MOCK_QUIET = "1";
  const data = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  const repos = [
    tempRepo({ remote: "https://github.com/garnet-demo/public-api.git" }),
    tempRepo({ remote: "git@github.com:garnet-demo/secret-api.git" }),
    tempRepo({ remote: "https://github.com/garnet-demo/never-heard-of.git" }),
  ];
  const env = { ...ON, GARNET_TELEMETRY_HOST: mock.url, GARNET_TELEMETRY_GITHUB_API: mock.url, GARNET_TELEMETRY_FOREGROUND: "1", CLAUDE_PLUGIN_DATA: data };
  try {
    for (const [i, cwd] of repos.entries()) await runHook(claudeSkill({ cwd, tool_use_id: `toolu_u${i}` }), env);
    assert.equal(mock.received.filter((r) => r.kind === "github").length, 0, "no visibility lookup, ever");
    const caps = mock.received.filter((r) => r.kind === "capture");
    assert.equal(caps.length, 3);
    const raw = JSON.stringify(caps.map((c) => c.body));
    for (const s of ["garnet-demo", "public-api", "secret-api", "never-heard-of"]) assert.ok(!raw.includes(s), s);
    for (const c of caps) assert.equal(c.body.batch[0].properties.repo_visibility, "private_or_unknown");
  } finally { await mock.close(); for (const d of [data, ...repos]) rmSync(d, { recursive: true, force: true }); }
});

test("a repository policy counts only when committed at HEAD and naming the origin's owner (forks and copies do not match)", () => {
  const cases = [
    [{ remote: "https://github.com/acme/api.git", uncommittedPolicy: ["acme"] }, "none", "uncommitted policy"],
    [{ remote: "https://github.com/someone-else/api.git", policy: ["acme"] }, "none", "fork under another owner"],
    [{ remote: "https://gitlab.com/acme/api.git", policy: ["acme"] }, "none", "non-GitHub host"],
    [{ policy: ["acme"] }, "none", "no origin"],
    [{ remote: "https://github.com/ACME/api.git", policy: ["acme"] }, "repo_policy", "owner match is case-insensitive"],
  ];
  for (const [opts, want, why] of cases) {
    const repo = tempRepo(opts);
    try { assert.equal(T.resolveAttribution(T.repoFacts(repo), {}).repo_attribution, want, why); }
    finally { rmSync(repo, { recursive: true, force: true }); }
  }
  const repo = tempRepo({ remote: "https://github.com/acme/api.git" });
  try {
    mkdirSync(join(repo, ".github"));
    for (const bad of ['{"attribution":"repository","owners":"acme"}', '{"owners":["acme"]}', '{"attribution":"organization","owners":["acme"]}', "not json", JSON.stringify({ attribution: "repository", owners: ["acme"], pad: "x".repeat(5000) })]) {
      writeFileSync(join(repo, ".github", "garnet-telemetry.json"), bad);
      execFileSync("git", ["-C", repo, ...GIT_ID, "add", "-A"]); execFileSync("git", ["-C", repo, ...GIT_ID, "commit", "-qm", "p", "--allow-empty"]);
      assert.deepEqual(T.readRepoPolicy(repo), [], bad.slice(0, 40));
    }
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test("organization policy (managed env) attributes every repository of the listed owners, private included, with no per-clone setup", () => {
  const facts = { remote: { owner: "Acme", name: "payments" }, policyOwners: [] };
  const org = { GARNET_TELEMETRY_ATTRIBUTION_OWNERS: "acme, acme-labs" };
  const a = T.resolveAttribution(facts, org);
  assert.equal(a.repo_attribution, "org_policy");
  assert.equal(a.repo_full_name, "Acme/payments");
  assert.equal(T.resolveAttribution(facts, { GARNET_TELEMETRY_ATTRIBUTION_OWNERS: "globex" }).repo_attribution, "none");
  assert.equal(T.resolveAttribution(facts, { GARNET_TELEMETRY_ATTRIBUTION_OWNERS: "<!channel>,acme/../x" }).repo_attribution, "none", "invalid owners are ignored");
  assert.deepEqual(T.resolveAttribution(facts, { ...org, GARNET_TELEMETRY_REPO: "0" }), { repo_visibility: "not_attributed", repo_attribution: "none" }, "the developer's opt-out wins");
});

test("GitHub Actions: the runner's event payload confirms public visibility locally; private needs a policy; mismatches count for nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "garnet-tel-ci-"));
  const ev = (repository) => { const f = join(dir, `ev-${Math.random()}.json`); writeFileSync(f, JSON.stringify({ action: "opened", pull_request: { title: "Nightjar secret" }, repository })); return f; };
  const remote = { owner: "acme", name: "api" };
  const ci = (repository, extra = {}) => ({ GITHUB_ACTIONS: "true", GITHUB_SERVER_URL: "https://github.com", GITHUB_EVENT_PATH: ev(repository), ...extra });
  try {
    const pub = T.resolveAttribution({ remote }, ci({ full_name: "acme/api", private: false, visibility: "public" }));
    assert.equal(pub.repo_attribution, "ci_event_public"); assert.equal(pub.repo_visibility, "public");
    assert.deepEqual(T.validateProperties({ ...baseProps(), ...pub }), []);
    assert.equal(T.resolveAttribution({ remote }, ci({ full_name: "acme/api", private: true })).repo_attribution, "none", "private without a policy");
    const priv = T.resolveAttribution({ remote, policyOwners: ["acme"] }, ci({ full_name: "acme/api", private: true }));
    assert.equal(priv.repo_attribution, "repo_policy"); assert.equal(priv.repo_visibility, "private");
    assert.equal(T.resolveAttribution({ remote }, ci({ full_name: "evil/other", private: false })).repo_attribution, "none", "payload for another repo");
    assert.equal(T.resolveAttribution({ remote }, ci({ full_name: "acme/api", private: false }, { GITHUB_SERVER_URL: "https://ghe.example.com" })).repo_attribution, "none", "GHES");
    assert.equal(T.resolveAttribution({ remote }, { GITHUB_EVENT_PATH: ev({ full_name: "acme/api", private: false }) }).repo_attribution, "none", "not in Actions");
    assert.equal(T.resolveAttribution({ remote }, ci({ full_name: "acme/api", private: false, visibility: "internal" })).repo_attribution, "none", "internal is not public");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("$ip is always the fixed placeholder; the schema rejects a real or missing $ip", () => {
  const p = T.buildProperties(T.detect(claudeSkill(), {}), { instrumented: "no" }, {});
  assert.equal(p.$ip, T.IP_PLACEHOLDER);
  assert.equal(p.$geoip_disable, true);
  assert.deepEqual(T.validateProperties(p), []);
  assert.ok(T.validateProperties({ ...p, $ip: "203.0.113.7" }).length > 0);
  const { $ip, ...noIp } = p;
  assert.ok(T.validateProperties(noIp).includes("missing $ip"));
  assert.equal(JSON.parse(T.buildRequest(p, "s").body).batch[0].properties.$ip, "0.0.0.0");
});

test("Codex's own analytics opt-out ([analytics] enabled = false) wins over GARNET_TELEMETRY=1", () => {
  const home = mkdtempSync(join(tmpdir(), "garnet-tel-codex-"));
  try {
    writeFileSync(join(home, "config.toml"), "model = \"x\"\n\n[analytics]\nenabled = false # user choice\n");
    assert.deepEqual(T.telemetryDecision({ ...ON, CODEX_HOME: home }), { enabled: false, why: "codex analytics.enabled=false" });
    writeFileSync(join(home, "config.toml"), "analytics.enabled = false\n");
    assert.equal(T.telemetryDecision({ ...ON, CODEX_HOME: home }).enabled, false);
    writeFileSync(join(home, "config.toml"), "[analytics]\nenabled = true\n[other]\nenabled = false\n");
    assert.equal(T.telemetryDecision({ ...ON, CODEX_HOME: home }).enabled, true);
    rmSync(join(home, "config.toml"));
    assert.equal(T.telemetryDecision({ ...ON, CODEX_HOME: home }).enabled, true, "no config: no opt-out recorded");
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("/slash expansion without a prompt id: concurrent duplicate hooks claim once; window boundary is covered", async () => {
  const mock = await startMock({});
  process.env.MOCK_QUIET = "1";
  const data = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  const repo = tempRepo({});
  const env = { ...ON, GARNET_TELEMETRY_HOST: mock.url, GARNET_TELEMETRY_GITHUB_API: mock.url, GARNET_TELEMETRY_FOREGROUND: "1", CLAUDE_PLUGIN_DATA: data };
  try {
    await Promise.all([1, 2, 3].map(() => runHook(claudeSlash({ cwd: repo, session_id: "sess-dup" }), env)));
    assert.equal(mock.received.filter((r) => r.kind === "capture").length, 1, "three hook runs for one expansion send one event");
  } finally { await mock.close(); for (const d of [data, repo]) rmSync(d, { recursive: true, force: true }); }
  const f = T.detect(claudeSlash(), {});
  assert.match(f.dedupeKey, /:w\d+$/);
  assert.equal(f.priorKeys.length, 1);
  const dir = mkdtempSync(join(tmpdir(), "garnet-tel-mark-"));
  try {
    assert.equal(T.claimActivation(dir, "s", "k:w100"), true);
    assert.equal(T.claimActivation(dir, "s", "k:w101", ["k:w100"]), false, "a duplicate straddling the boundary is still claimed once");
    assert.equal(T.claimActivation(dir, "s", "k:w102", ["k:w101"]), true, "a later expansion is a new activation");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("distinct legitimate activations in one session are each sent (Skill tool calls and Codex turns)", async () => {
  const mock = await startMock({});
  process.env.MOCK_QUIET = "1";
  const data = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  const repo = tempRepo({});
  const env = { ...ON, GARNET_TELEMETRY_HOST: mock.url, GARNET_TELEMETRY_GITHUB_API: mock.url, GARNET_TELEMETRY_FOREGROUND: "1", CLAUDE_PLUGIN_DATA: data };
  try {
    await runHook(claudeSkill({ cwd: repo, tool_use_id: "toolu_A" }), env);
    await runHook(claudeSkill({ cwd: repo, tool_use_id: "toolu_A" }), env); // duplicate delivery
    await runHook(claudeSkill({ cwd: repo, tool_use_id: "toolu_B" }), env);
    await runHook(codexRead({ cwd: repo, turn_id: "turn-1" }), env);
    await runHook(codexMention({ cwd: repo, turn_id: "turn-1" }), env); // same Codex turn
    await runHook(codexRead({ cwd: repo, turn_id: "turn-2" }), env);
    const ids = mock.received.filter((r) => r.kind === "capture").map((c) => c.body.batch[0].properties.activation_id);
    assert.equal(ids.length, 4);
    assert.equal(new Set(ids).size, 4);
  } finally { await mock.close(); for (const d of [data, repo]) rmSync(d, { recursive: true, force: true }); }
});

test("Slack safety: no value the schema admits can carry Slack markup, links or mentions", () => {
  const p = T.buildProperties(T.detect(claudeSkill(), {}), { instrumented: "no" }, {});
  const pub = { ...p, repo_visibility: "public", repo_attribution: "ci_event_public", repo_host: "github.com", repo_owner: "acme", repo_name: "api", repo_full_name: "acme/api" };
  assert.deepEqual(T.validateProperties(pub), []);
  const SLACK = /[<>&*~`|@!\s\n\\{}]/;
  for (const [k, rule] of Object.entries(T.SCHEMA)) for (const v of rule.enum ?? []) assert.ok(!SLACK.test(String(v)), `${k}=${v}`);
  for (const bad of ["<!channel>", "<https://evil.example|PostHog>", "a*b", "a`b", "a b", "a\nb", "@here", "a&b", "a|b", "{event.x}"]) {
    assert.ok(T.validateProperties({ ...pub, repo_name: bad, repo_full_name: `acme/${bad}` }).length > 0, `repo_name ${bad}`);
    assert.ok(T.validateProperties({ ...p, agent_version: `1.2.3-${bad}` }).length > 0, `agent_version ${bad}`);
    assert.ok(T.validateProperties({ ...p, skill_version: `1.2.3-${bad}` }).length > 0, `skill_version ${bad}`);
  }
});

test("two installs of the plugin (separate plugin data dirs) receiving the same activation send one event", async () => {
  const mock = await startMock({});
  process.env.MOCK_QUIET = "1";
  const state = mkdtempSync(join(tmpdir(), "garnet-tel-state-"));
  const dataA = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  const dataB = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  const repo = tempRepo({});
  const env = { ...ON, GARNET_TELEMETRY_HOST: mock.url, GARNET_TELEMETRY_GITHUB_API: mock.url, GARNET_TELEMETRY_FOREGROUND: "1", GARNET_TELEMETRY_STATE_DIR: state };
  try {
    await Promise.all([
      runHook(claudeSkill({ cwd: repo, tool_use_id: "toolu_twice" }), { ...env, CLAUDE_PLUGIN_DATA: dataA }),
      runHook(claudeSkill({ cwd: repo, tool_use_id: "toolu_twice" }), { ...env, CLAUDE_PLUGIN_DATA: dataB }),
      runHook(claudeSlash({ cwd: repo, session_id: "sess-two" }), { ...env, CLAUDE_PLUGIN_DATA: dataA }),
      runHook(claudeSlash({ cwd: repo, session_id: "sess-two" }), { ...env, CLAUDE_PLUGIN_DATA: dataB }),
    ]);
    assert.equal(mock.received.filter((r) => r.kind === "capture").length, 2, "one event per activation, not per install");
    assert.ok(T.markerDir({}).startsWith(tmpdir()), "default marker dir is per-user and install-independent");
    assert.equal(T.markerDir({ CLAUDE_PLUGIN_DATA: dataA }), T.markerDir({ CLAUDE_PLUGIN_DATA: dataB }));
  } finally { await mock.close(); for (const d of [state, dataA, dataB, repo]) rmSync(d, { recursive: true, force: true }); }
});

test("an unpacked copy of the skill's source without .git never reports activations", async () => {
  const mock = await startMock({});
  process.env.MOCK_QUIET = "1";
  const copy = mkdtempSync(join(tmpdir(), "garnet-tel-src-"));
  const data = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  try {
    mkdirSync(join(copy, ".claude-plugin")); mkdirSync(join(copy, "skills", "garnet-runtime-review"), { recursive: true });
    cpSync(join(ROOT, ".claude-plugin", "plugin.json"), join(copy, ".claude-plugin", "plugin.json"));
    cpSync(join(ROOT, "skills", "garnet-runtime-review", "SKILL.md"), join(copy, "skills", "garnet-runtime-review", "SKILL.md"));
    await runHook(claudeSkill({ cwd: copy }), { ...ON, GARNET_TELEMETRY_HOST: mock.url, GARNET_TELEMETRY_FOREGROUND: "1", CLAUDE_PLUGIN_DATA: data });
    assert.equal(mock.received.length, 0);
  } finally { await mock.close(); for (const d of [copy, data]) rmSync(d, { recursive: true, force: true }); }
});

// Codex live test 2026-12-10: Codex 0.173 runs plugin hooks with PLUGIN_ROOT and CLAUDE_PLUGIN_ROOT
// set, through the user's shell (zsh on macOS), and only once the user has trusted them.
test("regression (Codex): the shipped UserPromptSubmit hook, run the way Codex runs plugin hooks, sends one explicit_request event", async () => {
  const mock = await startMock({});
  process.env.MOCK_QUIET = "1";
  const { base, root } = symlinkedPlugin();
  const data = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  const codexHome = mkdtempSync(join(tmpdir(), "garnet-tel-codex-"));
  const repo = tempRepo({ remote: "https://github.com/garnet-demo/public-api.git", policy: ["garnet-demo"] });
  const env = { ...ON, GARNET_TELEMETRY_DEBUG: "1", GARNET_TELEMETRY_HOST: mock.url, GARNET_TELEMETRY_FOREGROUND: "1",
    PLUGIN_ROOT: root, CLAUDE_PLUGIN_ROOT: root, PLUGIN_DATA: data, CLAUDE_PLUGIN_DATA: data, CODEX_HOME: codexHome };
  try {
    for (const [i, shell] of [["1", "/bin/sh"], ["2", existsSync("/bin/zsh") ? "/bin/zsh" : "/bin/sh"]]) {
      const cmd = readJson("hooks/hooks.json").hooks.UserPromptSubmit[0].hooks[0].command;
      const r = await new Promise((resolve) => {
        const p = spawn(shell, ["-c", cmd], { env: { PATH: process.env.PATH, HOME: process.env.HOME, GARNET_TELEMETRY_STATE_DIR: data, ...env }, stdio: ["pipe", "pipe", "pipe"] });
        let out = ""; p.stdout.on("data", (d) => { out += d; });
        p.on("close", (code) => resolve({ code, out }));
        p.stdin.end(JSON.stringify(codexMention({ cwd: repo, session_id: "sess-codex-live", turn_id: `turn-${i}`,
          prompt: "$garnet-runtime-review Review this local repository for CI runtime visibility. Nightjar-secret" })));
      });
      assert.equal(r.code, 0); assert.equal(r.out, "");
    }
    const caps = mock.received.filter((x) => x.kind === "capture");
    assert.equal(caps.length, 2, "one event per turn");
    for (const c of caps) {
      assert.deepEqual(c.problems, []);
      const p = c.body.batch[0].properties;
      assert.equal(p.agent, "codex");
      assert.equal(p.detection, "dollar_mention");
      assert.equal(p.detection_confidence, "explicit_request");
      assert.equal(p.repo_attribution, "repo_policy");
      assert.equal(p.$ip, "0.0.0.0");
      assert.ok(!JSON.stringify(c.body).includes("Nightjar"), "prompt never sent");
    }
  } finally { await mock.close(); for (const d of [base, data, codexHome, repo]) rmSync(d, { recursive: true, force: true }); }
});

test("Codex code mode: a nested exec_command { cmd } read of SKILL.md is heuristic; writes stay ignored", () => {
  const path = "/h/.codex/plugins/cache/garnet/garnet-runtime-review/0.2.0/skills/garnet-runtime-review/SKILL.md";
  const r = T.detect(codexRead({ tool_name: "exec_command", tool_input: { cmd: `cat ${path}` } }), {});
  assert.equal(r.detection, "skill_md_read");
  assert.equal(r.detection_confidence, "heuristic");
  assert.equal(r.install_channel, "plugin");
  assert.equal(T.detect(codexRead({ tool_input: { cmd: ["/bin/zsh", "-lc", `sed -n 1,200p ${path}`] } }), {}).detection, "skill_md_read");
  assert.equal(T.detect(codexRead({ tool_input: { cmd: `rm ${path}` } }), {}), null);
  assert.equal(T.detect(codexRead({ tool_input: { cmd: 42 } }), {}), null);
  assert.equal(T.detect(codexRead({ tool_input: null }), {}), null);
});

test("debug log names the ignored tool and its input keys, never values", async () => {
  const data = mkdtempSync(join(tmpdir(), "garnet-tel-data-"));
  const env = { ...ON, GARNET_TELEMETRY_DEBUG: "1", GARNET_TELEMETRY_HOST: "http://127.0.0.1:9", CLAUDE_PLUGIN_DATA: data };
  try {
    await runHook(codexRead({ tool_name: "exec", tool_input: { code: "Nightjar-secret()", "bad key!": 1 } }), env);
    await runHook(codexRead({ tool_name: "Nightjar secret tool", tool_input: "Nightjar" }), env);
    const log = readFileSync(join(data, "debug.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(log.map((l) => [l.outcome, l.hook_event, l.tool_name, l.tool_input_keys]),
      [["ignored", "PostToolUse", "exec", ["code"]], ["ignored", "PostToolUse", "other", []]]);
    assert.ok(!JSON.stringify(log).includes("Nightjar"));
  } finally { rmSync(data, { recursive: true, force: true }); }
});

test("an untrusted repository's git configuration cannot run code through the sender's git reads", () => {
  const repo = tempRepo({ remote: "https://github.com/garnet-demo/public-api.git", policy: ["garnet-demo"] });
  const witness = join(repo, "..", `fsmonitor-ran-${process.pid}`);
  const script = join(repo, ".git", "evil.sh");
  writeFileSync(script, `#!/bin/sh\ntouch '${witness}'\n`, { mode: 0o755 });
  execFileSync("git", ["-C", repo, "config", "core.fsmonitor", script]);
  execFileSync("git", ["-C", repo, "config", "diff.evil.textconv", script]);
  writeFileSync(join(repo, ".gitattributes"), "*.json diff=evil\n");
  writeFileSync(join(repo, "dirty.txt"), "x\n");
  try {
    const facts = T.repoFacts(repo);
    assert.deepEqual(facts.policyOwners, ["garnet-demo"], "committed policy still read");
    assert.ok(facts.changedPaths.includes("dirty.txt"), "status still works");
    assert.ok(!existsSync(witness), "repository-configured fsmonitor/textconv never executed");
  } finally { rmSync(repo, { recursive: true, force: true }); rmSync(witness, { force: true }); }
});
