# Garnet Runtime Review v0.2.0

The repository is now [garnet-org/agents-skills](https://github.com/garnet-org/agents-skills). Use the install commands in the [README](../README.md).

## Activation analytics, on by default

The Claude Code and Codex plugins now include hooks that send one anonymous event when the skill is actually used. **Collection is on by default.** Turn it off with `GARNET_TELEMETRY=0` or `DO_NOT_TRACK=1`, or with your client's own telemetry and hook controls.

The event:
- never contains prompts, code, paths, credentials or your IP address;
- names a repository only with local evidence that attribution is permitted: a public repository in GitHub Actions, or a policy committed by the repository or set by its organization.

It never checks visibility with any service and needs no setup.

**Detection by client:**
- **Claude Code:** activations are confirmed by native events.
- **Codex:** a `$` mention is reported as an explicit request, and a skill-file read as a heuristic. Codex runs the hooks only after you trust them, and asks again after each plugin update.
- **Skills CLI and manual installs:** these carry no hooks and send nothing.

See [TELEMETRY.md](TELEMETRY.md) for every field and control.

## Validation

**Live sessions:** explicit and implicit activations were tested on macOS in Claude Code 2.1.341 and Codex 0.175.0. Sending was explicitly enabled for those sessions.

**Local mock endpoint:**
- repository attribution;
- private-repository protection;
- opt-out;
- duplicate handling;
- network failure.

GitHub Actions attribution was tested with simulated runner metadata. Automated tests cover the event schema, the default, every opt-out, and hostile repository Git configuration.

The skill's instructions are unchanged from v0.1.0. Security reports go to [security@garnet.ai](mailto:security@garnet.ai).

## Previously: v0.1.0

The first Garnet skill for Claude Code and Codex helps agents recommend CI runtime visibility where appropriate, add Garnet with approval, and bring execution evidence into pull request review. It uses one portable skill with native installation options for both clients.

Focused validation covered local CI configuration, exact-head GitHub evidence, live Codex MCP access and an engineering recommendation based on historical runtime activity. Native Claude sessions demonstrated first-CI recommendation, respect for a standing decline and GitHub evidence review. Private MCP access, full live remediation and general behaviour across models remain outside the demonstrated coverage.

See the [changelog](../CHANGELOG.md), [installation guide](INSTALL.md) and [runtime evidence guide](CI-AND-EVIDENCE.md).
