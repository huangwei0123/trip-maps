# Fix DOM XSS through untrusted KMZ content (and the whole sink class)
Status: proposed | Branch: feature/fix-kmz-xss | Date: 2026-12-06

## Goal
A crafted KMZ must never run script on photoonmaps.com, however it arrives: `?kmz=<url>`, the Load URL box, a local file picked or dropped, a saved trip shared as `/?kmz=trip/...`, or the legacy `user-interface.html`. The same applies to `viewer.html#<payload>`. Fix the class of bug, not one line. Untrusted strings reach the DOM only through `textContent`, DOM properties or `setAttribute`. Untrusted URLs reach `src`/`href` only after `safeUrl()` has checked them. No HTML string built with untrusted data remains in the client JS.

## Open questions (with recommended defaults)
1. **Legacy `user-interface.html`.** It is deployed, linked from nowhere, and has its own copy of the vulnerable parser plus a `?kmz=` handler (lines 1086-1087). **Default:** replace it with a tiny redirect stub to `/` that keeps the query string, and mark it `noindex`. Deleting it from git would leave the vulnerable file on the server, because rsync runs without `--delete`. Alternative: patch its inline script with the same rules (about twice the work, and it stays a second copy to maintain).
2. **KMZ `<description>` rich HTML.** **Default:** text only, plus our own `<img>` element built from the first `<img src>` that passes validation. No allowlist sanitizer. Links, tables, styles and scripts inside descriptions are dropped (shown as text). This is today's visible behaviour, so users see no change.
3. **Remote images in KMZ (`<img src="https://...">`).** **Default:** keep allowing `https:` so Google Earth KMZs with hosted photos still work. Drop `http:`: it is mixed content on our HTTPS site and is already blocked or upgraded by browsers. Privacy note: a remote image reveals the viewer's IP to that host. That is the same as Google Earth's behaviour, so no change.
4. **`originalUrl` from `<a data-photoonmaps-original>`.** **Default:** same-origin **and** a path starting with `/trip/` (today: any same-origin path).
5. **`viewer.html` inline script.** **Default:** move it to `js/viewer.js` (an ES module) so it can import `safe.js`. This also makes CSP phase 2 easier (no inline script).
6. **Server-side KMZ check in `save_trip.php`.** **Default:** add a cheap ZIP magic-byte check (`PK\x03\x04`) in phase 1. Leave full server-side KML sanitizing out of scope: the client fix covers rendering, and PR #16's `trip/.htaccess` (`nosniff` plus `CSP: sandbox`) covers direct navigation.

## Approach
- New `js/safe.js` (vanilla, DOM-free, so Node can unit-test it):
  - `escapeHtml(value)`: escapes `& < > " '` (adds `'` → `&#39;`; the current version in `kmz.js` misses it).
  - `safeUrl(value, { allow = ["https:", "blob:"], allowRelative = false, base = globalThis.location?.href, sameOriginPathPrefix = null } = {})` returns a normalized `href` string or `null`:
    - Rejects values that are not strings, are empty, or are over 2048 chars.
    - Parses with `new URL(value, base)`. The parse strips leading/trailing C0 and space and removes internal tab/newline, exactly as browsers do, so `\tjava\nscript:` is caught. A parse failure returns `null`.
    - If `allowRelative` is false, the input must be absolute: reject unless `/^[a-z][a-z0-9+.-]*:/i` matches the trimmed input.
    - Checks `url.protocol` against `allow`. `"blob:"` also needs `url.origin === new URL(base).origin`. `"data:image/"` (opt-in only) allows just `/^data:image\/(png|jpeg|gif|webp)[;,]/i`, never `svg+xml`.
    - Same-origin entries: `allow` may include `"same-origin"`. That means `url.origin === new URL(base).origin` plus an optional `sameOriginPathPrefix` check.
    - Always rejects `javascript:`, `vbscript:`, `data:` (unless opted in), `file:` and `about:`.
    - Returns `url.href`. The WHATWG serializer percent-encodes `"`, space, `<` and `>`, which is a second layer of protection.
  - `el(tag, props = {}, children = [])`: tiny helper that creates an element, assigns `className`, `textContent`, `title`, `alt`, `type`, `src`/`href` (callers pass URLs already checked), and `dataset`, then appends children. It saves boilerplate in `app.js`/`map.js`. Never set `innerHTML` in it.
