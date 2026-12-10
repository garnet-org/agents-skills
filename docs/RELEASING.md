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

## Required repository settings

A repository administrator applies these once. They take effect only together with the workflows.

1. **Environment `production`** (Settings → Environments):
   - Required reviewers: the maintainers in `CODEOWNERS`.
   - **Prevent self-review:** on.
   - **Allow administrators to bypass:** off.
   - Deployment branches: `main` only.

   ```sh
   gh api -X PUT repos/garnet-org/agents-skills/environments/production --input - <<'EOF'
   {"prevent_self_review": true, "can_admins_bypass": false,
    "reviewers": [{"type":"User","id":113007230},{"type":"User","id":8040424},{"type":"User","id":3413596}],
    "deployment_branch_policy": {"protected_branches": true, "custom_branch_policies": false}}
   EOF
   ```
2. **Tag rulesets** (Settings → Rules):
   - **Production tags:** include `refs/tags/v*`, exclude `refs/tags/v*-rc.*`. Block creation, update and deletion. Only the **GitHub Actions** integration may bypass, so production tags come only from reviewed workflows on `main`.
   - **Release-candidate tags:** include `refs/tags/v*-rc.*`. Block update and deletion.
3. **`main` ruleset:** keep pull requests with 1 approval, code-owner review, both Validate checks, no force push or deletion, and no bypass. Add **require approval of the most recent push**, so the approver is never the last person who pushed.
4. **Immutable releases** (Settings → General → Releases): on. Published release assets and their tags cannot then be changed.

## What remains possible, and is not prevented by these settings

- **Repository administrators** can still change rulesets, environments and repository settings, or turn immutable releases off unless the organization enforces it. These changes are recorded in the organization audit log. Treat any such change as an exception that needs a written reason.
- **Release candidates** are published without approval by design. They are marked pre-release and never "latest".
- **The GitHub Actions bypass on production tags** applies to any workflow on `main`. Workflow changes themselves require a reviewed pull request.

Configuring these settings supports change-management and supply-chain controls. It does not by itself establish compliance with any framework.
