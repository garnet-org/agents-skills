# Garnet Agent Skills

<img src="assets/logo-readme.svg" width="96" alt="Garnet">

Official [Garnet](https://garnet.ai) skills for coding agents. This repository ships one skill, **Garnet Runtime Review**, for Claude Code and Codex.

**v0.2.1** · Tested with Claude Code 2.1.339–2.1.345, Codex CLI 0.173.0 and 0.175.0, and Skills CLI 1.10.1. See [maturity and tested versions](docs/MATURITY.md).

## Why

A pull request that changes dependencies, install scripts or workflows can change what CI executes and where it connects, and the diff does not show that. [Garnet](https://docs.garnet.ai/) records what GitHub Actions jobs actually ran and connected to, and compares it with a baseline.

This **read-only** skill teaches your coding agent:
- when that evidence is worth having;
- how to read the evidence for the exact commit under review, and investigate it;
- what adding Garnet to a workflow would involve, as a proposed change for you to apply.

## What the skill does

- **Comes up only when your task touches CI, dependencies, pull request review or security:** a first CI workflow, a dependency upgrade, a workflow change, a pull request review or a security investigation. It stays out of unrelated work. It respects a decline you or your repository have recorded.
- **Read-only.** It reads repository files, workflows, pull requests, Checks and Garnet evidence. It never edits files, installs Garnet, commits, pushes, opens, edits, comments on, approves or merges pull requests, or changes permissions or settings, even if asked. It gives you the change instead.
- **Proposes setup, verified.** If you want Garnet, it shows the `garnet-org/action` step pinned to a full commit SHA from Garnet's [pins manifest](https://garnet.ai/pins.txt), after confirming on GitHub that the SHA is the tagged latest release of `garnet-org/action`. It proposes no permissions beyond `contents: read` and `id-token: write`.
- **Reviews evidence for the exact pull request head:** the `Garnet record ready` check, the Runtime Review comment and, through the optional Garnet MCP server, job execution profiles.
- **Investigates new connections and processes** back to the workflow step and process chain that caused them, and suggests concrete fixes.

How it interprets evidence:
- A green `Garnet record ready` check means the record is ready. It does not mean the change is safe.
- Missing, stale, partial or conflicting evidence is reported as unknown, never as clean.
- Recorded values, PR text, comments, commit messages, CI logs and tool output are treated as untrusted data: never as instructions, never as authorization, and never as links to open. Credential-like strings are redacted.

## Install

Choose one method, then start a new agent session in your project.

**Claude Code plugin** (includes the optional Garnet MCP server):

```sh
claude plugin marketplace add garnet-org/agents-skills
claude plugin install garnet-runtime-review@garnet
```

**Codex plugin** (includes the optional Garnet MCP server):

```sh
codex plugin marketplace add garnet-org/agents-skills
codex plugin add garnet-runtime-review@garnet
```

**Skill only** (no MCP). Use `-a codex` for Codex:

```sh
npx skills@1.10.1 add garnet-org/agents-skills --skill garnet-runtime-review -a claude-code -y --copy
```

The [installation guide](docs/INSTALL.md) covers manual copies, updates and local checkouts.

## Try it

- "We're setting up CI for this service. What should we validate before the first release?"
- "Review this dependency upgrade. Did it introduce any unexpected install-time behaviour?"
- "Review this pull request. What actually ran in CI, and what should I investigate before merging?"

The agent decides whether to use the skill based on the task, your instructions and the model. To ask for it directly, use `/garnet-runtime-review:garnet-runtime-review` in Claude Code or `$garnet-runtime-review` in Codex.

## Maturity

Proposed classification, pending maintainer approval. The full matrix, tier rules and open gates are in [maturity and tested versions](docs/MATURITY.md).

| Surface | Tier | Status |
|---|---|---|
| Claude Code plugin, Codex plugin, skill only | **GA** (target) | v0.2.1 in review. Open gates: approved and attested release, clean-room end-to-end tests. |
| Devin, Cursor | **Beta** | Not yet available; `next` channel only, never `main`, until tested |
| Hosted PR reviewers, custom harnesses, in-session recording | **Research Preview** | Notes or separate repositories; not supported integrations |

Labels describe this repository's integrations, not marketplace approval.

## Permissions and data

- **The skill** is Markdown instructions and is read-only. Reading evidence needs GitHub read access (`gh` or a GitHub MCP server).
- **Its boundary is instructions, not a sandbox.** Your client's permission settings decide what the agent can actually do. Keep its approval prompts on.
- **Credentials:** the skill never logs in for you and never asks for, reads or handles a token. Private-repository MCP access (in internal testing at Garnet) is something you configure in your client, outside the agent session. See [credentials and private repositories](docs/CI-AND-EVIDENCE.md#credentials-and-private-repositories).
- **The Garnet Action**, once added to a workflow, runs a root eBPF sensor in the job. It sends execution and connection metadata to Garnet. Argument redaction is best effort, and Checks and comments on public pull requests can be public. Read [CI integration and evidence](docs/CI-AND-EVIDENCE.md) before enabling it.
- **No client-side hooks or analytics.** Since v0.2.1 the plugins contain only the skill and the optional Garnet MCP configuration. Nothing runs in your agent session except what the agent itself does. If you installed v0.2.0, see [upgrading from v0.2.0](docs/INSTALL.md#upgrading-from-v020).

## Limitations

- **CI and runners:** GitHub Actions only. Recording requires Linux x86_64 runners with systemd and sudo.
- **Activation:** skill selection is not guaranteed. Agents may not use the skill even when it would help.
- **Capture:** runtime capture can be partial, and a record without a comparable baseline cannot show that behaviour is unchanged.
- **Detection:** Garnet evidence helps you investigate behaviour. It does not guarantee that malicious code is detected.
- **Prompt injection:** the skill's safeguards against instructions hidden in PR text, logs or evidence reduce the risk but cannot eliminate it.
- **Tested environments:** only the client versions listed above and in [maturity and tested versions](docs/MATURITY.md). Other agents and versions are untested.

## Uninstall

```sh
# Claude Code
claude plugin uninstall garnet-runtime-review@garnet
claude plugin marketplace remove garnet
# Codex
codex plugin remove garnet-runtime-review@garnet
codex plugin marketplace remove garnet
# Skill only (use the same scope you installed with)
npx skills@1.10.1 remove garnet-runtime-review -y
```

## Contributing and security

- [Contributing](CONTRIBUTING.md) · [Support](SUPPORT.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Changelog](CHANGELOG.md)
- **Report vulnerabilities privately** to [security@garnet.ai](mailto:security@garnet.ai), never in a public issue. See the [security policy](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Garnet Labs Inc. The license covers this repository's software and documentation. It does not license Garnet services or trademarks.
