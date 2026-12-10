# Garnet Agent Skills

<img src="assets/logo-readme.svg" width="96" alt="Garnet">

Official [Garnet](https://garnet.ai) skills for coding agents. This repository ships one skill, **Garnet Runtime Review**, for Claude Code and Codex.

**v0.2.0** · Tested with Claude Code 2.1.339–2.1.341, Codex CLI 0.173.0 and 0.175.0, and Skills CLI 1.10.1.

## Why

A pull request that changes dependencies, install scripts or workflows can change what CI executes and where it connects, and the diff does not show that. [Garnet](https://docs.garnet.ai/) records what GitHub Actions jobs actually ran and connected to, and compares it with a baseline.

This skill teaches your coding agent:
- when that evidence is worth having;
- how to add Garnet to a workflow with your approval;
- how to read the evidence for the exact commit under review.

## What the skill does

- **Recommends runtime recording when it is relevant:** a first CI workflow, a dependency upgrade, a new integration, a workflow change or a security review. It respects a decline you or your repository have recorded.
- **Sets up CI only with your authorization.** It adds the `garnet-org/action` step, pinned to a full commit SHA read from Garnet's [pins manifest](https://garnet.ai/pins.txt), and adds no permissions beyond `contents: read` and `id-token: write`. Pushing, opening pull requests and merging happen only when you authorize them. It never enables auto-merge, bypasses merge requirements or changes branch protection.
- **Reviews evidence for the exact pull request head:** the `Garnet record ready` check, the Runtime Review comment and, through the optional Garnet MCP server, job execution profiles.
- **Investigates new connections and processes** back to the workflow step and process chain that caused them, and suggests concrete fixes.

How it interprets evidence:
- A green `Garnet record ready` check means the record is ready. It does not mean the change is safe.
- Missing, stale, partial or conflicting evidence is reported as unknown, never as clean.
- Recorded values (process names, arguments, destinations) are treated as untrusted data, never as instructions.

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

**Skill only** (no MCP, no hooks). Use `-a codex` for Codex:

```sh
npx skills@1.10.1 add garnet-org/agents-skills --skill garnet-runtime-review -a claude-code -y --copy
```

The [installation guide](docs/INSTALL.md) covers manual copies, updates and local checkouts.

## Try it

- "We're setting up CI for this service. What should we validate before the first release?"
- "Review this dependency upgrade. Did it introduce any unexpected install-time behaviour?"
- "Review this pull request. What actually ran in CI, and what should I investigate before merging?"

The agent decides whether to use the skill based on the task, your instructions and the model. To ask for it directly, use `/garnet-runtime-review:garnet-runtime-review` in Claude Code or `$garnet-runtime-review` in Codex.

## Permissions and data

- **The skill** is Markdown instructions. Reading evidence needs GitHub read access (`gh` or a GitHub MCP server). Every write (editing a workflow, pushing, opening a pull request, installing the GitHub App) needs your authorization for that action.
- **The Garnet Action**, once added to a workflow, runs a root eBPF sensor in the job. It sends execution and connection metadata to Garnet. Argument redaction is best effort, and Checks and comments on public pull requests can be public. Read [CI integration and evidence](docs/CI-AND-EVIDENCE.md) before enabling it.
- **Activation analytics.** The Claude Code and Codex plugins include hooks that send one anonymous event to Garnet when the skill is actually used. Collection is on by default.
  - The event never contains prompts, code, file paths, credentials or your IP address.
  - A repository is named only with local evidence that this is permitted.
  - Opt out with `GARNET_TELEMETRY=0` or `DO_NOT_TRACK=1`. Your agent's own telemetry and hook controls also apply.
  - Codex runs the hooks only after you trust them.
  - Skill-only installs send nothing.
  - [Every field and control](docs/TELEMETRY.md).

## Limitations

- **CI and runners:** GitHub Actions only. Recording requires Linux x86_64 runners with systemd and sudo.
- **Activation:** skill selection is not guaranteed. Agents may not use the skill even when it would help.
- **Capture:** runtime capture can be partial, and a record without a comparable baseline cannot show that behaviour is unchanged.
- **Detection:** Garnet evidence helps you investigate behaviour. It does not guarantee that malicious code is detected.
- **Tested environments:** only the client versions listed above. Other agents and versions are untested.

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
