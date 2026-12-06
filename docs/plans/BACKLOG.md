# PhotoOnMaps backlog (starter tasks for the agent team)

Run any item with `/feature <item>`. The planner turns it into a dated plan in this folder.

## P0: Operations and security
1. **Server-side `monitor.php` and daily cron report.** A token-protected JSON endpoint (token stored in `photoonmaps-config.php`, compared with `hash_equals`) that reports: disk usage of `trip/` and `stats/`; user and trip counts; today's and yesterday's visits (`stats/visits.json`); event counts by type (`stats/events.jsonl`); `auth_throttle` rows in the last 24 h by kind; the last 50 PHP error-log lines (paths only, no user data); and PHP version. Add a cPanel cron (`php cron/daily_report.php`) that emails the same summary to the admins through `lib/mailer.php`. Feeds the `monitor` agent.
2. **Cloudflare monitoring access.** Owner action (no code): create a WAF *Skip* rule for the header `X-Monitor-Key: <secret>` so the probe can see real pages, and a read-only API token (Zone Analytics + Firewall read) for traffic and attack stats. Store both locally as environment variables, never in git.
3. **Root `.htaccess` hardening:** HTTPS and `www` redirect, HSTS, CSP (allow unpkg/jsdelivr and map tile hosts), X-Frame-Options, Referrer-Policy, Permissions-Policy, `Options -Indexes`, deny dotfiles/`*.sql`/`*.md`/`*.sh`/`*.ps1`, and `php_flag engine off` (or a deny on `*.php`) inside `trip/`.
4. **Review the Cloudflare challenge scope.** The managed challenge currently covers *all* HTML pages and `auth.php`. Check that it doesn't block search engines, shared trip links opened from chat apps (link previews), or Stripe webhooks (`stripe_webhook.php` must be exempt).

## P1: Docs and growth
5. **User guide rewrite** (documenter): register and login, upload photos, save and share KMZ links, plans, FAQ. `user-guide.html` plus `docs/user-guide/user-guide.md`.
6. **Tracking scheme and monetization docs** (documenter): `docs/commercial/tracking-scheme.md` and `monetization.md`. Then implement phase 1: move events from JSONL to a MySQL `events` table, add funnel events (upload_started, map_created, share_link_viewed, checkout_started, upgraded), and an admin funnel view in `usage.html`.
7. **Legal pages:** Terms of Service, Privacy Policy, Refund Policy, linked in the footer and at checkout; account self-deletion and data export (GDPR/CCPA).

## P2: Performance and product (refine after `/evaluate`)
8. Defer and preload the CDN scripts, self-host or pin with SRI hashes, and lazy-load exifr/JSZip until the first photo is dropped.
9. Long-cache headers for versioned static assets; check Cloudflare caching rules for `trip/*.kmz` and thumbnails.
10. Open Graph images and previews for shared trip links (better sharing growth loop).
