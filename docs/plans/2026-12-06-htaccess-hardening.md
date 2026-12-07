# Root `.htaccess` hardening (Backlog #3)
Status: proposed | Branch: feature/htaccess-hardening | Date: 2026-12-06

## Goal
Make Apache, not just PHP, enforce the site's security rules:
- send every visitor to `https://www.photoonmaps.com`, without redirect loops behind Cloudflare;
- send baseline security headers (CSP starts in report-only mode);
- turn off directory listings;
- block web access to source, ops and internal files;
- make `trip/` (user uploads) serve static files only.

All of this must keep the cPanel PHP handler working and must not break uploads, Stripe webhooks, KMZ sharing or the PWA.

## Open questions (with recommended defaults)
1. **What is in the live `public_html/.htaccess` today?** *Default:* the owner copies it from cPanel File Manager before any code is merged (Step 0). Its content goes verbatim into a `server-preserved` block at the top of the committed file. **Do not merge this branch until that is done.** If no file exists, record that in the PR.
2. **Is the Cloudflare SSL/TLS mode "Full (strict)"?** *Default:* yes. The owner checks this before deploy and switches if needed. AutoSSL already gives the origin a valid certificate. The rules also check `X-Forwarded-Proto` and `CF-Visitor`, so they won't loop under "Flexible", but Flexible leaves Cloudflare-to-origin traffic in plaintext and is not supported.
3. **Are there addon or subdomain sites inside `public_html/` subfolders?** cPanel addon domains often live there, and they would inherit the root `.htaccess`. *Default:* the canonical-host rule only redirects the bare apex `photoonmaps.com`. It does not redirect "every host that isn't www", so other hosts are left alone. The owner still confirms in cPanel → Domains.
4. **HSTS strength.** *Default for phase 1:* `max-age=86400` with no `includeSubDomains` and no `preload`. A cPanel or mail subdomain without HTTPS would break under `includeSubDomains`, and HSTS can't be rolled back quickly. Phase 2 raises it to `max-age=31536000` after 7 clean days. Turn off Cloudflare's own HSTS setting (or make it match) so only one value is sent.
5. **`connect-src` breadth.** `?kmz=<any URL>` (`js/app.js` `loadKmzFromUrl` → `resolveKmzFetchUrl`) fetches any user-supplied URL, for example GitHub raw files. *Default:* `connect-src 'self' https: blob: data:`. Narrowing it to a fixed list would break "load KMZ from URL" for third-party hosts. That is a product decision and out of scope here.
6. **Is Cloudflare Web Analytics or Rocket Loader on?** *Default:* assume Web Analytics may be on, so allow `https://static.cloudflareinsights.com` in `script-src`. Rocket Loader should be off: it rewrites scripts and fights any CSP. The report-only phase will show either way.
7. **CORS on KMZ.** *Default:* send `Access-Control-Allow-Origin: *` on `*.kmz`/`*.kml` only, without credentials. These files are already public by URL (share links). The header lets Google Earth web and other origins fetch them by URL. Say no if the owner wants hot-linking discouraged.
8. **CSP report endpoint.** *Default:* none in phase 1. The owner and evaluator read violations in the DevTools console on the key flows (see Acceptance criteria). A `csp_report.php` sink is a possible follow-up.

## Approach
Phase 1 (this branch, shippable on its own):
- **Root `.htaccess`, two clearly marked blocks.**
  - Block A, `server-preserved`, at the top: a verbatim copy of the live file. This keeps the cPanel `AddHandler application/x-httpd-ea-phpXX` / MultiPHP lines, which must stay first.
  - Block B, `PhotoOnMaps hardening`: our rules.
  - Why: `.cpanel.yml` rsyncs the repo over `public_html/`, and `.htaccess` is not in `.deployignore`, so a committed file **replaces** the server's file on the next deploy.
