# Releasing

Production releases need a second person's approval. Release candidates are built automatically, but published only when an administrator turns that on.

| | Release candidate | Production release |
|---|---|---|
| Trigger | Automatic: every `next` commit whose **Validate** run passes. Builds the archive as a workflow artifact; publishes a pre-release only if the repository variable `PUBLISH_RELEASE_CANDIDATES` is `true` | Manual: **Actions → Release (production) → Run workflow** on `main`, with the version |
| Workflow | [`release-candidate.yml`](https://github.com/garnet-org/agents-skills/blob/main/.github/workflows/release-candidate.yml) | [`release.yml`](https://github.com/garnet-org/agents-skills/blob/main/.github/workflows/release.yml) |
| Approval | None | The `production` environment requires a reviewer who is **not** the person who started the run |
| Tag | `v<version>-rc.<run>` (pre-release, never "latest") | `v<version>` |

## What the production workflow guarantees

1. **Verify** (no write access):
   - the `production` environment exists with the protections below (otherwise the run stops);
   - the run is on `main`, and `main` has not moved;
   - the version matches every manifest, and the tag does not exist yet;
   - both required **Validate** checks passed on that exact commit;
   - `npm test` passes;
   - two builds produce byte-identical archives, and `SHA256SUMS` verifies.
2. **Publish:** waits for the `production` environment approval. It then:
   - checks the environment's protections again, before any step uses its write token;
   - re-checks the archive digest against the verified build;
   - records a build provenance attestation;
   - creates the tag and release at the verified commit;
   - downloads the published assets and verifies them again.

Every step is in the workflow run log. The environment approval (who approved, and when) appears in the run's deployment history. Attestations can be checked with `gh attestation verify garnet-runtime-review-<version>.tar --repo garnet-org/agents-skills`.

## Fail-closed checks, and their limits

GitHub creates a missing environment as soon as a job that names it runs, and the new environment has **no protection rules**. Without a check, a release dispatched before `production` was configured would publish with nobody's approval.

`scripts/check-release-environment.mjs` reads the environment through the GitHub API, with the job's read-only `actions: read` permission. It stops the run unless all of these hold:
- `production` exists;
- it has required reviewers who are named;
- self-review is prevented;
- administrators cannot bypass it;
- deployments are limited to a custom branch policy that is exactly the branch `main`.

**Where it runs.**
- In **Verify**: if it fails, nothing is built and the publish job never starts.
- As the **first step of Publish**: if `production` was created on the fly, the job starts without approval, and the check stops it before the archive download, attestation or release steps.

**Publishing credential.**
- The publish job's `GITHUB_TOKEN` can only read contents.
- The tag and release are created with a token for the dedicated **release GitHub App**, minted by `actions/create-github-app-token` inside the approved job. The client ID comes from the `production` variable `RELEASE_APP_CLIENT_ID`; the private key from the `production` secret `RELEASE_APP_PRIVATE_KEY`.
- Environment secrets reach only jobs that run in that environment, after its protection rules pass. An environment GitHub creates on the fly has no secrets. So no publishing credential exists outside an approved run, and the job stops with an error if the variable or secret is missing.
- The token is limited to this repository and to `contents: write`. It expires after one hour and is revoked when the job ends.
- Only the App may create production `v*` tags (tag ruleset below).

**Limits.**
- An administrator can change the settings after the check. The organization audit log records such changes.
- The checks have been tested against sample API responses and live reads of existing environments, not in a real release run. If GitHub refuses a read, the run stops, which is the safe failure.
- The App's installation scope ("only select repositories") is checked by an organization owner, not by the workflow. The workflow can confirm only that its own token reaches this repository alone.

## Release-candidate channel: `next`

Release candidates come from the `next` branch, the Beta channel, so `main` stays GA-only.

- `release-candidate.yml` runs only after **Validate** passes on a push to `next`. Until `next` exists, it never runs.
- It builds the archive and checksums as a workflow artifact. It publishes a pre-release `v<version>-rc.<run>` only when the repository variable `PUBLISH_RELEASE_CANDIDATES` is `true`.
- Release-candidate tags are created with `GITHUB_TOKEN`. The production tag ruleset excludes `v*-rc.*`, and the release-candidate ruleset blocks only update and deletion, so these tags are allowed. Production `v*` tags are allowed only for the release App.
- Changes reach `next` by pull request, and reach `main` only through a reviewed pull request once GA criteria pass.

**Setup (organization owner, after the rulesets in "Required repository settings").**

```sh
gh api -X POST repos/$R/git/refs -f ref=refs/heads/next -f sha="$(gh api repos/$R/git/ref/heads/main --jq .object.sha)"
gh api -X POST repos/$R/rulesets --input - <<'EOF'
{"name":"next protection","target":"branch","enforcement":"active",
 "conditions":{"ref_name":{"include":["refs/heads/next"],"exclude":[]}},
 "rules":[{"type":"deletion"},{"type":"non_fast_forward"},
  {"type":"pull_request","parameters":{"required_approving_review_count":1,"require_code_owner_review":true,"dismiss_stale_reviews_on_push":true,"require_last_push_approval":true,"required_review_thread_resolution":true,"allowed_merge_methods":["squash"]}},
  {"type":"required_status_checks","parameters":{"strict_required_status_checks_policy":true,"required_status_checks":[
   {"context":"Static validation (spec, manifests, safeguards, secrets, packaging)","integration_id":15368},
   {"context":"Claude Code + Codex packaging (isolated install, discovery, MCP)","integration_id":15368}]}}],
 "bypass_actors":[]}
EOF
gh variable set PUBLISH_RELEASE_CANDIDATES --repo $R --body true   # last, once the above is verified
```

To stop release candidates, delete the variable: `gh variable delete PUBLISH_RELEASE_CANDIDATES --repo $R`. Direct installs read `main`, so nothing on `next` reaches them.

## What a merge to `main` already does

Claude Code and Codex marketplaces and the Skills CLI install from the default branch, not from GitHub Releases. **Merging to `main` makes that version installable for everyone.** The production workflow gates only the GitHub Release (tag, archive, checksums and attestation). Approve the pull request that bumps the version as if it were the release, because for most users it is.

## Required repository settings

An organization owner applies these after the pull request that adds the workflows is approved and merged, in this order. Until then:
- the production workflow stops at its environment and credential checks;
- release candidates are only built;
- the existing `release tags` ruleset lets only administrators create `v*` tags.

Check the result at any time, read-only:

```sh
GITHUB_REPOSITORY=garnet-org/agents-skills node scripts/check-repo-governance.mjs --app-id <APP_ID>
```

Save the current state first, for rollback:

```sh
R=garnet-org/agents-skills
for id in $(gh api repos/$R/rulesets --jq '.[].id'); do gh api repos/$R/rulesets/$id > ruleset-$id.backup.json; done
```

1. **Release GitHub App** (organization owner; Organization settings → Developer settings → GitHub Apps → New GitHub App):
   - Name, for example `garnet-agents-skills-release`. Homepage `https://github.com/garnet-org/agents-skills`.
   - Webhook: off. Callback, setup URL and device flow: none.
   - Repository permissions: **Contents: Read and write**. Metadata: read (mandatory). Nothing else, and no organization or account permissions.
   - "Where can this GitHub App be installed?": **Only on this account**.
   - Install it on `garnet-org` with **Only select repositories → `agents-skills`**. Verify with `gh api orgs/garnet-org/installations --jq '.installations[] | select(.app_slug=="<slug>") | .repository_selection'` (expect `selected`).
   - Note the **App ID** (for the ruleset) and the **Client ID**. Generate one private key. Store it only as the environment secret below, then delete the local copy.
2. **Environment `production`** (Settings → Environments):
   - Required reviewers: the maintainers in `CODEOWNERS`.
   - **Prevent self-review:** on. The person who started the run cannot approve it.
   - **Allow administrators to bypass:** off.
   - Deployment branches: the named branch `main`. A custom policy is used rather than "protected branches", because `main` is protected by a ruleset.
   - Environment variable `RELEASE_APP_CLIENT_ID` and environment secret `RELEASE_APP_PRIVATE_KEY`. Never as repository or organization secrets.

   ```sh
   gh api -X PUT repos/$R/environments/production --input - <<'EOF'
   {"prevent_self_review": true, "can_admins_bypass": false,
    "reviewers": [{"type":"User","id":113007230},{"type":"User","id":8040424},{"type":"User","id":3413596}],
    "deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}
   EOF
   gh api -X POST repos/$R/environments/production/deployment-branch-policies -f name=main -f type=branch
   gh variable set RELEASE_APP_CLIENT_ID --env production --repo $R --body "<CLIENT_ID>"
   gh secret set RELEASE_APP_PRIVATE_KEY --env production --repo $R < release-app.private-key.pem
   ```
3. **Tag rulesets** (Settings → Rules). Replace the administrator bypass with the App, and split release-candidate tags out:

   ```sh
   gh api -X PUT repos/$R/rulesets/29187473 --input - <<EOF
   {"name":"release tags","target":"tag","enforcement":"active",
    "conditions":{"ref_name":{"include":["refs/tags/v*"],"exclude":["refs/tags/v*-rc.*"]}},
    "rules":[{"type":"creation"},{"type":"update"},{"type":"deletion"},{"type":"non_fast_forward"}],
    "bypass_actors":[{"actor_id":<APP_ID>,"actor_type":"Integration","bypass_mode":"always"}]}
   EOF
   gh api -X POST repos/$R/rulesets --input - <<'EOF'
   {"name":"release-candidate tags","target":"tag","enforcement":"active",
    "conditions":{"ref_name":{"include":["refs/tags/v*-rc.*"],"exclude":[]}},
    "rules":[{"type":"update"},{"type":"deletion"}],"bypass_actors":[]}
   EOF
   ```
4. **`main` ruleset** (`main protection`): keep pull requests with 1 approval, code-owner review, dismissal of stale approvals, squash only, both Validate checks, and no force push, deletion or bypass. Add:
   - **require approval of the most recent push**;
   - **CodeQL** as a required check;
   - **linear history**.

   ```sh
   gh api repos/$R/rulesets/29187466 | node -e '
     const r = JSON.parse(require("fs").readFileSync(0, "utf8"));
     const pr = r.rules.find((x) => x.type === "pull_request"); pr.parameters.require_last_push_approval = true;
     const sc = r.rules.find((x) => x.type === "required_status_checks").parameters.required_status_checks;
     if (!sc.some((c) => c.context === "CodeQL")) sc.push({ context: "CodeQL", integration_id: 57789 });
     if (!r.rules.some((x) => x.type === "required_linear_history")) r.rules.push({ type: "required_linear_history" });
     const { name, target, enforcement, conditions, rules, bypass_actors } = r;
     process.stdout.write(JSON.stringify({ name, target, enforcement, conditions, rules, bypass_actors }));' \
   | gh api -X PUT repos/$R/rulesets/29187466 --input -
   ```
5. **Roles.** Administrator access is for organization administrators. Other maintainers hold Write or Maintain. Change a direct Admin grant only **after** the first release has published through the App, so that someone can still tag if the App fails: `gh api -X PUT repos/$R/collaborators/<login> -f permission=maintain`.
6. **Immutable releases:** turn on after v0.2.1 is published and v0.2.0's notes carry the superseded notice: `gh api -X PUT repos/$R/immutable-releases`. They apply to releases published afterwards: their assets cannot be added, replaced or deleted, and their tag cannot be moved or deleted while the release exists. v0.2.0 was published before this and stays mutable. Release notes stay editable.

**Rollback.**

| Change | How to undo |
|---|---|
| Rulesets | `gh api -X PUT repos/$R/rulesets/<id> --input ruleset-<id>.backup.json`. Delete the release-candidate ruleset with `gh api -X DELETE repos/$R/rulesets/<id>`. |
| Environment | Edit or `gh api -X DELETE repos/$R/environments/production`. Deleting it also deletes its secrets and fails any waiting job. |
| App credential | Delete the private key in the App's settings, and `gh secret delete RELEASE_APP_PRIVATE_KEY --env production`. Suspend or uninstall the App to stop all its tokens. |
| Roles | `gh api -X PUT repos/$R/collaborators/<login> -f permission=admin` (organization owner) |
| Immutable releases | `gh api -X DELETE repos/$R/immutable-releases`. Releases published while it was on stay immutable. |

Record every exception (a bypass restored, an App key rotated) with a reason. The organization audit log shows who changed what.

## Verified against GitHub, and what remains possible

| Control | Enforced by | Holds? |
|---|---|---|
| Independent production approval | `production` environment, required reviewers | Yes, for the release workflow |
| No publication through an unconfigured environment | `check-release-environment.mjs` in Verify and Publish | Yes, at the time of each check. Tested against sample API responses only |
| No release candidate published by default | Runs only on `next`; `PUBLISH_RELEASE_CANDIDATES` must be `true` | Yes, until `next` exists and an administrator sets the variable |
| No self-approval | `prevent_self_review` | Yes, for the person who triggered the run. If someone else re-runs the job, they become the triggering actor. |
| No routine admin bypass | `can_admins_bypass: false`, plus no bypass on `main` | Yes, until an administrator changes the setting |
| Exact commit and artifact binding | Workflow: `main` unchanged, `--target <sha>`, digest re-check, attestation, post-publish verification | Yes, inside the workflow |
| Required CI | Workflow queries both Validate check runs from `github-actions` on the exact SHA; the `main` ruleset requires them for merge | Yes |
| Production tag creation | Tag ruleset; only the release App may bypass; its key exists only in `production` | Yes, once the ruleset and App are configured |
| Immutable production releases | Immutable releases setting | Yes, for releases created after it is turned on |
| RC separated from production | Separate workflows; `-rc.` tags excluded from production; `--prerelease --latest=false` | Yes, by design |

These remain possible, and the settings above do not prevent them:

- **Release candidates are public.**
  - In a public repository, every release candidate and its archive can be downloaded as soon as it is published, before any production approval.
  - The same commit is already installable from `main`.
- **Release objects are not covered by rulesets.**
  - Anyone with write access can create a release on an existing tag, such as a release-candidate tag, and upload any files.
  - They can also edit an existing release's notes and pre-release or "latest" flags.
  - Immutable releases stop changes to assets and tags, not to these release fields.
  - Check `gh release view` and `gh attestation verify` rather than trusting a release page.
- **Administrators** can change rulesets, environments and repository settings, or turn immutable releases off unless the organization enforces it. They can then tag or publish by hand.
  - These changes are recorded in the organization audit log.
  - Treat any such change as an exception that needs a written reason.

Configuring these settings supports change-management and supply-chain controls. It does not by itself establish compliance with any framework.
