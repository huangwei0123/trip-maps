#!/usr/bin/env node
// External health & security probe for www.photoonmaps.com (Node 18+, no deps).
// Read-only: a small number of plain GET requests. Never load-tests.
//
//   node tools/monitor/site_check.mjs           # human summary
//   node tools/monitor/site_check.mjs --json    # JSON (used by the monitor agent)
//   node tools/monitor/site_check.mjs --base https://staging.example.com --no-save
//
// Cloudflare: the site uses a managed challenge, so bots get 403 "Just a moment...".
// Such responses are reported as "challenged" (not down). To let the probe through,
// create a Cloudflare WAF *Skip* rule matching a secret header, and set e.g.
//   PHOTOONMAPS_MONITOR_HEADER="X-Monitor-Key: <long-random-secret>"
//
// Saves reports/probe-YYYY-MM-DD.json (git-ignored) for day-over-day comparison.
// Exit code: 0 OK/WARN, 2 ALERT.
import tls from "node:tls";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const BASE = opt("--base", "https://www.photoonmaps.com").replace(/\/$/, "");
const HOST = new URL(BASE).hostname;
const SAMPLES = Number(opt("--samples", 3));
const UA = "PhotoOnMaps-Monitor/1.0";
const EXTRA = {};
const mh = process.env.PHOTOONMAPS_MONITOR_HEADER;
if (mh && mh.includes(":")) EXTRA[mh.slice(0, mh.indexOf(":")).trim()] = mh.slice(mh.indexOf(":") + 1).trim();

const KEY_PAGES = ["/", "/user-guide.html", "/viewer.html", "/usage.html", "/robots.txt",
  "/sitemap.xml", "/manifest.json", "/styles.css", "/js/app.js"];
const API_CHECKS = ["/auth.php?action=status"];
// Must NOT expose content. PHP files that execute and print nothing are fine.
const SENSITIVE = ["/.git/HEAD", "/.git/config", "/.env", "/.cpanel.yml", "/.deployignore",
  "/config.sample.php", "/schema.sql", "/README.md", "/AUTH-SETUP.md", "/BILLING-SETUP.md",
  "/CLAUDE.md", "/gen-zip.sh", "/install-windows.ps1", "/stats/events.jsonl", "/stats/visits.json",
  "/stats/admins.json", "/trip/", "/users/", "/migrations/", "/lib/", "/.claude/settings.json",
  "/config.php", "/photoonmaps-config.php"];
const SEC_HEADERS = ["strict-transport-security", "content-security-policy", "x-frame-options",
  "x-content-type-options", "referrer-policy", "permissions-policy"];

async function get(url, { redirect = "follow" } = {}) {
  const t0 = performance.now();
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, ...EXTRA }, redirect, signal: AbortSignal.timeout(20000) });
    const body = Buffer.from(await r.arrayBuffer());
    const headers = Object.fromEntries(r.headers);
    const challenged = headers["cf-mitigated"] === "challenge";
    return { status: r.status, challenged, ms: Math.round(performance.now() - t0), headers,
      bytes: body.length, body, finalUrl: r.url };
  } catch (e) {
    return { status: null, ms: Math.round(performance.now() - t0), error: String(e.cause?.code || e.message),
      headers: {}, bytes: 0, body: Buffer.alloc(0) };
  }
}

