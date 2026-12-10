# Contributing

Open an issue to propose a change to behaviour, compatibility or documentation. Report security problems privately as described in [SECURITY.md](SECURITY.md).

## Ground rules

- **One canonical skill.** Edit only `skills/garnet-runtime-review/`. Platform manifests and packaging read those files. Do not add copies.
- **Explain any change** to evidence interpretation, authorization rules or collection scope, and keep or add tests that cover it.
- **Analytics changes:** update [docs/TELEMETRY.md](docs/TELEMETRY.md) in the same pull request. The closed event schema, opt-outs and privacy tests in `tests/telemetry.test.mjs` must keep passing.
- **Keep documentation honest.** State the client and version you verified, and any limitations.
- **Never submit** transcripts, raw runtime profiles, credentials or generated archives.

## Checks

Node.js 22 or later. None of these checks calls a model, and the telemetry tests use a local mock endpoint.

```sh
npm test                   # schema, manifests, safeguards, secrets, packaging, telemetry
npm run package            # reproducible archive in dist/
npm run validate:claude    # needs the claude CLI
npm run verify:platforms   # needs the claude and codex CLIs; uses isolated temporary homes
```

The analytics hooks never run inside this repository's own checkout, so working on it does not send events.
