#!/usr/bin/env bash
# Verify root-as-plugin packaging in ISOLATED Claude Code and Codex homes.
# Never touches the user's global configuration: CLAUDE_CONFIG_DIR and CODEX_HOME point at a
# fresh temporary directory, and global config files are hashed before and after.
# Needs: claude, codex, node, network access to api.garnet.ai. No credentials are used.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(node -p "require('$REPO/.claude-plugin/plugin.json').version")"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/garnet-verify.XXXXXX")"
cleanup() {
  # Codex can finish a background marketplace cache write after its CLI exits.
  # Give that write a bounded grace period before reporting cleanup failure.
  for attempt in 1 2; do
    if rm -rf -- "$WORK" 2>/dev/null; then return 0; fi
    sleep 1
  done
  rm -rf -- "$WORK"
}
trap cleanup EXIT
# Install from a clean export of the files Git would ship (tracked + untracked, minus ignored),
# never from the working directory itself: ignored eval results can be huge or cloud placeholders.
SRC="$WORK/src"; mkdir -p "$SRC"
if git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  (cd "$REPO" && git ls-files -z --cached --others --exclude-standard | tar --null -T - -cf -) | tar -xf - -C "$SRC"
else # an unpacked source tree without Git metadata (for example a release candidate directory)
  (cd "$REPO" && tar --exclude=./dist --exclude=./node_modules --exclude=./.github/ci-tools/node_modules -cf - .) | tar -xf - -C "$SRC"
fi
FAIL=0
pass() { printf 'PASS  %s\n' "$1"; }
fail() { printf 'FAIL  %s\n' "$1"; FAIL=1; }
check() { if eval "$2" >/dev/null 2>&1; then pass "$1"; else fail "$1"; fi; }

global_hashes() {
  for f in "$HOME/.claude/settings.json" "$HOME/.claude/plugins/installed_plugins.json" \
           "$HOME/.claude/plugins/known_marketplaces.json" "$HOME/.codex/config.toml"; do
    [ -f "$f" ] && shasum -a 256 "$f" || echo "absent $f"
  done
}
BEFORE="$(global_hashes)"

CLAUDE_BIN="$(bash "$REPO/scripts/validate-claude.sh" --resolve-cli)"
echo "== versions"
echo "claude: $("$CLAUDE_BIN" --version 2>&1 | head -1)"
echo "codex:  $(codex --version 2>&1 | head -1)"
echo "node:   $(node --version)"

skill_links_resolve() { # $1 = installed plugin root
  local root="$1/skills/garnet-runtime-review"
  [ -f "$root/SKILL.md" ] || return 1
  for ref in $(grep -oE '\]\(references/[a-z-]+\.md' "$root/SKILL.md" | sed 's/](//' | sort -u); do
    [ -f "$root/$ref" ] || return 1
  done
}

echo "== Claude Code (CLAUDE_CONFIG_DIR=$WORK/claude)"
export CLAUDE_CONFIG_DIR="$WORK/claude"; mkdir -p "$CLAUDE_CONFIG_DIR"
if bash "$REPO/scripts/validate-claude.sh"; then
  pass "Claude strict plugin and marketplace validation"
else
  fail "Claude strict plugin and marketplace validation"
fi
check "marketplace add (source \"./\")" "\"\$CLAUDE_BIN\" plugin marketplace add '$SRC'"
check "plugin install garnet-runtime-review@garnet" "\"\$CLAUDE_BIN\" plugin install garnet-runtime-review@garnet"
DETAILS="$("$CLAUDE_BIN" plugin details garnet-runtime-review@garnet 2>&1 || true)"
check "details lists skill garnet-runtime-review" "grep -q 'Skills (1)  garnet-runtime-review' <<<\"\$DETAILS\""
check "details lists MCP server garnet" "grep -q 'MCP servers (1)  garnet' <<<\"\$DETAILS\""
CROOT="$(find "$CLAUDE_CONFIG_DIR/plugins/cache" -type d -path '*/garnet-runtime-review/*' -name "$VERSION" | head -1)"
check "installed copy resolves every SKILL.md reference link" "skill_links_resolve '$CROOT'"
MCPL="$("$CLAUDE_BIN" mcp list 2>&1 || true)"
check "details lists the activation-analytics hooks" "grep -qiE 'Hooks? \\([0-9]+\\)' <<<\"\$DETAILS\""
check "installed copy ships hooks/hooks.json and the sender" "[ -f '$CROOT/hooks/hooks.json' ] && [ -f '$CROOT/hooks/garnet-activation.mjs' ]"
check "plugin MCP registered and connected (claude mcp list)" "grep -q 'plugin:garnet-runtime-review:garnet: https://api.garnet.ai/api/v2/mcp (HTTP) - ✔ Connected' <<<\"\$MCPL\""
unset CLAUDE_CONFIG_DIR

echo "== Codex (CODEX_HOME=$WORK/codex)"
export CODEX_HOME="$WORK/codex"; mkdir -p "$CODEX_HOME"
check "codex plugin marketplace add" "codex plugin marketplace add '$SRC'"
check "codex plugin add garnet-runtime-review@garnet" "codex plugin add garnet-runtime-review@garnet"
check "codex plugin list shows installed, enabled" "codex plugin list 2>&1 | grep -q 'garnet-runtime-review@garnet  installed, enabled'"
PROMPT="$(codex debug prompt-input hello 2>/dev/null || true)"
check "skill visible in Codex model prompt (debug prompt-input)" "grep -q 'garnet-runtime-review:garnet-runtime-review: Runtime verification' <<<\"\$PROMPT\""
XROOT="$(find "$CODEX_HOME/plugins/cache" -type d -path '*/garnet-runtime-review/*' -name "$VERSION" | head -1)"
check "installed copy resolves every SKILL.md reference link" "skill_links_resolve '$XROOT'"
PROBE="$((cd "$SRC" && node "$REPO/scripts/codex-probe.mjs" "$SRC/.claude-plugin/marketplace.json") 2>/dev/null || true)"
check "app-server: plugin exposes skill and MCP server 'garnet'" "node -e 'const p=JSON.parse(process.argv[1]);process.exit(p.skills.some(s=>s.name===\"garnet-runtime-review:garnet-runtime-review\")&&p.mcpServers.includes(\"garnet\")?0:1)' \"\$PROBE\""
check "app-server: garnet MCP connected with pr_review and profiles" "node -e 'const p=JSON.parse(process.argv[1]);const t=p.mcpStatus?.tools??[];process.exit(t.includes(\"pr_review\")&&t.includes(\"profiles\")?0:1)' \"\$PROBE\""
check "app-server: plugin hooks discovered, untrusted until the user reviews them, no errors" "node -e 'const p=JSON.parse(process.argv[1]);const h=p.hooks??[];process.exit(h.length>=3&&h.every(x=>x.trustStatus!==\"trusted\")&&h.some(x=>x.matcher===\"Bash|exec_command|shell\")&&!(p.hookErrors??[]).length?0:1)' \"\$PROBE\""
echo "$PROBE" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const p=JSON.parse(s);console.log("      codex mcp:",JSON.stringify(p.mcpStatus?.serverInfo),"tools:",(p.mcpStatus?.tools||[]).join(","))}catch{}})'
unset CODEX_HOME

AFTER="$(global_hashes)"
if [ "$BEFORE" = "$AFTER" ]; then pass "global Claude/Codex configuration unchanged"; else fail "global configuration changed"; fi

exit $FAIL