- Parse boundary (`kmz.js`): validate and normalize once. `previewUrl` is either a same-origin `blob:` created by us or a `safeUrl(..., {allow:["https:"]})` result. Coordinates must be finite and in range. Names and descriptions are plain text with a length cap.
- Render boundary (`app.js`, `map.js`, `viewer.js`): build DOM nodes and never interpolate. Re-check URLs with `safeUrl` where they're set (defence in depth: the photo objects are mutable and come from several sources).
- MapLibre popups keep using `setDOMContent` (already in `map.js`). Never `setHTML`.
- No new dependencies, no build step.

## Steps
Phase 1 (one PR, about half a day). Shippable on its own.

1. **`js/safe.js`** (new): `escapeHtml`, `safeUrl`, `el` as specified above, plus `isFiniteLatLon(lat, lon)` (finite, |lat| ≤ 90, |lon| ≤ 180). JSDoc each function and keep it DOM-free (`document` only inside `el`).
2. **`js/kmz.js`**:
   - Remove the local `escapeHtml`. Add `import { escapeHtml, safeUrl, isFiniteLatLon } from "./safe.js?v=1";` and re-export `escapeHtml` (`export { escapeHtml };`) so any missed importer keeps working.
   - Lines 180-188: wrap `decodeURIComponent` in `try/catch`. On a URIError, use the raw attribute value: a malformed `%` must not abort the whole KMZ. Look up `imageBlobMap` with both the decoded and the raw path. If nothing matches, use `previewUrl = safeUrl(srcAttr, { allow: ["https:"] }) || ""`. Validate the **raw** attribute too, not only the decoded one; both must pass, or use the raw one.
   - Lines 189-199: keep the same-origin check, but use `safeUrl(href, { allow: ["same-origin"], allowRelative: true, sameOriginPathPrefix: "/trip/" })`.
   - Line 165: `continue` unless `isFiniteLatLon(lat, lon)`. If `alt` is not finite, set it to 0.
   - Cap `name` at 200 chars and `plainDesc` at 1000 chars (rendering/DoS hygiene).
   - Line 221: `originalName` takes the leaf of the src. Strip it to `[A-Za-z0-9._-]` and cap it at 120 chars. It never reaches the DOM today, but downstream code assumes it is a filename.
   - Leave the `buildKmzBlob` output as is: it already escapes. With the shared `escapeHtml`, `'` is now escaped too, which is harmless in KML.
3. **`js/app.js`**:
   - Import `{ el, safeUrl }` from `"./safe.js?v=1"`. Change the `kmz.js` import to `?v=4` and drop `escapeHtml` from it. Bump the `map.js` import to `?v=6` and the `auth.js` import to `?v=17`.
   - Rewrite `appendSidebarItem` (lines 248-265) using `el()`: checkbox; thumbnail `img` (`src` = `safeUrl(item.previewUrl, {allow:["blob:","https:"]})`, `alt` = name) **or** the placeholder div; meta block (name via `textContent` + `title`, coords via `textContent`); actions (Open button only when the URL is safe; remove button). Keep the class names and listeners identical so CSS and behaviour don't change.
   - `buildPreviewPayload` (lines 63-84): run each `url` through `safeUrl(u, {allow:["blob:","https:","same-origin"], allowRelative:true})` and drop items that fail.
   - Line 229 `photoList.innerHTML = ""` → `photoList.replaceChildren()` (cosmetic, so a grep for `innerHTML` comes back clean).
4. **`js/map.js`**:
   - Change `import { escapeHtml } from "./kmz.js"` (unversioned) to `import { el, safeUrl } from "./safe.js?v=1"`.
   - Lines 191-202: build `popupEl` with `el()`: optional `img` (safe URL, `alt`, `title`, `style.cursor = "pointer"`), `strong`, `small.popup-date` and `small.popup-coordinates`, all with `textContent`. Note: **today the `<img>` in the detached `popupEl` starts loading as soon as `innerHTML` runs, so `onerror` fires without any click.** That makes this sink zero-click.
