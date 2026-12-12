#!/usr/bin/env node
// Fail closed unless the `production` environment exists with the protections docs/RELEASING.md requires.
//
// GitHub creates a missing environment, with no protection rules, as soon as a job that names it runs.
// The release workflow therefore never trusts the name alone: it runs this check before building, and
// again as the first step of the publish job, before any step uses the job's write token.
// This reads settings only. It cannot stop an administrator from changing them later.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export function environmentProblems(env, policies, name = "production") {
  const problems = [];
  if (!env || env.name !== name) return [`environment "${name}" does not exist`];
  if (env.can_admins_bypass !== false) problems.push("administrators can bypass the environment (can_admins_bypass must be false)");
  const reviewers = (env.protection_rules ?? []).find((r) => r.type === "required_reviewers");
  if (!reviewers) problems.push("no required reviewers");
  else {
    if (!(reviewers.reviewers?.length >= 1)) problems.push("the required-reviewers rule names nobody");
    if (reviewers.prevent_self_review !== true) problems.push("self-review is allowed (prevent_self_review must be true)");
  }
  const branch = env.deployment_branch_policy;
  if (!branch || branch.custom_branch_policies !== true || branch.protected_branches !== false)
    problems.push("deployments are not limited to a custom branch policy");
  const named = (policies?.branch_policies ?? []).map((p) => `${p.type ?? "branch"}:${p.name}`);
  if (named.length !== 1 || named[0] !== "branch:main")
    problems.push(`deployment branch policy must be exactly the branch main (found: ${named.join(", ") || "none"})`);
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const name = process.argv[2] ?? "production";
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo) { console.error("::error::GITHUB_REPOSITORY is not set"); process.exit(1); }
  const api = (path) => JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
  let env, policies;
  try {
    env = api(`repos/${repo}/environments/${name}`);
    // The branch-policy list exists only when the environment uses custom branch policies.
    policies = env.deployment_branch_policy?.custom_branch_policies === true
      ? api(`repos/${repo}/environments/${name}/deployment-branch-policies`)
      : { branch_policies: [] };
  } catch {
    console.error(`::error::cannot read environment "${name}". It may not exist. Configure it as docs/RELEASING.md describes before releasing.`);
    process.exit(1);
  }
  const problems = environmentProblems(env, policies, name);
  for (const p of problems) console.error(`::error::${name}: ${p}`);
  if (problems.length) process.exit(1);
  console.log(`Environment "${name}" is protected: required reviewers, no self-review, no admin bypass, main only.`);
}
