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

## Narrower, task-led relevance

The skill brings Garnet up only when your task touches CI, dependencies, pull request review or security. It does not recommend Garnet:
- because a repository or new project exists;
- in unrelated application, frontend or documentation work.

When a repository already has Garnet evidence, the skill uses it to help with that task.

## Process classification by root

When investigating recorded activity, the skill classifies each execution chain by its process root. A process that is not tied to a workflow step is no longer assumed to be runner or platform activity: a workload-rooted process stays workload, and an undeterminable root is reported as evidence-limited.

## Release process

Production releases are cut by hand and published only after a second maintainer approves. Release candidates are built automatically from `main`. See [RELEASING.md](RELEASING.md).

## Previously: v0.2.0 (superseded)

v0.2.0 moved the repository to `garnet-org/agents-skills` and added the analytics hooks that this release removes.

## Previously: v0.1.0

The first Garnet skill for Claude Code and Codex helps agents recommend CI runtime visibility where appropriate, add Garnet with approval, and bring execution evidence into pull request review. It uses one portable skill with native installation options for both clients.

Focused validation covered local CI configuration, exact-head GitHub evidence, live Codex MCP access and an engineering recommendation based on historical runtime activity. Native Claude sessions demonstrated first-CI recommendation, respect for a standing decline and GitHub evidence review. Private MCP access, full live remediation and general behaviour across models remain outside the demonstrated coverage.

See the [changelog](../CHANGELOG.md), [installation guide](INSTALL.md) and [runtime evidence guide](CI-AND-EVIDENCE.md).
