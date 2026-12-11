# Contributing

Open an issue to propose a change to behaviour, compatibility or documentation. Report security problems privately as described in [SECURITY.md](SECURITY.md).

## Ground rules

- **One canonical skill.** Edit only `skills/garnet-runtime-review/`. Platform manifests and packaging read those files. Do not add copies.
- **Explain any change** to evidence interpretation, authorization rules or collection scope, and keep or add tests that cover it.
- **No client-side code in the plugins.** Do not add hooks, analytics or other code that runs in the agent session. The skill is read-only guidance plus the optional MCP configuration.
- **Keep the skill read-only.** Do not add instructions that edit files, install, commit, push, change pull requests, approve, merge, change settings or handle credentials. Setup help is a proposal for the developer.
- **Keep documentation honest.** State the client and version you verified, and any limitations.
- **Never submit** transcripts, raw runtime profiles, credentials or generated archives.

## Checks

Node.js 22 or later. None of these checks calls a model.

```sh
npm test                   # schema, manifests, safeguards, secrets, packaging
npm run package            # reproducible archive in dist/
npm run validate:claude    # needs the claude CLI
npm run verify:platforms   # needs the claude and codex CLIs; uses isolated temporary homes
```

Releases follow [docs/RELEASING.md](docs/RELEASING.md): production releases need a second maintainer's approval.
