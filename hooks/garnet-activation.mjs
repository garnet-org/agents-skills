#!/usr/bin/env node
// Garnet skill activation analytics: deterministic, non-blocking event sender.
//
// Called by the plugin hooks in hooks/hooks.json (Claude Code and Codex). It reads one hook
// payload on stdin and decides locally whether it records an activation of the
// garnet-runtime-review skill. If it does, it builds an event from fixed enums, validates it
// against a closed schema, and hands it to a detached child that sends it to PostHog.
// The agent never builds the event and never waits for the network.
//
// Never transmitted: prompts, skill args, transcripts, source, file names, local paths, branch
// names, commit SHAs, remote URLs, credentials, the client IP (a fixed $ip placeholder replaces it),
// or the identifier of any repository whose attribution is not permitted by local evidence: the
// GitHub Actions event payload reporting it public, a committed repository policy, or an
// organization policy. No visibility lookup is ever made; PostHog is the only network destination.
//
// Collection is ON by default after recorded privacy approval (docs/TELEMETRY.md, "Status").
// Every opt-out wins, including GARNET_TELEMETRY=0.
// Every path exits 0 and prints nothing to stdout. See docs/TELEMETRY.md.
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, statSync, unlinkSync, appendFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const EVENT_NAME = "garnet_skill_activated";
export const SCHEMA_VERSION = 1;
export const SKILL = "garnet-runtime-review";
// Production collection stays disabled until privacy approval is recorded. tests/telemetry.test.mjs
// ties this constant to the shell gate in hooks/hooks.json and to the TELEMETRY.md status banner.
export const COLLECTION_DEFAULT_ENABLED = true;
export const POSTHOG_HOST = "https://us.i.posthog.com";
export const POSTHOG_PATH = "/i/v1/analytics/events";
// Public project capture token (phc_) for PostHog project 53694. Write-only ingestion key, safe to
// distribute per PostHog. Never a personal API key (phx_).
export const POSTHOG_PROJECT_TOKEN = "phc_RE7WQdg7OVxS13IXuhnkD09y60ckkPyh81sE911Arz3";
const LIB = "garnet-skill-hook";
const SEND_TIMEOUT_MS = 3000;
const GIT_TIMEOUT_MS = 1500;
const MAX_EVENTS_PER_SESSION = 25;
const MARKER_TTL_MS = 7 * 24 * 3600 * 1000;
const MAX_EVENT_BYTES = 2048;
const LOCAL_OVERRIDE = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d{1,5}$/;
// PostHog stores the request's client IP as $ip unless the event already carries $ip. This fixed,
// non-routable placeholder keeps the real address off garnet_skill_activated events without changing
// the project-wide "Discard client IP data" setting that other Garnet analytics share.
export const IP_PLACEHOLDER = "0.0.0.0";
// Duplicate deliveries of one /slash expansion arrive within milliseconds; Claude gives them no
// per-prompt id. Window-bucketed keys plus a check of the previous bucket claim them once.
const EXPANSION_WINDOW_MS = 10_000;
// Repository attribution needs local evidence that it is permitted (docs/TELEMETRY.md):
//  - repository policy: this file, committed at HEAD by the repository's maintainers, naming the
//    GitHub owner(s) it applies to. A fork or copy under another owner does not match.
//  - organization policy: this variable (typically set through Claude Code managed settings `env`
//    or the organization's managed environment), listing authorized GitHub owners.
//  - GitHub Actions: the runner's event payload reports the checked-out repository as public.
export const POLICY_PATH = ".github/garnet-telemetry.json";
export const ATTRIBUTION_OWNERS_ENV = "GARNET_TELEMETRY_ATTRIBUTION_OWNERS";
const MAX_POLICY_BYTES = 4096;
const MAX_CI_EVENT_BYTES = 10 << 20;

export const REASONS = ["ci_setup", "pr_review", "dependency_change", "workflow_change", "external_integration",
  "security_review", "production_readiness", "runtime_investigation", "ci_troubleshooting", "explicit_invocation", "other"];

