# Review: fix KMZ DOM XSS (feature/fix-kmz-xss)
Date: 2026-12-06 | Evaluator (Mode A) | Plan: `docs/plans/2026-12-06-fix-kmz-xss.md`
Diff: `git diff feature/claude-harness...HEAD` (6 commits, `dadb0da`..`1202b4b`; base `885d3e2`)

## Verdict: **APPROVE**

There are no blockers and no major issues. Every data-bearing HTML sink in the client is gone, and the URL sinks are gated by `safeUrl()`. Every hostile fixture fails to execute in headless Chrome, and all examples still render. Two minor follow-ups and one docs task are listed below. None of them blocks the merge.

## Re-run evidence
- `node --test tools/tests/` (Node 26.13.1): **9/9 pass**, 0 fail.
- `node tools/tests/make-xss-kmz.mjs --no-alert`: writes `xss-all.kmz` and 11 per-case fixtures, plus 3 viewer payload URLs.
- `php -S 127.0.0.1:8099` from the worktree root (no CSP header) and `make-xss-kmz.mjs --serve 8098`, then `node tools/tests/headless-check.mjs --base http://127.0.0.1:8099 --cross-origin http://127.0.0.1:8098`: **"All checks passed", exit 0**. Coverage: every fixture, `xss-all` same-origin and cross-origin, the legacy `user-interface.html?kmz=` redirect, 4 viewer hash payloads (js, single-url js, data:text/html, svg), all `examples/*.kmz` and the default demo. Every run had 0 exceptions, `data-xss` null, no dialogs, and no `on*`/`javascript:` attributes in the list, popups or viewer. Both servers were stopped afterwards.
- `php -l save_trip.php` (PHP 8.4.28): no syntax errors. The new code uses only PHP 8.0-compatible functions (`fopen`/`fread`/`fclose`).
- Ad-hoc `safeUrl` probes (base `https://www.photoonmaps.com/`) with the `/trip/` prefix rule: `/trip/../auth.php`, `/trip/%2e%2e/auth.php`, `/\evil.com/trip/x` and `\\evil.com/trip/x` all return null. `/trip/a/b.jpg` is accepted. `"  JAVA\nSCRIPT:…"` returns null, and so does `blob:null/…`. `http://www.photoonmaps.com/x` with the viewer rules returns null because the base is https.

