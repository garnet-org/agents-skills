# Runtime evidence compatibility

Garnet Runtime Review v0.2.1, like v0.1.0 and v0.2.0, targets Runtime Review contract major 11. Its interpretation rules were checked against genuine GitHub Check and Runtime Review comment records and the Garnet MCP schemas. The test captures are retained separately by Garnet. Current evidence must be retrieved for the exact reviewed head.

A first record (`outcome: first`) was checked on 2026-12-12 against this repository's own pull request #4: its Check summary omits `scope`, its comment summary has `"scope": null`, and MCP `pr_review` returns `"scope": ""`. The skill accepts a missing `scope` only on a first record.

- [Garnet evidence guide](https://docs.garnet.ai/consume)
- [Garnet Checks reference](https://docs.garnet.ai/reference/checks)
- [Garnet Runtime Review GitHub App](https://github.com/apps/garnet-runtime-review)

Garnet's production publisher is GitHub App ID `1249875`, slug `garnet-runtime-review`, owner `garnet-org`. Verify a Check's publisher against these values before trusting it.
