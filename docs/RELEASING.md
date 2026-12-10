# Releasing

Production releases need a second person's approval. Release candidates do not.

| | Release candidate | Production release |
|---|---|---|
| Trigger | Automatic: every `main` commit whose **Validate** run passes | Manual: **Actions → Release (production) → Run workflow** on `main`, with the version |
| Workflow | [`release-candidate.yml`](https://github.com/garnet-org/agents-skills/blob/main/.github/workflows/release-candidate.yml) | [`release.yml`](https://github.com/garnet-org/agents-skills/blob/main/.github/workflows/release.yml) |
| Approval | None | The `production` environment requires a reviewer who is **not** the person who started the run |
| Tag | `v<version>-rc.<run>` (pre-release, never "latest") | `v<version>` |

## What the production workflow guarantees

1. **Verify** (no write access):
   - the run is on `main`, and `main` has not moved;
   - the version matches every manifest, and the tag does not exist yet;
   - both required **Validate** checks passed on that exact commit;
   - `npm test` passes;
   - two builds produce byte-identical archives, and `SHA256SUMS` verifies.
2. **Publish:** waits for the `production` environment approval. It then:
   - re-checks the archive digest against the verified build;
   - records a build provenance attestation;
   - creates the tag and release at the verified commit;
   - downloads the published assets and verifies them again.

Every step is in the workflow run log. The environment approval (who approved, and when) appears in the run's deployment history. Attestations can be checked with `gh attestation verify garnet-runtime-review-<version>.tar --repo garnet-org/agents-skills`.

## What a merge to `main` already does

Claude Code and Codex marketplaces and the Skills CLI install from the default branch, not from GitHub Releases. **Merging to `main` makes that version installable for everyone.** The production workflow gates only the GitHub Release (tag, archive, checksums and attestation). Approve the pull request that bumps the version as if it were the release, because for most users it is.

## Required repository settings

A repository administrator applies these once, after the pull request that adds the workflows is approved and merged. Until then the existing `release tags` ruleset lets only administrators create `v*` tags, so the release-candidate workflow fails at tag creation and publishes nothing. The workflow may leave a draft release, visible only to collaborators; delete that draft.

1. **Environment `production`** (Settings → Environments):
   - Required reviewers: the maintainers in `CODEOWNERS`.
   - **Prevent self-review:** on. The person who started the run cannot approve it.
   - **Allow administrators to bypass:** off.
   - Deployment branches: the named branch `main`. A custom policy is used rather than "protected branches", because `main` is protected by a ruleset.

   ```sh
   gh api -X PUT repos/garnet-org/agents-skills/environments/production --input - <<'EOF'
   {"prevent_self_review": true, "can_admins_bypass": false,
    "reviewers": [{"type":"User","id":113007230},{"type":"User","id":8040424},{"type":"User","id":3413596}],
    "deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}
   EOF
   gh api -X POST repos/garnet-org/agents-skills/environments/production/deployment-branch-policies \
     -f name=main -f type=branch
   ```
2. **Tag rulesets** (Settings → Rules). Edit the existing `release tags` ruleset rather than adding a second one:
   - **Production tags:** include `refs/tags/v*` and exclude `refs/tags/v*-rc.*`. Block creation, update and deletion. Replace the administrator bypass with a single bypass actor (see "Tag bypass actor" below).
   - **Release-candidate tags:** a new ruleset that includes `refs/tags/v*-rc.*` and blocks update and deletion. Creation stays open so the release-candidate workflow can tag.
3. **`main` ruleset:** keep pull requests with 1 approval, code-owner review, both Validate checks, no force push or deletion, and no bypass. Turn on **require approval of the most recent push**, so the approver is never the last person who pushed.
4. **Immutable releases** (Settings → General → Releases): on. This applies to releases published afterwards: their assets cannot be added, replaced or deleted, and their tag cannot be moved or deleted while the release exists. v0.2.0 was published before this and stays mutable.

### Tag bypass actor

Rulesets cannot limit a bypass to one workflow or one environment. Choose one of these:

- **Recommended: a dedicated release GitHub App.**
  - Its private key is stored as a secret of the `production` environment only. That makes it available only to jobs on `main` that a second person has approved.
  - The app is the only bypass actor on production tags.
  - The publish job mints the app's token with `actions/create-github-app-token` and passes it to `gh release create`.
  - The organization owner must create the app, so it is not part of this change.
- **Interim: the GitHub Actions integration** (actor ID 15368).
  - Any workflow's `GITHUB_TOKEN` can then create production tags. That includes a workflow pushed to **any branch** by anyone with write access, which runs without review or approval.
  - Use this only until the app exists, and treat production tags as approved only when the release run shows the environment approval.

## Verified against GitHub, and what remains possible

| Control | Enforced by | Holds? |
|---|---|---|
| Independent production approval | `production` environment, required reviewers | Yes, for the release workflow |
| No self-approval | `prevent_self_review` | Yes, for the person who triggered the run. If someone else re-runs the job, they become the triggering actor. |
| No routine admin bypass | `can_admins_bypass: false`, plus no bypass on `main` | Yes, until an administrator changes the setting |
| Exact commit and artifact binding | Workflow: `main` unchanged, `--target <sha>`, digest re-check, attestation, post-publish verification | Yes, inside the workflow |
| Required CI | Workflow queries both Validate check runs from `github-actions` on the exact SHA; the `main` ruleset requires them for merge | Yes |
| Production tag creation | Tag ruleset | Only as strong as the bypass actor (see above) |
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
- **Interim bypass:** with the GitHub Actions bypass, a workflow on any branch can create a production tag.

Configuring these settings supports change-management and supply-chain controls. It does not by itself establish compliance with any framework.
