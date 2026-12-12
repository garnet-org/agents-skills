// Repository governance checker (scripts/check-repo-governance.mjs) against sample settings.
// These samples have the shape of GitHub's API responses. They test the checker's logic, not GitHub itself.
import assert from "node:assert/strict";
import test from "node:test";
import { REQUIRED_CHECKS, evaluateGovernance } from "../scripts/check-repo-governance.mjs";

const APP = 4242;
const compliant = () => ({
  collaborators: [{ login: "owner1", role_name: "admin" }, { login: "dev1", role_name: "maintain" }],
  orgRoles: { owner1: "admin", dev1: "member" },
  rulesets: [
    { target: "branch", enforcement: "active", bypass_actors: [], conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
      rules: [{ type: "deletion" }, { type: "non_fast_forward" }, { type: "required_linear_history" },
        { type: "pull_request", parameters: { required_approving_review_count: 1, require_code_owner_review: true, dismiss_stale_reviews_on_push: true, require_last_push_approval: true } },
        { type: "required_status_checks", parameters: { required_status_checks: REQUIRED_CHECKS.map((c) => ({ ...c })) } }] },
    { target: "tag", enforcement: "active", bypass_actors: [{ actor_type: "Integration", actor_id: APP, bypass_mode: "always" }],
      conditions: { ref_name: { include: ["refs/tags/v*"], exclude: ["refs/tags/v*-rc.*"] } },
      rules: [{ type: "creation" }, { type: "update" }, { type: "deletion" }] },
    { target: "tag", enforcement: "active", bypass_actors: [], conditions: { ref_name: { include: ["refs/tags/v*-rc.*"], exclude: [] } },
      rules: [{ type: "update" }, { type: "deletion" }] },
    { target: "branch", enforcement: "active", bypass_actors: [], conditions: { ref_name: { include: ["refs/heads/next"], exclude: [] } },
      rules: [{ type: "deletion" }, { type: "non_fast_forward" }, { type: "pull_request", parameters: { required_approving_review_count: 1 } }] },
  ],
  nextExists: true,
  environment: { name: "production", can_admins_bypass: false,
    protection_rules: [{ type: "required_reviewers", prevent_self_review: true, reviewers: [{ type: "User" }] }],
    deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } },
  policies: { branch_policies: [{ name: "main", type: "branch" }] },
  immutable: { enabled: true },
  workflowPerms: { default_workflow_permissions: "read", can_approve_pull_request_reviews: false },
  forkApproval: { approval_policy: "all_external_contributors" },
  security: { secret_scanning: { status: "enabled" }, secret_scanning_push_protection: { status: "enabled" }, dependabot_security_updates: { status: "enabled" } },
});
const failing = (s, opts = { appId: APP }) => evaluateGovernance(s, opts).filter((r) => !r.ok).map((r) => r.id);

test("every issue #6 setting passes when configured as docs/RELEASING.md describes", () => {
  const results = evaluateGovernance(compliant(), { appId: APP });
  assert.equal(results.length, 15);
  assert.deepEqual(failing(compliant()), []);
});

test("the settings as found on 2026-12-12 fail exactly the unapplied requirements", () => {
  const s = compliant();
  s.collaborators.push({ login: "member-admin", role_name: "admin" });
  s.orgRoles["member-admin"] = "member";
  const pr = s.rulesets[0].rules.find((r) => r.type === "pull_request").parameters;
  pr.require_last_push_approval = false;
  s.rulesets[0].rules = s.rulesets[0].rules.filter((r) => r.type !== "required_linear_history");
  s.rulesets[0].rules.find((r) => r.type === "required_status_checks").parameters.required_status_checks.pop();
  s.rulesets[1] = { ...s.rulesets[1], bypass_actors: [{ actor_type: "RepositoryRole", actor_id: 5, bypass_mode: "always" }],
    conditions: { ref_name: { include: ["refs/tags/v*"], exclude: [] } }, rules: [...s.rulesets[1].rules, { type: "non_fast_forward" }] };
  s.rulesets.splice(2, 2); s.nextExists = false;
  s.environment = null; s.policies = { branch_policies: [] }; s.immutable = { enabled: false };
  assert.deepEqual(failing(s).sort(), ["environment", "immutable", "main-checks", "main-last-push", "main-linear", "next-branch", "roles", "tags-production", "tags-rc"]);
});

test("the production tag bypass must be exactly the release App", () => {
  for (const bypass of [
    [{ actor_type: "Integration", actor_id: 15368, bypass_mode: "always" }], // the GitHub Actions integration
    [{ actor_type: "RepositoryRole", actor_id: 5, bypass_mode: "always" }], // repository admins
    [{ actor_type: "Integration", actor_id: APP, bypass_mode: "always" }, { actor_type: "RepositoryRole", actor_id: 5, bypass_mode: "always" }],
    [],
  ]) {
    const s = compliant();
    s.rulesets[1].bypass_actors = bypass;
    assert.ok(failing(s).includes("tags-production"), JSON.stringify(bypass));
  }
  assert.ok(failing(compliant(), {}).includes("tags-production"), "the App ID must be given to verify the bypass");
  const noExclude = compliant();
  noExclude.rulesets[1].conditions.ref_name.exclude = [];
  assert.ok(failing(noExclude).includes("tags-production"), "release-candidate tags must be excluded from the production ruleset");
});

test("bypassable main, an admin-bypassable environment, and weakened defaults are refused", () => {
  const cases = {
    "main-active": (s) => { s.rulesets[0].bypass_actors = [{ actor_type: "RepositoryRole", actor_id: 5, bypass_mode: "always" }]; },
    environment: (s) => { s.environment.can_admins_bypass = true; },
    "actions-token": (s) => { s.workflowPerms.default_workflow_permissions = "write"; },
    "actions-forks": (s) => { s.forkApproval.approval_policy = "first_time_contributors_new_to_github"; },
    security: (s) => { s.security.secret_scanning_push_protection.status = "disabled"; },
    "main-review": (s) => { s.rulesets[0].rules.find((r) => r.type === "pull_request").parameters.require_code_owner_review = false; },
  };
  for (const [id, mutate] of Object.entries(cases)) {
    const s = compliant();
    mutate(s);
    assert.deepEqual(failing(s), [id], id);
  }
});
