// Shared helpers for repository tests. Zero dependencies.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const SKILL_DIR = join(ROOT, "skills", "garnet-runtime-review");
export const read = (p) => readFileSync(join(ROOT, p), "utf8");
export const readJson = (p) => JSON.parse(read(p));

const IGNORED_DIRS = new Set([".git", "node_modules", "dist", "results"]);
export function walk(dir = ROOT) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (IGNORED_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(relative(ROOT, p));
  }
  return out.sort();
}

export const SKILL_FILES = ["SKILL.md", "references/setup.md", "references/evidence.md", "references/investigate.md", "references/deliver.md"]
  .map((f) => `skills/garnet-runtime-review/${f}`);

// Minimal YAML frontmatter parser for the subset the Agent Skills spec uses:
// `key: value`, quoted scalars, folded/literal blocks (`>-`, `>`, `|`), and one nested map level.
export function parseFrontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!m) throw new Error("missing frontmatter");
  const lines = m[1].split("\n");
  const data = {};
  const unquote = (v) => (/^".*"$|^'.*'$/.test(v) ? v.slice(1, -1) : v);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) throw new Error(`unparsed frontmatter line: ${line}`);
    const [, key, rest] = kv;
    if (/^[>|]-?$/.test(rest)) {
      const block = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) block.push(lines[++i].trim());
      data[key] = rest.startsWith(">") ? block.join(" ") : block.join("\n");
    } else if (rest === "") {
      const map = {};
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) {
        const sub = /^\s+([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[++i]);
        if (!sub) throw new Error(`unparsed nested line: ${lines[i]}`);
        map[sub[1]] = { raw: sub[2], value: unquote(sub[2]) };
      }
      data[key] = map;
    } else {
      data[key] = unquote(rest);
    }
  }
  return { data, body: text.slice(m[0].length) };
}

export function markdownLinks(text) {
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).filter((l) => !/^(https?:|mailto:|#)/.test(l));
}