5. **`js/viewer.js`** (new) + **`viewer.html`**:
   - Move the inline `<script>` (viewer.html lines 174-281) into `js/viewer.js` as a module. Import `safeUrl` from `./safe.js?v=1`.
   - In `applyPayload`, normalize the items: keep `{id: String, name: String(name).slice(0,200), meta: String(meta).slice(0,500), url}` only when `url = safeUrl(item.url, {allow:["blob:","https:","same-origin"], allowRelative:true})` is non-null. Clamp `index`. If no items are valid, show "Photo unavailable".
   - In `renderCurrentPhoto`, set `fullImage.src`/`downloadLink.href` only from the normalized URL.
   - `viewer.html`: replace the inline script with `<script type="module" src="js/viewer.js?v=1"></script>` (keep the `visit.js?v=1` tag).
6. **`js/auth.js`**: import `escapeHtml` from `"./safe.js?v=1"`, and import the rest from `"./kmz.js?v=4"`. Rewrite the trip-row `infoDiv` (lines 935-944) with `el()`/`textContent`. Those values are server-sanitized today, but this removes the last data-bearing `innerHTML` template. Leave the static-string `innerHTML` at lines 359, 367 and 906 as they are, or convert them (optional).
7. **`js/usage.js`**: change the `kmz.js` import (unversioned) to `import { escapeHtml } from "./safe.js?v=1"`. Every interpolation is already escaped, and with the new `'` escaping no other change is needed.
8. **`user-interface.html`** (per open question 1): replace the whole file with a stub. It has `<meta name="robots" content="noindex">`, `<meta http-equiv="refresh" content="0; url=/">`, a visible link to `/`, and `<script>location.replace("/" + location.search)</script>`. `location.search` starts with `?` or is empty, so this can't turn into `//host`. The fixed app then handles `?kmz=`.
9. **`save_trip.php`** (lines 66-69): after the extension check, read the first 4 bytes of `tmp_name`. If they aren't `"PK\x03\x04"`, `json_fail('Only valid uploaded .kmz files are accepted.')`. Then run `php -l`.
10. **Cache-busters (CLAUDE.md):**
    - `index.html:346` `js/app.js?v=20` → `?v=21`
    - `usage.html:72` `js/usage.js?v=3` → `?v=4`
    - `viewer.html`: new `js/viewer.js?v=1`
    - In-module imports: `kmz.js?v=4`, `map.js?v=6`, `auth.js?v=17`, `safe.js?v=1` everywhere. Use the same `?v` for `safe.js` in every importer, so only one module instance loads.
    - `sw.js`: `CACHE_NAME` `photoonmaps-v17` → `photoonmaps-v18`; add `"js/safe.js"` and `"js/viewer.js"` to `APP_SHELL_ASSETS`.
11. **`tools/tests/make-xss-kmz.mjs`** (new; Node ≥ 18, no deps; `tools/` is already in `.deployignore`):
    - A store-only ZIP writer (local headers + central directory + EOCD, CRC-32 table, UTF-8 flag bit 11) and an embedded 1×1 PNG (base64 constant).
    - Writes to `tools/tests/out/` (add `tools/tests/out/` to `.gitignore`). Every payload sets a sentinel before any alert: `document.documentElement.setAttribute('data-xss','<id>')`. `--no-alert` omits the `alert()` for headless use.
    - Fixtures, one placemark per payload. Each placemark has valid coordinates, except the coordinate fixtures:
      | id | Where | Payload |
      |---|---|---|
      | `img-quote` | description `<img src='https://x.invalid/a.jpg" onerror="…'>` | `"` breakout after decode |
      | `img-pct` | `<img src="https://x.invalid/a.jpg%22%20onerror=%22…%22">` | percent-encoded breakout (decoded by `kmz.js`) |
      | `img-js` | `<img src="javascript:…">`, `" JaVa\tScRiPt:…"`, `"data:text/html,<script>…"`, `"data:image/svg+xml,…"` | scheme bypasses |
      | `img-http` | `<img src="http://x.invalid/a.jpg">` | must be dropped |
      | `img-badpct` | `<img src="images/%E0%A4%A.png">` + a valid placemark after it | URIError must not abort the load |
      | `zipname` | zip entry `images/a" onerror="….png` (real PNG) referenced by `src` | blob path; filename must not reach the DOM |
      | `name-html` | `<name>&lt;img src=x onerror=…&gt;"&gt;&lt;svg onload=…&gt;</name>` | name sink (sidebar, popup, alt, title) |
      | `desc-html` | CDATA `<script>…</script><img src=x onerror=…><a href="javascript:…">x</a><style>*{display:none}</style>` | description shown as text only |
      | `doc-title` | `<Document><name>` with HTML | page title (`textContent`) |
      | `orig-link` | `<a data-photoonmaps-original="true" href="javascript:…">`, `//evil.example/x.jpg`, `/auth.php?action=logout` | `originalUrl` must be null |
      | `coords` | `1e999,NaN`, `-200,95`, `<b>1</b>,2` | skipped, no exception |
    - Output: `xss-all.kmz` (every case) plus one `xss-<id>.kmz` per case. It also prints a ready-to-paste `viewer.html#…` URL for the cases `{"items":[{"url":"javascript:…"}]}`, `{"url":"javascript:…"}` and `{"items":[{"url":"data:text/html,…"}]}`.
    - `--serve <port>`: a static server for `out/` with `Access-Control-Allow-Origin: *`, to test cross-origin `?kmz=http://localhost:<port>/xss-all.kmz`.
