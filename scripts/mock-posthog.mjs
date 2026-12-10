#!/usr/bin/env node
// Local mock of PostHog capture v1 (POST /i/v1/analytics/events) and a tripwire for the unauthenticated
// GitHub repository endpoint (GET /repos/:owner/:name). For validating the activation sender
// without sending anything to PostHog or GitHub. Loopback only. Zero dependencies.
//
//   node scripts/mock-posthog.mjs [--port 8787] [--public owner/name,...] [--private owner/name,...]
//                                 [--log events.jsonl] [--hang]
// --hang accepts capture requests and never answers them (network-failure test: the sender times out).
//
// Then run the agent with GARNET_TELEMETRY=1 GARNET_TELEMETRY_HOST=http://127.0.0.1:8787
// The sender makes no GitHub lookups; any request to /repos/... is logged as github_lookup so a test can prove it.
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const REQUIRED_HEADERS = ["content-type", "user-agent", "posthog-sdk-info", "posthog-request-id", "posthog-attempt", "posthog-request-timestamp", "authorization"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** Checks one request the way capture v1 documents it. Returns a list of problems. */
export function checkCapture(headers, raw) {
  const problems = [];
  for (const h of REQUIRED_HEADERS) if (!headers[h]) problems.push(`missing header ${h}`);
  if (headers["content-type"] && !headers["content-type"].startsWith("application/json")) problems.push("content-type");
  if (headers.authorization && !/^Bearer phc_[A-Za-z0-9]+$/.test(headers.authorization)) problems.push("authorization must be Bearer phc_…");
  if (/phx_/.test(headers.authorization ?? "")) problems.push("personal API key used");
  if (headers["posthog-request-id"] && !UUID.test(headers["posthog-request-id"])) problems.push("request id not a UUIDv7");
  if (headers["posthog-attempt"] && !/^[1-9]\d*$/.test(headers["posthog-attempt"])) problems.push("attempt");
  if (headers["posthog-request-timestamp"] && !RFC3339.test(headers["posthog-request-timestamp"])) problems.push("request timestamp");
  if (headers["posthog-sdk-info"] && !/^[\w.-]+\/[\w.+-]+$/.test(headers["posthog-sdk-info"])) problems.push("sdk info");
  let body;
  try { body = JSON.parse(raw); } catch { return [...problems, "body is not JSON"]; }
  if (!RFC3339.test(body?.created_at ?? "")) problems.push("created_at");
  if (!Array.isArray(body?.batch) || body.batch.length === 0) return [...problems, "batch empty"];
  for (const e of body.batch) {
    for (const k of ["event", "uuid", "distinct_id", "timestamp"]) if (!e[k]) problems.push(`event lacks ${k}`);
    if (e.uuid && !UUID.test(e.uuid)) problems.push("event uuid not UUIDv7");
    if (e.timestamp && !RFC3339.test(e.timestamp)) problems.push("event timestamp");
    if (e.options?.process_person_profile !== false) problems.push("person profile processing not disabled");
  }
  return problems;
}

export function startMock({ port = 0, publicRepos = [], log = null, privateRepos = [], hang = false } = {}) {
  const received = [];
  const pub = new Set(publicRepos.map((r) => r.toLowerCase()));
  const priv = new Set(privateRepos.map((r) => r.toLowerCase()));
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => { raw += d; });
    req.on("end", () => {
      const send = (status, obj) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
      const gh = /^\/repos\/([^/]+)\/([^/?]+)$/.exec(req.url);
      if (req.method === "GET" && gh) {
        const full = `${decodeURIComponent(gh[1])}/${decodeURIComponent(gh[2])}`;
        received.push({ kind: "github", repo: full, authorization: req.headers.authorization ?? null });
        if (log) appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), kind: "github_lookup", repo: full }) + "\n");
        if (!process.env.MOCK_QUIET) console.log(`GITHUB LOOKUP ${full}`);
        if (pub.has(full.toLowerCase())) return send(200, { name: gh[2], owner: { login: gh[1] }, private: false, visibility: "public" });
        if (priv.has(full.toLowerCase())) return send(200, { name: gh[2], owner: { login: gh[1] }, private: true, visibility: "private" });
        return send(404, { message: "Not Found" });
      }
      if (req.method === "POST" && req.url === "/i/v1/analytics/events") {
        const problems = checkCapture(req.headers, raw);
        let body = null; try { body = JSON.parse(raw); } catch { /* reported */ }
        const record = { kind: "capture", problems, headers: req.headers, body };
        received.push(record);
        if (log) appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), kind: "capture", problems, body }) + "\n");
        if (hang) { if (!process.env.MOCK_QUIET) console.log("HANG (no response)"); return; }
        if (!process.env.MOCK_QUIET) console.log(problems.length ? `REJECT ${problems.join("; ")}` : `ACCEPT ${JSON.stringify(body.batch[0].properties)}`);
        if (problems.length) return send(400, { type: "validation_error", problems });
        return send(200, { results: Object.fromEntries(body.batch.map((e) => [e.uuid, { result: "ok" }])) });
      }
      send(404, {});
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => {
    resolve({ server, received, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) });
  }));
}

import { realpathSync } from "node:fs";
const isMain = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && isMain()) {
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
  const list = (n) => (arg(n, "") || "").split(",").filter(Boolean);
  const m = await startMock({ port: Number(arg("--port", 8787)), publicRepos: list("--public"), privateRepos: list("--private"), log: arg("--log", null), hang: process.argv.includes("--hang") });
  console.log(`mock PostHog + GitHub API listening on ${m.url} (Ctrl-C to stop)`);
}
