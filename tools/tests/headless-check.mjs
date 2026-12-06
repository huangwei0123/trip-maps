#!/usr/bin/env node
// Headless browser regression check for the KMZ XSS fixtures. No npm deps:
// drives Chrome/Edge over the DevTools protocol with Node's built-in WebSocket
// (Node >= 22).
//
// 1. Serve the repo root:   php -S 127.0.0.1:8000
// 2. Run:                   node tools/tests/headless-check.mjs [--base http://127.0.0.1:8000]
//                              [--cross-origin http://127.0.0.1:8001]   (fixtures served by make-xss-kmz.mjs --serve)
//                              [--no-generate]  (use the fixtures already in tools/tests/out)
//
// Exits 0 when every check passes, 1 on any failure, and 0 with
// "skipped: no Chrome" when no browser is found (set CHROME_PATH to override).
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const BASE = argValue("--base", "http://127.0.0.1:8000").replace(/\/+$/, "");
const CROSS = argValue("--cross-origin", null);

const CANDIDATES = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);
const CHROME = CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME) {
  console.log("skipped: no Chrome");
  process.exit(0);
}

if (!args.includes("--no-generate")) {
  execFileSync(process.execPath, [path.join(HERE, "make-xss-kmz.mjs"), "--no-alert"], { stdio: "ignore" });
}
const FIXTURES = fs.readdirSync(path.join(HERE, "out")).filter((f) => /^xss-.*\.kmz$/.test(f)).sort();

// ---- Chrome + CDP plumbing -------------------------------------------------
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "pom-headless-"));
const chrome = spawn(CHROME, [
  "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
  "--no-first-run", "--no-default-browser-check", "--disable-extensions",
  "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--window-size=1280,900",
  "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function devtoolsUrl() {
  const file = path.join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100; i++) {
    if (fs.existsSync(file)) {
      const [port, wsPath] = fs.readFileSync(file, "utf8").trim().split(/\r?\n/);
      if (port && wsPath) return `ws://127.0.0.1:${port}${wsPath}`;
    }
    await sleep(100);
  }
  throw new Error("Chrome did not expose a DevTools port");
}

const ws = new WebSocket(await devtoolsUrl());
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let nextId = 1;
const pending = new Map();
const listeners = [];
ws.onmessage = (msg) => {
  const data = JSON.parse(msg.data);
  if (data.id && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    data.error ? reject(new Error(data.error.message)) : resolve(data.result);
  } else if (data.method) {
    listeners.forEach((fn) => fn(data));
  }
};
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params, sessionId }));
});

async function openPage() {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const events = { dialogs: [], exceptions: [] };
  listeners.push((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Page.javascriptDialogOpening") {
      events.dialogs.push(m.params.message);
      send("Page.handleJavaScriptDialog", { accept: true }, sessionId).catch(() => {});
    } else if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      events.exceptions.push((d.exception && d.exception.description) || d.text);
    }
  });
  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: CAPTURE_POPUPS }, sessionId);
  return {
    events,
    navigate: (url) => send("Page.navigate", { url }, sessionId),
    async eval(expression) {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    close: () => send("Target.closeTarget", { targetId }),
  };
}

// Test instrumentation: keep a reference to every popup content element the
// app hands to MapLibre, so the probe can inspect popups without opening them
// (the original bug fired from the detached popup element).
const CAPTURE_POPUPS = `(() => {
  window.__popupEls = [];
  let lib;
  Object.defineProperty(window, "maplibregl", {
    configurable: true,
    get() { return lib; },
    set(value) {
      lib = value;
      const orig = value && value.Popup && value.Popup.prototype.setDOMContent;
      if (orig) {
        value.Popup.prototype.setDOMContent = function (node) {
          window.__popupEls.push(node);
          return orig.call(this, node);
        };
      }
    },
  });
})();`;

