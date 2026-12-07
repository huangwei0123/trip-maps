# PhotoOnMaps (trip-maps) — Claude Code guide

Live site: https://www.photoonmaps.com (HostGator shared hosting, cPanel).
Repo: https://github.com/huangwei0123/trip-maps (**public**: never commit secrets, user data, or monitoring reports).

## What it is
Users drop geotagged photos onto a 3D map, explore the route, then download or save the trip as a Google Earth `.kmz` and share a link.

## Stack
- **Frontend:** static HTML + vanilla ES modules in `js/` (`app.js`, `map.js`, `kmz.js`, `auth.js`, `usage.js`, `visit.js`). CDN libraries: MapLibre GL 4.7.1, exifr 7.1.3, JSZip 3.10.1. PWA: `manifest.json`, `sw.js`. No build step and no npm.
- **Backend:** PHP 8 with no Composer, plus MySQL (InnoDB, utf8mb4). Entry points sit in the root (`auth.php`, `save_trip.php`, `save_original.php`, `my_trips.php`, `billing.php`, `stripe_webhook.php`, `stats.php`, `verify.php`, `reset.php`). Shared code lives in `lib/`.
- **Data:** the `users`, `auth_tokens`, `auth_throttle` and `stripe_events` tables (`schema.sql` plus `migrations/`). Trip files go in `trip/<folder_slug>/` and usage logs in `stats/` (`events.jsonl`, `visits.json`, `admins.json`). Both folders are server-only and git-ignored (except `trip/.htaccess`).
- **Config:** `photoonmaps-config.php` sits one level above the web root (template: `config.sample.php`). **Never read, print, or commit the real config.**
- **Billing:** Stripe Checkout and webhooks (`lib/stripe.php`, `BILLING-SETUP.md`). Plan limits are in `config['plans']`.

## Deploy
`.cpanel.yml` rsyncs the repo to `/home1/mxetjbte/public_html/`, skipping everything in `.deployignore`. Deploys go through cPanel → Git Version Control → *Deploy HEAD Commit* after `main` is updated.
- Anything that must not be public on the web server **must** be listed in `.deployignore` (`.claude/`, `docs/`, `tools/`, `reports/`, `*.md` already are).
- No `--delete` in rsync, so removing a file from the repo does **not** remove it from the server.
- `.user.ini` sets PHP upload limits for HostGator.
- The root `.htaccess` is deployed and **overwrites** the server copy. Its top `server-preserved` block holds the cPanel PHP handler lines: after changing the PHP version in MultiPHP Manager, copy the server's `server-preserved` block back into git before the next deploy.
- `trip/.htaccess` (static files only, no script execution) is the only tracked file under `trip/` (`.gitignore`: `trip/*` + `!trip/.htaccess`). It deploys through the normal rsync; never add `trip/` to `.deployignore`.

## Conventions (all agents)
- Work on a `feature/<slug>` branch. Never commit directly to `main`, never force-push, and never merge PRs. Merging is the owner's call.
- PHP: `declare`-free, PHP 8.0-compatible syntax. Always start entry points with `require lib/bootstrap.php`. Use PDO prepared statements only, check CSRF on every state-changing POST, and use `json_out()` for API responses. Store times in UTC, written from PHP (never SQL `NOW()`).
- Schema changes: add a dated file in `migrations/YYYYMMDD_name.sql` **and** update `schema.sql`.
- JS/CSS changes: bump the `?v=N` cache-buster in every HTML file that references the changed asset, and bump the `sw.js` cache name if cached assets change.
- Don't add new third-party scripts or trackers without the owner's approval and a note in the privacy text.
- Validate before handing off: run `php -l` on every changed PHP file (a hook does this automatically) and check the edited pages load in a browser if possible.
- User-facing behaviour changes need a matching update to `user-guide.html` and `docs/user-guide/` (the documenter agent does this).

## Agent team (`.claude/agents/`)
| Agent | Role | Writes to |
|---|---|---|
| `planner` | Turns a request into a scoped, step-by-step plan with acceptance criteria | `docs/plans/` |
| `generator` | Implements plans: code, migrations, cache-busting | source files |
| `documenter` | User guide (login/register, upload, save/share KMZ), commercial and tracking docs | `user-guide.html`, `docs/` |
| `evaluator` | Reviews diffs; benchmarks against competitor sites; performance and security audit | `docs/evaluations/` |
| `monitor` | Uptime, security exposure, storage and traffic; daily report | `reports/` (git-ignored) |

Workflows (skills): `/feature <request>` (plan → build → evaluate → document), `/evaluate [focus]`, `/daily-report`.
Backlog of agreed starter work: `docs/plans/BACKLOG.md`.
