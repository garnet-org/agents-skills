# Maturity and tested versions

> **Proposed classification; pending maintainer approval (issue #9).** A surface's label describes this repository's integration with that client or channel. It is not the maturity of Garnet itself, and it is not a marketplace or directory approval. No listing on any directory has been approved.

## Tiers

| Tier | Channel | A surface is in this tier only when |
|---|---|---|
| **GA** | `main` and stable `vX.Y.Z` releases | It is hook-free and read-only. The release has independent reviewer approval, checksums and a provenance attestation, and immutable releases are enabled. Installation is verified in isolation from this repository. Clean-room end-to-end testing from this repository covers every record state (first, changed, unchanged, pending or stale, missing, public and private notice). |
| **Beta** | `next` and `vX.Y.Z-rc.N` pre-releases only, never `main` | It loads the same read-only skill and is tested in at least one clean-room repository, with its limits written down. |
| **Research Preview** | Markdown notes in `docs/preview/`, or a separate repository | Its behaviour or timing is not yet established. Nothing here ships as a supported integration. |

A manifest, a passing static test, a successful install or a synthetic agent test is not enough for GA.

## Surfaces

| Surface | Tier | Installation | Evidence access | End-to-end verification | Limitations |
|---|---|---|---|---|---|
| Claude Code plugin | **GA** (target; gates open) | `claude plugin marketplace add garnet-org/agents-skills`, then `claude plugin install garnet-runtime-review@garnet` | Check, App comment and Garnet MCP | Isolated install, discovery and MCP connection on every pull request. Agent tests with fixtures and live public records. **Clean-room end-to-end testing across all record states: open (issue #10)** | Skill selection depends on the model. The read-only boundary is instructions, not a sandbox. |
| Codex plugin | **GA** (target; gates open) | `codex plugin marketplace add garnet-org/agents-skills`, then `codex plugin add garnet-runtime-review@garnet` | Check, App comment and Garnet MCP | As for Claude Code. **Clean-room end-to-end testing: open (issue #10)** | As for Claude Code |
| Skill only (Skills CLI or manual copy) | **GA** (target; gates open) | `npx skills add garnet-org/agents-skills`, or copy `skills/garnet-runtime-review/` | Check and App comment through GitHub. No MCP unless you add it yourself. | Installs byte-identical with Skills CLI 1.10.1 (Claude Code and Codex targets) and a manual copy | No MCP configuration included |
| Devin plugin | **Beta** (not yet available) | Not on `main`. A manifest is proposed in #5 for the `next` channel. | — | Install from this repository and clean-room testing: **open (issue #10)** | Devin documents no way to hide individual MCP tools. Only the skill's instructions keep the agent away from Garnet's login tools. |
| Cursor | **Beta** (not yet available) | None yet | — | **Not started (issue #10)** | — |
| Hosted PR reviewers (Devin Review, Greptile, CodeRabbit, Qodo, Cursor Bugbot) | **Research Preview** | Markdown notes only (issue #12) | They read the App comment. MCP use is unproven. | Not established | Whether they re-run after the record is ready is unproven |
| Custom review harnesses | **Research Preview** | Integration guide in preparation (issue #12) | The `Garnet record ready` check, then the Garnet MCP | Not established | — |
| In-session recording ("Session Receipt") | **Research Preview** | Separate repository, not yet public | — | — | Not part of this repository. Executable hooks never ship here. |

**Gates still open for GA**, as of v0.2.1 in review:
1. Independent approval and merge of v0.2.1.
2. The v0.2.1 release, published through the approved workflow with checksums and provenance attestation, then immutable releases.
3. Clean-room end-to-end testing from this repository across all record states (issue #10).

Until these close, `main` serves v0.2.1 as a release candidate. Before v0.2.1 merges, `main` still serves v0.2.0.

## Evidence access (Garnet, not this repository)

| Repository | GitHub Check and App comment | Garnet MCP (`pr_review`, `profiles`) |
|---|---|---|
| Public | With GitHub read access | No login needed |
| Private | With GitHub read access | Needs a project token that **you** configure in your client, outside the agent session. Garnet documents private access as in internal testing, and private OIDC profiles are not yet readable over MCP. |

The skill never runs Garnet's login tools. A ready record is evidence of what ran. It is not approval, and it does not show that software is safe.

## Tested versions

Claude Code 2.1.339–2.1.345, Codex CLI 0.173.0 and 0.175.0, Skills CLI 1.10.1. Other clients and versions are untested.

## Moving between tiers

| Surface | Next tier | Remaining requirements | Tracked in |
|---|---|---|---|
| Claude Code, Codex, skill only | GA (confirmed) | Gates 1–3 above | #6, #10 |
| Devin | Beta, then GA | Manifest on `next`. Install from this repository, with the skill fully loaded. Exact-head reads, and first, changed, unchanged, stale, missing and conflicting records. Read-only, credential and untrusted-content behaviour. Then the GA gates. | #10; listing #11 |
| Cursor | Beta, then GA | Verified manifest format, then the same tests as Devin | #10; listing #11 |
| Hosted reviewers, custom harnesses | Beta | A source-verified guide, trigger-on-check behaviour, current-head citation, and unknown (never clean) for pending or missing records | #12 |
| All surfaces | — | Discovery and full-instruction loading measured on real tasks, with no unsolicited use on unrelated work | #13 |