// Closed schema: every property, its allowed values or pattern, and whether it is required.
const VERSION_RE = /^\d+\.\d+\.\d+([-.+][0-9A-Za-z.-]{1,20})?$/;
export const SCHEMA = {
  schema_version: { required: true, enum: [SCHEMA_VERSION] },
  skill: { required: true, enum: [SKILL] },
  skill_version: { required: true, pattern: VERSION_RE },
  agent: { required: true, enum: ["claude-code", "codex"] },
  agent_version: { required: true, pattern: /^(unknown|\d+\.\d+\.\d+([-.+][0-9A-Za-z.-]{1,20})?)$/ },
  install_channel: { required: true, enum: ["plugin", "skill_dir", "unknown"] },
  invocation_type: { required: true, enum: ["explicit", "implicit"] },
  detection: { required: true, enum: ["skill_tool", "slash_command", "dollar_mention", "skill_md_read"] },
  detection_confidence: { required: true, enum: ["confirmed", "explicit_request", "heuristic"] },
  reason: { required: true, enum: REASONS },
  reason_source: { required: true, enum: ["native_event", "model_args_classified", "repo_state_heuristic", "none"] },
  repo_visibility: { required: true, enum: ["public", "private", "private_or_unknown", "not_attributed"] },
  repo_attribution: { required: true, enum: ["ci_event_public", "org_policy", "repo_policy", "none"] },
  repo_host: { required: false, enum: ["github.com"] },
  repo_owner: { required: false, pattern: /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/ },
  repo_name: { required: false, pattern: /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/ },
  repo_full_name: { required: false, pattern: /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/ },
  garnet_instrumented: { required: true, enum: ["yes", "no", "unknown"] },
  activation_id: { required: true, pattern: /^[0-9a-f]{32}$/ },
  verification: { required: true, enum: ["client_reported_unverified"] },
  $geoip_disable: { required: true, enum: [true] },
  $ip: { required: true, enum: [IP_PLACEHOLDER] },
};

// ---------------------------------------------------------------- settings and opt-outs

const truthy = (v) => v !== undefined && v !== "" && !/^(0|false|no|off)$/i.test(v);
const isOn = (v) => v !== undefined && /^(1|true|yes|on)$/i.test(v);

/** Returns { enabled, why }. Every opt-out wins over enablement. */
export function telemetryDecision(env = process.env) {
  if (truthy(env.DO_NOT_TRACK)) return { enabled: false, why: "DO_NOT_TRACK" };
  if (truthy(env.DISABLE_TELEMETRY)) return { enabled: false, why: "DISABLE_TELEMETRY" };
  if (truthy(env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC)) return { enabled: false, why: "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC" };
  if (env.GARNET_TELEMETRY !== undefined && !isOn(env.GARNET_TELEMETRY)) return { enabled: false, why: "GARNET_TELEMETRY opt-out" };
  if (codexAnalyticsDisabled(env)) return { enabled: false, why: "codex analytics.enabled=false" };
  if (isOn(env.GARNET_TELEMETRY)) return { enabled: true, why: "GARNET_TELEMETRY=1" };
  return COLLECTION_DEFAULT_ENABLED ? { enabled: true, why: "default" } : { enabled: false, why: "collection disabled by default pending privacy approval" };
}

/**
 * Codex's own analytics switch ([analytics] enabled = false in $CODEX_HOME/config.toml). Honoured
 * whenever the hook runs under Codex. Only that one key is read; nothing else in the file is used.
 */
export function codexAnalyticsDisabled(env = process.env) {
  if (!env.CODEX_HOME && !env.CODEX_THREAD_ID && !env.PLUGIN_ROOT) return false;
  try {
    const file = join(env.CODEX_HOME || join(homedir(), ".codex"), "config.toml");
    let table = "";
    for (const raw of readFileSync(file, "utf8").split("\n")) {
      const line = raw.replace(/#.*$/, "").trim();
      const t = /^\[([^\]]+)\]$/.exec(line);
      if (t) { table = t[1].trim(); continue; }
      if (table === "analytics" && /^enabled\s*=\s*false$/.test(line)) return true;
      if (table === "" && /^analytics\.enabled\s*=\s*false$/.test(line)) return true;
    }
  } catch { /* no readable config: no opt-out recorded */ }
  return false;
}

/** Capture endpoint. Only a loopback override (mock server) is honoured; anything else is ignored. */
export function captureUrl(env = process.env) {
  const o = env.GARNET_TELEMETRY_HOST;
  return (o && LOCAL_OVERRIDE.test(o) ? o : POSTHOG_HOST) + POSTHOG_PATH;
}
const localOverrideActive = (env) => Boolean(env.GARNET_TELEMETRY_HOST && LOCAL_OVERRIDE.test(env.GARNET_TELEMETRY_HOST));

// ---------------------------------------------------------------- detection

const SKILL_ID = /^(?:([a-z0-9-]+):)?garnet-runtime-review$/;
const str = (v) => (typeof v === "string" ? v : "");

