# Repository Governance & Release Controls

This repository is a live distribution channel for Garnet Runtime Review skills and plugin manifests. Claude Code, Codex, and `npx skills` install directly from `main`, so merges to `main` are treated as release events.

## Scope & Two-Repo Boundary

- **This repository (`garnet-org/agents-skills`)**: Read-only, hook-free Runtime Review consumption artifacts (skills, client plugin manifests, HTTP MCP configuration, and opt-in agent templates).
- **Executable in-session hooks and local VM recording** are out of scope here. If they ship, they ship from a separate repository (not yet public). Keeping executable hooks out of this repository preserves a clear read-only trust boundary for reviewers and marketplace audits.

## Maturity Tiers & Channels

> **Proposed; pending maintainer decision (issue #9).** Release candidates come from `next`; see [RELEASING.md](RELEASING.md#release-candidate-channel-next).

| Tier | Branch / Tags | Requirements |
|---|---|---|
| **GA** | `main` · `vX.Y.Z` | Hook-free, read-only, independent reviewer approval, Immutable Releases, `SHA256SUMS` + build provenance attestation, clean-room E2E from this repository. |
| **Beta** | `next` · `vX.Y.Z-rc.N` | Tested in at least one clean-room repository with documented limits. Published only as GitHub Pre-releases; never merged to `main` until GA criteria pass. |
| **Research Preview** | Separate preview repo or `docs/preview/` | Executable in-session tools live in a separate repository. Hosted PR-reviewer notes stay markdown-only. |

### Versioning & Release History

- Use SemVer: patch (`v0.2.1`, `v0.2.2`) for docs, safeguards, or pin updates; minor (`v0.3.0`) for new verified client manifests or skill contract changes; `v1.0.0` once multi-client clean-room E2E and release governance are complete.
- Keep git and release history intact. Before enabling Immutable Releases, update the `v0.2.0` release description with a plain supersession note pointing users to `v0.2.1`.
- Bump external marketplace listings only on tagged stable releases pinned to the exact 40-character release commit SHA.

## GitHub Settings Checklist (Maintainer Runbook)

[RELEASING.md](RELEASING.md#required-repository-settings) is the single source for the release settings, with exact commands, order and rollback. Check them read-only at any time:

```sh
GITHUB_REPOSITORY=garnet-org/agents-skills node scripts/check-repo-governance.mjs --app-id <release App ID>
```

In summary:

1. **Repository name:** decide before any external marketplace listing (issue #8), because listing wrappers pin the repository URL. If renamed, verify GitHub's redirects and update every canonical link in one change.
2. **Release GitHub App:** organization-owned, Contents read and write only, installed on this repository only. Its key is stored only as a secret of the `production` environment. It is the only bypass actor on production tags.
3. **`main` ruleset:** pull requests with 1 approving code-owner review; stale approvals dismissed; approval of the most recent push; both Validate checks and CodeQL required; linear history; no force pushes, deletion or bypass.
4. **`production` environment:** required maintainer reviewers, `prevent_self_review: true`, `can_admins_bypass: false`, deployments from `main` only.
5. **Tag rulesets:** `v*` excluding `v*-rc.*` blocks creation, update and deletion except for the release App. `v*-rc.*` blocks update and deletion.
6. **Roles:** maintainers hold Write or Maintain; Admin stays with organization administrators. Reduce a direct Admin grant only after the first release has published through the App, so that someone can still tag if the App fails.
7. **Immutable releases:** turn on after v0.2.1 is published and the v0.2.0 notes carry the superseded notice. Release notes stay editable afterwards.
8. **Actions and security defaults:** default `GITHUB_TOKEN` read-only; Actions cannot create or approve pull requests; approval required for outside fork contributors; secret scanning, push protection, Dependabot alerts and security updates on.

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

After a release is published by `release.yml`, verify the published archive and provenance:

```sh
gh release download v<version> --repo garnet-org/agents-skills -D release
(cd release && sha256sum -c SHA256SUMS)
gh attestation verify release/garnet-runtime-review-<version>.tar --repo garnet-org/agents-skills
```
