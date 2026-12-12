#!/usr/bin/env node
// Keep this repository's own `garnet-org/action` pins aligned with Garnet's official pin manifest.
//
//   node scripts/check-action-pins.mjs            (needs network and an authenticated `gh`)
//
// 1. Reads https://garnet.ai/pins.txt (at most one redirect, to https://www.garnet.ai/pins.txt only).
// 2. Confirms on GitHub that RELEASE_TAG is a published, non-pre-release release of garnet-org/action, that it
//    is the latest release, and that the tag resolves to COMMIT_SHA (annotated tags dereferenced).
// 3. Requires every `uses: garnet-org/action@…` in .github/workflows/ to be that exact SHA, with a `# <tag>` comment.
//
// Dependabot proposes Action updates from tags; it does not read pins.txt. This check is what stops a
// proposal (from Dependabot or a person) that does not match the official manifest. Read-only.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const MANIFEST_URL = "https://garnet.ai/pins.txt";
export const MANIFEST_REDIRECT = "https://www.garnet.ai/pins.txt";
const ACTION = "garnet-org/action";

export function parsePins(text) {
  const kv = Object.fromEntries(String(text).split("\n").map((l) => /^([A-Z_]+)=(.*)$/.exec(l.trim())).filter(Boolean).map((m) => [m[1], m[2]]));
  const problems = [];
  if (kv.FORMAT !== "1") problems.push(`unsupported FORMAT ${kv.FORMAT}`);
  if (kv.OK !== "1") problems.push(`manifest not OK (OK=${kv.OK})`);
  if (kv.REPO !== ACTION) problems.push(`REPO is ${kv.REPO}, expected ${ACTION}`);
  if (!/^[0-9a-f]{40}$/.test(kv.COMMIT_SHA ?? "")) problems.push("COMMIT_SHA is not a 40-character lowercase SHA");
  if (!/^v\d+\.\d+\.\d+$/.test(kv.RELEASE_TAG ?? "")) problems.push(`RELEASE_TAG ${kv.RELEASE_TAG} is not a stable vX.Y.Z tag`);
  return { tag: kv.RELEASE_TAG, sha: kv.COMMIT_SHA, problems };
}

export function workflowPins(files) {
  const out = [];
  for (const [file, text] of Object.entries(files)) {
    String(text).split("\n").forEach((line, i) => {
      const m = /^\s*(?:-\s*)?uses:\s*garnet-org\/action@(\S+)\s*(?:#\s*(\S+))?/.exec(line);
      if (m) out.push({ file, line: i + 1, ref: m[1], comment: m[2] ?? null });
    });
  }
  return out;
}

export function comparePins(pins, uses) {
  const problems = [];
  for (const u of uses) {
    const at = `${u.file}:${u.line}`;
    if (!/^[0-9a-f]{40}$/.test(u.ref)) problems.push(`${at}: garnet-org/action@${u.ref} is not pinned to a full commit SHA`);
    else if (u.ref !== pins.sha) problems.push(`${at}: pinned to ${u.ref}, but pins.txt has ${pins.sha} (${pins.tag})`);
    if (u.comment !== pins.tag) problems.push(`${at}: version comment is ${u.comment ?? "missing"}, expected # ${pins.tag}`);
  }
  return problems;
}

export const redirectAllowed = (location) => location === MANIFEST_REDIRECT;

async function fetchManifest() {
  let res = await fetch(MANIFEST_URL, { redirect: "manual" });
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location");
    if (!redirectAllowed(loc)) throw new Error(`pins.txt redirected to ${loc}; only ${MANIFEST_REDIRECT} is accepted`);
    res = await fetch(loc, { redirect: "manual" });
  }
  if (res.status !== 200) throw new Error(`pins.txt returned HTTP ${res.status}`);
  if (!String(res.headers.get("content-type")).startsWith("text/plain")) throw new Error(`pins.txt content-type is ${res.headers.get("content-type")}`);
  return res.text();
}

function verifyOnGitHub(pins) {
  const api = (path) => JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
  const problems = [];
  const rel = api(`repos/${ACTION}/releases/tags/${pins.tag}`);
  if (rel.draft !== false || rel.prerelease !== false) problems.push(`${pins.tag} is a draft or pre-release`);
  const latest = api(`repos/${ACTION}/releases/latest`).tag_name;
  if (latest !== pins.tag) problems.push(`latest release is ${latest}, pins.txt has ${pins.tag}`);
  let obj = api(`repos/${ACTION}/git/ref/tags/${pins.tag}`).object;
  if (obj.type === "tag") obj = api(`repos/${ACTION}/git/tags/${obj.sha}`).object;
  if (obj.type !== "commit" || obj.sha !== pins.sha) problems.push(`tag ${pins.tag} resolves to ${obj.sha}, pins.txt has ${pins.sha}`);
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const dir = join(root, ".github", "workflows");
  const files = Object.fromEntries(readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => [`.github/workflows/${f}`, readFileSync(join(dir, f), "utf8")]));
  let problems;
  try {
    const pins = parsePins(await fetchManifest());
    problems = pins.problems.length ? pins.problems : [...verifyOnGitHub(pins), ...comparePins(pins, workflowPins(files))];
    if (!problems.length) console.log(`garnet-org/action pins match pins.txt and GitHub: ${pins.tag} ${pins.sha} (${workflowPins(files).length} uses)`);
  } catch (e) {
    problems = [`could not verify: ${e.message}`];
  }
  for (const p of problems) console.error(`::error::${p}`);
  if (problems.length) process.exit(1);
}
