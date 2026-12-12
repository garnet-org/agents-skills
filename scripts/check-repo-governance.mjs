#!/usr/bin/env node
// Read-only check of the repository settings that issue #6 and docs/RELEASING.md require.
// It never changes a setting. Run it as a maintainer before and after applying the settings:
//
//   GITHUB_REPOSITORY=garnet-org/agents-skills node scripts/check-repo-governance.mjs [--app-id <release App ID>]
//
// Exit 1 if any requirement is unmet or cannot be read.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { environmentProblems } from "./check-release-environment.mjs";

export const REQUIRED_CHECKS = [
  { context: "Static validation (spec, manifests, safeguards, secrets, packaging)", integration_id: 15368 },
  { context: "Claude Code + Codex packaging (isolated install, discovery, MCP)", integration_id: 15368 },
  { context: "CodeQL", integration_id: 57789 },
];

const rule = (rs, type) => rs?.rules?.find((r) => r.type === type);
const includes = (rs) => rs?.conditions?.ref_name?.include ?? [];
const excludes = (rs) => rs?.conditions?.ref_name?.exclude ?? [];

export function evaluateGovernance(s, { appId } = {}) {
  const out = [];
  const add = (id, requirement, ok, detail) => out.push({ id, requirement, ok: Boolean(ok), detail });

  // Repository roles: Admin only for organization administrators.
  const admins = (s.collaborators ?? []).filter((c) => c.role_name === "admin").map((c) => c.login);
  const nonOrgAdmins = admins.filter((u) => s.orgRoles?.[u] !== "admin");
  add("roles", "Admin only for organization administrators; maintainers Write or Maintain", nonOrgAdmins.length === 0,
    nonOrgAdmins.length ? `admin without org-admin role: ${nonOrgAdmins.join(", ")}` : `admins: ${admins.join(", ")}`);

  // main ruleset
  const main = (s.rulesets ?? []).find((r) => r.target === "branch" && includes(r).includes("~DEFAULT_BRANCH"));
  const pr = rule(main, "pull_request")?.parameters ?? {};
  add("main-active", "main ruleset active with no bypass actors", main?.enforcement === "active" && (main?.bypass_actors ?? []).length === 0,
    main ? `enforcement ${main.enforcement}, bypass ${JSON.stringify(main.bypass_actors ?? [])}` : "no default-branch ruleset");
  add("main-review", "PR required: 1 approval, code-owner review, stale approvals dismissed",
    pr.required_approving_review_count >= 1 && pr.require_code_owner_review === true && pr.dismiss_stale_reviews_on_push === true,
    `approvals ${pr.required_approving_review_count}, code owners ${pr.require_code_owner_review}, dismiss stale ${pr.dismiss_stale_reviews_on_push}`);
  add("main-last-push", "Approval of the most recent push required", pr.require_last_push_approval === true,
    `require_last_push_approval ${pr.require_last_push_approval}`);
  const checks = rule(main, "required_status_checks")?.parameters?.required_status_checks ?? [];
  const missing = REQUIRED_CHECKS.filter((c) => !checks.some((x) => x.context === c.context && x.integration_id === c.integration_id));
  add("main-checks", "CI and CodeQL checks required", missing.length === 0,
    missing.length ? `missing: ${missing.map((c) => c.context).join("; ")}` : "both Validate checks and CodeQL");
  add("main-linear", "Linear history required", Boolean(rule(main, "required_linear_history")), rule(main, "required_linear_history") ? "required" : "not required");
  add("main-no-force", "Force pushes and deletion blocked", Boolean(rule(main, "non_fast_forward") && rule(main, "deletion")), "non_fast_forward + deletion");

  // production environment
  const env = environmentProblems(s.environment, s.policies);
  add("environment", "production: reviewers, no self-review, no admin bypass, main only", env.length === 0, env.join("; ") || "protected");

  // tag rulesets
  const tagSets = (s.rulesets ?? []).filter((r) => r.target === "tag");
  const prod = tagSets.find((r) => includes(r).includes("refs/tags/v*"));
  const prodBypass = prod?.bypass_actors ?? [];
  const appOnly = appId != null && prodBypass.length === 1 && prodBypass[0].actor_type === "Integration" && prodBypass[0].actor_id === Number(appId);
  add("tags-production", "v* (excluding v*-rc.*): creation, update and deletion blocked except the release App",
    prod?.enforcement === "active" && excludes(prod).includes("refs/tags/v*-rc.*") &&
      ["creation", "update", "deletion"].every((t) => rule(prod, t)) && appOnly,
    prod ? `exclude ${JSON.stringify(excludes(prod))}, bypass ${JSON.stringify(prodBypass)}${appId == null ? ", release App ID not given" : ""}` : "no v* tag ruleset");
  const rc = tagSets.find((r) => includes(r).includes("refs/tags/v*-rc.*"));
  add("tags-rc", "v*-rc.*: update and deletion blocked", rc?.enforcement === "active" && rule(rc, "update") && rule(rc, "deletion"),
    rc ? `rules ${rc.rules.map((r) => r.type).join(",")}` : "no v*-rc.* tag ruleset");

  // next: the release-candidate (Beta) branch
  const next = (s.rulesets ?? []).find((r) => r.target === "branch" && includes(r).includes("refs/heads/next"));
  const nextPr = rule(next, "pull_request")?.parameters ?? {};
  add("next-branch", "next branch protected: reviewed PRs, no force push or deletion, no bypass",
    next?.enforcement === "active" && (next?.bypass_actors ?? []).length === 0 && nextPr.required_approving_review_count >= 1 &&
      Boolean(rule(next, "non_fast_forward") && rule(next, "deletion")) && s.nextExists === true,
    next ? `ruleset ${next.enforcement}; branch ${s.nextExists ? "exists" : "missing"}` : `no next ruleset; branch ${s.nextExists ? "exists" : "missing"}`);

  // immutable releases (enabled after the v0.2.0 note)
  add("immutable", "Immutable releases enabled", s.immutable?.enabled === true, `enabled ${s.immutable?.enabled}`);

  // Actions and security defaults
  add("actions-token", "Default GITHUB_TOKEN read-only; Actions cannot approve PRs",
    s.workflowPerms?.default_workflow_permissions === "read" && s.workflowPerms?.can_approve_pull_request_reviews === false,
    JSON.stringify(s.workflowPerms ?? {}));
  add("actions-forks", "Workflow approval required for outside fork contributors",
    ["all_external_contributors", "first_time_contributors"].includes(s.forkApproval?.approval_policy), s.forkApproval?.approval_policy);
  const sa = s.security ?? {};
  add("security", "Secret scanning, push protection and Dependabot security updates enabled",
    sa.secret_scanning?.status === "enabled" && sa.secret_scanning_push_protection?.status === "enabled" && sa.dependabot_security_updates?.status === "enabled",
    `secret scanning ${sa.secret_scanning?.status}, push protection ${sa.secret_scanning_push_protection?.status}, Dependabot updates ${sa.dependabot_security_updates?.status}`);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repo = process.env.GITHUB_REPOSITORY;
  const ai = process.argv.indexOf("--app-id");
  const appId = ai > 0 ? process.argv[ai + 1] : undefined;
  if (!repo) { console.error("Set GITHUB_REPOSITORY=owner/name"); process.exit(2); }
  const api = (path, fallback) => {
    try { return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })); }
    catch { if (fallback !== undefined) return fallback; throw new Error(`cannot read ${path}`); }
  };
  const [owner] = repo.split("/");
  const rulesets = api(`repos/${repo}/rulesets`).map((r) => api(`repos/${repo}/rulesets/${r.id}`));
  const collaborators = api(`repos/${repo}/collaborators?per_page=100`);
  const orgRoles = Object.fromEntries(collaborators.map((c) => [c.login, api(`orgs/${owner}/memberships/${c.login}`, { role: "unknown" }).role]));
  const snap = {
    rulesets, collaborators, orgRoles,
    environment: api(`repos/${repo}/environments/production`, null),
    policies: api(`repos/${repo}/environments/production/deployment-branch-policies`, { branch_policies: [] }),
    immutable: api(`repos/${repo}/immutable-releases`, null),
    workflowPerms: api(`repos/${repo}/actions/permissions/workflow`, null),
    forkApproval: api(`repos/${repo}/actions/permissions/fork-pr-contributor-approval`, null),
    security: api(`repos/${repo}`).security_and_analysis,
    nextExists: api(`repos/${repo}/git/ref/heads/next`, null) !== null,
  };
  const results = evaluateGovernance(snap, { appId });
  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.id.padEnd(16)} ${r.requirement} — ${r.detail}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} requirements met`);
  if (failed) process.exit(1);
}