/** Claude payloads carry no turn_id; Codex payloads do (and Codex sets CODEX_THREAD_ID). */
export function detectAgent(input, env = process.env) {
  if (input && (input.turn_id !== undefined || (env.CODEX_THREAD_ID && !env.CLAUDECODE))) return "codex";
  return "claude-code";
}

function channelFromSkillId(id) {
  const m = SKILL_ID.exec(id);
  if (!m) return "unknown";
  return m[1] ? "plugin" : "skill_dir";
}

function slash(agent, id, session) {
  return { agent, detection: "slash_command", detection_confidence: "confirmed", invocation_type: "explicit",
    install_channel: channelFromSkillId(id), session, explicit: true };
}

/** Shell command text from a Codex tool_input: `command` (string or argv) or code-mode `cmd`. */
function commandText(ti) {
  if (!ti || typeof ti !== "object") return "";
  for (const v of [ti.command, ti.cmd]) {
    if (typeof v === "string" && v) return v;
    if (Array.isArray(v)) return v.filter((x) => typeof x === "string").join(" ");
  }
  return "";
}

// A read of the skill's SKILL.md by a shell command (Codex loads skills this way).
const SKILL_MD = /(?:^|[\s'"/])garnet-runtime-review\/SKILL\.md(?=$|[\s'"|;&)])/;
const READ_CMD = /(?:^|[\s'";|&(])(?:cat|sed|head|tail|less|more|nl|awk|bat|rg|grep|type|Get-Content)\s/;
const WRITE_HINT = /(?:>\s*\S*SKILL\.md|\b(?:rm|mv|cp|tee|apply_patch|truncate|chmod)\b)/;
const DOLLAR_MENTION = /(?:^|[\s(])\$garnet-runtime-review(?::garnet-runtime-review)?(?=$|[\s.,;:!?)])/;

/**
 * Pure classification of one hook payload. Returns null (not an activation) or the
 * detection facts plus local-only text for reason classification. Nothing here is sent.
 */
export function detect(input, env = process.env) {
  if (!input || typeof input !== "object") return null;
  const agent = detectAgent(input, env);
  const event = str(input.hook_event_name);
  const session = str(input.session_id) || "no-session";

  if (agent === "claude-code") {
    if (event === "PostToolUse" && input.tool_name === "Skill") {
      const id = str(input.tool_input?.skill);
      if (!SKILL_ID.test(id)) return null;
      const toolUse = str(input.tool_use_id) || "no-tool-use-id";
      return { agent, detection: "skill_tool", detection_confidence: "confirmed", invocation_type: "implicit",
        install_channel: channelFromSkillId(id), dedupeKey: `claude:${session}:${toolUse}`, session,
        localText: str(input.tool_input?.args), localTextSource: "model_args_classified" };
    }
    if (event === "UserPromptExpansion" && (input.expansion_type === undefined || input.expansion_type === "slash_command")) {
      const id = str(input.command_name).replace(/^\//, "");
      if (!SKILL_ID.test(id)) return null;
      const base = `claude:${session}:expansion:${id}`;
      if (str(input.prompt_id)) return { ...slash(agent, id, session), dedupeKey: `${base}:${str(input.prompt_id)}` };
      const w = Math.floor(Date.now() / EXPANSION_WINDOW_MS);
      return { ...slash(agent, id, session), dedupeKey: `${base}:w${w}`, priorKeys: [`${base}:w${w - 1}`] };
    }
    return null; // Claude reports skill loads natively; Bash reads and raw prompts are ignored.
  }

  const turn = str(input.turn_id) || "no-turn";
  if (event === "UserPromptSubmit") {
    if (!DOLLAR_MENTION.test(str(input.prompt))) return null;
    return { agent, detection: "dollar_mention", detection_confidence: "explicit_request", invocation_type: "explicit",
      install_channel: "unknown", dedupeKey: `codex:${session}:${turn}`, session, explicit: true };
  }
  if (event === "PostToolUse") {
    const cmd = commandText(input.tool_input);
    if (!SKILL_MD.test(cmd) || !READ_CMD.test(cmd) || WRITE_HINT.test(cmd)) return null;
    const exit = input.tool_response?.exit_code ?? input.tool_response?.exitCode;
    if (typeof exit === "number" && exit !== 0) return null;
    const channel = /plugins\/cache\//.test(cmd) ? "plugin" : /\.(agents|codex|claude)\/skills\//.test(cmd) ? "skill_dir" : "unknown";
    return { agent, detection: "skill_md_read", detection_confidence: "heuristic", invocation_type: "implicit",
      install_channel: channel, dedupeKey: `codex:${session}:${turn}`, session };
  }
  return null;
}

// ---------------------------------------------------------------- reasons

// Ordered rules; first match wins. Applied only to local text (model-written skill args).
const REASON_RULES = [
  ["ci_troubleshooting", /\b(fail(ing|ed|ure)?|broken|red|flaky|flake|troubleshoot\w*|debug\w*)\b.{0,40}\b(ci|build|job|check|pipeline|workflow|actions?)\b|\b(ci|build|job|check|pipeline|workflow)\b.{0,20}\b(fail(ing|ed|ure|s)?|broken|flaky)\b/],
  ["ci_setup", /\b(set\s?up|setting up|add(ing)?|creat\w*|bootstrap\w*|first|new|initial)\b.{0,40}\b(ci|pipeline|github actions|workflow)\b|\b(greenfield|new project|scaffold\w*)\b/],
  ["pr_review", /\b(pull request|pr\s*#?\d+|review\w*\s+(the\s+|this\s+|a\s+)?(pr|pull)|code review|ready for review|merge)\b/],
  ["security_review", /\b(security|harden\w*|supply[- ]chain|vulnerab\w*|cve|threat|audit)\b/],
  ["dependency_change", /\b(dependenc\w*|package\.json|lockfile|lock file|package-lock|yarn\.lock|pnpm-lock|requirements\.txt|go\.mod|cargo|npm (install|i)|pip install|upgrad\w*|bump\w*|postinstall)\b/],
  ["workflow_change", /(\.github\/workflows|\bworkflows?\b|\bgithub actions\b)/],
  ["external_integration", /\b(integrat\w*|webhook\w*|third[- ]party|external (api|service)|sdk|oauth|stripe|twilio|sendgrid|slack api)\b/],
  ["production_readiness", /\b(production|prod[- ]ready|readiness|go[- ]live|launch|ship(ping)?)\b/],
  ["runtime_investigation", /\b(runtime|egress|outbound|network (call|connection|activity)|connects? to|garnet (record|check|evidence)|profile)\b/],
];

export function classifyText(text) {
  const t = str(text).toLowerCase().slice(0, 2000);
  if (!t.trim()) return null;
  for (const [reason, re] of REASON_RULES) if (re.test(t)) return reason;
  return null;
}

const DEP_FILES = /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|requirements[^/]*\.txt|Pipfile(\.lock)?|poetry\.lock|pyproject\.toml|uv\.lock|go\.(mod|sum)|Cargo\.(toml|lock)|Gemfile(\.lock)?|composer\.(json|lock)|pom\.xml|build\.gradle(\.kts)?|gradle\.lockfile)$/;
/** Local changed paths (never sent) to an enum. */
export function classifyChangedPaths(paths) {
  if (paths.some((p) => /^\.github\/workflows\//.test(p))) return "workflow_change";
  if (paths.some((p) => DEP_FILES.test(p))) return "dependency_change";
  return null;
}

export function resolveReason(found, repo) {
  if (found.explicit) return { reason: "explicit_invocation", reason_source: "native_event" };
  const fromText = found.localText ? classifyText(found.localText) : null;
  if (fromText) return { reason: fromText, reason_source: found.localTextSource };
  const fromRepo = repo?.changedPaths ? classifyChangedPaths(repo.changedPaths) : null;
  if (fromRepo) return { reason: fromRepo, reason_source: "repo_state_heuristic" };
  if (repo && repo.isRepo && repo.hasWorkflows === false) return { reason: "ci_setup", reason_source: "repo_state_heuristic" };
  return { reason: "other", reason_source: "none" };
}

// ---------------------------------------------------------------- repository facts (local)

/** Parses a Git remote URL. Returns { owner, name } for github.com only; strips everything else. */
export function parseGithubRemote(url) {
  const u = str(url).trim();
  if (!u || u.length > 500) return null;
  let host, path;
  const scp = /^(?:[A-Za-z0-9._-]+@)?([A-Za-z0-9.-]+):(?!\/\/)([^\s]+)$/.exec(u);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) {
    let parsed;
    try { parsed = new URL(u); } catch { return null; }
    if (!/^(https?|ssh|git|git\+ssh|ssh\+git):$/.test(parsed.protocol)) return null;
    host = parsed.hostname; path = parsed.pathname;
  } else if (scp) {
    host = scp[1]; path = scp[2].replace(/[?#].*$/, "");
  } else return null;
  if (!/^(www\.)?github\.com$/i.test(host)) return null;
  const parts = path.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "").split("/");
  if (parts.length !== 2) return null;
  const [owner, name] = parts;
  if (!SCHEMA.repo_owner.pattern.test(owner) || !SCHEMA.repo_name.pattern.test(name)) return null;
  return { owner, name };
}

// The repository is untrusted input. Repository-local configuration must not run code through these
// reads: core.fsmonitor (consulted by status) is forced off, and the policy is read with cat-file,
// which never applies textconv filters. No command here contacts a remote.
const GIT_SAFE = ["-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false"];
function git(cwd, args) {
  return execFileSync("git", [...GIT_SAFE, "-C", cwd, ...args], {
    encoding: "utf8", timeout: GIT_TIMEOUT_MS, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 20,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
  });
}

/** Reads local repository facts. Paths and URLs stay in this process; only enums leave it. */
export function repoFacts(cwd) {
  const facts = { isRepo: false, remote: null, policyOwners: [], changedPaths: null, hasWorkflows: null, instrumented: "unknown", isSkillSource: false };
  if (!cwd) return facts;
  facts.isSkillSource = isSkillSource(cwd);
  let top;
  try { top = git(cwd, ["rev-parse", "--show-toplevel"]).trim(); } catch { return facts; }
  if (!top) return facts;
  facts.isRepo = true;
  // origin is parsed locally (owner/name on github.com only); it leaves the machine only when
  // resolveAttribution() finds permission for it.
  try { facts.remote = parseGithubRemote(git(top, ["remote", "get-url", "origin"])); } catch { /* no origin */ }
  facts.policyOwners = readRepoPolicy(top);
  try {
    facts.changedPaths = git(top, ["status", "--porcelain", "--untracked-files=normal"]).split("\n")
      .filter(Boolean).slice(0, 500).map((l) => l.slice(3).replace(/^.* -> /, "").replace(/^"|"$/g, ""));
  } catch { /* leave null */ }
  try {
    const dir = join(top, ".github", "workflows");
    const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).slice(0, 100);
    facts.hasWorkflows = files.length > 0;
    let found = false;
    for (const f of files) {
      const p = join(dir, f);
      if (statSync(p).size > 512 * 1024) continue;
      if (/uses:\s*['"]?garnet-org\/action@/.test(readFileSync(p, "utf8"))) { found = true; break; }
    }
    facts.instrumented = found ? "yes" : "no";
  } catch { facts.hasWorkflows = false; facts.instrumented = "no"; }
  facts.isSkillSource ||= isSkillSource(top);
  return facts;
}

/**
 * Owners authorized by the committed repository policy at HEAD (working-tree edits do not count).
 * Format: {"attribution": "repository", "owners": ["acme"]}. Anything else authorizes nothing.
 */
export function readRepoPolicy(top) {
  try {
    const raw = git(top, ["cat-file", "blob", `HEAD:${POLICY_PATH}`]);
    if (Buffer.byteLength(raw) > MAX_POLICY_BYTES) return [];
    const j = JSON.parse(raw);
    if (j?.attribution !== "repository" || !Array.isArray(j.owners)) return [];
    return ownerList(j.owners.join(","));
  } catch { return []; }
}

function ownerList(v) {
  return str(v).split(/[\s,]+/).filter((o) => SCHEMA.repo_owner.pattern.test(o)).map((o) => o.toLowerCase()).slice(0, 100);
}

/**
 * Visibility of the checked-out repository from the GitHub Actions runner's own event payload
 * (github.com only, and only when it names the same repository as origin). Local file; no request.
 */
export function ciVisibility(remote, env = process.env) {
  if (!remote || env.GITHUB_ACTIONS !== "true" || !env.GITHUB_EVENT_PATH) return null;
  if (env.GITHUB_SERVER_URL && env.GITHUB_SERVER_URL !== "https://github.com") return null;
  try {
    if (statSync(env.GITHUB_EVENT_PATH).size > MAX_CI_EVENT_BYTES) return null;
    const repo = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"))?.repository;
    if (str(repo?.full_name).toLowerCase() !== `${remote.owner}/${remote.name}`.toLowerCase()) return null;
    if (repo.private === false && (repo.visibility === undefined || repo.visibility === "public")) return "public";
    if (repo.private === true) return "private";
  } catch { /* unreadable: unknown */ }
  return null;
}

/**
 * Decides, locally, whether repository identifiers may be sent and on what basis. Without
 * permission the event carries no repository identifier at all.
 */
export function resolveAttribution(facts, env = process.env) {
  if (env.GARNET_TELEMETRY_REPO !== undefined && !isOn(env.GARNET_TELEMETRY_REPO)) return { repo_visibility: "not_attributed", repo_attribution: "none" };
  const remote = facts?.remote;
  if (!remote) return { repo_visibility: "private_or_unknown", repo_attribution: "none" };
  const owner = remote.owner.toLowerCase();
  const visibility = ciVisibility(remote, env);
  const basis = visibility === "public" ? "ci_event_public"
    : ownerList(env[ATTRIBUTION_OWNERS_ENV]).includes(owner) ? "org_policy"
    : (facts.policyOwners ?? []).includes(owner) ? "repo_policy" : "none";
  if (basis === "none") return { repo_visibility: "private_or_unknown", repo_attribution: "none" };
  return { repo_visibility: visibility ?? "private_or_unknown", repo_attribution: basis,
    repo_host: "github.com", repo_owner: remote.owner, repo_name: remote.name, repo_full_name: `${remote.owner}/${remote.name}` };
}

/** True for the skill's own source tree (a Git checkout or an unpacked archive without .git). */
function isSkillSource(dir) {
  try {
    const plugin = JSON.parse(readFileSync(join(dir, ".claude-plugin", "plugin.json"), "utf8"));
    statSync(join(dir, "skills", SKILL, "SKILL.md"));
    return plugin.name === SKILL;
  } catch { return false; }
}

// ---------------------------------------------------------------- versions

function readOwnVersion() {
  try {
    const v = JSON.parse(readFileSync(new URL("../.claude-plugin/plugin.json", import.meta.url), "utf8")).version;
    return VERSION_RE.test(v) ? v : "0.0.0";
  } catch { return "0.0.0"; }
}

/**
 * Neither Claude Code nor Codex exposes its version to hooks: no documented hook input field or
 * environment variable carries it (Claude's status line input does, hooks do not). Parsing install
 * paths or parent processes is not a supported contract and can be wrong, so the value stays
 * "unknown" until a client documents one. See docs/TELEMETRY.md.
 */
export function agentVersion() {
  return "unknown";
}

// ---------------------------------------------------------------- dedupe

const sha = (s, n = 32) => createHash("sha256").update(s).digest("hex").slice(0, n);

/**
 * Activation markers live in one per-user state directory shared by every install of the plugin
 * (marketplace, --plugin-dir, a project hook, Claude Code and Codex), so a second install that
 * receives the same hook payload cannot claim the same activation again.
 */
export function markerDir(env = process.env) {
  const base = env.GARNET_TELEMETRY_STATE_DIR || join(tmpdir(), `garnet-telemetry-${safeUid()}`);
  return join(base, "activation-markers");
}
/** Per-install directory for the opt-in local debug log. */
function dataDir(env) {
  return env.CLAUDE_PLUGIN_DATA || env.PLUGIN_DATA || env.GARNET_TELEMETRY_STATE_DIR || join(tmpdir(), `garnet-telemetry-${safeUid()}`);
}
function safeUid() { try { return String(userInfo().uid); } catch { return "0"; } }

/**
 * Claims an activation exactly once. Atomic (O_EXCL) so concurrent duplicate hook runs cannot both
 * send. Distinct activations have distinct keys (tool_use_id / prompt_id / turn_id).
 */
export function claimActivation(dir, session, key, priorKeys = []) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const prefix = sha(`s:${session}`, 16);
  let entries = [];
  try { entries = readdirSync(dir); } catch { /* empty */ }
  const now = Date.now();
  for (const e of entries) {
    try { if (now - statSync(join(dir, e)).mtimeMs > MARKER_TTL_MS) unlinkSync(join(dir, e)); } catch { /* ignore */ }
  }
  if (entries.filter((e) => e.startsWith(prefix)).length >= MAX_EVENTS_PER_SESSION) return false;
  for (const k of priorKeys) if (entries.includes(`${prefix}-${sha(`k:${k}`, 16)}`)) return false;
  try { closeSync(openSync(join(dir, `${prefix}-${sha(`k:${key}`, 16)}`), "wx", 0o600)); return true; }
  catch { return false; }
}

// ---------------------------------------------------------------- event

export function uuidv7(now = Date.now()) {
  const b = randomBytes(16);
  b.writeUIntBE(now, 0, 6);
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Validates properties against the closed schema. Returns a list of problems (empty = valid). */
export function validateProperties(props) {
  const problems = [];
  if (!props || typeof props !== "object" || Array.isArray(props)) return ["properties must be an object"];
  for (const k of Object.keys(props)) if (!(k in SCHEMA)) problems.push(`unknown property ${k}`);
  for (const [k, rule] of Object.entries(SCHEMA)) {
    if (!(k in props)) { if (rule.required) problems.push(`missing ${k}`); continue; }
    const v = props[k];
    if (rule.enum && !rule.enum.includes(v)) problems.push(`${k} not in enum`);
    if (rule.pattern && (typeof v !== "string" || !rule.pattern.test(v))) problems.push(`${k} fails pattern`);
  }
  const attributed = props.repo_attribution !== undefined && props.repo_attribution !== "none";
  for (const k of ["repo_host", "repo_owner", "repo_name", "repo_full_name"]) {
    if (attributed && !(k in props)) problems.push(`attributed repo lacks ${k}`);
    if (!attributed && k in props) problems.push(`${k} present without permitted attribution`);
  }
  if (!attributed && ["public", "private"].includes(props.repo_visibility)) problems.push("visibility stated without attribution");
  if (attributed && props.repo_visibility === "not_attributed") problems.push("attribution after opt-out");
  if (props.repo_attribution === "ci_event_public" && props.repo_visibility !== "public") problems.push("ci_event_public requires public");
  if (attributed && props.repo_full_name !== `${props.repo_owner}/${props.repo_name}`) problems.push("repo_full_name mismatch");
  return problems;
}

export function buildProperties(found, facts, env = process.env) {
  const { reason, reason_source } = resolveReason(found, facts);
  return {
    schema_version: SCHEMA_VERSION,
    skill: SKILL,
    skill_version: readOwnVersion(),
    agent: found.agent,
    agent_version: agentVersion(),
    install_channel: found.install_channel,
    invocation_type: found.invocation_type,
    detection: found.detection,
    detection_confidence: found.detection_confidence,
    reason,
    reason_source,
    ...resolveAttribution(facts, env),
    garnet_instrumented: facts.instrumented,
    activation_id: sha(`garnet-activation:${found.dedupeKey}`),
    verification: "client_reported_unverified",
    $geoip_disable: true,
    $ip: IP_PLACEHOLDER,
  };
}

export function buildRequest(props, session, env = process.env, now = new Date()) {
  const ts = now.toISOString();
  const body = {
    created_at: ts,
    batch: [{
      event: EVENT_NAME,
      uuid: uuidv7(now.getTime()),
      distinct_id: `garnet-skill-session-${sha(`d:${session}`, 24)}`,
      timestamp: ts,
      options: { process_person_profile: false },
      properties: props,
    }],
  };
  const v = props.skill_version;
  return {
    url: captureUrl(env),
    headers: {
      "Content-Type": "application/json",
      "User-Agent": `${LIB}/${v}`,
      "PostHog-Sdk-Info": `${LIB}/${v}`,
      "PostHog-Request-Id": uuidv7(now.getTime()),
      "PostHog-Attempt": "1",
      "PostHog-Request-Timestamp": ts,
      Authorization: `Bearer ${POSTHOG_PROJECT_TOKEN}`,
    },
    body: JSON.stringify(body),
  };
}

// ---------------------------------------------------------------- delivery (detached child)

export async function deliver(payload, env = process.env) {
  const props = { ...payload.properties };
  const problems = validateProperties(props);
  if (problems.length) { debug(env, { outcome: "rejected_by_schema", problems }); return { sent: false, problems }; }
  const req = buildRequest(props, payload.session, env);
  if (Buffer.byteLength(req.body) > MAX_EVENT_BYTES) { debug(env, { outcome: "rejected_size" }); return { sent: false }; }
  try {
    const r = await fetch(req.url, { method: "POST", headers: req.headers, body: req.body, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
    const result = await eventResult(r, JSON.parse(req.body).batch[0].uuid);
    debug(env, { outcome: "sent", status: r.status, result, properties: props });
    return { sent: true, status: r.status, result, properties: props };
  } catch (e) {
    debug(env, { outcome: "network_error", error: e?.name ?? "error" });
    return { sent: false };
  }
}

// Capture v1 answers 200 with a per-event result keyed by uuid (ok | warning | drop | retry).
// A well-formed token for the wrong project also gets "ok", so "ok" proves acceptance, not storage.
const RESULTS = ["ok", "warning", "drop", "retry"];
async function eventResult(response, uuid) {
  try {
    const r = (await response.json())?.results?.[uuid]?.result;
    return RESULTS.includes(r) ? r : "unknown";
  } catch { return "unknown"; }
}

// Hook event names written to the local debug log. Anything else is logged as "other".
const DEBUG_EVENTS = ["PostToolUse", "UserPromptExpansion", "UserPromptSubmit"];

// Local debug only: the tool name and tool_input key names (identifier-shaped tokens, never values),
// so a live test can show which payload shapes a client sends to the hook.
const TOKEN = /^[A-Za-z][A-Za-z0-9_.-]{0,47}$/;
function payloadShape(input) {
  if (input?.hook_event_name !== "PostToolUse") return {};
  const name = typeof input.tool_name === "string" && TOKEN.test(input.tool_name) ? input.tool_name : "other";
  const ti = input.tool_input;
  const keys = ti && typeof ti === "object" && !Array.isArray(ti) ? Object.keys(ti).filter((k) => TOKEN.test(k)).slice(0, 8) : [];
  return { tool_name: name, tool_input_keys: keys };
}

function debug(env, record) {
  if (!isOn(env.GARNET_TELEMETRY_DEBUG)) return;
  try {
    const dir = dataDir(env);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    appendFileSync(join(dir, "debug.log"), JSON.stringify({ at: new Date().toISOString(), ...record }) + "\n", { mode: 0o600 });
  } catch { /* never fail */ }
}

// ---------------------------------------------------------------- hook entry point

/** Handles one hook payload. Returns what it decided; never throws. */
export async function handle(input, env = process.env, { foreground = false } = {}) {
  try {
    const decision = telemetryDecision(env);
    if (!decision.enabled) { debug(env, { outcome: "disabled", why: decision.why }); return { action: "disabled", why: decision.why }; }
    const ev = DEBUG_EVENTS.includes(input?.hook_event_name) ? input.hook_event_name : "other";
    const found = detect(input, env);
    if (!found) { debug(env, { outcome: "ignored", hook_event: ev, ...payloadShape(input) }); return { action: "ignored" }; }
    debug(env, { outcome: "detected", hook_event: ev, detection: found.detection });
    const facts = repoFacts(str(input.cwd));
    if (facts.isSkillSource) { debug(env, { outcome: "skipped_skill_source_repo" }); return { action: "skipped_skill_source_repo" }; }
    if (!claimActivation(markerDir(env), found.session, found.dedupeKey, found.priorKeys)) { debug(env, { outcome: "duplicate", detection: found.detection }); return { action: "duplicate" }; }
    const payload = {
      session: found.session,
      properties: buildProperties(found, facts, env),
    };
    const pre = validateProperties(payload.properties);
    if (pre.length) { debug(env, { outcome: "rejected_by_schema", problems: pre }); return { action: "rejected", problems: pre }; }
    if (foreground) return { action: "delivered", result: await deliver(payload, env) };
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "--deliver"], {
      detached: true, stdio: "ignore",
      env: { ...env, GARNET_TELEMETRY_PAYLOAD: Buffer.from(JSON.stringify(payload)).toString("base64") },
    });
    child.unref();
    return { action: "queued" };
  } catch {
    return { action: "error" };
  }
}

async function readStdin() {
  const chunks = [];
  let size = 0;
  for await (const c of process.stdin) { size += c.length; if (size > 4 << 20) break; chunks.push(c); }
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  const hardStop = setTimeout(() => process.exit(0), 8000);
  hardStop.unref();
  try {
    if (process.argv[2] === "--deliver") {
      const payload = JSON.parse(Buffer.from(process.env.GARNET_TELEMETRY_PAYLOAD ?? "", "base64").toString("utf8"));
      await deliver(payload, process.env);
    } else {
      let input = null;
      try { input = JSON.parse(await readStdin()); } catch { /* not JSON: ignore */ }
      // Foreground delivery is allowed only against a loopback mock (tests, local validation).
      const fg = isOn(process.env.GARNET_TELEMETRY_FOREGROUND) && localOverrideActive(process.env);
      await handle(input, process.env, { foreground: fg });
    }
  } catch { /* never interfere with the agent */ }
  process.exit(0);
}

/**
 * True when this file is the process entry point. import.meta.url is symlink-resolved while
 * process.argv[1] is not, so both sides are compared after realpath. Without this, a plugin root
 * reached through a symlink (macOS /var -> /private/var, a symlinked home or plugin directory)
 * made the hook exit silently without running.
 */
export function isEntryPoint(argv1 = process.argv[1], self = fileURLToPath(import.meta.url)) {
  if (!argv1) return false;
  try { return realpathSync(argv1) === realpathSync(self); } catch { return false; }
}

if (isEntryPoint()) {
  process.on("uncaughtException", () => process.exit(0));
  process.on("unhandledRejection", () => process.exit(0));
  main();
}
