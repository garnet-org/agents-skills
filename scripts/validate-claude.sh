#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"

# npm prepends ancestor node_modules/.bin entries, which can shadow a current CLI.
# Select by documented capability before running any validation.
while IFS= read -r candidate; do
  if help="$("$candidate" plugin validate --help 2>&1)" &&
    [[ "$help" == *'Validate a plugin or marketplace manifest'* && "$help" == *'--strict '* ]]; then
    if [[ "${1:-}" == --resolve-cli ]]; then
      printf '%s\n' "$candidate"
      exit 0
    fi
    "$candidate" --version
    "$candidate" plugin validate --strict "$repo"
    "$candidate" plugin validate --strict "$repo/.claude-plugin/marketplace.json"
    exit 0
  fi
  printf 'Skipping Claude executable without strict plugin validation: %s\n' "$candidate" >&2
done < <(type -aP claude)

printf 'A Claude Code CLI with support for plugin validate --strict is required on PATH.\n' >&2
exit 1
