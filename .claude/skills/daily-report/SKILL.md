---
name: daily-report
description: Produce today's PhotoOnMaps operations & security report (uptime, speed, TLS, exposed files, traffic, storage) in reports/YYYY-MM-DD.md.
---

Launch the `monitor` agent to produce today's daily report, following the format and thresholds in its instructions. It should run `node tools/monitor/site_check.mjs --json` and compare against earlier files in `reports/`.

Afterwards, show the user the overall status and any 🔴/🟡 items with recommended actions. Don't commit anything in `reports/`.
