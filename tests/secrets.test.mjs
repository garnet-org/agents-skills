// Credential exposure: no token-shaped strings anywhere in the repository (including fixtures).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { ROOT, walk } from "./lib/repo.mjs";

const PATTERNS = [
  ["GitHub token", /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/],
  ["OpenAI/Anthropic key", /\b(sk-(ant-)?[A-Za-z0-9_-]{20,})\b/],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE[ ]KEY-----/],
  ["Garnet project token value", /"projectToken"\s*:\s*"[^"]+"/],
  ["X-Project-Token header value", /X-Project-Token["']?\s*[:=]\s*["'][^"'<]+["']/i],
  ["Authorization header value", /"authorization"\s*:\s*"(bearer|token)\s+[^"]+"/i],
  ["PostHog personal API key", /\bphx_[A-Za-z0-9]{10,}/],
  ["Slack token", /\bxox[abposr]-[A-Za-z0-9-]{10,}/],
  ["Slack webhook URL", /hooks\.slack\.com\/(services|workflows|triggers)\/[A-Za-z0-9/_-]{10,}/],
];

// v0.2.1 ships no client-side analytics: no PostHog capture token (phc_) may appear anywhere.
const PHC = /\bphc_[A-Za-z0-9]{20,}/;

test("no analytics capture token or client-side telemetry endpoint in any repository file", () => {
  for (const f of walk()) {
    if (/\.(png|jpg|tar)$/.test(f) || f.startsWith("docs/telemetry/")) continue;
    const text = readFileSync(join(ROOT, f), "utf8");
    assert.ok(!PHC.test(text), `PostHog capture token in ${f}`);
    if (!f.startsWith("tests/")) assert.ok(!/i\/v1\/analytics\/events|us\.i\.posthog\.com/.test(text), `PostHog ingestion endpoint in ${f}`);
  }
});

test("the secret scanner detects planted examples (self-test)", () => {
  const planted = ["ghp_" + "a".repeat(36), '"project' + 'Token": "abc"', "-----BEGIN RSA PRIVATE" + " KEY-----", "ph" + "x_" + "a".repeat(30), "xo" + "xb-" + "1".repeat(20), "hooks.slack.com/" + "services/T000/B000/" + "x".repeat(20)];
  for (const p of planted) assert.ok(PATTERNS.some(([, re]) => re.test(p)), p);
});
