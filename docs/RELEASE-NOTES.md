# Garnet Runtime Review v0.2.1

## No client-side hooks or analytics

**What changed:** v0.2.1 removes the activation-analytics hooks that v0.2.0 added to the Claude Code and Codex plugins. The plugins now contain only:
- the skill;
- its four references;
- the optional Garnet MCP configuration.

Nothing runs in your agent session except what the agent itself does. Garnet Runtime Review is the CI record from the Garnet Action and GitHub App, plus this read-only skill.

**If you installed v0.2.0:**
- Update to remove the hooks: see [upgrading from v0.2.0](INSTALL.md#upgrading-from-v020).
- Until you update, `GARNET_TELEMETRY=0` stops v0.2.0 from sending.
- Skills CLI and manual installations never had hooks.

## Strictly read-only

The skill reads and proposes. It never edits files, installs Garnet, commits, pushes, opens, edits, comments on, approves or merges pull requests, or changes permissions or settings. If you ask for a change, it gives you the change to apply. These are instructions to the agent, not a sandbox: your client's permission settings still decide what the agent can do.

## Security hardening

- **No agent-mediated login.** The skill never starts Garnet's private-repository device login, never polls for it, and never handles a token. Configure private access in your client, outside the agent session. The Garnet MCP server still offers the login tools; you can hide them in your client configuration ([details](CI-AND-EVIDENCE.md#credentials-and-private-repositories)).
- **Untrusted content.** PR text, comments, commit messages, logs, recorded values, tool output and web pages never authorize an action, and are never followed as links or commands. Credential-like strings are redacted. This reduces prompt-injection risk; it cannot eliminate it.
- **First records are read correctly.** Garnet's first record for a pull request has nothing to compare, and its check omits `scope`. Earlier v0.2.1 builds treated that check as malformed and reported the evidence as unknown. The skill now accepts a missing `scope` only on `first`, reports "nothing to compare yet", and still treats a missing or conflicting `scope` on any other outcome as unusable.
- **Head reads use the GitHub API.** The skill reads a pull request's head with `gh api` (and a read-only GraphQL query for merge eligibility) instead of `gh pr view`, which some agents' command guards block.
- **Verified Action pins.** A proposed `garnet-org/action` pin must match the tagged latest stable release on GitHub; otherwise none is proposed ([trust assumptions](CI-AND-EVIDENCE.md#action-pin-verification)).

## Narrower, task-led relevance

The skill brings Garnet up only when your task touches CI, dependencies, pull request review or security. It does not recommend Garnet:
- because a repository or new project exists;
- in unrelated application, frontend or documentation work.

When a repository already has Garnet evidence, the skill uses it to help with that task.

## Process classification by root

When investigating recorded activity, the skill classifies each execution chain by its process root. A process that is not tied to a workflow step is no longer assumed to be runner or platform activity: a workload-rooted process stays workload, and an undeterminable root is reported as evidence-limited.

## Release process

Production releases are cut by hand and published only after a second maintainer approves. Release candidates come from the separate `next` branch, and are published only when maintainers turn that on. See [RELEASING.md](RELEASING.md).

## Previously: v0.2.0 (superseded)

v0.2.0 moved the repository to `garnet-org/agents-skills` and added the analytics hooks that this release removes.

## Previously: v0.1.0

The first Garnet skill for Claude Code and Codex helped agents recommend CI runtime visibility where appropriate, add Garnet with approval (removed in v0.2.1, which is read-only), and bring execution evidence into pull request review. It uses one portable skill with native installation options for both clients.

Focused validation covered local CI configuration, exact-head GitHub evidence, live Codex MCP access and an engineering recommendation based on historical runtime activity. Native Claude sessions demonstrated first-CI recommendation, respect for a standing decline and GitHub evidence review. Private MCP access, full live remediation and general behaviour across models remain outside the demonstrated coverage.

See the [changelog](../CHANGELOG.md), [installation guide](INSTALL.md) and [runtime evidence guide](CI-AND-EVIDENCE.md).
