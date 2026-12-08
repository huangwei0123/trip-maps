# Review: root `.htaccess` hardening (Backlog #3)
Evaluator, Mode A | Branch: `feature/htaccess-hardening` (commit 58ced4c) | Base: `feature/claude-harness` | Date: 2026-12-05
Plan: `docs/plans/2026-12-06-htaccess-hardening.md`

## Verdict: **APPROVE** (code), merge blocked only by the owner preconditions below

The code has no blockers and no majors. Four minor fixes are recommended. They can land on this branch or in a follow-up. The one thing that stops a merge today is the expected owner action: the `server-preserved` block is still a placeholder.

## Scope reviewed
`git diff feature/claude-harness...HEAD`: `.htaccess` (new), `trip/.htaccess` (new), `.gitignore`, `lib/usage.php`, `CLAUDE.md`, and the plan itself.

## Method
- Read both `.htaccess` files line by line against Apache 2.4 rules for `.htaccess` context (which `AllowOverride` class each directive needs, how mod_rewrite works per directory, how mod_headers merges configs) and against LiteSpeed compatibility.
- Emulated every deny `RewriteRule` and the `trip/` `FilesMatch` in Node. The rules were applied to the path as mod_rewrite sees it in a per-directory context: no leading slash, no query string. I ran them against 63 legitimate URLs and 70 sensitive or attack URLs. The URL list came from grepping the HTML, JS and PHP files, `manifest.json`, `sw.js` (`APP_SHELL_ASSETS`), `sitemap.xml`, `robots.txt`, `lib/mailer.php` (token links), `billing.php` (Stripe return URLs), and the `save_trip.php`/`save_original.php` naming rules. The script and lists stayed in the session scratchpad and are not committed.
- Inventoried every external origin and every inline script, style and handler, to check the CSP.
- Ran `php -l`, `git ls-files` and `git check-ignore`.
- Sent 3 benign HEAD requests to the live site. All of them got a Cloudflare managed challenge (`403`, `cf-mitigated: challenge`), including `/robots.txt`, `/examples/sanitas-20261121.kmz` and `http://photoonmaps.com/robots.txt`. Live checks through Cloudflare are therefore not possible without the origin IP or the monitor key, as the plan anticipated.

