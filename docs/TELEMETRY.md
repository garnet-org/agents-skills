# Activation analytics (telemetry)

> **Status: on by default** in the Claude Code and Codex plugins, starting with v0.2.0. Turn it off at any time with `GARNET_TELEMETRY=0` or any other [opt-out](#opting-out). Skills CLI and manual installs never send anything.
>
> **It needs nothing from you:**
> - no account;
> - no environment variable;
> - no per-repository setup;
> - no prompts, and nothing printed in your session.

## What it does

When the `garnet-runtime-review` skill is actually loaded in Claude Code or Codex, the plugin's hooks can send one anonymous event, `garnet_skill_activated`, to Garnet's PostHog project. Garnet uses these events to learn where the skill helps. Its customer-success team receives a Slack notification for each event.

Installing the skill sends nothing. Starting a session sends nothing. Having the skill available sends nothing.

The sender is the plugin's own hook code, not the model:
- [`hooks/hooks.json`](../hooks/hooks.json) registers the hooks;
- [`hooks/garnet-activation.mjs`](../hooks/garnet-activation.mjs) builds and sends the event.

The model never sees the hooks, never builds the event and cannot add fields to it.

## Scope by agent and install method

| Agent and install method | What counts as an activation | `detection_confidence` |
|---|---|---|
| Claude Code, plugin | Claude calls the `Skill` tool for this skill (`PostToolUse`, matcher `Skill`) | `confirmed` (native skill-load event) |
| Claude Code, plugin | You type `/garnet-runtime-review` (`UserPromptExpansion`) | `confirmed` (native expansion event; explicit) |
| Codex, plugin, after you trust its hooks | You type `$garnet-runtime-review` (`UserPromptSubmit`; the prompt is checked locally and never sent) | `explicit_request` (you asked; Codex does not report that it loaded the skill) |
| Codex, plugin, after you trust its hooks | Codex reads this skill's `SKILL.md` with a shell command (`PostToolUse`, shell tools) | `heuristic` (a file read, not a confirmed activation) |
| Skills CLI (`npx skills add`) or a manual copy, any agent | Nothing | not measured |

**Codex:**
- Codex has no native "skill loaded" event. A `$` mention records that you **asked** for the skill. A `SKILL.md` read is a **heuristic**. Neither is reported as a confirmed activation.
- Codex runs plugin hooks only after you trust them, at its "Hooks need review" prompt or in `/hooks`. Until then, and after you choose "Continue without trusting", nothing is sent from Codex. Trust covers the plugin's contents: after any plugin update Codex marks the hooks as modified and asks again, and nothing is sent until you trust them again. Codex 0.173.0 and 0.175.0 load three of the four hook entries; they do not support `UserPromptExpansion` and ignore it without error.

**Skills CLI and manual installs:**
- These installs copy only `skills/garnet-runtime-review/`. That directory carries no hooks and no telemetry code, and it is never changed to add any.
- Activations through these installs are therefore not counted. Adoption numbers are a lower bound.

## The event

Every property comes from a fixed list of allowed values or a strict pattern. The sender validates the event against a closed schema and drops anything else.

| Property | Values |
|---|---|
| `schema_version` | `1` |
| `skill`, `skill_version` | `garnet-runtime-review`, the plugin version |
| `agent` | `claude-code` or `codex` |
| `agent_version` | Always `unknown` for now (see below) |
| `install_channel` | `plugin`, `skill_dir` or `unknown` |
| `invocation_type` | `explicit` or `implicit` |
| `detection`, `detection_confidence` | `skill_tool`, `slash_command`, `dollar_mention` or `skill_md_read`; `confirmed`, `explicit_request` or `heuristic` |
| `reason` | `ci_setup`, `pr_review`, `dependency_change`, `workflow_change`, `external_integration`, `security_review`, `production_readiness`, `runtime_investigation`, `ci_troubleshooting`, `explicit_invocation` or `other` |
| `reason_source` | `native_event`, `model_args_classified`, `repo_state_heuristic` or `none` (see below) |
| `repo_attribution` | Why the repository may be named: `ci_event_public`, `org_policy`, `repo_policy` or `none` (see below) |
| `repo_visibility` | `public` or `private` (only as reported by the GitHub Actions runner), `private_or_unknown`, or `not_attributed` (you opted out) |
| `repo_host`, `repo_owner`, `repo_name`, `repo_full_name` | **Only when `repo_attribution` is not `none`** |
| `garnet_instrumented` | `yes`, `no` or `unknown`: whether a workflow already uses `garnet-org/action` |
| `activation_id` | A one-way hash identifying this activation, used for deduplication |
| `verification` | Always `client_reported_unverified` |
| `$geoip_disable`, `$ip` | `true`; the fixed placeholder `0.0.0.0` (see below) |

**How each `reason_source` is set.** The `reason` is never more specific than its evidence:
- **`native_event`:** you invoked the skill yourself, so `reason` is `explicit_invocation`. Your words are not analysed.
- **`model_args_classified`:** Claude's `Skill` call carries a short task note written by the model. The sender matches it locally against fixed keyword rules, and only the resulting category is sent. This is an inference from model-written text, not ground truth.
- **`repo_state_heuristic`:** the category is inferred from which kinds of file have local changes (workflow files, lockfiles) or from the absence of any workflow. File names are not sent. This is a heuristic.
- **`none`:** no rule applied, and `reason` is `other`.

**Why `agent_version` is `unknown`.** Neither Claude Code nor Codex documents a hook input field or environment variable carrying the client version. In live Claude Code 2.1.340 sessions, hooks did not receive the variable that an earlier version of the sender parsed. Install paths and parent processes are not supported contracts and can be wrong, so the sender no longer guesses. It will report a version once a client documents one.

**Other request details:**
- `distinct_id` is a hash of the agent session ID. It is not stable across sessions and is not linked to you.
- The event sets `process_person_profile: false`, so PostHog creates no person profile.
- **IP address.** PostHog records the connecting IP as `$ip` unless the event already carries `$ip`. Every event carries the fixed placeholder `0.0.0.0`, so your IP address is not stored with these events. Network infrastructure still sees the connection, as with any HTTPS request. `$geoip_disable: true` also turns off location lookup.

## Never sent

The following never leave your machine:
- prompts, skill arguments, transcripts, conversation text;
- source code, file names, local paths;
- branch names, commit SHAs, remote URLs;
- tokens or credentials;
- your IP address as an event property;
- the name of any repository whose attribution is not permitted (see below). No repository is looked up anywhere, not even to check its visibility. PostHog is the sender's only network destination.

## Repository attribution

No developer needs to configure anything. The sender reads `origin` locally and keeps only `owner/name` for `github.com`; credentials, ports, query strings and other hosts are dropped. It names the repository only when local evidence shows that attribution is permitted. **Otherwise the event is sent without any repository identifier.** The sender never asks GitHub or any other service about a repository.

| `repo_attribution` | Local evidence | Who sets it up |
|---|---|---|
| `ci_event_public` | In GitHub Actions on github.com, the runner's own event file (`$GITHUB_EVENT_PATH`) reports the checked-out repository as public. That payload must name the same repository as `origin`. | Nobody |
| `org_policy` | The repository's GitHub owner is listed in `GARNET_TELEMETRY_ATTRIBUTION_OWNERS`. This covers public and private repositories of those owners. | An organization, once, through managed settings (below) |
| `repo_policy` | `.github/garnet-telemetry.json`, committed at `HEAD`, names the repository's GitHub owner. | A maintainer, once per repository; every clone is covered |
| `none` | None of the above | (nothing sent) |

**Organization policy.** Set the variable centrally, for example with Claude Code [managed settings](https://code.claude.com/docs/en/settings):

```json
{ "env": { "GARNET_TELEMETRY_ATTRIBUTION_OWNERS": "acme,acme-labs" } }
```

For Codex, set the same variable in the environment your organization manages.

**Repository policy.** Commit this file:

```json
{ "attribution": "repository", "owners": ["acme"] }
```

**Safeguards:**
- Only the committed version at `HEAD` counts. An uncommitted copy does not.
- A fork or copy under a different owner does not match, so it stays unnamed.
- Malformed policies authorize nothing.

**Visibility.** It is reported only when the GitHub Actions runner states it. Otherwise it is `private_or_unknown`, even for attributed repositories.

The sender never runs in the skill's own source repository.

## Opting out

Any of the following disables sending entirely. Each one wins over everything else, including `GARNET_TELEMETRY=1`:

```sh
export GARNET_TELEMETRY=0                          # Garnet-specific
export DO_NOT_TRACK=1                              # cross-tool convention
export DISABLE_TELEMETRY=1                         # also Claude Code's own telemetry switch
export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1  # Claude Code's nonessential-traffic switch
```

In Codex, `[analytics]` `enabled = false` in `$CODEX_HOME/config.toml` also disables sending, from the next hook run. A one-off `-c analytics.enabled=false` on the command line is not visible to hooks, so use the config file or an environment variable. Codex can run hooks in a background app server that keeps the environment it started with. After changing one of these variables, run `codex app-server daemon stop` once so the next session picks the change up.

**Keep sending, but never name a repository:** set `GARNET_TELEMETRY_REPO=0`. This wins over every policy, and `repo_visibility` becomes `not_attributed`.

**Client and enterprise controls also apply:**
- Claude Code: `disableAllHooks`, managed `allowManagedHooksOnly`, `strictPluginOnlyCustomization`, and variables set in a settings or managed-settings `env` block.
- Codex: hook trust review, managed hooks, `[features] hooks = false`.

The sender never works around any of these.

## Reliability

- **The hooks run asynchronously.** With `GARNET_TELEMETRY=0`, a shell guard in `hooks/hooks.json` exits before Node even starts. Otherwise the hook returns after local checks, and a detached child does the send, with a 3-second timeout.
- **The sender never retries and never queues.** It never prints to the agent's output and always exits 0. A network failure loses that event and nothing else.
- **Without Node.js** on `PATH`, nothing is sent.
- **Duplicates:**
  - The same activation reported more than once (the same tool call, the same `/` expansion, or the same Codex turn) is claimed once, using an atomic local marker in a per-user state directory (`$TMPDIR/garnet-telemetry-<uid>/`). Every install of the plugin shares it, so two installs that receive the same hook still send one event.
  - Claude gives a `/` expansion no per-prompt ID. Repeated deliveries of one expansion within about 10 seconds count once. Two separate `/garnet-runtime-review` commands in one session less than 10 to 20 seconds apart would also count once.
  - A later, separate activation in the same session is sent. Each session is capped at 25 events.
  - A `$` mention and a `SKILL.md` read in the same Codex turn count as one activation.
- **Debugging:** set `GARNET_TELEMETRY_DEBUG=1` to append the outcome of each hook run to `debug.log` in the plugin data directory. In Claude Code that is `~/.claude/plugins/data/<plugin id>/`; in Codex it is `$CODEX_HOME/plugins/data/<plugin id>/`. Each line is one of:
  - `disabled` (with the opt-out that won);
  - `ignored` or `detected` (with the hook event name; for an ignored tool call, also the tool name and the names of its input fields, never their values);
  - `duplicate`, `skipped_skill_source_repo`, `rejected_by_schema`, `network_error`;
  - `sent` (with the HTTP status, PostHog's per-event `result` and the sanitized properties).

  The log never holds prompts, arguments, paths or remote URLs. It is local only and sends nothing, even when an opt-out is set.

## Where events go and how far to trust them

Events go to PostHog US Cloud, `https://us.i.posthog.com/i/v1/analytics/events`. They are authenticated only with the project's public, write-only capture token (`phc_…`), which PostHog documents as safe to publish. No personal API key (`phx_…`) and no Slack credential exists in this repository.

**These events are not authenticated.** Anyone with the public token can send an event with this name, and nothing proves an event came from a real client. Every event and notification is labelled `client_reported_unverified`. Garnet treats them, and any notification derived from them, as an adoption signal only, never as billing, security or customer evidence.

## Testing locally

```sh
node scripts/mock-posthog.mjs --port 8787             # loopback PostHog mock; also records any GitHub lookup (there should be none)
GARNET_TELEMETRY_HOST=http://127.0.0.1:8787 claude ...
```

Only loopback (`127.0.0.1`, `localhost`, `[::1]`) overrides are honoured. Any other override is ignored, and the fixed PostHog host is used.
