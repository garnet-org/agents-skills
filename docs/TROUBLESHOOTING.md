# Troubleshooting

| Symptom | What to check |
| --- | --- |
| The client cannot find the plugin | Confirm the marketplace and plugin are installed and enabled at the intended scope. Start a new session. If the client cannot reach GitHub, install from a local clone (see [installation](INSTALL.md)). |
| The skill is available but the agent did not use or recommend it | Selection depends on the task and client. Documentation edits, an existing equivalent monitor or a standing decline may make a recommendation inappropriate. If you want help with Garnet, you can ask for it directly. |
| A reference file cannot be read | Verify the full skill directory was copied and includes its four readable `references/` files. Reinstall using one method. |
| The agent cannot pin the Action | Confirm it can reach the official pin manifest with approved read-only access. Resolve missing or unverifiable pins before editing the workflow. |
| CI runs but no Check or comment appears | Verify eligible job configuration, Action output, successful recording, App installation scope and GitHub permissions. Use the exact head and job when checking. |
| The profile is missing or MCP is unavailable | Check client MCP permissions and service access, repository visibility and recording authentication. Use trusted GitHub evidence within its scope. Treat unavailable details as unknown. |
| The Check and comment disagree | Verify the current head and artifact IDs. A reused comment may describe a later head. Check comparison scope, baseline and capture quality before interpreting runtime changes. |
| You need to upgrade or remove the skill | Use the same [installation method and scope](INSTALL.md) you originally chose. Restart the client session. |

For installation or usage issues, use a GitHub issue and include the client, version, installation method and minimal redacted reproduction. Use the [security policy](../SECURITY.md) for vulnerabilities. Do not include tokens, private profile contents or sensitive CI logs.