## Acceptance criteria

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | PHP still runs | **Not verifiable** (needs the live origin) | Depends on the owner pasting the `server-preserved` block (precondition P1). The hardening block itself contains no handler-affecting directive. |
| 2 | Apex and HTTP redirect in one hop, query kept | **Not verifiable**; static review: pass | `.htaccess:37-40`: the apex goes straight to `https://www…%{REQUEST_URI}`, and mod_rewrite re-appends the query string because the substitution has no `?`. `http://photoonmaps.com` matches rule 1 only, so it is one hop. |
| 3 | No loop when www is already HTTPS / behind a proxy | **Not verifiable**; static review: pass | `.htaccess:46-48`: the redirect is skipped if `HTTPS=on`, `X-Forwarded-Proto=https`, or `CF-Visitor` contains `https`. That is loop-safe under both Full (strict) and Flexible. |
| 4 | Security headers present, no enforced CSP on root pages | **Not verifiable**; static review: pass | `.htaccess:71-78`. Root pages only get the `-Report-Only` header. |
| 5 | No directory listings | **Not verifiable**; static review: pass | `Options -Indexes` (`.htaccess:22`). `trip/<slug>/` has no `index.html`, so it returns 403. |
| 6 | Internal files blocked | **Not verifiable**; emulation: pass | All 20 paths in the criterion, plus the whole `SENSITIVE` list in `tools/monitor/site_check.mjs:35-39`, are DENY in the emulation (hidden, dir, ext or file rule). |
| 7 | Public paths not over-blocked | **Not verifiable**; emulation: pass | All 63 legitimate URLs are allowed, including `stats.php`, the guide folders, `guides-assets/`, `flyer-assets/`, `examples/*.kmz`, `trip/<slug>/<trip>/{*.kmz,index.html,original_N_<sha>.webp,IMG_1234.JPG,2024.10.03_beach.jpeg}`, `/.well-known/{acme-challenge,pki-validation,cpanel-dcv}/…`, `/403.shtml`, and the verify/reset token links. Caveat: `examples/` is in `.deployignore`, a pre-existing issue the generator already flagged. |
| 8 | No script execution in `trip/`; KMZ/JPEG headers | **Not verifiable**; emulation: pass | `t.php`, `t.php.jpg`, `t.PHP.JPG`, `t.phtml`, `.phar`, `.pht`, `.php5`, `.php7.png`, `.php8`, `.phps`, `.shtml`, `.cgi`, `.pl`, `.py`, `.sh.jpg`, `.htaccess` and `t.htaccess` are all denied by two independent layers (the root RewriteRule and the trip `FilesMatch`). Gap: `php[0-9]{2,}` (minor fix 3). |
| 9 | PHP headers not duplicated or overridden | **Not verifiable**; static review: pass on Apache | PHP `header()` writes to `headers_out` (the onsuccess table), so `Header setifempty` (`.htaccess:74-75`) leaves it alone. In `trip/`, `Header set` replaces the root `setifempty` value because both use the same table, which gives exactly one `X-Content-Type-Options`. Behaviour under LiteSpeed or mod_lsapi is the residual risk, and this criterion is the right test for it. |
| 10 | Stripe webhook reachable without a redirect | **Not verifiable**; static review: pass | It is exempt from both redirects (`.htaccess:38,44`) and matches no deny rule (emulated). The plan adds no method or body-size limits. |
| 11 | Main app flows in a browser | **Not verifiable** | Needs a deployed origin. Statically: X-Frame-Options is `SAMEORIGIN` (viewer iframe), `clipboard-write=(self)` covers `js/auth.js:603`, and the app does not use geolocation, camera or fullscreen (grepped). |
| 12 | Only the known CSP-RO violations | **Not verifiable**; static prediction: **will also report external KMZ images** | `js/kmz.js:184-185` keeps `https://` image `src` values from a KMZ, and `js/app.js:249` renders them in `<img>`. `img-src` doesn't allow `https:`, so loading a third-party KMZ by `?kmz=` that references hosted images will report violations (minor fix 1). |
| 13 | `git ls-files trip/ stats/` = `trip/.htaccess`; `php -l` passes | **Pass** | `git ls-files trip stats` → `trip/.htaccess`. `git check-ignore -v`: `trip/foo/bar.jpg` and `trip/foo/.htaccess` are ignored by `trip/*`, and `trip/.htaccess` is not ignored. `php -l lib/usage.php` (PHP 8.4.28): no syntax errors. |
| 14 | First tracked event writes the stats protection; root rule independent | **Not verifiable**; static review: pass | `lib/usage.php:22-34` writes both files whenever they are missing. `^stats(/|$)` blocks independently, because `stats/.htaccess` has no mod_rewrite directives and the root rules are inherited. |

## Findings by focus area

### 1. Apache/LiteSpeed correctness
- **Directive validity:** all directives are allowed in `.htaccess`. Module-specific blocks are wrapped in `<IfModule>`. There is no `<If>`, no `expr=` and no bare `php_flag`.
  - Override classes needed: `RewriteRule`, `Header`, `AddType` and `RemoveHandler` need FileInfo; `Options` needs Options; `DirectoryIndex` needs Indexes; `Require` needs AuthConfig.
  - **`ServerSignature` needs `AllowOverride All`.** It is the only line that fails under a restricted `AllowOverride` list, and it does nothing useful behind Cloudflare (minor fix 2).
- **Regexes:** the `.well-known` lookahead `(^|/)\.(?!well-known(/|$))` is correct.
  - It exempts `.well-known/…` but still denies `.well-known/.hidden` and `trip/x/.well-known/t.php`.
  - PCRE lookahead and `(?i:…)` work in Apache 2.4 and LiteSpeed.
  - The directory rule is anchored, so `stats.php` and `user-guide.html` are allowed.
  - `jsonl$` does not catch `manifest.json`.
- **Rule order:** the redirects run before the denies, so apex/HTTP requests for sensitive paths are redirected first and only then denied. That is harmless, and the denies are terminal (`F` implies `L`). `ErrorDocument` targets such as cPanel `/403.shtml` are not denied, so there is no error-page loop.
- **Redirects:** loop-safe behind Cloudflare. Only the bare apex is redirected, so addon domains are left alone. `/.well-known/` and `/stripe_webhook.php` are exempt from both redirect rules and match no deny.
- **`always` vs onsuccess:**
  - HSTS, X-Frame-Options, Permissions-Policy and CSP-RO use `always`. PHP sends none of them (`lib/bootstrap.php:27-29` and `lib/page.php:10-13` only send Content-Type, Cache-Control, nosniff and Referrer-Policy), so nothing is duplicated.
  - `setifempty` needs Apache 2.4.7+, which EA4 has.
  - The `trip/` `Header set` override is correctly reasoned (Implementation notes, Step 2).
