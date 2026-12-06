# Claude Code harness for PhotoOnMaps

Nothing in `.claude/`, `docs/`, `tools/` or `reports/` is deployed (see `.deployignore`).

```
CLAUDE.md                    project context loaded every session
.claude/
  agents/planner.md          plans    -> docs/plans/
  agents/generator.md        code     -> source files, feature branches
  agents/documenter.md       docs     -> user-guide.html, docs/user-guide/, docs/commercial/
  agents/evaluator.md        review + competitor/perf benchmark -> docs/evaluations/
  agents/monitor.md          uptime/security/traffic/storage    -> reports/ (git-ignored)
  skills/feature/            /feature <request>   plan -> build -> evaluate -> document
  skills/evaluate/           /evaluate [focus]
  skills/daily-report/       /daily-report
  hooks/php-lint.js          runs `php -l` after every PHP edit
  settings.json              permissions: secrets/user data unreadable, push needs approval
tools/monitor/site_check.mjs external probe (Node 18+, no deps)
docs/plans/BACKLOG.md        starter tasks
```

## Usage
```powershell
cd C:\Users\huang\Documents\trip-maps
claude
> /feature Add Open Graph previews for shared trip links
> /evaluate mobile performance
> /daily-report
> Use the documenter agent to rewrite the user guide
```

## Daily report on a schedule
- **Local (Windows Task Scheduler):** run once a day at 07:00:
  `claude -p "/daily-report" --permission-mode acceptEdits` in `C:\Users\huang\Documents\trip-maps`
- **Server side (recommended, runs even when your PC is off):** backlog item 1 (`cron/daily_report.php` via cPanel cron, emailed).

## Optional environment variables (set locally, never commit)
| Variable | Purpose |
|---|---|
| `PHOTOONMAPS_MONITOR_HEADER` | e.g. `X-Monitor-Key: <secret>`, allowed by a Cloudflare WAF Skip rule so the probe sees real pages |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ZONE_ID` | read-only analytics and firewall events for traffic and attack stats |
| `PHOTOONMAPS_MONITOR_TOKEN` | token for the future `monitor.php` endpoint |