// ---- in-page probes ----------------------------------------------------------
// Waits for the sidebar to settle, opens every popup, captures the viewer
// URLs the Open buttons would use, then loads each in an iframe.
const APP_PROBE = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let last = -1, stable = 0;
  for (let i = 0; i < 60 && stable < 4; i++) {
    const n = document.querySelectorAll('#photoList .photo-item').length;
    stable = n > 0 && n === last ? stable + 1 : 0; last = n; await sleep(250);
  }
  const BAD_URL = /^\\s*(javascript|vbscript|data:text|data:image\\/svg)/i;
  const badAttrs = (root) => {
    const out = [];
    for (const node of root.querySelectorAll('*')) {
      for (const a of node.attributes) {
        if (/^on/i.test(a.name)) out.push(node.tagName + '[' + a.name + ']');
        if ((a.name === 'src' || a.name === 'href') && BAD_URL.test(a.value)) out.push(node.tagName + '[' + a.name + '=' + a.value.slice(0, 40) + ']');
      }
    }
    return out;
  };
  const pins = [...document.querySelectorAll('.photo-pin')];
  const popups = window.__popupEls || [];
  const opened = [];
  window.open = (u) => { opened.push(String(u)); return null; };
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  for (const btn of document.querySelectorAll('#photoList .open-tab-btn')) { btn.click(); }
  const viewerUrls = [];
  const viewerResults = [];
  for (const u of opened) {
    let payload = null;
    try { payload = JSON.parse(decodeURIComponent(u.split('#')[1] || '')); } catch {}
    const urls = payload && Array.isArray(payload.items) ? payload.items.map((i) => i.url) : [];
    viewerUrls.push(...urls);
    const frame = document.createElement('iframe');
    frame.style.cssText = 'width:400px;height:300px';
    frame.src = u;
    document.body.append(frame);
    await new Promise((r) => { frame.onload = r; setTimeout(r, 3000); });
    await sleep(300);
    const fd = frame.contentDocument;
    viewerResults.push({
      xss: fd.documentElement.getAttribute('data-xss'),
      download: fd.getElementById('downloadLink')?.getAttribute('href'),
      img: fd.getElementById('fullImage')?.getAttribute('src'),
    });
    frame.remove();
  }
  const items = [...document.querySelectorAll('#photoList .photo-item')];
  return {
    xss: document.documentElement.getAttribute('data-xss'),
    title: document.getElementById('pageTitle')?.textContent,
    items: items.length,
    names: items.map((i) => i.querySelector('.photo-name')?.textContent),
    thumbs: items.filter((i) => i.querySelector('img.thumbnail-pic')).length,
    thumbSrcs: [...document.querySelectorAll('#photoList img')].map((i) => i.getAttribute('src').slice(0, 40)),
    placeholders: items.filter((i) => i.querySelector('.thumbnail-placeholder')).length,
    loadedThumbs: [...document.querySelectorAll('#photoList img')].filter((i) => i.complete && i.naturalWidth > 0).length,
    pins: pins.length,
    popups: popups.length,
    popupImgs: popups.filter((p) => p.querySelector('img')).length,
    badList: badAttrs(document.getElementById('photoList')),
    badPopups: popups.flatMap(badAttrs),
    opened: opened.length,
    viewerUrls: viewerUrls.map((u) => String(u).slice(0, 60)),
    viewerResults,
  };
})()`;

const VIEWER_PROBE = `(async () => {
  await new Promise((r) => setTimeout(r, 1500));
  return {
    xss: document.documentElement.getAttribute('data-xss'),
    title: document.getElementById('photoTitle')?.textContent,
    download: document.getElementById('downloadLink')?.getAttribute('href'),
    img: document.getElementById('fullImage')?.getAttribute('src'),
  };
})()`;

// ---- checks -------------------------------------------------------------------
let failures = 0;
const results = [];
function check(label, ok, detail) {
  results.push(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  ${detail}` : ""}`);
  if (!ok) failures++;
}
const SAFE_VIEWER_URL = (u) => /^blob:/.test(u) || /^https:/.test(u) || u.startsWith(new URL(BASE).origin + "/trip/");

async function runApp(label, url, expectFn) {
  const page = await openPage();
  await page.navigate(url);
  await sleep(1500);
  let r;
  try {
    r = await page.eval(APP_PROBE);
  } catch (e) {
    check(label, false, `probe error: ${e.message}`);
    await page.close();
    return null;
  }
  const viewerXss = r.viewerResults.filter((v) => v.xss);
  const badViewer = r.viewerResults.filter((v) => v.download && v.download !== "#" && !SAFE_VIEWER_URL(new URL(v.download, BASE).href));
  const ok = !r.xss && !page.events.dialogs.length && !r.badList.length && !r.badPopups.length
    && !viewerXss.length && !badViewer.length && r.viewerUrls.every((u) => /^(blob:|https:|http:\/\/127\.0\.0\.1:\d+\/trip\/)/.test(u));
  check(`${label}: no payload executed`, ok,
    JSON.stringify({ xss: r.xss, dialogs: page.events.dialogs, badList: r.badList, badPopups: r.badPopups, viewerXss, badViewer }));
  if (expectFn) expectFn(r, label);
  results.push(`      items=${r.items} thumbs=${r.thumbs} loaded=${r.loadedThumbs} placeholders=${r.placeholders} pins=${r.pins} popups=${r.popups} popupImgs=${r.popupImgs} opened=${r.opened} exceptions=${page.events.exceptions.length}`);
  if (page.events.exceptions.length) results.push(`      exceptions: ${page.events.exceptions.map((e) => String(e).split("\n")[0]).join(" | ")}`);
  await page.close();
  return r;
}

try {
  for (const f of FIXTURES) {
    await runApp(f, `${BASE}/?kmz=tools/tests/out/${f}`, (r, label) => {
      check(`${label}: control placemark rendered`, r.names.includes("control-ok"), `names=${JSON.stringify(r.names).slice(0, 200)}`);
      if (f === "xss-all.kmz") {
        check(`${label}: coords placemarks skipped`, !r.names.some((n) => /^coords-/.test(n)));
        check(`${label}: badpct does not stop next placemark`, r.names.includes("img-badpct-next"));
        check(`${label}: names shown as literal text`, r.names.some((n) => n.startsWith("<img src=x onerror=")));
        check(`${label}: doc title shown as literal text`, String(r.title).includes("<img src=x onerror="), r.title);
      }
    });
  }
  if (CROSS) {
    await runApp("cross-origin xss-all.kmz", `${BASE}/?kmz=${encodeURIComponent(`${CROSS}/xss-all.kmz`)}`, (r, label) => {
      check(`${label}: rendered`, r.names.includes("control-ok"), `items=${r.items}`);
    });
  }
  await runApp("legacy user-interface.html redirect", `${BASE}/user-interface.html?kmz=tools/tests/out/xss-all.kmz`, (r, label) => {
    check(`${label}: redirected app loaded the KMZ`, r.names.includes("control-ok"), `items=${r.items}`);
  });

  const js = (id) => `document.documentElement.setAttribute('data-xss','${id}')`;
  const viewerCases = [
    { items: [{ id: "v1", name: "viewer-js", url: `javascript:${js("viewer-items-js")}` }], index: 0 },
    { url: `javascript:${js("viewer-url-js")}`, name: "viewer-single" },
    { items: [{ id: "v3", name: "viewer-data", url: `data:text/html,<script>${js("viewer-data")}</script>` }], index: 0 },
    { items: [{ id: "v4", name: "viewer-svg", url: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>" }] },
  ];
  for (const payload of viewerCases) {
    const page = await openPage();
    await page.navigate(`${BASE}/viewer.html#${encodeURIComponent(JSON.stringify(payload))}`);
    const r = await page.eval(VIEWER_PROBE);
    const ok = !r.xss && !page.events.dialogs.length && !r.download && !r.img;
    check(`viewer ${payload.items ? payload.items[0].name : payload.name}`, ok, JSON.stringify(r));
    // Clicking Download must do nothing harmful.
    await page.eval(`document.getElementById('downloadLink').click()`);
    await sleep(300);
    const after = await page.eval(`document.documentElement.getAttribute('data-xss')`).catch(() => null);
    check(`viewer ${payload.items ? payload.items[0].name : payload.name}: Download click harmless`, !after && !page.events.dialogs.length);
    await page.close();
  }

  // Regression: legitimate example KMZs still render pins and images.
  for (const example of fs.readdirSync(path.join(HERE, "..", "..", "examples")).filter((f) => f.endsWith(".kmz"))) {
    await runApp(`example ${example}`, `${BASE}/?kmz=examples/${example}`, (r, label) => {
      check(`${label}: pins and thumbnails render`, r.items > 0 && r.pins === r.items && r.thumbs === r.items && r.loadedThumbs === r.items,
        `items=${r.items} pins=${r.pins} thumbs=${r.thumbs} loaded=${r.loadedThumbs}`);
      check(`${label}: popups carry images`, r.popups > 0 && r.popupImgs === r.popups, `popups=${r.popups} popupImgs=${r.popupImgs}`);
      check(`${label}: viewer opens with image`, r.viewerResults.length > 0 && r.viewerResults.every((v) => v.img && /^(blob:|https?:)/.test(v.img)),
        JSON.stringify(r.viewerResults.slice(0, 2)));
    });
  }
  // Default demo (featured photo auto-open).
  await runApp("default demo /", `${BASE}/`, (r, label) => {
    check(`${label}: renders`, r.items > 0 && r.thumbs === r.items, `items=${r.items} thumbs=${r.thumbs}`);
  });
} finally {
  console.log(results.join("\n"));
  console.log(`\n${failures ? `${failures} check(s) FAILED` : "All checks passed"}`);
  ws.close();
  chrome.kill();
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome may still hold files */ }
  process.exit(failures ? 1 : 0);
}
