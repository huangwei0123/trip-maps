// Unit tests for js/safe.js. Run: node --test tools/tests/  (or node tools/tests/safe.test.mjs)
// Node >= 22 (loads the browser ES module js/safe.js via module syntax detection).
import test from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, safeUrl, isFiniteLatLon } from "../../js/safe.js";

const BASE = "https://www.photoonmaps.com/";
const opts = (extra = {}) => ({ base: BASE, ...extra });

test("escapeHtml escapes all five HTML-significant characters", () => {
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
  assert.equal(escapeHtml(`<img src=x onerror='a("b")'>`),
    "&lt;img src=x onerror=&#39;a(&quot;b&quot;)&#39;&gt;");
  assert.equal(escapeHtml(42), "42");
  assert.equal(escapeHtml(null), "null");
});

test("safeUrl accepts https, same-origin blob and prefixed same-origin paths", () => {
  assert.equal(safeUrl("https://a/b.jpg", opts()), "https://a/b.jpg");
  const blob = "blob:https://www.photoonmaps.com/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed";
  assert.equal(safeUrl(blob, opts({ allow: ["blob:"] })), blob);
  assert.equal(
    safeUrl("/trip/x/y.jpg", opts({ allow: ["same-origin"], allowRelative: true, sameOriginPathPrefix: "/trip/" })),
    "https://www.photoonmaps.com/trip/x/y.jpg"
  );
  assert.equal(
    safeUrl("https://www.photoonmaps.com/trip/a/b.jpg", opts({ allow: ["same-origin"], sameOriginPathPrefix: "/trip/" })),
    "https://www.photoonmaps.com/trip/a/b.jpg"
  );
  assert.equal(
    safeUrl("data:image/png;base64,iVBORw0KGgo=", opts({ allow: ["data:image/"] })),
    "data:image/png;base64,iVBORw0KGgo="
  );
});

test("safeUrl rejects script schemes, including case and whitespace tricks", () => {
  const all = ["https:", "http:", "blob:", "same-origin", "data:image/"];
  for (const value of [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    " javascript:alert(1)",
    "\tjava\nscript:alert(1)",
    "java\rscript:alert(1)",
    "\u0001javascript:alert(1)",
    "javascript\t:alert(1)",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "about:blank",
  ]) {
    assert.equal(safeUrl(value, opts({ allow: all, allowRelative: true })), null, JSON.stringify(value));
    assert.equal(safeUrl(value, opts({ allow: all })), null, JSON.stringify(value));
  }
});

test("safeUrl rejects data: URLs except opted-in raster images", () => {
  assert.equal(safeUrl("data:text/html,<script>alert(1)</script>", opts({ allow: ["https:", "data:image/"] })), null);
  assert.equal(safeUrl("data:image/svg+xml,<svg onload=alert(1)>", opts({ allow: ["data:image/"] })), null);
  assert.equal(safeUrl("data:image/svg+xml;base64,PHN2Zz4=", opts({ allow: ["data:image/"] })), null);
  assert.equal(safeUrl("data:image/png;base64,iVBORw0KGgo=", opts()), null, "data: needs explicit opt-in");
});

test("safeUrl rejects http, foreign blobs, protocol-relative and relative input", () => {
  assert.equal(safeUrl("http://x.invalid/a.jpg", opts({ allow: ["https:"] })), null);
  assert.equal(safeUrl("blob:https://evil.example/1b9d6bcd", opts({ allow: ["blob:"] })), null);
  assert.equal(safeUrl("blob:null/1b9d6bcd", opts({ allow: ["blob:"] })), null);
  assert.equal(safeUrl("//evil/x", opts({ allow: ["https:"] })), null);
  assert.equal(safeUrl("//evil/x", opts({ allow: ["same-origin"], allowRelative: true })), null);
  assert.equal(safeUrl("images/a.jpg", opts({ allow: ["https:"] })), null);
  assert.equal(safeUrl("/trip/a.jpg", opts({ allow: ["same-origin"] })), null, "relative needs allowRelative");
});

test("safeUrl enforces the same-origin path prefix after normalization", () => {
  const o = opts({ allow: ["same-origin"], allowRelative: true, sameOriginPathPrefix: "/trip/" });
  assert.equal(safeUrl("/auth.php", o), null);
  assert.equal(safeUrl("/auth.php?action=logout", o), null);
  assert.equal(safeUrl("/trip/../auth.php", o), null);
  assert.equal(safeUrl("/trip/%2e%2e/auth.php", o), null);
  assert.equal(safeUrl("/tripx/a.jpg", o), null);
  assert.equal(safeUrl("https://evil.example/trip/a.jpg", o), null);
});

test("safeUrl rejects over-long, empty and non-string input", () => {
  assert.equal(safeUrl("https://a/" + "x".repeat(3000), opts()), null);
  for (const value of [undefined, null, 42, {}, ["https://a/b.jpg"], "", "   ", "\t\n"]) {
    assert.equal(safeUrl(value, opts({ allowRelative: true })), null, String(value));
  }
});

test("safeUrl output never contains a raw quote or angle bracket", () => {
  const out = safeUrl('https://x/a.jpg" onerror="x', opts());
  assert.ok(out, "still a valid https URL");
  assert.ok(!out.includes('"'), out);
  assert.ok(out.includes("%22"), out);
  const out2 = safeUrl("https://x/<svg>", opts());
  assert.ok(!/[<>]/.test(out2), out2);
});

test("isFiniteLatLon checks finiteness and WGS84 range", () => {
  assert.equal(isFiniteLatLon(40, -105), true);
  assert.equal(isFiniteLatLon(90, 180), true);
  assert.equal(isFiniteLatLon(-90, -180), true);
  assert.equal(isFiniteLatLon(95, -200), false);
  assert.equal(isFiniteLatLon(NaN, 0), false);
  assert.equal(isFiniteLatLon(Infinity, 0), false);
  assert.equal(isFiniteLatLon("1", "2"), false);
});