- **`trip/.htaccess`.** Deny every script extension, including double extensions such as `x.php.jpg`, and add belt-and-braces handler removal. Use only directives that are safe under PHP-FPM, CGI or LiteSpeed: **no bare `php_flag`**, which returns HTTP 500 when PHP isn't `mod_php`. Also send a sandboxing CSP on everything served from `trip/`. Committing it needs a `.gitignore` change (`trip/` → `trip/*` plus `!trip/.htaccess`).
- **`stats/`** is protected twice:
  - the root rule denies `^stats/` (primary);
  - `lib/usage.php` already writes `stats/.htaccess` with `Require all denied` (and an `Order`/`Deny` fallback), but **only when it creates the folder**. If `stats/` was created before that code existed, the file may be missing. Small fix: write `.htaccess` whenever it's missing.
- **CSP ships as `Content-Security-Policy-Report-Only`.** Enforcing it now would break things we already know about:
  - the inline `<script>` in `viewer.html`;
  - the inline script in `user-interface.html`;
  - `onclick` in `flyer.html`;
  - script injected by the Cloudflare challenge or analytics.

  Enforcing is phase 2.
- **Redirects use `mod_rewrite`, check for proxy HTTPS, and exempt `/.well-known/`** so AutoSSL/ACME domain checks keep working. **Stripe never gets a redirect:** Stripe treats a 3xx response as a failed webhook, so `stripe_webhook.php` is exempt.
- Syntax sticks to Apache 2.4 directives that LiteSpeed also understands. Every module-specific block sits inside `<IfModule>`. Avoid `<If>` and `expr=` (weak LiteSpeed support).

