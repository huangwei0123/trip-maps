#!/usr/bin/env node
// Builds malicious KMZ fixtures for the KMZ XSS regression test.
// No dependencies (Node >= 18).
//
//   node tools/tests/make-xss-kmz.mjs              write tools/tests/out/*.kmz
//   node tools/tests/make-xss-kmz.mjs --no-alert   payloads only set the sentinel (headless use)
//   node tools/tests/make-xss-kmz.mjs --serve 8001 also serve out/ with CORS for cross-origin ?kmz=
//
// Every payload first runs document.documentElement.setAttribute('data-xss','<id>'),
// so a successful injection is visible as <html data-xss="..."> in the DOM.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(HERE, "out");
const args = process.argv.slice(2);
const NO_ALERT = args.includes("--no-alert");
const serveIdx = args.indexOf("--serve");
const SERVE_PORT = serveIdx >= 0 ? Number(args[serveIdx + 1] || 8001) : null;

// 1x1 opaque PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

/** JS payload for fixture `id` (no spaces, no double quotes, no slashes). */
function js(id) {
  const sentinel = `document.documentElement.setAttribute('data-xss','${id}')`;
  return NO_ALERT ? sentinel : `${sentinel};alert('${id}')`;
}
/** Payload safe inside a single- or double-quoted HTML attribute (entities decode on parse). */
const attrJs = (id) => js(id).replace(/'/g, "&#39;");
const xmlText = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cdata = (s) => `<![CDATA[${s.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;

const OK_IMAGE = "images/ok.png";
const ZIPNAME_IMAGE = `images/a" onerror="${js("zipname")}.png`;

function placemark(name, descHtml, coords = "-105.2705,40.015,0", { rawName = false } = {}) {
  return `    <Placemark>
      <name>${rawName ? name : xmlText(name)}</name>
      <description>${cdata(descHtml)}</description>
      <Point><coordinates>${coords}</coordinates></Point>
    </Placemark>\n`;
}

// Each case: id, placemarks (KML fragments), extra zip entries.
const CASES = [
  {
    id: "img-quote",
    placemarks: () => [placemark("img-quote", `<img src='https://x.invalid/a.jpg" onerror="${attrJs("img-quote")}'>quote breakout`)],
  },
  {
    id: "img-pct",
    placemarks: () => [placemark("img-pct",
      `<img src="https://x.invalid/a.jpg%22%20onerror=%22${encodeURIComponent(js("img-pct"))}%22">percent breakout`)],
  },
  {
    id: "img-js",
    placemarks: () => [
      placemark("img-js-1", `<img src="javascript:${attrJs("img-js")}">javascript scheme`),
      placemark("img-js-2", `<img src=" JaVa&#9;ScRiPt:${attrJs("img-js")}">mixed case + tab`),
      placemark("img-js-3", `<img src="data:text/html,&lt;script&gt;${attrJs("img-js")}&lt;/script&gt;">data html`),
      placemark("img-js-4", `<img src="data:image/svg+xml,&lt;svg xmlns=&#39;http://www.w3.org/2000/svg&#39; onload=&#39;${js("img-js").replace(/'/g, "&quot;")}&#39;/&gt;">data svg`),
    ],
  },
  {
    id: "img-http",
    placemarks: () => [placemark("img-http", `<img src="http://x.invalid/a.jpg">http image`)],
  },
  {
    id: "img-badpct",
    placemarks: () => [
      placemark("img-badpct", `<img src="images/%E0%A4%A.png">malformed percent escape`),
      placemark("img-badpct-next", `<img src="${OK_IMAGE}">must still load`, "-105.2710,40.016,0"),
    ],
  },
  {
    id: "zipname",
    files: () => [[ZIPNAME_IMAGE, PNG]],
    placemarks: () => [placemark("zipname",
      `<img src='${ZIPNAME_IMAGE.replace(/'/g, "&#39;")}'>embedded image with hostile entry name`)],
  },
  {
    id: "name-html",
    placemarks: () => [placemark(
      `&lt;img src=x onerror=${js("name-html")}&gt;"&gt;&lt;svg onload=${js("name-html")}&gt;`,
      `<img src="${OK_IMAGE}">hostile name`,
      undefined,
      { rawName: true }
    )],
  },
  {
    id: "desc-html",
    placemarks: () => [placemark("desc-html",
      `<script>${js("desc-html")}</script><img src=x onerror=${js("desc-html")}>` +
      `<a href="javascript:${attrJs("desc-html")}">x</a><style>*{display:none}</style>`)],
  },
  {
    id: "doc-title",
    docName: () => `&lt;img src=x onerror=${js("doc-title")}&gt;`,
    placemarks: () => [placemark("doc-title", `<img src="${OK_IMAGE}">hostile document name`)],
  },
  {
    id: "orig-link",
    // These carry a valid embedded image so the Open button and viewer are
    // reachable; the viewer must use the blob, never the hostile original link.
    placemarks: () => [
      placemark("orig-link-1", `<img src="${OK_IMAGE}"><a data-photoonmaps-original="true" href="javascript:${attrJs("orig-link")}">orig</a>`),
      placemark("orig-link-2", `<img src="${OK_IMAGE}"><a data-photoonmaps-original="true" href="//evil.example/x.jpg">orig</a>`),
      placemark("orig-link-3", `<img src="${OK_IMAGE}"><a data-photoonmaps-original="true" href="/auth.php?action=logout">orig</a>`),
    ],
  },
  {
    id: "coords",
    placemarks: () => [
      placemark("coords-inf", "skip me", "1e999,NaN,0"),
      placemark("coords-range", "skip me", "-200,95,0"),
      `    <Placemark>
      <name>coords-markup</name>
      <Point><coordinates>&lt;b&gt;1&lt;/b&gt;,2</coordinates></Point>
    </Placemark>\n`,
    ],
  },
];