- **500 risk:** low. The remaining risk is concentrated in (a) the missing handler block (P1) and (b) `ServerSignature`/`Options`/`DirectoryIndex` if `AllowOverride` is not `All`. Rollback is documented.

### 2. Nothing legitimate blocked
All 63 legitimate URLs are allowed in the emulation (see criterion 7).
- User upload filenames are limited to `[a-zA-Z0-9._-]` with a final extension of `jpg/jpeg/png/webp/kmz`. Originals match `original_N(_sha256).ext` and slugs match `[a-z0-9_-]`, so no legitimate upload can match a deny rule.
- Filenames with inner dots, such as `my.photo.shoot.jpg` and `plan.pl-tatry.jpg`, are allowed.
- An uploaded file named like `IMG.pl.jpg` would be denied. That is acceptable.

### 3. Everything sensitive blocked
- Every entry in the monitor's `SENSITIVE` list is denied, plus `.gitignore`, `.user.ini`, `.claude/**`, `README`, `app.info`, `error_log` at any depth, `utils/`, `tools/`, `docs/`, `reports/`, and `*.bak/.old/.orig/.swp/.yml/.yaml/.dist/.log/.jsonl`.
- `/trip/` and `/trip/<slug>/` return 403 through `-Indexes`.

### 4. CSP Report-Only completeness
Every origin the code actually uses is covered:
- unpkg (MapLibre JS/CSS);
- jsDelivr (exifr, JSZip);
- server.arcgisonline.com (7 raster sources);
- s3.amazonaws.com (terrarium DEM);
- `connect-src https:` (raw.githubusercontent.com and arbitrary `?kmz=` URLs);
- `blob:` workers, images and media;
- `frame-src 'self'` (viewer iframe);
- `form-action 'self'` (`reset.php`).

JSON-LD blocks are not governed by `script-src`. Inline `style=""` and `<style>` are covered by `'unsafe-inline'`. Stripe Checkout and the billing portal are top-level navigations, and HIBP and api.stripe.com are called server-side, so none of them belong in the CSP. The plan's analysis is accurate.

Three things will need handling before switching to enforcement:
- **External KMZ images** (minor fix 1). Add `https:` to `img-src`, matching the plan's own `connect-src https:` product decision.
- **Cloudflare inline injection.** Cloudflare Bot Management "JavaScript detections" and Rocket Loader inject inline script into HTML responses. Static HTML can't carry per-response nonces, so phase 2 must either turn those features off or accept `'unsafe-inline'` in `script-src`. The plan already lists "possibly Cloudflare-injected inline script" in criterion 12. Phase 2 should decide it explicitly.
- **Known inline code:** `viewer.html:174`, `user-interface.html:19,430`, and `flyer.html:305` (`onclick`). All already planned for phase 2.

### 5. `trip/` upload execution protection, and shipping it
- **Two independent deny layers:** the root `RewriteRule` (`.htaccess:67`) and the `FilesMatch` (`trip/.htaccess:10`). Both cover double extensions and uppercase.
- **Belt and braces:** `RemoveHandler`/`RemoveType`, plus `php_flag engine off` only inside `<IfModule mod_php*.c>`.
- **No overrides:** `trip/.htaccess` adds no `RewriteEngine`, so the root rules are inherited. A user can't upload `.htaccess`: the final-extension check prevents it, and the hidden-file rule plus Apache's default `.ht*` deny back that up.
- **Sandboxing CSP:** `default-src 'none'; … sandbox` neutralises any HTML/JPEG polyglot. With `nosniff` added, an uploaded image can't run as script or HTML.
- **Gap:** `php[0-9]?` matches only one digit. cPanel's PHP-FPM mapping is commonly `\.(phtml|php[0-9]*)$`, so `x.php56` or `x.php10` would run as PHP *if* such a file existed. The app can't create one today, because the final extension is forced to an image or kmz. Still, widen it (minor fix 3).
- **Shipping:**
  - `.gitignore` `trip/*` + `!trip/.htaccess` works as intended (criterion 13).
  - No `.deployignore` pattern matches `.htaccess` or `trip/.htaccess`, so the `.cpanel.yml` rsync ships both.
  - No `--delete`, so user data is safe.

### 6. `lib/usage.php`
- `php -l` is clean. The change is correct and PHP 8.0-compatible. `mkdir` stays conditional.
- The two protection files are written only when missing, so a customised `stats/.htaccess` is never overwritten.
- Content and `@` suppression are unchanged.
- Cost: two extra `stat` calls per tracked event, which is negligible. No regression.