Phase 2 (separate follow-up plan, not this branch):
- Move the inline script in `viewer.html` to `js/viewer.js`, and handle the `user-interface.html` and `flyer.html` inline code (refactor, or retire `user-interface.html`; it's a legacy single-file copy).
- Switch the header to an enforced `Content-Security-Policy` and add `upgrade-insecure-requests`.
- Raise HSTS to one year.

## Steps

### Step 0: owner pre-flight (blocking, no code)
- **0a. Back up the live file.** In cPanel → File Manager → Settings, turn on "Show Hidden Files". Download `public_html/.htaccess` to a local backup, outside the repo. Check its contents in the Code Editor, then give the generator its contents (or "file absent").
  - It usually contains a `# BEGIN cPanel-generated handler, do not edit` block (`AddHandler application/x-httpd-ea-php8X .php .php8 .phtml`) and/or `# php -- BEGIN cPanel-generated handler`.
  - It may also contain `.user.ini`-style `php_value` lines inside `<IfModule mod_php…>`.
  - If it contains credentials (unlikely; for example an `AuthUserFile` path), redact it first. **The repo is public.**
- **0b. Check Cloudflare.**
  - SSL/TLS mode is "Full (strict)".
  - Note whether "Always Use HTTPS", an apex→www redirect rule, HSTS, Rocket Loader and Web Analytics are on.
- **0c. Check the Stripe webhook URL.** In Stripe Dashboard → Developers → Webhooks, the endpoint must be exactly `https://www.photoonmaps.com/stripe_webhook.php`. Stripe does not follow redirects.
- **0d. Check addon domains.** In cPanel → Domains, record whether any addon or subdomain document root sits under `public_html/`.
- **0e. Note the origin IP** (cPanel sidebar "Shared IP Address") for `--resolve` testing. Store it locally only.

### Step 1: `/.htaccess` (new file, repo root)
Write the file in this order. Lines marked *(draft)* are the intended content. The generator may adjust syntax after testing, but must keep the intent.

```apache
# ==== BEGIN server-preserved (verbatim copy of live public_html/.htaccess, YYYY-MM-DD) ====
# DO NOT EDIT BY HAND. If cPanel MultiPHP Manager changes the PHP version, it rewrites this
# block on the server: copy the new server version back into git before the next deploy,
# or the deploy will revert the PHP version.
<paste from Step 0a, or the comment "# (no live file existed on YYYY-MM-DD)">
# ==== END server-preserved ====

# ==== BEGIN PhotoOnMaps hardening (managed in git) ====
Options -Indexes
DirectoryIndex index.html index.php
ServerSignature Off

<IfModule mod_mime.c>
  AddType application/vnd.google-earth.kmz .kmz
  AddType application/vnd.google-earth.kml+xml .kml
</IfModule>

<IfModule mod_rewrite.c>
  RewriteEngine On

  # --- Canonical scheme + host (Cloudflare-aware, loop-safe) ---
  # Never redirect ACME/AutoSSL validation or the Stripe webhook.
  RewriteCond %{REQUEST_URI} !^/\.well-known/
  RewriteCond %{REQUEST_URI} !^/stripe_webhook\.php$
  RewriteCond %{HTTP_HOST} ^photoonmaps\.com$ [NC]
  RewriteRule ^ https://www.photoonmaps.com%{REQUEST_URI} [R=301,L]

  RewriteCond %{REQUEST_URI} !^/\.well-known/
  RewriteCond %{REQUEST_URI} !^/stripe_webhook\.php$
  RewriteCond %{HTTP_HOST} ^www\.photoonmaps\.com$ [NC]
  RewriteCond %{HTTPS} !=on
  RewriteCond %{HTTP:X-Forwarded-Proto} !=https
  RewriteCond %{HTTP:CF-Visitor} !https
  RewriteRule ^ https://www.photoonmaps.com%{REQUEST_URI} [R=301,L]

  # --- Deny hidden files/dirs (.git, .user.ini, .cpanel.yml, .claude, .env, .htaccess…) except .well-known ---
  RewriteRule (^|/)\.(?!well-known(/|$)) - [F,L]

  # --- Deny internal / legacy / never-deployed directories ---
  # lib/ = PHP includes only; stats/ = usage logs; users/ = legacy account files;
  # migrations/ utils/ tools/ docs/ reports/ are deploy-ignored but may linger (rsync has no --delete).
  RewriteRule ^(lib|stats|users|migrations|utils|tools|docs|reports)(/|$) - [F,L,NC]

  # --- Deny source/ops file types anywhere ---
  RewriteRule \.(sql|md|sh|ps1|py|bak|old|orig|swp|log|jsonl|dist|ya?ml)$ - [F,L,NC]

  # --- Deny specific files ---
  RewriteRule (^|/)(config\.php|config\.sample\.php|photoonmaps-config\.php|error_log|README|app\.info)$ - [F,L,NC]

  # --- trip/: never run scripts, including double extensions (x.php.jpg) ---
  RewriteRule ^trip/.*\.(php[0-9]?|phtml|phar|pht|phps|pl|py|cgi|sh|shtml)(\.|$) - [F,L,NC]
</IfModule>

<IfModule mod_headers.c>
  Header always set Strict-Transport-Security "max-age=86400"
  Header always set X-Frame-Options "SAMEORIGIN"
  # PHP (lib/bootstrap.php, lib/page.php) already sends these on some responses: don't duplicate or override.
  Header setifempty X-Content-Type-Options "nosniff"
  Header setifempty Referrer-Policy "strict-origin-when-cross-origin"
  Header always set Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=(), fullscreen=(self), clipboard-write=(self)"
  Header always set Content-Security-Policy-Report-Only "default-src 'self'; script-src 'self' https://unpkg.com https://cdn.jsdelivr.net https://challenges.cloudflare.com https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: blob: https://server.arcgisonline.com https://s3.amazonaws.com; connect-src 'self' https: blob: data:; font-src 'self' data:; worker-src 'self' blob:; child-src 'self' blob:; frame-src 'self' https://challenges.cloudflare.com; manifest-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"
</IfModule>
# ==== END PhotoOnMaps hardening ====
```

Design notes for the generator:
- **Keep the CSP on one physical line.** LiteSpeed does not reliably support `\` continuation lines.
- **Where each CSP origin comes from.**
  - `unpkg.com`: MapLibre JS/CSS in `index.html` and `user-interface.html`.
  - `cdn.jsdelivr.net`: exifr and JSZip.
  - `server.arcgisonline.com`: all 7 raster sources in `js/map.js`.
  - `s3.amazonaws.com`: terrarium DEM tiles in `js/map.js`.
  - `raw.githubusercontent.com` (`js/kmz.js`) and arbitrary `?kmz=` URLs: covered by `connect-src https:`.
  - `blob:` workers: MapLibre.
  - `blob:` images: `URL.createObjectURL` in `js/app.js` and `js/kmz.js`.
  - `frame-src 'self'` / `frame-ancestors 'self'`: `index.html` puts `viewer.html` in an iframe.
  - `form-action 'self'`: `reset.php`.
  - Cloudflare challenge scripts are served same-origin under `/cdn-cgi/`, so `'self'` covers them; `challenges.cloudflare.com` covers Turnstile.
- **Origins not needed in the CSP.**
  - Stripe Checkout and the billing portal are top-level redirects (`js/auth.js`, which checks the `checkout.stripe.com` / `billing.stripe.com` prefix). CSP doesn't govern navigation, and `js.stripe.com` is not used.
  - HIBP (`lib/password.php`) and `api.stripe.com` (`lib/stripe.php`) are called server-side only.
  - The `maps.google.com` icon in `js/kmz.js` is written into the KML for Google Earth; the browser never loads it.
  - No map glyphs or fonts are loaded (`js/map.js` uses raster only).
- **X-Frame-Options must be `SAMEORIGIN`, not `DENY`.** The `viewer.html` iframe needs it.
- **`setifempty` and duplicate headers.** `setifempty` needs Apache 2.4.7+. If the server rejects it (500) or LiteSpeed ignores it, use `Header set` for X-Content-Type-Options, and use a `<FilesMatch "^(reset|verify)\.php$">` exemption so `lib/page.php`'s `Referrer-Policy: no-referrer` stays the only value. Reset and verify URLs carry tokens, so this matters. Acceptance criterion 9 tests it.
- **Nothing blocks `stats.php`.** The directory rule is anchored to `stats/`.
- **The `examples/` folder stays reachable.** `manifest.json` `start_url` and `flyer.html` point at `examples/sanitas-20261121.kmz`.
- **No `LimitRequestBody` and no method restrictions.** `save_original.php` large uploads (`.user.ini` allows 4G) and `stripe_webhook.php` POSTs must pass through unchanged. Cloudflare's own request-body limit is a separate, existing constraint.
- **No Cache-Control or Expires rules.** That's Backlog #9 (out of scope).

### Step 2: `/trip/.htaccess` (new file) and `.gitignore`
- In `.gitignore`, replace the line `trip/` with `trip/*` followed by `!trip/.htaccess`. Then `git add -f` is not needed, and no user data can be tracked: confirm `git status` shows only `trip/.htaccess`.
- `trip/.htaccess` *(draft)*:

```apache
# User uploads: static files only. Never execute anything here.
# Do not add RewriteEngine here: that would stop the root rewrite rules applying in trip/.
<FilesMatch "\.(?i:php[0-9]?|phtml|phar|pht|phps|pl|py|cgi|sh|shtml|htaccess)(\.|$)">
  <IfModule mod_authz_core.c>
    Require all denied
  </IfModule>
  <IfModule !mod_authz_core.c>
    Order allow,deny
    Deny from all
  </IfModule>
</FilesMatch>

<IfModule mod_mime.c>
  RemoveHandler .php .php3 .php4 .php5 .php7 .php8 .phtml .phar .pht .phps .pl .py .cgi .sh .shtml
  RemoveType    .php .php3 .php4 .php5 .php7 .php8 .phtml .phar .pht .phps .pl .py .cgi .sh .shtml
</IfModule>
<IfModule mod_php.c>
  php_flag engine off
</IfModule>
<IfModule mod_php7.c>
  php_flag engine off
</IfModule>

<IfModule mod_headers.c>
  Header always set X-Content-Type-Options "nosniff"
  Header always set Content-Security-Policy "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox"
  <FilesMatch "\.(?i:kmz|kml)$">
    Header set Access-Control-Allow-Origin "*"
  </FilesMatch>
</IfModule>
```

- Why deny double extensions: `save_trip.php` keeps the user's filename (`[a-zA-Z0-9._-]`) and only checks the *last* extension (jpg/png/webp) plus `getimagesize`. A polyglot `evil.php.jpg` would get through. cPanel's `AddHandler … .php` matches *any* extension segment, so Apache would run that file as PHP. The deny rule plus `RemoveHandler` closes this hole. (Hardening filenames in PHP is a separate follow-up; see Out of scope.)
- Why no `Options` line: if HostGator's `AllowOverride` doesn't include `Options`, an `Options` line returns 500. The root `Options -Indexes` already applies to `trip/`.
- **Rsync behaviour (flag: touches `trip/`).** The deploy adds exactly one file, `public_html/trip/.htaccess`, and may reset the `trip/` folder's own mode and mtime to 755. User files are never deleted because rsync has no `--delete`. Before deploying, the generator confirms `git ls-files trip/` lists only `trip/.htaccess`.

### Step 3: `lib/usage.php` `usage_stats_dir()` (small PHP change)
- Move the `.htaccess` and `index.html` writes out of the `if (!is_dir($dir))` block, and guard each with `if (!is_file(...))`. A pre-existing `stats/` folder then gets protected on the next tracked event.
- Keep the existing content and the `@` error suppression. Run `php -l`.

### Step 4: `CLAUDE.md` Deploy section (docs for agents)
Add two bullets:
- The root `.htaccess` is deployed and overwrites the server copy. After changing the PHP version in MultiPHP Manager, copy the server's `server-preserved` block back into git.
- `trip/.htaccess` is the only tracked file under `trip/`.

## Data / schema changes
None.

## Security & privacy
- **Fixes a probable listing leak.** `/trip/<folder_slug>/` has no `index.html`: `save_trip.php` writes one only at the trip level. If `Indexes` is on at HostGator, anyone can list a user's trips today. `Options -Indexes` fixes this, and acceptance criterion 5 checks it.
- **Blocks remote code execution through uploads:** double-extension and script-type denies in `trip/`, plus handler removal.
- **Blocks reading internal files.** Covers `stats/events.jsonl` (usernames), the legacy `users/` folder, `error_log` (cPanel writes PHP errors into public folders), `config.php` if it exists, `.git/` and `.user.ini`.
- **CSP report-only has no user impact** and gives the data needed to enforce safely in phase 2.
- **Keeps reset and verify tokens from leaking through Referer:** `lib/page.php` keeps sending `no-referrer`.
- **HSTS starts short** because it can't be rolled back quickly.
- **No secrets in the commit.** Redact anything sensitive from the preserved block (Step 0a). Never commit the origin IP.
- **Risky-operation flags:**
  - the deploy replaces the server's `.htaccess`, so it could break PHP handling;
  - it writes a file into `trip/`;
  - a redirect mistake could break Stripe webhooks.

  All three are covered by Step 0, acceptance criteria 1–3 and 10–12, and the rollback steps below.

## Performance impact
- A few regex checks per request in `.htaccess`: negligible.
- The CSP-RO header adds about 700 bytes per response; Cloudflare compresses it with the rest.
- No DB or storage impact.

## Deploy notes
- **Preconditions:**
  - Step 0 is complete;
  - Cloudflare SSL is "Full (strict)";
  - the Stripe webhook URL is exactly `https://www.photoonmaps.com/stripe_webhook.php`;
  - the preserved block is present in the committed `.htaccess`.
- **Do not** add `.htaccess` to `.deployignore`: deploying it is the whole point. `.deployignore` needs no changes.
- **Smoke test the origin right after deploy** with `--resolve` (Acceptance criteria). If any PHP page returns 500 or downloads as raw source, roll back immediately.
- **Rollback (under 2 minutes):**
  1. In cPanel File Manager, rename `public_html/.htaccess` to `.htaccess.broken`.
  2. Upload the Step 0a backup as `public_html/.htaccess`.
  3. If `trip/.htaccess` is the cause, rename it to `trip/.htaccess.disabled`.
  4. Then open a revert PR on `main` so the next deploy doesn't put the broken file back.
  5. HSTS (1 day) stays cached in browsers, which is harmless as long as HTTPS works.
- **Cloudflare settings:**
  - Purge the cache after deploy so cached responses pick up the new headers.
  - If Cloudflare HSTS is on, turn it off or make its values match.
  - Leave "Always Use HTTPS" on; it doesn't conflict.

## Docs to update
- `CLAUDE.md` Deploy section (Step 4).
- No `user-guide.html` change: nothing visible to users.
- The PR description must include the curl output from the Acceptance criteria and the owner's Cloudflare and Stripe confirmations.

## Acceptance criteria
**How to test.** Cloudflare's managed challenge covers HTML pages and `auth.php`, so plain curl through Cloudflare may get `403` with `cf-mitigated: challenge`. Use one of these:
- **Origin testing (preferred for header checks):** `curl --resolve www.photoonmaps.com:443:$ORIGIN_IP …` (AutoSSL makes the certificate valid).
- **The Backlog #2 WAF skip header:** `-H "X-Monitor-Key: $MONITOR_KEY"`.
- **A browser** with DevTools → Network.

Redirect and loop checks (1–3) must also run **through** Cloudflare. In the commands below, `O="--resolve www.photoonmaps.com:443:$ORIGIN_IP --resolve photoonmaps.com:443:$ORIGIN_IP"`.

**Server and redirects**
1. **PHP still runs.** `curl -s $O https://www.photoonmaps.com/auth.php?action=status` returns JSON, not PHP source and not a 500. `curl -sI $O https://www.photoonmaps.com/` returns `HTTP/1.1 200` (or `HTTP/2 200`).
2. **Apex and HTTP redirect in one hop.**
   - `curl -sI http://photoonmaps.com/foo?x=1` returns `301` with `Location: https://www.photoonmaps.com/foo?x=1`.
   - The same URL with `https://photoonmaps.com/…` gives the same result.
   - `curl -sIL -o /dev/null -w '%{num_redirects} %{http_code}\n' http://photoonmaps.com/` prints at most `2` redirects and a final `200`, or `403` if challenged. It never errors with "maximum redirects".
3. **No loop when `www` is already HTTPS.**
   - `curl -sI https://www.photoonmaps.com/robots.txt` returns `200` with no `Location`.
   - The origin with a spoofed proxy header, `curl -sI http://www.photoonmaps.com/robots.txt -H 'X-Forwarded-Proto: https' --resolve www.photoonmaps.com:80:$ORIGIN_IP`, returns `200` and is not redirected.

**Headers**

4. **Security headers present.** `curl -sI $O https://www.photoonmaps.com/` includes:
   - `strict-transport-security: max-age=86400`
   - `x-frame-options: SAMEORIGIN`
   - `x-content-type-options: nosniff`
   - `referrer-policy: strict-origin-when-cross-origin`
   - `permissions-policy: camera=()…`
   - `content-security-policy-report-only: default-src 'self'; …`

   There must be no enforced `content-security-policy` header on root pages.

**Blocked paths**

5. **No directory listings.** `curl -s -o /dev/null -w '%{http_code}' $O https://www.photoonmaps.com/trip/<a real folder_slug>/` returns `403` (or `404`), never `200` with an "Index of" page. Same for `/js/` and `/guides-assets/`.
6. **Internal files blocked.** Each of these returns `403`: `/.git/config`, `/.user.ini`, `/.cpanel.yml`, `/.htaccess`, `/lib/bootstrap.php`, `/lib/`, `/stats/events.jsonl`, `/stats/`, `/users/`, `/migrations/`, `/utils/how2share.txt`, `/schema.sql`, `/README.md`, `/CLAUDE.md`, `/gen-zip.sh`, `/install-windows.ps1`, `/config.sample.php`, `/config.php`, `/error_log`, `/app.info`.

   Use `for p in …; do curl -s -o /dev/null -w "%{http_code} $p\n" $O "https://www.photoonmaps.com$p"; done`. A `404` is also acceptable for files that don't exist on the server; a `200` never is.
7. **Public paths not over-blocked.** Each of these returns `200`:
   - `/robots.txt`, `/sitemap.xml`, `/manifest.json`, `/sw.js`, `/stats.php?action=summary` (JSON `401`/`403` from PHP is fine: anything but an Apache 403 HTML page)
   - `/viewer.html`, `/usage.html`, `/user-guide.html`, `/convert-photos-to-kmz/`, `/js/app.js?v=…`, `/styles.css?v=…`, `/icon-512.png`
   - `/examples/sanitas-20261121.kmz`
   - `/.well-known/` paths are not 403 by our rules. Test with a dummy file `/.well-known/pomtest.txt` created and then deleted by the owner (expect 200), or verify that AutoSSL renews ("Run AutoSSL" in cPanel shows success).

**`trip/` uploads**

8. **No script execution in `trip/`.** The owner, in File Manager, creates `public_html/trip/_probe/t.php` (`<?php echo 'EXEC';`), `t.php.jpg` (same content) and `t.phtml`.
   - Each returns `403`, and the body never contains `EXEC`.
   - Delete `_probe/` afterwards.
   - A real saved KMZ `/trip/<slug>/<trip>/<trip>.kmz` returns `200` with `content-type: application/vnd.google-earth.kmz`, `access-control-allow-origin: *` and `content-security-policy: default-src 'none'; … sandbox`.
   - A saved JPEG returns `200` with `image/jpeg`.

**PHP headers and endpoints**

9. **PHP headers aren't duplicated or overridden.**
   - `curl -sI $O 'https://www.photoonmaps.com/reset.php?token=x' | grep -i '^referrer-policy'` prints exactly one line: `no-referrer`.
   - `curl -sI $O 'https://www.photoonmaps.com/auth.php?action=status' | grep -ci '^x-content-type-options'` prints `1`.
10. **Stripe webhook reachable without a redirect.** `curl -s -o /dev/null -w '%{http_code}' -X POST $O https://www.photoonmaps.com/stripe_webhook.php -d '{}'` returns the app's own signature-failure code (`400`), not `301`, `302` or an Apache `403`. In the Stripe Dashboard, "Send test webhook" shows a 2xx/expected response, and recent deliveries after the deploy show no failures.

**App flows in a real browser (through Cloudflare, DevTools open)**

11. **Main app.**
    - The home page map renders satellite tiles and 3D terrain.
    - Dropping geotagged photos shows pins and thumbnails (blob: images).
    - "Download .KMZ" works.
    - `?kmz=examples/sanitas-20261121.kmz` loads.
    - `?kmz=https://github.com/<user>/<repo>/blob/main/x.kmz` still loads (`connect-src https:`).
    - The photo viewer opens in a popup on desktop and in an iframe on narrow width, and its Close button works.
    - Signed in: "Save to Site" (`save_trip.php`, KMZ mode and original-quality mode via `save_original.php` with a file over 10 MB) succeeds.
    - The My Trips list and delete work.
    - The Stripe "Upgrade" redirect reaches `checkout.stripe.com`.
    - The PWA service worker registers (DevTools → Application) and `manifest.json` loads with no errors.
12. **CSP report-only violations.** The console shows `[Report Only]` violations **only** for the known items:
    - the inline script in `viewer.html`;
    - `user-interface.html` inline code;
    - `onclick` in `flyer.html`;
    - and possibly Cloudflare-injected inline script.

    Record any other violation in the PR as phase-2 input. None of them may block anything, because the policy is report-only.

**Repo checks**

13. **`git ls-files trip/ stats/` outputs exactly `trip/.htaccess`.** `php -l lib/usage.php` passes.
14. **A first tracked event writes the stats protection.** After deploy and one tracked event (login), `public_html/stats/.htaccess` exists. With the root rule in place, `/stats/events.jsonl` stays `403` even if `stats/.htaccess` is removed.

## Out of scope
- Enforcing the CSP, moving inline scripts out of HTML, retiring `user-interface.html`, and raising HSTS to one year: all phase 2.
- Long Cache-Control and Expires for versioned assets, and Cloudflare cache rules for `trip/*.kmz`: Backlog #9. This plan adds no caching headers.
- Rewriting uploaded filenames in `save_trip.php`/`save_original.php` to drop inner dots (defence in depth for the double-extension issue): separate small follow-up.
- Cloudflare challenge scope and WAF skip rules: Backlog #2 and #4.
- A CSP `report-uri`/`report-to` collector endpoint.
- Changes to `.user.ini` upload limits or to Cloudflare's request-body limit.
- HSTS preload submission.

## Implementation notes
Generator, 2026-12-05, branch `feature/htaccess-hardening`. Open questions resolved with the recommended defaults (Full (strict) assumed, apex-only redirect, HSTS 86400, `connect-src 'self' https: blob: data:`, Cloudflare Insights allowed, CORS `*` on .kmz/.kml only, CSP report-only with no endpoint).

- **Step 0 / server-preserved block: still a placeholder. MERGE BLOCKER.** The live `public_html/.htaccess` was not available. The block at the top of `/.htaccess` holds only a prominent "OWNER ACTION REQUIRED BEFORE MERGE" comment telling the owner to paste the live file there (or record that none existed) and warning that deploying without a cPanel `AddHandler application/x-httpd-ea-php…` line, if the live file has one, may break PHP. No handler lines were invented.
- **Step 1 (`/.htaccess`):** written as drafted. The only additions are comments, including one asking to keep the CSP on one line. `ServerSignature Off`, `Options` and `DirectoryIndex` stay as planned. They need `AllowOverride All` (cPanel's usual default). If the server returns 500 after deploy, these three lines are the first suspects after the handler.
- **Step 2 (`trip/.htaccess`):** as drafted, with one deviation. `X-Content-Type-Options` uses `Header set` instead of `Header always set`. The root's `Header setifempty` writes to the same "onsuccess" table, so `set` replaces it. `always set` would have written to the other table, and `trip/` files would have been sent with two `X-Content-Type-Options` headers. Explanatory comments were also added.
- **`.gitignore`:** `trip/` became `trip/*` plus `!trip/.htaccess`. `git check-ignore -v` confirms that `trip/<anything>` is still ignored and `trip/.htaccess` is not.
- **How `trip/.htaccess` gets deployed:** no change needed. `.deployignore` has no `trip/` entry, and none of its patterns (`.git/`, `.env`, `.env.*`, `.well-known/`, `*.md`, …) match `trip/.htaccess` or `.htaccess`. The existing `.cpanel.yml` rsync (`-rlptD --exclude-from=.deployignore`, no `--delete`) therefore copies both files. `.cpanel.yml` is untouched, so no owner approval for it is needed. Don't add `trip/` to `.deployignore` in future: that would silently stop deploying the upload protection. CLAUDE.md now says so.
- **Step 3 (`lib/usage.php`):** `.htaccess` and `index.html` are now written whenever they are missing, and only the `mkdir` stays inside `if (!is_dir())`. The content and the `@` suppression are unchanged. `php -l` passes.
- **Step 4 (`CLAUDE.md`):** added the two Deploy bullets. Also changed "git-ignored" in the Data line to note the `trip/.htaccess` exception.
- **Found while checking (not changed):** `.deployignore` lists `examples/`, so `examples/sanitas-20261121.kmz` (used by `manifest.json` `start_url`, `flyer.html` and acceptance criterion 7) is not deployed by rsync. It only works if a copy already sits on the server. That is outside this plan's scope; the owner should confirm.
- **Not testable locally:** no Apache or LiteSpeed here. The syntax was checked by review only. Acceptance criteria 1–14 must be run on the live origin after the owner completes Step 0.