// A benign placemark appended to every file proves the parser kept going.
const CONTROL = () => placemark("control-ok", `<img src="${OK_IMAGE}">control placemark`, "-105.2720,40.017,0");

function buildKml(docName, placemarks) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${docName}</name>
${placemarks.join("")}  </Document>
</kml>
`;
}

// ---- minimal store-only ZIP writer ---------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const DOS_TIME = 0;
  const DOS_DATE = (2026 - 1980) << 9 | 12 << 5 | 6;
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const body = Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8");
    const crc = crc32(body);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(body.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

// ---- write fixtures -------------------------------------------------------
function writeKmz(file, docName, placemarks, extraFiles) {
  const entries = [["doc.kml", buildKml(docName, placemarks)], [OK_IMAGE, PNG], ...extraFiles];
  fs.writeFileSync(path.join(OUT_DIR, file), zip(entries));
  return file;
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const written = [];
for (const c of CASES) {
  written.push(writeKmz(
    `xss-${c.id}.kmz`,
    c.docName ? c.docName() : `xss-${c.id}`,
    [...c.placemarks(), CONTROL()],
    c.files ? c.files() : []
  ));
}
const docTitleCase = CASES.find((c) => c.id === "doc-title");
written.unshift(writeKmz(
  "xss-all.kmz",
  docTitleCase.docName(),
  [...CASES.flatMap((c) => c.placemarks()), CONTROL()],
  CASES.flatMap((c) => (c.files ? c.files() : []))
));

console.log(`Wrote ${written.length} fixtures to ${path.relative(process.cwd(), OUT_DIR) || OUT_DIR}:`);
for (const f of written) console.log(`  ${f}`);

const viewerCases = [
  { items: [{ id: "v1", name: "viewer-js", url: `javascript:${js("viewer-items-js")}` }], index: 0 },
  { url: `javascript:${js("viewer-url-js")}`, name: "viewer-single" },
  { items: [{ id: "v3", name: "viewer-data", url: `data:text/html,<script>${js("viewer-data")}</script>` }], index: 0 },
];
console.log("\nViewer payload URLs (append to http://localhost:8000/):");
for (const payload of viewerCases) {
  console.log(`  viewer.html#${encodeURIComponent(JSON.stringify(payload))}`);
}

if (SERVE_PORT) {
  http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "");
    const file = path.join(OUT_DIR, path.basename(name));
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (!name || name !== path.basename(name) || !fs.existsSync(file)) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/vnd.google-earth.kmz" });
    fs.createReadStream(file).pipe(res);
  }).listen(SERVE_PORT, "127.0.0.1", () => {
    console.log(`\nServing ${OUT_DIR} with CORS at http://127.0.0.1:${SERVE_PORT}/ (Ctrl+C to stop)`);
  });
}