12. **`tools/tests/safe.test.mjs`** (new; `node --test tools/tests/`): unit tests for `escapeHtml` (all 5 chars) and `safeUrl` with `base: "https://www.photoonmaps.com/"`:
    - Accepts: `https://a/b.jpg`, a same-origin `blob:`, and `/trip/x/y.jpg` with same-origin + prefix.
    - Rejects: `javascript:`, mixed-case and whitespace/tab/newline variants, `data:text/html`, `data:image/svg+xml` (even with `data:image/` allowed), `http:`, a foreign-origin `blob:`, `//evil/x`, relative input without `allowRelative`, `/auth.php` with prefix `/trip/`, a 3000-char URL, and non-strings.
    - Checks that the output for `https://x/a.jpg" onerror="x` contains no `"` (it becomes `%22`).
13. **`tools/tests/headless-check.mjs`** (optional; skips with exit 0 when no Chrome is found via `CHROME_PATH` or the usual install paths): runs `make-xss-kmz.mjs --no-alert`. Expects a local server (`php -S localhost:8000` from the repo root) and then, for each fixture, runs `chrome --headless=new --virtual-time-budget=8000 --dump-dom "http://localhost:8000/?kmz=tools/tests/out/xss-<id>.kmz"`. Fails if the DOM contains `data-xss=` or any `onerror=`/`onload=` attribute inside `#photoList` or `.maplibregl-popup`. Runs the same check on the printed `viewer.html#…` URLs.

Phase 2 (separate PRs, not blocking): enforce CSP once PR #16's report-only header is clean (`script-src 'self'` + CDNs, no `'unsafe-inline'`; phase 1 removes the viewer inline script, which helps). Optionally add server-side KML validation of uploaded KMZs.

## Data / schema changes
None.

## Security & privacy
- **Injection sinks found and severities:** see the table below. The fix closes every data-bearing HTML sink in the client.
- **Not dependent on CSP.** PR #16 ships CSP **report-only** for the site and an enforcing `default-src 'none'; sandbox` for `trip/`. That is defence in depth only; every acceptance criterion must pass without any CSP header.
- **Server side:** no stored XSS found. `save_trip.php` writes a static `index.html` (no trip name); trip and folder slugs are `[a-z0-9_-]`; `my_trips.php`/`stats.php` return JSON with `nosniff`; `verify.php`/`reset.php` use `htmlspecialchars`; `usage.js` escapes emails and event fields. The remaining server risk is that `save_trip.php` hosts arbitrary bytes as `.kmz` on our origin, which gives a first-party-looking share link. Step 9 (magic bytes) and PR #16 (`nosniff`, sandbox) reduce it. The client fix stops it rendering.
- **Risky areas touched:** auth UI (`auth.js` trip list, rendering only) and `save_trip.php` (upload validation). No changes to sessions, CSRF, billing, the schema or existing `trip/` files.
- **Privacy:** remote `https:` images in third-party KMZs still load (open question 3). Nothing new is collected.