## Acceptance criteria
| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | `node --test tools/tests/` passes | **Pass** | 9/9 (re-run) |
| 2 | Fixture generator creates `xss-all.kmz` and one file per case; `doc.kml` well-formed | **Pass** | 12 files in `tools/tests/out/`. They parse in Chrome via JSZip/DOMParser with 0 exceptions; the generator also reports `unzip -t`/PHP DOM checks |
| 3a | `/?kmz=tools/tests/out/xss-all.kmz`: no alert, no `data-xss`, no `on*`/`javascript:` in `#photoList`/popups | **Pass** | headless: items=17, popups=34, xss null, badList/badPopups empty |
| 3b | Same file through the file picker and drag-and-drop | **Not verifiable** (headless) | Same `parseKmzBuffer` → `appendSidebarItem`/`renderOverlays` path as `?kmz=` (code review); no separate sink |
| 3c | Same file through the Load URL box | **Not verifiable** (headless) | Same `loadKmzFromUrl` as `?kmz=` (code review) |
| 3d | Cross-origin `?kmz=http://…:8098/xss-all.kmz` | **Pass** | headless "cross-origin xss-all.kmz" |
| 3e | Click every pin and popup, Open every item; viewer Download never `javascript:`/`data:text/html` | **Pass** | Headless captures every Open → viewer URL (opened=8 on xss-all) and checks the popup DOM via the `setDOMContent` hook; badViewer empty |
| 4 | Each printed `viewer.html#…` URL: no alert, Download harmless | **Pass** | 4 viewer cases show "Photo unavailable", download=null, img=null, and the Download click is harmless |
| 5 | Expected data behaviour (literal text, placeholders, zipname PNG, badpct continues, coords skipped, no exceptions) | **Pass** | Names/doc title shown as literal text. Placeholders on img-quote/pct/js/http. zipname thumbs=2 loaded=2. badpct-next and control-ok render. coords: only control-ok. 0 exceptions. orig-link deliberately embeds a valid PNG (see the plan's implementation notes) and the viewer uses the blob, not the hostile href |
| 6 | `user-interface.html?kmz=…` redirects and runs no payload | **Pass** | headless "legacy user-interface.html redirect": app loaded items=17, xss null |
| 7 | grep: no `innerHTML = \`…${` in app/map/viewer/kmz; auth/usage only static or escaped; no `setHTML`/`insertAdjacentHTML`/`outerHTML`/`document.write` | **Pass** | grep exit 1 (no match). Remaining: `auth.js:359,367,906` static; `auth.js:923,1013` and `usage.js:72,90,123` every interpolation `escapeHtml`'d or `Number()`; `usage.js:191` static |
| 8 | Regression: demo, examples, local JPEG/HEIC drop, KMZ download/re-open, Save to Site, Load from My Trips, Usage page | **Partial: pass for demo/examples, rest not verifiable** | Default demo + 3 examples: thumbs, popup images and viewer all pass. Local drop, export round-trip, Save to Site and Usage need interaction, a DB or a login. Code review: `buildKmzBlob`/export unchanged apart from the shared `escapeHtml` (adds `&#39;`, harmless in KML) |
| 9 | `save_trip.php` rejects a non-ZIP `.kmz`; a real KMZ still saves; `php -l` clean | **Partial** | `php -l` clean. The check (`save_trip.php:70-79`) reads 4 bytes from the uploaded tmp file and compares strictly to `"PK\x03\x04"`. JSZip output always starts with a local file header. The endpoint itself was not exercised (needs DB and session) |
| 10 | Cache-busters and SW | **Pass** | `index.html:346` app.js?v=21; `usage.html:72` usage.js?v=4; `viewer.html:174` viewer.js?v=1; imports kmz.js?v=4 (app, auth), map.js?v=6, auth.js?v=17, safe.js?v=1 in all 6 importers; `sw.js` `photoonmaps-v18` + `js/safe.js`, `js/viewer.js`; every precache path exists (the 4 directory entries are folders with index.html) |
| 11 | Optional headless check exits 0 | **Pass** | exit 0 |
| 12 | Holds with no CSP header | **Pass** | Plain `php -S`, no `.htaccess` in the tree |

## Review of the generator's flagged items
1. **`safeUrl` "same-origin" and `https:` in the viewer.** Not exploitable, so no fix is required.
   - **`http:` on same-origin.** This only matches when the page itself is served over http, so the base origin is http (localhost or an un-redirected http request). An http same-origin `img`/download URL can't execute script anyway. On the https production site an `http:` URL is never same-origin, and it isn't in the allow list (probe above).
   - **Any same-origin https path in the viewer** (`js/viewer.js:5`, `js/app.js:12`). The hash payload is attacker-controlled, so it can already point `img`/Download at any `https:` URL. The only new capability is a same-site GET carrying the session cookies. I checked every GET-reachable action:
     - `auth.php`: `logout`/`login`/`register`/etc. return 405 on GET (`auth.php:20-23`). `status` only reads, plus `usage_record_visit()` (stats inflation at most).
     - `my_trips.php`: `list` is read-only; `delete` requires POST and CSRF (`:75-79`).
     - `billing.php`: `checkout`/`portal` are POST-only with CSRF (`:15`, `:48`, `:120`); `status` reads.
     - `stats.php`: read-only `summary`.
     - `save_original.php`: GET only for `action=check` (read).
     - `verify.php`: needs a secret token.

     No GET performs a meaningful state change. Restricting same-origin to `/trip/` and `/examples/` would be cheap hardening, but it would also need `https:` to exclude our own origin. **Optional (suggestion S1).**
2. **The `"'<>\`` filter in `kmz.js:11,34`.** There's a small false-positive risk. A src with a literal or `%27` apostrophe (for example `…/O%27Brien.jpg`) is dropped and shows the placeholder. `"<>\`` should never appear unencoded in a valid URL, and a `%22`/`%3C` form is very rare in real photo-host URLs. The filter isn't needed for safety, because the URL reaches the DOM only through properties. It exists to meet the placeholder expectation in the acceptance criteria. Acceptable; see minor fix 1.
3. **`user-interface.html:10` inline redirect vs a future enforced CSP.** Acceptable for phase 1. The page is unlinked and `noindex`, and with the script blocked it still lands on `/` (only `?kmz=` is lost). The target can't leave the origin (`"/" + location.search + location.hash`). Phase 2 should move it to an external file or hash-allow it (see minor fix 2).
4. **Index remap in `js/viewer.js:131-146`.** Correct. `if (i <= requestedIndex) index = items.length` before the push lands on the requested item when it survives. If it was dropped, it lands on the nearest earlier valid item, or on 0 (the first later valid one) if there is none. A negative or non-integer index becomes 0, and the result is clamped. Prev/Next work on the normalized playlist, so `isFirst`/`isLast` are consistent. One edge: in `app.js:84-92`, if the selected item isn't in the visible list and its URL is rejected, `idx=0` points at another photo. That's unreachable in practice: the thumbnail, popup image and Open button only exist when the stricter thumb rule or `viewerUrlFor` passes.
5. **Sidebar rebuild (`js/app.js:253-339`).** It matches the old markup: the same classes `photo-item`/`no-gps`, `pin-toggle`, `thumbnail-pic`/`thumbnail-placeholder`, `photo-meta`/`photo-name`/`photo-coords`, `photo-actions`, `open-tab-btn`, `remove-item-btn`, and the same order. The `×` text equals the old `&times;`. Every selector in `styles.css:588-670` and in the JS (`.photo-item.active`, `[data-photo-id]`, `.no-gps`, `.pin-toggle`, `.remove-item-btn`) still applies. Nothing in the CSS keys on `[checked]`, so setting the `checked` property instead of the attribute is fine. The listeners are unchanged, and `filter(Boolean)` avoids the `append(null)` "null" text. The headless run confirms thumbnails, Open buttons and the viewer for all examples. Behaviour change: the Open button is now hidden for items whose URL the viewer would reject, as intended.
6. **Remaining sinks.** Covered by the grep above. No other `innerHTML`/`insertAdjacentHTML`/`outerHTML`/`setHTML`/`document.write`/`srcdoc`/`eval` exists in `js/` or the deployed HTML. The guide pages and `flyer.html` contain only static `?kmz=examples/...` links. URL property sinks:
   - `app.js:99`: constant `viewer.html#` + `encodeURIComponent(JSON)`.
   - `app.js:533`: our own blob download.
   - `auth.js:852`: server-slugged `kmz_path`.
   - `kmz.js:80`: our own blob for resizing.
   - `viewer.js:72,75`: normalized URL.

   On the PHP side, only `lib/page.php`/`lib/mailer.php` and `reset.php`/`verify.php` emit HTML, and none of them is touched (they were escaped per the plan's audit).
7. **`save_trip.php` magic bytes.** Correct. The check sits only inside the `kmz_only` branch, after the existing extension and `is_uploaded_file` checks. The images-only "Save Images" path never reaches it. Original-resolution saves still send a JSZip KMZ, so they pass, and the originals go through `save_original.php`, which is unchanged. If `fopen` fails, the result is `false`, which leads to the standard rejection. The handle is closed, and `@` suppresses only the warning.
8. **Cache-busting/SW.** See criterion 10. Every importer uses identical specifiers, so each module (safe.js?v=1, kmz.js?v=4) loads once. `usage.js` and `map.js` used to import the unversioned `./kmz.js` (a second instance); that is now fixed. `sw.js` precaches the bare paths (the network-first fetch handler caches the versioned URLs separately). Both new files exist, so `cache.addAll` will not fail.
9. **Functional regressions.** None found in the examples, default demo, viewer navigation or the cross-origin load. `buildKmzBlob` is unchanged. In `parseKmzBuffer`:
   - The `src` is now trimmed, and decode failures no longer throw.
   - `http:` remote images are dropped, as the plan specifies.
   - `originalName` is sanitized.
   - Blob lookup tries the decoded key, then the raw key, so `images/My%20Photo.jpg` still matches.
   - The saved-trip `originalUrl` produced by `auth.js:777-779` is `https://<origin>/trip/<folder>/<slug>/<file>`, which passes the new `/trip/` prefix rule.

## Required fixes
None at blocker or major severity. Minor (fix now or in a follow-up, at the owner's discretion):

1. **Minor.** `js/kmz.js:11` and `js/kmz.js:34`: `SUSPICIOUS_URL_CHARS` also rejects `'`, including the decoded `%27`. That drops legitimate remote images such as `…/O%27Brien.jpg`. Consider testing only `"<>\`` (plus `'` on the raw value only), or accept and document it. No security impact either way, because the URL reaches the DOM only through properties.
2. **Minor (CSP phase 2 follow-up).** `user-interface.html:10`: the inline redirect will be blocked once `'unsafe-inline'` is dropped, so `?kmz=` is lost (the `meta refresh` still lands on `/`). Move it to a tiny external `js/legacy-redirect.js`, or add its hash to the enforced CSP.
3. **Minor (docs, documenter).** `user-guide.html` / `docs/user-guide/` don't yet carry the note from the plan's "Docs to update" section: only embedded or HTTPS-hosted photos are shown, and descriptions appear as plain text. Hand this to the documenter before merging.

## Suggestions (not required)
- **S1.** Have the viewer restrict same-origin URLs to `/trip/` and `/examples/` (`js/viewer.js:5`, `js/app.js:12`, for example a `safeUrl` option that excludes the base origin from the `https:` entry). Defence in depth only; no exploitable GET exists today (see item 1).
- **S2.** Before merging, run a short manual smoke test of the paths headless can't cover: file picker/drag-drop of `xss-all.kmz`, the Load URL box, local JPEG/HEIC drop, Download compact/original then re-open, Save to Site, Load from My Trips, and a non-ZIP `x.kmz` POST to `save_trip.php`.
- **Pre-existing, out of scope:** `.deployignore` lists `examples/`, yet the app and the guide pages link to `examples/*.kmz`. That only works if the files were placed on the server by some other route. Worth a quick check by the monitor.
