# Changelog

This project uses [Semantic Versioning](https://semver.org/).

## [0.2.0]

- **The repository moves to [garnet-org/agents-skills](https://github.com/garnet-org/agents-skills).** Install commands, plugin metadata and the skill's `metadata.source` use the new location.
- **Adds activation analytics to the Claude Code and Codex plugins, on by default.**
  - Opt out with `GARNET_TELEMETRY=0` or `DO_NOT_TRACK=1`. Every opt-out wins, including the clients' own telemetry and hook controls.
  - Skills CLI and manual installs carry no hooks and send nothing.
- **Each event is anonymous and schema-validated:**
  - it carries no prompts, code, paths, credentials or IP address;
  - it names a repository only with local evidence that this is permitted: a public repository in GitHub Actions, or a committed repository policy or organization policy;
  - no repository is looked up, and no developer setup is needed.
- **Detection is labelled by confidence.** Claude Code activations are confirmed native events. Codex `$` mentions are explicit requests, and Codex skill-file reads are heuristic.
- **Codex runs the hooks only after you trust them,** and asks again after each plugin update.
- **The sender treats the inspected repository as untrusted.** Repository-local Git configuration (`core.fsmonitor`, textconv drivers) cannot run code through it.
- **Security reports go to security@garnet.ai** ([SECURITY.md](SECURITY.md)).
- **The canonical skill's instructions are unchanged.** Only `metadata.version` and `metadata.source` changed.

[Telemetry details](docs/TELEMETRY.md)

## [0.1.0]

- Introduces the Garnet Runtime Review skill for Claude Code and Codex, with a portable skill-only option.
- Guides authorized CI integration and exact-head review of Garnet Checks, PR comments and optional MCP execution profiles.
- Helps investigate new execution and network activity and evaluate focused engineering improvements.
- Includes installation documentation, reproducible packaging and automated validation.

[Release notes](docs/RELEASE-NOTES.md)
