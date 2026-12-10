#!/usr/bin/env node
// Deterministic release archive of the distributable payload.
// Produces dist/garnet-runtime-review-<version>.tar and its SHA-256. Same inputs, same bytes:
// sorted entries, fixed mtime/uid/gid/mode, no extended headers. Zero dependencies.
// Never overwrites an existing archive with different bytes (a validated candidate stays intact):
// bump the version instead. SHA256SUMS keeps the lines of every other archive in dist/.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const PAYLOAD = [
  ".claude-plugin/marketplace.json", ".claude-plugin/plugin.json", ".codex-plugin/plugin.json",
  ".mcp.json", "assets/logo-readme.svg", "assets/plugin-icon.png", "README.md", "CHANGELOG.md",
  "SECURITY.md", "CONTRIBUTING.md", "SUPPORT.md", "CODE_OF_CONDUCT.md", "docs/PROVENANCE.md", "docs/INSTALL.md", "docs/CI-AND-EVIDENCE.md",
  "docs/TROUBLESHOOTING.md", "docs/RELEASE-NOTES.md", "docs/TELEMETRY.md",
  "hooks/hooks.json", "hooks/garnet-activation.mjs",
  ...["SKILL.md", "references/setup.md", "references/evidence.md", "references/investigate.md",
    "references/deliver.md"].map((file) => `skills/garnet-runtime-review/${file}`),
];
const MTIME = 0o14000000000; // 2016-07-21T00:00:00Z, fixed.

export function payloadFiles(root = ROOT) {
  const files = [...PAYLOAD];
  if (existsSync(join(root, "LICENSE"))) files.push("LICENSE");
  for (const file of files) {
    const entry = lstatSync(join(root, file));
    if (!entry.isFile() || entry.size === 0) throw new Error(`Invalid payload file: ${file}`);
  }
  return files.sort();
}

function header(name, size) {
  const h = Buffer.alloc(512, 0);
  if (Buffer.byteLength(name) > 100) throw new Error(`path too long for ustar: ${name}`);
  h.write(name, 0, "utf8");
  h.write("0000644\0", 100); h.write("0000000\0", 108); h.write("0000000\0", 116);
  h.write(size.toString(8).padStart(11, "0") + "\0", 124);
  h.write(MTIME.toString(8).padStart(11, "0") + "\0", 136);
  h.write("        ", 148); h.write("0", 156); h.write("ustar\0", 257); h.write("00", 263);
  let sum = 0; for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return h;
}

export function buildTar(root = ROOT) {
  const parts = [];
  for (const f of payloadFiles(root)) {
    const data = readFileSync(join(root, f));
    parts.push(header(`garnet-runtime-review/${f}`, data.length), data, Buffer.alloc((512 - (data.length % 512)) % 512, 0));
  }
  parts.push(Buffer.alloc(1024, 0));
  return Buffer.concat(parts);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const version = JSON.parse(readFileSync(join(ROOT, ".claude-plugin/plugin.json"), "utf8")).version;
  const tar = buildTar();
  const sha = createHash("sha256").update(tar).digest("hex");
  mkdirSync(join(ROOT, "dist"), { recursive: true });
  const name = `garnet-runtime-review-${version}.tar`;
  const target = join(ROOT, "dist", name);
  if (existsSync(target)) {
    const existing = createHash("sha256").update(readFileSync(target)).digest("hex");
    if (existing !== sha) {
      console.error(`refusing to overwrite dist/${name} (sha256 ${existing}) with different bytes (${sha}); bump the version`);
      process.exit(1);
    }
  } else writeFileSync(target, tar);
  const sumsPath = join(ROOT, "dist", "SHA256SUMS");
  const others = existsSync(sumsPath) ? readFileSync(sumsPath, "utf8").split("\n").filter((l) => l.trim() && !l.endsWith(`  ${name}`)) : [];
  writeFileSync(sumsPath, [...others, `${sha}  ${name}`].sort((a, b) => a.slice(66).localeCompare(b.slice(66))).join("\n") + "\n");
  console.log(`${relative(ROOT, join(ROOT, "dist", name))} ${sha} (${payloadFiles().length} files)`);
}
