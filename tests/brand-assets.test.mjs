// Brand assets: official Garnet mark as a clean vector, platform image sizes, and every referenced path present.
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { ROOT, read, readJson } from "./lib/repo.mjs";

const BRAND = "#C8504A"; // --color-brand on garnet.ai
const png = (file) => {
  const b = readFileSync(join(ROOT, file));
  assert.equal(b.subarray(1, 4).toString(), "PNG", `${file} is a PNG`);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), colorType: b[25], bytes: b.length };
};

test("README logo is the official Garnet mark as a clean vector in the brand colour", () => {
  const svg = read("assets/logo-readme.svg");
  assert.ok(svg.length < 4096, `${svg.length} bytes`);
  assert.doesNotMatch(svg, /<image|data:|base64|foreignObject|filter|<script|href=/i, "no embedded raster, effects, script or links");
  assert.match(svg, /viewBox="[-\d. ]+"/);
  assert.match(svg, /<title>Garnet<\/title>/);
  assert.deepEqual([...svg.matchAll(/fill="([^"]+)"/g)].map((m) => m[1].toUpperCase()), [BRAND]);
  assert.match(read("README.md"), /<img src="assets\/logo-readme\.svg" width="\d+" alt="Garnet">/);
});

test("plugin icon is a square 1024 px PNG with transparency, referenced by both plugin manifests", () => {
  assert.deepEqual((({ width, height, colorType }) => ({ width, height, colorType }))(png("assets/plugin-icon.png")), { width: 1024, height: 1024, colorType: 6 });
  assert.equal(readJson(".claude-plugin/plugin.json").icon, "./assets/plugin-icon.png");
  assert.equal(readJson(".codex-plugin/plugin.json").interface?.logo ?? readJson(".codex-plugin/plugin.json").logo, "./assets/plugin-icon.png");
});

test("GitHub social preview is 1280 x 640, under GitHub's 1 MB limit, with its vector source", () => {
  const p = png("assets/social-preview.png");
  assert.equal(p.width, 1280);
  assert.equal(p.height, 640);
  assert.ok(p.bytes < 1_000_000, `${p.bytes} bytes`);
  const svg = read("assets/social-preview.svg");
  assert.match(svg, /width="1280" height="640"/);
  assert.match(svg, new RegExp(`fill="${BRAND}"`));
  assert.doesNotMatch(svg, /<image|data:|base64|<script/i);
  for (const claim of [/Devin|Cursor/, /v0\.2\.\d/, /approved|certified|verified by|marketplace/i, /\bsafe\b|guarantee/i])
    assert.doesNotMatch(svg, claim, `no unsupported claim: ${claim}`);
});

test("every image the README and manifests reference exists", () => {
  for (const src of [...read("README.md").matchAll(/<img src="([^"]+)"/g)].map((m) => m[1])) assert.ok(existsSync(join(ROOT, src)), src);
  for (const f of ["assets/logo-readme.svg", "assets/plugin-icon.png"]) assert.ok(statSync(join(ROOT, f)).size > 0, f);
});