function tlsDaysLeft(host) {
  return new Promise((resolve, reject) => {
    const s = tls.connect(443, host, { servername: host, timeout: 15000 }, () => {
      const c = s.getPeerCertificate(); s.end();
      resolve({ days_left: Math.floor((new Date(c.valid_to) - Date.now()) / 86400000), not_after: c.valid_to,
        issuer: c.issuer?.O });
    });
    s.on("error", reject); s.on("timeout", () => { s.destroy(); reject(new Error("timeout")); });
  });
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

const res = { base: BASE, checked_at: new Date().toISOString(), bypass_header: Boolean(mh), alerts: [], warnings: [] };
const challenged = new Set();

res.pages = {};
for (const p of KEY_PAGES) {
  const r = await get(BASE + p);
  if (r.challenged) challenged.add(p);
  res.pages[p] = { status: r.status, challenged: r.challenged, ms: r.ms, bytes: r.bytes, error: r.error,
    cache_control: r.headers["cache-control"] ?? null, encoding: r.headers["content-encoding"] ?? null };
  if (r.status !== 200 && !r.challenged) res.alerts.push(`${p} returned ${r.status ?? r.error}`);
}

const samples = [];
for (let i = 0; i < Math.max(1, SAMPLES); i++) samples.push((await get(BASE + "/")).ms);
res.home_latency_ms = { samples, median: median(samples) };
if (res.home_latency_ms.median > 1500) res.warnings.push(`Homepage median latency ${res.home_latency_ms.median} ms > 1500 ms`);

res.api = {};
for (const p of API_CHECKS) {
  const r = await get(BASE + p);
  let json = false; try { JSON.parse(r.body.toString()); json = r.status === 200; } catch {}
  if (r.challenged) challenged.add(p);
  res.api[p] = { status: r.status, challenged: r.challenged, ms: r.ms, json };
  if (!json && !r.challenged) res.alerts.push(`API ${p} unhealthy (status ${r.status}, json=${json})`);
}

const plain = await get(`http://${HOST}/`);
if (plain.challenged) { res.http_redirects_to_https = "unknown (challenged)"; challenged.add("http://"); }
else {
  res.http_redirects_to_https = (plain.finalUrl || "").startsWith("https://");
  if (!res.http_redirects_to_https) res.warnings.push("http:// does not redirect to https://");
}

const home = await get(BASE + "/");
res.cloudflare = { server: home.headers.server === "cloudflare", challenged_paths: [] };
// Headers from a challenge page are Cloudflare's, not ours, so only judge real pages.
res.security_headers_missing = home.challenged ? "unknown (challenged)" : SEC_HEADERS.filter((h) => !(h in home.headers) &&
    !(h === "content-security-policy" && "content-security-policy-report-only" in home.headers));
res.csp_mode = home.headers["content-security-policy"] ? "enforced"
  : home.headers["content-security-policy-report-only"] ? "report-only" : "none";
res.server_header = home.headers.server ?? null;
res.x_powered_by = home.headers["x-powered-by"] ?? null;
if (Array.isArray(res.security_headers_missing) && res.security_headers_missing.length) res.warnings.push("Missing security headers: " + res.security_headers_missing.join(", "));
if (res.x_powered_by) res.warnings.push(`X-Powered-By leaks version: ${res.x_powered_by}`);

res.exposed_paths = {};
for (const p of SENSITIVE) {
  const r = await get(BASE + p, { redirect: "manual" });
  if (r.challenged) { challenged.add(p); continue; } // can't tell: hidden behind the challenge
  const text = r.body.toString("latin1");
  const listing = text.includes("Index of /");
  const isPhp = p.endsWith(".php");
  const exposed = r.status === 200 && (listing || (isPhp ? text.includes("<?php") : text.trim().length > 0));
  // Many hosts serve a custom 404 page with status 200; flag only if it isn't the homepage HTML.
  const looksLikeHome = text.length > 0 && text === home.body.toString("latin1");
  if (exposed && !looksLikeHome) {
    res.exposed_paths[p] = { status: r.status, bytes: r.bytes, listing };
    res.alerts.push(`Sensitive path readable: ${p} (${r.bytes} bytes${listing ? ", directory listing" : ""})`);
  }
}

try {
  res.tls = await tlsDaysLeft(HOST);
  if (res.tls.days_left < 14) res.alerts.push(`TLS certificate expires in ${res.tls.days_left} days`);
  else if (res.tls.days_left < 30) res.warnings.push(`TLS certificate expires in ${res.tls.days_left} days`);
} catch (e) {
  res.tls = { error: String(e.message) };
  res.alerts.push(`TLS check failed: ${e.message}`);
}

res.cloudflare.challenged_paths = [...challenged];
if (challenged.size) res.warnings.push(`Cloudflare challenged ${challenged.size} probe request(s); page health and exposure checks for them are unverified. Add a WAF skip rule + PHOTOONMAPS_MONITOR_HEADER.`);
res.overall = res.alerts.length ? "ALERT" : res.warnings.length ? "WARN" : "OK";

if (!args.includes("--no-save")) {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../reports");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `probe-${new Date().toISOString().slice(0, 10)}.json`), JSON.stringify(res, null, 2));
}

if (args.includes("--json")) console.log(JSON.stringify(res, null, 2));
else {
  console.log(`PhotoOnMaps probe ${res.checked_at}  overall: ${res.overall}`);
  if (challenged.size) console.log(`  Cloudflare challenged: ${[...challenged].join(' ')}`);
  console.log(`  home median latency: ${res.home_latency_ms.median} ms; TLS days left: ${res.tls.days_left ?? res.tls.error}`);
  res.alerts.forEach((x) => console.log("  ALERT:", x));
  res.warnings.forEach((x) => console.log("  WARN: ", x));
}
process.exitCode = res.alerts.length ? 2 : 0;
