// Release safety and documentation link integrity.
// These are static checks of the workflow text and of the environment check's logic. They do not run the
// workflows on GitHub, and they cannot prove what GitHub will do with repository settings.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import test from "node:test";
import { environmentProblems } from "../scripts/check-release-environment.mjs";
import { PAYLOAD } from "../scripts/package.mjs";
import { ROOT, markdownLinks, read } from "./lib/repo.mjs";

const jobs = (yml) => Object.fromEntries(yml.split(/\n(?=  [a-z][a-z-]*:\n)/).slice(1).map((b) => [/^  ([a-z-]+):/.exec(b)[1], b]));
const release = jobs(read(".github/workflows/release.yml"));
const candidate = jobs(read(".github/workflows/release-candidate.yml"));

const protectedEnv = {
  name: "production", can_admins_bypass: false,
  protection_rules: [{ type: "required_reviewers", prevent_self_review: true, reviewers: [{ type: "User", reviewer: { login: "a" } }] }],
  deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
};
const mainOnly = { total_count: 1, branch_policies: [{ name: "main", type: "branch" }] };

test("environment check: a correctly protected production environment passes", () => {
  assert.deepEqual(environmentProblems(protectedEnv, mainOnly), []);
});

test("environment check: a missing or auto-created environment fails closed", () => {
  assert.ok(environmentProblems(null, null).length > 0);
  // The shape GitHub gives an environment it created on demand: no rules, admins may bypass, any branch.
  const autoCreated = { name: "production", can_admins_bypass: true, protection_rules: [], deployment_branch_policy: null };
  const problems = environmentProblems(autoCreated, { total_count: 0, branch_policies: [] });
  for (const p of [/bypass/, /no required reviewers/, /custom branch policy/, /exactly the branch main/])
    assert.ok(problems.some((x) => p.test(x)), `missing problem ${p}: ${problems}`);
});

test("environment check: every weakened protection is refused", () => {
  const variants = {
    "self-review allowed": (e) => { e.protection_rules[0].prevent_self_review = false; },
    "no reviewers named": (e) => { e.protection_rules[0].reviewers = []; },
    "admin bypass": (e) => { e.can_admins_bypass = true; },
    "protected-branches policy": (e) => { e.deployment_branch_policy = { protected_branches: true, custom_branch_policies: false }; },
    "wrong name": (e) => { e.name = "staging"; },
  };
  for (const [label, mutate] of Object.entries(variants)) {
    const e = structuredClone(protectedEnv);
    mutate(e);
    assert.ok(environmentProblems(e, mainOnly).length > 0, label);
  }
  for (const policies of [{ branch_policies: [] }, { branch_policies: [{ name: "main" }, { name: "next" }] },
    { branch_policies: [{ name: "*", type: "branch" }] }, { branch_policies: [{ name: "main", type: "tag" }] }])
    assert.ok(environmentProblems(protectedEnv, policies).length > 0, JSON.stringify(policies));
});

test("production release: both jobs check the environment before building or writing anything", () => {
  const { verify, publish } = release;
  assert.ok(verify && publish);
  const check = "node scripts/check-release-environment.mjs production";
  assert.ok(verify.indexOf(check) > 0 && verify.indexOf(check) < verify.indexOf("Bind the release"), "verify checks first");
  assert.doesNotMatch(verify, /environment:|contents: write|id-token: write/, "verify has no write access and no environment");
  assert.match(publish, /environment: production/);
  const at = publish.indexOf(check);
  assert.ok(at > 0, "publish re-checks after approval");
  for (const later of ["download-artifact", "attest-build-provenance", "gh release create"])
    assert.ok(at < publish.indexOf(later), `the check precedes ${later}`);
  assert.match(publish, /needs: verify/);
});

test("production release: only the release App, minted inside the approved job, can publish", () => {
  const { verify, publish } = release;
  assert.match(publish, /\n    permissions:\n      contents: read\n/, "GITHUB_TOKEN only reads contents in the publish job");
  assert.doesNotMatch(publish, /^\s+contents: write/m, "GITHUB_TOKEN never gets contents: write in the publish job");
  assert.doesNotMatch(verify, /RELEASE_APP|create-github-app-token/, "no release credential before approval");
  const order = ["check-release-environment.mjs", "Require the release App credentials", "create-github-app-token@", "Confirm the App token is limited",
    "download-artifact", "attest-build-provenance", "gh release create"].map((m) => publish.indexOf(m));
  assert.ok(order.every((i) => i > 0), JSON.stringify(order));
  assert.deepEqual([...order].sort((x, y) => x - y), order, "credential checks, then token, then publication");
  assert.match(publish, /actions\/create-github-app-token@[0-9a-f]{40} # v\d/, "pinned by full SHA");
  const mint = publish.slice(publish.indexOf("create-github-app-token@"), publish.indexOf("Confirm the App token"));
  assert.deepEqual([...mint.matchAll(/permission-([a-z-]+):/g)].map((m) => m[1]), ["contents"], "the token asks for contents only");
  assert.match(mint, /client-id: \$\{\{ vars\.RELEASE_APP_CLIENT_ID \}\}/);
  assert.match(mint, /private-key: \$\{\{ secrets\.RELEASE_APP_PRIVATE_KEY \}\}/);
  assert.doesNotMatch(mint, /skip-token-revoke/, "the token is revoked when the job ends");
  const create = publish.slice(publish.indexOf("Create the tag and release"));
  assert.match(create, /GH_TOKEN: \$\{\{ steps\.app-token\.outputs\.token \}\}/);
  assert.match(publish, /\[ -n "\$CLIENT_ID" \] \|\| \{ echo "::error::/);
  assert.match(publish, /\[ "\$HAS_KEY" = "true" \] \|\| \{ echo "::error::/);
});

test("release candidates are built by default and published only when explicitly enabled", () => {
  const { build, publish } = candidate;
  assert.ok(build && publish);
  assert.match(build, /permissions:\n      contents: read\n    outputs:/, "the build job can only read");
  assert.doesNotMatch(build, /gh release|attest|id-token|contents: write/);
  assert.match(publish, /\n    if: vars\.PUBLISH_RELEASE_CANDIDATES == 'true'\n/);
  assert.match(publish, /needs: build/);
  assert.match(publish, /--prerelease --latest=false/);
  assert.doesNotMatch(read(".github/workflows/release-candidate.yml"), /environment: production/);
});

test("relative links in distributed documentation resolve, including heading anchors", () => {
  const slug = (h) => h.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s/g, "-");
  const anchorsOf = (file) => new Set([...read(file).matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1])));
  for (const file of PAYLOAD.filter((f) => f.endsWith(".md") && !f.startsWith("skills/"))) {
    for (const link of markdownLinks(read(file))) {
      const [path, anchor] = link.split("#");
      const target = normalize(join(dirname(file), path));
      assert.ok(existsSync(join(ROOT, target)), `${file}: broken link ${link}`);
      if (anchor && target.endsWith(".md")) assert.ok(anchorsOf(target).has(anchor), `${file}: no heading for #${anchor} in ${target}`);
    }
  }
});