### Injection sinks (audit)
| # | Location | Source → sink | Severity |
|---|---|---|---|
| 1 | `js/kmz.js:181-186` → `js/app.js:248-252` | KMZ `<img src>` (decoded, any `https?://`) → `innerHTML` `<img src="${previewUrl}">` in the sidebar | **Critical** (zero-click on load) |
| 2 | `js/kmz.js:181-186` → `js/map.js:193-196` | same `previewUrl` → popup `innerHTML`. The image loads while still detached, so `onerror` fires with no click | **Critical** |
| 3 | `user-interface.html:729-734`, `:866`, `:960-967`, `:1086-1087` | legacy deployed page: same parser → sidebar `innerHTML` + MapLibre `setHTML`, with its own `?kmz=` loader | **Critical** |
| 4 | `viewer.html:268-271` → `:212`, `:214` | URL hash JSON (attacker-controlled link) → `downloadLink.href = item.url` (`javascript:`), `fullImage.src` | **High** (one click on "Download") |
| 5 | `save_trip.php:54-79` | KMZ bytes stored unvalidated on our origin → `/?kmz=trip/...` share links serve payloads 1-2 from photoonmaps.com; content sniffing if served without `nosniff` | **Medium** |
| 6 | `js/kmz.js:181` | `decodeURIComponent` throws on a bad `%` → the whole KMZ fails to load | Low (DoS) |
| 7 | `js/kmz.js:162-165` | `parseFloat` accepts `Infinity`/out-of-range → MapLibre errors | Low (robustness) |
| 8 | `js/kmz.js:189-199` | `originalUrl` allows any same-origin path (used as viewer `img`/`href`) | Low |
| 9 | `js/kmz.js:1-7` | `escapeHtml` doesn't escape `'` (all current attributes are double-quoted) | Low (latent) |
| 10 | `js/auth.js:935-944` | trip list `innerHTML`; `slug`/`updated_at` escaped, numbers from server | Low (latent) |
| 11 | `js/usage.js:72-150` | stats `innerHTML`; every field escaped (emails, paths, events) | Info (safe) |
| 12 | `js/app.js:249,256`, `js/map.js:189,199-201` | names/dates/coords: escaped or numeric; `el.title` is a property | Info (safe; rewritten anyway) |
| 13 | `js/app.js:338,375` | KMZ `<Document><name>` → `pageTitle.textContent` | Info (safe) |
| 14 | `js/app.js:88,123,140` | iframe `src`/`window.open` with constant path + `encodeURIComponent(JSON)` | Info (safe) |
| 15 | `js/auth.js:852,473,491` | `href` from server `kmz_path` (slugged); Stripe URLs prefix-checked | Info (safe) |
| 16 | `js/kmz.js:238,268-279` | KML export: names, dates and URLs escaped; coordinates numeric | Info (safe) |
| 17 | `js/kmz.js:130-139,221` → `js/auth.js:802-804`, `save_trip.php:162` | zip entry names / photo filenames: map keys and upload names, sanitized on both sides; no DOM sink | Info (safe) |
| 18 | EXIF (`js/app.js:388-419`) | `file.name` escaped; date from `toLocaleString`; self-only | Info (safe) |
| 19 | `lib/page.php`, `verify.php`, `reset.php:108`, `save_trip.php:252`, `my_trips.php`, `stats.php` | server HTML/JSON: escaped, static or JSON+`nosniff` | Info (safe) |
KML `<Style>`, `<TimeStamp>` and other elements are not parsed, so they have no sink.

## Performance impact
Negligible. `safe.js` is about 2 KB and is precached by the service worker. DOM building replaces template strings for at most a few hundred items. No new requests or DB queries.

## Deploy notes
- No config, schema, `.user.ini` or cron changes.
- `tools/tests/` is deploy-ignored (`tools/` is in `.deployignore`). Add `tools/tests/out/` to `.gitignore`.
- `user-interface.html` is replaced, not deleted (rsync has no `--delete`).
- After deploy, check that `https://www.photoonmaps.com/js/safe.js` and `/js/viewer.js` return 200 with a JS MIME type, and that the service worker updates to `photoonmaps-v18`.
- Independent of PR #16. If #16 merges first, nothing conflicts: this plan doesn't touch `.htaccess`.

