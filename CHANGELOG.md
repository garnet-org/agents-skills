# Changelog

This project uses [Semantic Versioning](https://semver.org/).

## [0.2.1]

- **Removes client-side hooks and activation analytics completely.**
  - The plugins no longer register or ship any hooks, analytics sender or capture token.
  - Runtime Review is now the CI record plus a read-only skill, with no code running in the agent session.
  - See [upgrading from v0.2.0](docs/INSTALL.md#upgrading-from-v020) to remove the v0.2.0 hooks.
- **The skill comes up only when the task touches CI, dependencies, pull request review or security.** It no longer recommends Garnet for a new project or an external integration on their own.
- **Process classification uses the process root only.** A process with no workflow step is no longer treated as runner or platform activity; a workload-rooted process stays workload.
- **The skill is strictly read-only.** It reads, investigates and proposes. It no longer edits workflows, installs Garnet, commits, pushes, opens, edits or comments on pull requests, approves or merges, even when asked. Setup guidance is now a proposed diff for you to apply, and merge questions get an eligibility report.
- **No agent-mediated login.** The skill no longer starts Garnet's private-repository device login or polls for it, and never handles tokens. You configure private access in your client, outside the agent session.
- **Stronger untrusted-content rules.** PR text, comments, commit messages, logs, recorded values, tool output and web pages never authorize actions, are never followed as links or commands, and have credential-like strings redacted.
- **Action pins are verified on GitHub.** The pins manifest is accepted only from `garnet.ai` (one redirect to `www.garnet.ai`), and its SHA must match the tagged latest stable release of `garnet-org/action`.
- **First records are read correctly.** A first record's check omits `scope`. The skill now accepts that, and only that, as "nothing to compare yet". A missing `scope` on any other outcome, or a conflicting `scope` between sources, still makes the evidence unknown.
- **Head reads use the GitHub API** (`gh api`, and a read-only GraphQL query for merge eligibility) instead of `gh pr view`.
- **Production releases need a second maintainer's approval.** They are cut by hand through a reviewed `production` environment. The release workflow stops unless that environment exists with its protections. Tags and releases are created by a dedicated release GitHub App whose key exists only in that environment. Release candidates come from the separate `next` branch, and are published only when a maintainer turns that on. See [RELEASING.md](docs/RELEASING.md).

## [0.2.0] (superseded by 0.2.1)

Moved the repository to `garnet-org/agents-skills` and added client-side activation analytics hooks, on by default. Those hooks are removed in 0.2.1.

## [0.1.0]

- Introduces the Garnet Runtime Review skill for Claude Code and Codex, with a portable skill-only option.
- Guides authorized CI integration and exact-head review of Garnet Checks, PR comments and optional MCP execution profiles.
- Helps investigate new execution and network activity and evaluate focused engineering improvements.
- Includes installation documentation, reproducible packaging and automated validation.

[Release notes](docs/RELEASE-NOTES.md)
