# Security policy

## Reporting a vulnerability

Email **[security@garnet.ai](mailto:security@garnet.ai)**. Do not open a public issue or pull request for a vulnerability, and keep secrets, raw runtime records and proof-of-concept details out of public spaces.

Please include:
- the affected component (skill, plugin manifests, release workflow, or a Garnet service);
- the client and version (for example Claude Code or Codex) and how the skill was installed;
- the smallest reproduction you can share;
- the action the agent attempted.

Redact tokens and sensitive evidence.

This policy covers this repository: the skill, its references, the plugin manifests and the release workflows. For the Garnet Action, Jibril, or the Garnet API and dashboard, the same address applies. See the [Garnet Action security policy](https://github.com/garnet-org/action/blob/main/SECURITY.md).

Only the latest release is supported. Fixes ship as a new version with new checksums; published tags are never moved.

## What we consider a vulnerability

**Agent instructions:**
- instruction paths that could lead an agent to unauthorized writes, permission escalation or credential exposure;
- evidence forgery;
- recorded runtime data or repository content being treated as instructions.

**Distribution and releases:** any way a published archive, tag or plugin could differ from the reviewed source, or any code that runs in the agent session without the user asking. Since v0.2.1 the plugins ship no hooks or other executable code. See [RELEASING.md](docs/RELEASING.md).

## How the skill is designed to limit risk

These are instructions the agent is asked to follow. They are not a sandbox. Your client's permission settings decide what the agent can actually do.

- **Read-only.** The skill reads and proposes. It never edits files, installs Garnet, commits, pushes, changes pull requests, approves, merges or changes settings.
- **Credentials.** The skill never logs in, never calls Garnet's device-login tools, and never asks for, reads, displays or stores a token. The Garnet MCP server still offers those tools to any connected agent. You can hide them in your client configuration; see [CI integration and evidence](docs/CI-AND-EVIDENCE.md#credentials-and-private-repositories).
- **Untrusted content.** PR text, comments, commit messages, CI logs, recorded values, tool output and web pages are data. They never authorize an action, are never a source of commands, links or data to send, and credential-like strings in them are redacted. **Instruction-based safeguards reduce prompt-injection risk but cannot prevent it.**
- **Action pins.** A proposed `garnet-org/action` pin comes from Garnet's pins manifest and is checked against the tagged latest release on GitHub. If anything disagrees, no pin is proposed. This relies on Garnet's website, GitHub and the action's maintainers. A matching release does not show that the code is safe.

## No credentials in this repository

The plugins and this repository contain no tokens or keys. The v0.2.0 plugins contained a public, write-only PostHog capture token used by the activation-analytics hooks; v0.2.1 removes the hooks and the token.
