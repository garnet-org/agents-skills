# Install Garnet Runtime Review

Choose a native plugin if you want the bundled Garnet MCP registration. Choose Skills CLI or a manual copy for the same skill without MCP. A client session needs its normal sign-in and tool permissions. Installing the skill needs no Garnet token. GitHub access is separate.

Verified client versions are Claude Code 2.1.339 to 2.1.341, Codex CLI 0.173.0 and 0.175.0, and Skills CLI 1.10.1. These are tested versions. Client-managed policy can restrict third-party plugin sources or MCP tools.

## Native plugins

Follow the [README](../README.md) to install from GitHub. To install from a local clone or an unpacked release archive instead, run these commands from its root directory:

```sh
claude plugin marketplace add "$PWD"
claude plugin install garnet-runtime-review@garnet
# Or for Codex
codex plugin marketplace add "$PWD"
codex plugin add garnet-runtime-review@garnet
```

Check Claude Code with `claude plugin details garnet-runtime-review@garnet`. Check the installed entry with `codex plugin list`. The marketplace and plugin manifests carry the version. Open a new session in your own project after installing or updating. [Claude Code plugins](https://code.claude.com/docs/en/discover-plugins) · [Codex plugins](https://developers.openai.com/plugins/build/plugins)

For **Devin**, install from **Customize → Plugins → Add plugin → From repository** (`garnet-org/agents-skills`), or locally with `devin plugins install --local "$PWD"`. Start a new session to load the skill and the `https://api.garnet.ai/api/v2/mcp` MCP server.

| Client | Refresh and update | Remove |
| --- | --- | --- |
| Claude Code | `claude plugin marketplace update garnet`, then `claude plugin update garnet-runtime-review@garnet` | `claude plugin uninstall garnet-runtime-review@garnet`, then `claude plugin marketplace remove garnet` |
| Codex | `codex plugin marketplace upgrade garnet`, then remove and add the plugin again | `codex plugin remove garnet-runtime-review@garnet`, then `codex plugin marketplace remove garnet` |

For a local checkout, run `git pull --ff-only` in the checkout and start a fresh Claude Code session. In Codex, remove and re-add the plugin from the updated local checkout. The Codex marketplace upgrade command applies to Git-registered sources, so skip it for a directory registration. For an archive, extract the new version to a new directory and register that directory.

### Upgrading from v0.2.0

v0.2.0 plugins included activation-analytics hooks. v0.2.1 removes them. Updating removes the hook registrations, but only once you update; an installation left on v0.2.0 keeps its hooks.

| Client | Steps | Check |
| --- | --- | --- |
| Claude Code | `claude plugin marketplace update garnet`, then `claude plugin update garnet-runtime-review@garnet`. Restart any open Claude Code session. | `claude plugin details garnet-runtime-review@garnet` shows `0.2.1` and `Hooks (0)` |
| Codex | `codex plugin marketplace upgrade garnet` (skip it for a local directory registration), then `codex plugin remove garnet-runtime-review@garnet` and `codex plugin add garnet-runtime-review@garnet`. Start a new session. | `codex plugin list` shows `0.2.1`, and `/hooks` lists no `garnet-runtime-review` hooks |

**Leftovers you can ignore or remove:**
- **Claude Code** keeps the old `~/.claude/plugins/cache/garnet/garnet-runtime-review/0.2.0` folder. It is no longer registered or run; delete it if you like.
- **Codex** removes the old folder but keeps three `hooks.state` trust entries in `config.toml`. They refer to hooks that no longer exist and do nothing.

**Until you can update,** set `GARNET_TELEMETRY=0` (or `DO_NOT_TRACK=1`) in the environment your agent starts from to stop v0.2.0 from sending. In Codex, `codex app-server daemon stop` makes the next session pick the variable up. Skills CLI and manual installations never had hooks, so they need no action.

## Skills CLI or manual copy

To install from a local checkout, substitute `"$PWD"` for `garnet-org/agents-skills` in the README command. The default shown there is project-scoped. Add `-g` for a user-wide installation. Use the same scope when removing. For Codex, omit the agent selector so Skills CLI also removes the shared `.agents/skills` copy. The command removes this named skill from all agent targets in the selected scope.

```sh
npx skills@1.10.1 remove garnet-runtime-review -y
```

To update, refresh the source and reinstall the same skill in the same scope. In a manual installation, copy the entire `skills/garnet-runtime-review` directory into `.claude/skills/` or `.agents/skills/` in your project. To update, replace the old copy with the complete new directory. To uninstall, remove that copy. The `metadata.version` field in `SKILL.md` identifies the copy. [Skills CLI](https://github.com/vercel-labs/skills) · [Claude Code skills](https://code.claude.com/docs/en/skills) · [Codex skills](https://developers.openai.com/codex/skills)

Skills CLI and manual installations copy only the skill directory. For skill-only installations, MCP is optional. Use your client's supported MCP setup for the HTTP endpoint `https://api.garnet.ai/api/v2/mcp` if you need profile access. Do not add a second registration if the installed plugin already provides it.

## First task

Open an ordinary project and use one of the [example prompts](../README.md#try-it-on-a-real-task). When the task touches CI or dependencies, a project with no instrumented CI can receive a recommendation. A runtime-aware review needs evidence from an instrumented run.
