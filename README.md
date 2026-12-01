# PhotoOnMaps

<https://www.photoonmaps.com> — display your photos on Google Earth.

Turn geotagged photos into a 3D map, save trips into your own folder, and share them as links or Google Earth `.KMZ` files.

Accounts use email + password with confirmation and reset links; see [AUTH-SETUP.md](AUTH-SETUP.md) for deployment.

## Usage tracking

The `feature/usage-tracking` branch records lightweight usage statistics:

| Metric | Source |
| --- | --- |
| Login times | `register`, `login`, `logout`, `password_reset` events |
| Storage used | live scan of `trip/<folder-slug>/` |
| Links created | `link_created` event on every successful save in `save_trip.php` |
| Trips deleted | `trip_deleted` event from `my_trips.php` |
| Visitor sessions | One approximate visitor count per PHP session per UTC day |

Events are appended to `stats/events.jsonl` (one JSON object per line, auto-rotated at ~2 MB). The `stats/` folder is denied direct web access with `.htaccess` and is ignored by git, along with `trip/`.
Anonymous traffic is stored separately as daily aggregate counts in `stats/visits.json`, using the site's existing session cookie. It does not store IP addresses, user agents, or persistent visitor IDs. Counts are approximate sessions, not exact people, and begin after this feature is deployed.

Users are identified by their `folder_slug` (their directory name under `trip/`); the dashboard also shows the account email. Site-visit totals are visible only to configured admins.

### Dashboard

Open `usage.html` (also linked from the **Usage** button after login). A normal user sees only their own row and activity; an admin sees every account and site-wide visitor session totals.

### Making an admin

Either:

1. Create or edit `stats/admins.json` on the server. Entries can be account email addresses or folder slugs:

   ```json
   ["huangwei5934@gmail.com", "admin@photoonmaps.com"]
   ```

   Preserve any existing admins when adding these addresses.

2. Or set the environment variable `PHOTOONMAPS_ADMINS=huangwei5934@gmail.com,admin@photoonmaps.com`.

The `stats/` directory is server-only and ignored by git. Add the emails in cPanel after deploying; do not commit a live admin allowlist to the public repository.
### API

`GET stats.php?action=summary` — requires a logged-in session. Returns totals, per-user rows, and the 40 most recent events. Non-admins are always limited to their own data.

## Development

This folder is a git worktree of `huangwei0123/trip-maps` on branch `feature/usage-tracking`.

```powershell
& "C:\Program Files\Git\cmd\git.exe" status
```