## Docs to update
- `user-guide.html` / `docs/user-guide/` (documenter): a short note under opening KMZ files: "Only photos embedded in the KMZ or hosted over HTTPS are shown; placemark descriptions appear as plain text." No other user-visible change.
- `docs/evaluations/`: the evaluator records the re-test against the fixtures.

## Acceptance criteria
- [ ] `node --test tools/tests/` passes (`safe.test.mjs`).
- [ ] `node tools/tests/make-xss-kmz.mjs` creates `tools/tests/out/xss-all.kmz` plus one file per case. Unzip with any tool; `doc.kml` is well-formed.
- [ ] With `php -S localhost:8000` from the repo root, opening each of these shows **no alert**, no `data-xss` attribute on `<html>`, and (in DevTools Elements) no `onerror`/`onload`/`javascript:` attribute in `#photoList` or any `.maplibregl-popup`:
  - [ ] `http://localhost:8000/?kmz=tools/tests/out/xss-all.kmz`
  - [ ] the same file through the file picker and through drag-and-drop
  - [ ] the same file typed into the Load URL box
  - [ ] cross-origin: `node tools/tests/make-xss-kmz.mjs --serve 8001`, then `/?kmz=http://localhost:8001/xss-all.kmz`
  - [ ] click every pin, open every popup and click "Open" on every item that has one. The viewer also shows no alert, and its Download link `href` is never `javascript:`/`data:text/html`.
- [ ] Each printed `viewer.html#…` URL opens with no alert. Clicking Download does nothing harmful: the link is missing or points to `#`.
- [ ] Expected data behaviour on `xss-all.kmz`: names and descriptions show the literal payload text; `img-quote`, `img-pct`, `img-js`, `img-http` and `orig-link` placemarks show the 📍 placeholder (no image); `zipname` shows the embedded PNG; `img-badpct` doesn't stop the next placemark loading; `coords` placemarks are skipped; no uncaught exception in the console.
- [ ] `user-interface.html?kmz=tools/tests/out/xss-all.kmz` redirects to `/?kmz=…` and runs no payload.
- [ ] `grep -nE "innerHTML\s*=\s*\`[^\`]*\\$\{" js/app.js js/map.js js/viewer.js js/kmz.js` returns nothing. Remaining `innerHTML` uses in `js/auth.js`/`js/usage.js` are static strings or wrap every interpolation in `escapeHtml`. No `setHTML`/`insertAdjacentHTML`/`outerHTML`/`document.write` anywhere in `js/` or `viewer.html`.
- [ ] Regression: the default demo (`examples/sanitas-20261121.kmz`) loads with thumbnails, popup images, featured-photo auto-open and viewer navigation. Local geotagged JPEG/HEIC drop still works. Download compact and original KMZ, re-open them: images show. Save to Site (KMZ and images) and Load on Map from My Trips still work. Usage page renders.
- [ ] `save_trip.php`: a non-ZIP file renamed `x.kmz` and POSTed with a valid session and CSRF is rejected with the standard error. A real KMZ still saves. `php -l save_trip.php` is clean.
- [ ] Cache-busters: `index.html` `app.js?v=21`, `usage.html` `usage.js?v=4`, `viewer.html` `viewer.js?v=1`; in-module imports `kmz.js?v=4`, `map.js?v=6`, `auth.js?v=17`, `safe.js?v=1` (identical everywhere); `sw.js` `photoonmaps-v18` with `js/safe.js` and `js/viewer.js` in `APP_SHELL_ASSETS`.
- [ ] Optional: `node tools/tests/headless-check.mjs` exits 0 (or reports "skipped: no Chrome").
- [ ] All of the above hold with **no** CSP header present (test with plain `php -S`).

