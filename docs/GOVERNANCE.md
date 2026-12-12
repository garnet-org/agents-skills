# Repository Governance & Release Controls

This repository is a live distribution channel for Garnet Runtime Review skills and plugin manifests. Claude Code, Codex, and `npx skills` install directly from `main`, so merges to `main` are treated as release events.

## Scope & Two-Repo Boundary

- **This repository (`garnet-org/agents-skills`)**: Read-only, hook-free Runtime Review consumption artifacts (skills, client plugin manifests, HTTP MCP configuration, and opt-in agent templates).
- **Separate Research Preview repository (`garnet-org/garnet-session-receipt`)**: Executable in-session hooks and local VM recording workflows. Keeping executable hooks out of this repository preserves a clear read-only trust boundary for reviewers and marketplace audits.

## Maturity Tiers & Channels

| Tier | Branch / Tags | Requirements |
|---|---|---|
| **GA** | `main` · `vX.Y.Z` | Hook-free, read-only, independent reviewer approval, Immutable Releases, `SHA256SUMS` + build provenance attestation, clean-room E2E from this repository. |
| **Beta** | `next` · `vX.Y.Z-rc.N` | Tested in at least one clean-room repository with documented limits. Published only as GitHub Pre-releases; never merged to `main` until GA criteria pass. |
| **Research Preview** | Separate preview repo or `docs/preview/` | Executable in-session tools live in `garnet-org/garnet-session-receipt`. Hosted PR-reviewer notes stay markdown-only. |

### Versioning & Release History

- Use SemVer: patch (`v0.2.1`, `v0.2.2`) for docs, safeguards, or pin updates; minor (`v0.3.0`) for new verified client manifests or skill contract changes; `v1.0.0` once multi-client clean-room E2E and release governance are complete.
- Keep git and release history intact. Before enabling Immutable Releases, update the `v0.2.0` release description with a plain supersession note pointing users to `v0.2.1`.
- Bump external marketplace listings only on tagged stable releases pinned to the exact 40-character release commit SHA.

## GitHub Settings Checklist (Maintainer Runbook)

Apply these repository settings in **Settings → General / Collaborators / Rules / Environments / Code security**:

1. **Repository Rename (pre-`v0.2.1` decision)**:
   - Confirm the final repository slug before publishing `v0.2.1` or opening external marketplace listings (wrappers pin the repository URL directly). If renamed, verify GitHub redirect behavior and update canonical links across docs and manifests in the same wave.
2. **Repository Roles & Least Privilege (Org Admin Policy)**:
   - Align collaborator and team roles with organization admin policy: maintainers hold `Write` or `Maintain` rather than `Admin`; `Admin` stays restricted to organization administrators.
   - Review outside collaborators and deploy keys; keep unused keys removed.
3. **Branch Ruleset (`main`)**:
   - Require pull requests before merging with at least 1 approving review and CODEOWNERS review.
   - Enable **Dismiss stale pull request approvals when new commits are pushed** and **Require approval of the most recent reviewable push** (`require_last_push_approval`).
   - Require status checks: `Static validation (spec, manifests, safeguards, secrets, packaging)`, `Claude Code + Codex packaging (isolated install, discovery, MCP)`, and CodeQL.
   - Require linear history; block force pushes and branch deletion.
4. **`production` Environment**:
   - Add required reviewers from maintainers.
   - Set `prevent_self_review: true` and `can_admins_bypass: false`.
   - Restrict deployments to `main` only.
5. **Split Tag Rulesets**:
   - Stable tags (`v*`, excluding `v*-rc.*`): block creation, update, and deletion except for a dedicated organization-owned release GitHub App.
   - Pre-release tags (`v*-rc.*`): block update and deletion.
6. **Immutable Releases, Actions & Security Defaults**:
   - After updating the `v0.2.0` release note, enable **Immutable Releases** in repository settings.
   - Keep default `GITHUB_TOKEN` workflow permissions set to **Read repository contents and packages permissions** and disable Actions creating/approving pull requests.
   - Require approval for workflows from first-time / outside fork contributors.
   - Keep **Secret Scanning**, **Push Protection**, **Dependabot alerts**, and **Dependabot security updates** enabled.
7. **Pre-release Branch (`next`)**:
   - Create `next` for Beta/RC staging and move `release-candidate.yml` triggers there so `main` stays GA-only.

## Dogfooding Garnet on CI

`.github/workflows/ci.yml` runs `garnet-org/action` on both `static` and `platforms` jobs so every pull request in this repository produces a live Garnet Execution Profile and Runtime Review comment.

Workflow placement rules:
- `actions/checkout` runs first; `garnet-org/action` runs immediately after it.
- Pin `garnet-org/action` by full 40-character commit SHA from `https://www.garnet.ai/pins.txt` (currently `v2.6.1` at `800806fc092862eab406a1e7fab048a3608cfbef`). Never pin Jibril manually.
- Grant `id-token: write` only at the job level where OIDC recording runs; keep top-level workflow permissions `contents: read`.

## Verification Commands

```sh
npm test
node scripts/package.mjs
```

After cutting a release via `release.yml`, verify the published archive and provenance:

```sh
sha256sum -c SHA256SUMS
gh attestation verify dist/*.tar.gz --repo garnet-org/agents-skills
```
