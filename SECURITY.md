# Security policy

## Reporting a vulnerability

Email **[security@garnet.ai](mailto:security@garnet.ai)**. Do not open a public issue or pull request for a vulnerability, and keep secrets, raw runtime records and proof-of-concept details out of public spaces.

Please include:
- the affected component (skill, plugin hooks, manifests, or a Garnet service);
- the client and version (for example Claude Code or Codex) and how the skill was installed;
- the smallest reproduction you can share;
- the action the agent attempted.

Redact tokens and sensitive evidence.

This policy covers this repository: the skill, its references, the plugin manifests and the analytics hooks. For the Garnet Action, Jibril, or the Garnet API and dashboard, the same address applies. See the [Garnet Action security policy](https://github.com/garnet-org/action/blob/main/SECURITY.md).

Only the latest release is supported. Fixes ship as a new version with new checksums; published tags are never moved.

## What we consider a vulnerability

**Agent instructions:**
- instruction paths that could lead an agent to unauthorized writes, permission escalation or credential exposure;
- evidence forgery;
- recorded runtime data or repository content being treated as instructions.

**Analytics hooks (`hooks/`):** any way the sender could
- send something [TELEMETRY.md](docs/TELEMETRY.md) says it never sends, such as prompts, code, paths, credentials, your IP address, or a repository name without permitted attribution;
- ignore an opt-out;
- run while its hooks are untrusted or disabled;
- execute code from the repository it inspects;
- block the agent.

## Public analytics token

The PostHog capture token (`phc_…`) in `hooks/garnet-activation.mjs` is intentionally public. PostHog designs it as a write-only ingestion key. Because anyone can use it, activation events are unauthenticated and are never used for billing, access or security decisions. This repository contains no personal PostHog key and no Slack credential. Reports that the token is visible are not vulnerabilities; reports of how it could be abused against users are welcome.