## Out of scope
- Enforcing CSP (PR #16 is report-only; CSP phase 2 is separate).
- A rich-HTML allowlist sanitizer for KMZ descriptions.
- Server-side parsing or sanitizing of KML inside uploaded KMZs (beyond the magic-byte check).
- Rewriting existing files in users' `trip/` folders.
- Self-hosting CDN libraries or SRI (BACKLOG #8).

## Implementation notes
Implemented on `feature/fix-kmz-xss` with the recommended default for every open question.

Deviations and decisions:
- **Remote image URLs in `kmz.js` (step 2).** `safeUrl()` alone would accept `img-quote`/`img-pct`: the WHATWG serializer turns the breakout into a harmless `%22`, but the result is still a valid `https:` URL, so those placemarks would show a broken image instead of the 📍 placeholder that the acceptance criteria expect. `remoteImageUrl()` therefore also rejects a src whose raw **or** decoded form contains `" ' < > \``. Both the raw and the decoded value must pass `safeUrl(..., {allow:["https:"]})`. The **raw** (still percent-encoded) value is what gets used, so the browser decodes it once, as it would for any `src`.
- **Blob lookup** uses `hasOwnProperty`, so a src such as `__proto__` can't match an inherited key.
- **`originalName`** is sanitized to `[A-Za-z0-9._-]{0,120}`. It is taken from the decoded src leaf, falls back to the sanitized placemark name, then to `"photo"`. Before, the name fallback was used unsanitized.
- **`map.js`** imports `el` as `h`: `renderOverlays` already has a local `el` (the pin element).
- **`app.js`**: `div.append(...)` filters out `null` children, because `Element.append(null)` inserts the text "null". The Open button only appears when the photo has a URL the viewer accepts (`viewerUrlFor`). It falls back from a rejected `originalUrl` to `previewUrl`. `openInSinglePreviewTab` returns early if the payload ends up empty.
- **`el()`** supports `className, textContent, title, alt, type, src, href, checked, id, dataset, style`. It throws on any other key, so no one can pass `innerHTML` through it.
- **`viewer.js`**: when items are dropped, the requested index is remapped to the same photo, or the nearest earlier valid one. Items are capped at 5000. With no valid item it shows "Photo unavailable", removes the Download `href` (adds `aria-disabled`) and the image `src`. `fullImage.alt` is now set to the photo name.
- **`user-interface.html`**: the stub's inline `location.replace("/" + location.search + location.hash)` runs before the `<meta refresh>` fallback, which goes to `/` without the query. When CSP phase 2 drops `'unsafe-inline'`, the inline script will be blocked and the query is lost (the page still redirects). Accepted for now; move it to a tiny external file if that matters.
- **`auth.js` (step 6)**: only the trip-row `infoDiv` was converted. The static/escaped `innerHTML` at lines 359, 367, 906, 923 and 1013 is unchanged, as the plan allows.
- **Fixtures (step 11)**: the `orig-link` placemarks also embed a valid image (`images/ok.png`), so the Open button and viewer are reachable. The test then proves the viewer uses the blob and never the hostile `href`, instead of only showing a placeholder. Every fixture file also ends with a benign `control-ok` placemark. That proves parsing went on past the hostile cases. Note: on the **old** code, `xss-all.kmz` aborted on `img-badpct` (URIError) before any payload rendered, so the per-case files are the ones that show the original injection.
- **`headless-check.mjs` (step 13, optional)** uses a small CDP client over Node's built-in `WebSocket` (Node ≥ 22) rather than `--dump-dom`. For instrumentation it injects a test-only hook that keeps the elements passed to `maplibregl.Popup#setDOMContent`, so popup content can be checked without clicking pins. It overrides `window.open` to capture the viewer URLs behind every Open button and loads each one in an iframe. It also checks the legacy redirect, the viewer hash payloads, cross-origin `?kmz=` (`--cross-origin`), all `examples/*.kmz` and the default demo.
- **`node --test tools/tests/`** picks up only `safe.test.mjs`, because `headless-check.mjs` doesn't match the default test-file patterns.

Verification done:
- `node --test tools/tests/`: 9/9 pass. `node --check` (as a module) passes on every changed JS file. `php -l save_trip.php` is clean.
- `make-xss-kmz.mjs` writes 12 fixtures. `unzip -t` reports no errors, and PHP DOM parses every `doc.kml` as well-formed.
- Headless Chrome against `php -S` (no CSP header): `headless-check.mjs` 54/54 PASS. As a positive control, the same script against the pre-fix tree (`885d3e2`) fails 18 checks: `img-quote` and `img-pct` execute with zero clicks (sidebar + detached popup), the legacy page executes, viewer `javascript:` Download executes, and `img-badpct` aborts the whole load.
- The magic-byte check logic was tested on its own (real KMZ accepted; HTML, empty and missing files rejected). The full `save_trip.php` endpoint was **not** exercised: it needs the DB and a session.