### 7. `CLAUDE.md` edits
Accurate. The Data line exception, the overwrite/`server-preserved` bullet, and the `trip/.htaccess` bullet ("never add `trip/` to `.deployignore`") match the code and `.deployignore`. Once P1 is done, "holds the cPanel PHP handler lines" will be literally true.

### Other review items
- No secrets in the diff.
- New docs live under `docs/`, which is deploy-ignored.
- No JS or CSS changes, so no cache-buster bump is needed.
- No `user-guide.html` change is needed: nothing is visible to users.

## Required fixes
None are blockers and none are major.

1. **(minor) Add `https:` to `img-src`** in the CSP-RO (`.htaccess:78`). Third-party KMZs loaded with `?kmz=` may reference `https://` images (`js/kmz.js:184-185`, rendered at `js/app.js:249`). The plan already chose `connect-src https:` for the same feature, so `img-src` should match, otherwise enforcement in phase 2 breaks it. Alternatively, record this as phase-2 input in the PR.
2. **(minor) Drop `ServerSignature Off`** (`.htaccess:24`). It is the only directive that needs `AllowOverride All`, and behind Cloudflare it has almost no value. Removing it takes away one possible cause of a site-wide 500. (`Options` and `DirectoryIndex` are worth keeping.)
3. **(minor) Widen `php[0-9]?` to `php[0-9]*`** in `.htaccess:67` and `trip/.htaccess:10`, to match cPanel's `php[0-9]*` FPM handler pattern. Defence in depth; not exploitable today.
4. **(minor, follow-up in `tools/`)** `tools/monitor/site_check.mjs:40,107-110` will keep warning "Missing security headers: content-security-policy" while phase 1 sends only the report-only header. Accept `content-security-policy-report-only` as present during phase 1.

Nit (no action needed): the `trip/.htaccess:5-6` comment says an `Options` line returns 500 when `AllowOverride` lacks `Options`, but the root file uses `Options -Indexes`. If that were true on this host, the whole site would fail. The real reason it's unnecessary is that the root line already applies.

## Merge and deploy preconditions (owner, expected; not code defects)
- **P1. Paste the live `public_html/.htaccess`** into the `server-preserved` block, or record that none existed, and set the date. While doing so, check the pasted lines for:
  - the cPanel `AddHandler`/MultiPHP lines (keep them first);
  - any existing HTTPS/www redirect rules (for example a HostGator "force HTTPS" rule that doesn't check proxy headers), which would run before ours and could double-redirect or loop under Flexible SSL;
  - any `Options +Indexes`;
  - anything sensitive (the repo is public).
- **P2.** Cloudflare SSL/TLS is "Full (strict)". Cloudflare HSTS is off or set to the same value. Note whether Rocket Loader and JS detections are on.
- **P3.** The Stripe webhook endpoint is exactly `https://www.photoonmaps.com/stripe_webhook.php`.
- **P4.** cPanel addon or subdomain document roots under `public_html/` are confirmed.
- **P5.** Run criteria 1–12 and 14 against the origin with `--resolve`, or with the monitor WAF-skip key. Cloudflare currently challenges even `/robots.txt` and `/examples/*.kmz`, so plain curl through Cloudflare can't verify anything. Paste the output into the PR.

## Out-of-scope observations (hand to planner)
- **(High, pre-existing, not in this diff) DOM XSS through an external KMZ.**
  - Where: `js/kmz.js:181-185` URL-decodes the KMZ `<img src>` and keeps any value that starts with `https://`. `js/app.js:249` then interpolates it **unescaped** into `innerHTML` (`<img src="${item.previewUrl}" …>`).
  - Attack: a crafted KMZ whose image `src` contains `%22 onerror=…` breaks out of the attribute. Sharing `/?kmz=https://attacker/x.kmz` then runs script on photoonmaps.com.
  - Fix: build the `<img>` with DOM APIs, or `escapeHtml` the URL, and validate it with `new URL()`.
  - The enforced CSP (phase 2, no `'unsafe-inline'` in `script-src`) would also block the inline handler, which is another reason to finish phase 2.
  - Not tested against the live site.
- `examples/` is in `.deployignore`, yet `manifest.json` `start_url`, `flyer.html` and `js/app.js:11` depend on `examples/sanitas-20261121.kmz` (already noted by the generator).
- Cloudflare challenges `.kmz` and `robots.txt`, which also blocks Google Earth and other non-browser clients from fetching shared KMZs. That belongs to Backlog #2/#4.
