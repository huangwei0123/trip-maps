# PhotoOnMaps User Guide

Turn geotagged photos into an interactive 3D map, then save it, share a link, or open it in Google Earth.

> This Markdown file is the source of truth for `user-guide.html`. Keep both in sync. Placeholders such as `<!-- screenshot: ... -->` mark where a screenshot should go.

## Contents

1. [Create an account and sign in](#account)
2. [Add photos](#add-photos)
3. [Explore the map](#explore)
4. [Save and share](#save-share)
5. [Plans and billing](#plans)
6. [Privacy, troubleshooting and FAQ](#faq)

You don't need an account to map photos or download a compact `.KMZ`. An account lets you download original-quality KMZ files and save trips to the site so you can share a link.

---

<a id="account"></a>
## 1. Create an account and sign in

### Register

1. Click **Login / Register** in the top bar, then choose the **Register** tab.
2. Enter your **Email address** and a password in **Create Password (min 10 characters)**, then click **Register**.

Password rules:

- 10 to 128 characters.
- It can't be one character repeated, can't contain the part of your email address before the `@`, and can't be a very common password.
- It's also checked against a database of passwords exposed in known data breaches. If it has appeared in one, choose another.

After you register you are signed in straight away and we send a confirmation email. The link in it expires in **24 hours**.

<!-- screenshot: Register tab of the sign-in window, with the "Create Password (min 10 characters)" field -->

### Confirm your email address

Until you confirm your address, a yellow banner says *"Confirm your email address to save trips to the site."* You can still map photos and download KMZ files, but you can't **Save to Site** or buy a plan.

- Open the email and click the link. You'll see **Email confirmed** and can save trips right away.
- Didn't get it, or the link expired? Click **Resend email** in the yellow banner. Check your spam folder too.
- Registering again with the same email and the same password also re-sends the link while the address is unconfirmed.

<!-- screenshot: yellow "Confirm your email address" banner with the "Resend email" button -->

### Sign in and sign out

- **Sign in:** click **Login / Register**, stay on the **Login** tab, enter your email and password, and click **Login**.
- After 5 wrong passwords for the same email within 15 minutes you'll see *"Too many attempts. Please wait a few minutes and try again."*
- **Sign out:** click your avatar or email address in the top bar to open the account menu, then choose **Log out**.

### Forgot your password

1. Click **Login / Register**, then **Forgot password?** below the password field.
2. Enter your email address and click **Send Reset Link**.
3. Open the email and click the link (it expires in **one hour** and works once).
4. On the **Choose a new password** page, fill in **New password** and **Confirm new password**, then click **Save new password**.

Resetting your password signs you in on that device, signs you out everywhere else, and also confirms your email address.

### Change your password

There is no separate *Change password* button in the app yet. To change your password, choose **Log out**, then follow the **Forgot password?** steps above.

---

<a id="add-photos"></a>
## 2. Add photos

### Supported files

- **JPEG** photos (`.jpg`, `.jpeg`) work everywhere.
- **HEIC/HEIF** (the iPhone default) works in browsers that can display HEIC, such as Safari on iPhone, iPad and Mac. Other browsers may list the photo as *"No GPS metadata found"*. If that happens, convert it to JPEG first.
- **WebP** photos are supported. WebP and HEIC images are converted to JPEG inside the KMZ files you download, for Google Earth compatibility.
- An existing **`.KMZ`** file (for example, one you downloaded from PhotoOnMaps earlier).

### Photos need GPS location data

A photo appears as a pin only if it contains GPS coordinates in its EXIF metadata. Photos without them stay in the list marked *"No GPS metadata found"*. Click **Remove No-GPS** to clear them all.

**Turn on location tagging on iPhone:** open **Settings → Privacy & Security → Location Services**, make sure Location Services is on, then tap **Camera** and choose **While Using the App**. New photos will include their location.

**Turn on location tagging on Android:** open the **Camera** app, open its settings (usually a gear icon) and turn on the option called **Save location**, **Location tags** or similar. The exact wording depends on the phone maker. Android's location setting must also be on.

When you send photos from a phone (AirDrop, share sheet, messaging apps), some apps remove location data. On iPhone, tap **Options** in the share sheet and make sure **Location** is included. Some phone photo pickers also remove location when you choose photos in a browser. If your pins are missing, try choosing the files from the Files app instead.

### Add photos to the map

- Click or tap **+ Select or Drop Photos (Desktop or Phone)** in the left panel and choose one or more photos, or
- Drag photos from your computer onto that area.

Your photos are read **in your browser**. They stay on your device unless you choose **Save to Site**. Pins are ordered by the date each photo was taken.

<!-- screenshot: left panel with the drop area, privacy note and a list of photos, including one marked "No GPS metadata found" -->

The demo trip that loads when you open the site is cleared automatically when you add your own photos. If you loaded a different example first, click **Clear** before adding your photos so they aren't mixed together.

### Open an existing KMZ

- Choose a `.kmz` file with **+ Select or Drop Photos**, or drag it onto that area. It replaces what's currently on the map.
- Or type a path into the **Load KMZ path** field (for example `examples/sanitas-20261121.kmz`) and click **Load**.

For your safety, KMZ files made elsewhere (for example in Google Earth) are shown in a simplified way:

- Placemark names and descriptions appear as plain text. Formatting, links and scripts inside a description are not shown.
- Photos appear only when they are stored inside the KMZ or hosted on a secure `https://` address. Other photos show a placeholder.

### Size limits

There is no size limit for mapping photos in your browser or downloading KMZ files. Limits apply only when you save to the site:

| | Free | Pro / Lifetime Pro |
|---|---|---|
| Total saved storage | 1 GB | 20 GB |
| Largest single image | 16 MB | 64 MB |
| Largest saved KMZ | 64 MB | 64 MB |
| Host original-resolution photos | No | Yes |

These are the standard limits. **Service → Subscription plan** shows the limits and storage use for your account. Compact saves resize photos first, so they rarely reach the per-image limit.

---

<a id="explore"></a>
## 3. Explore the map

- **3D Terrain** (top bar) switches 3D mountains on or off.
- **Connect path** draws or hides a line joining your photos in order. The line is also included in downloaded KMZ files when it's on.
- **Tilt and rotate:** hold **Ctrl** and drag, or right-click and drag.
- **Reset 3D View** fits the map to all your pins.
- **Map style:** use the **Map:** button at the top left of the map to choose *Satellite · no labels*, *Satellite + place labels*, *Satellite + roads & labels*, *City Streets*, *Terrain / Topographic*, *Light Gray* or *Dark Gray*.
- **Hide panel / Show panel** collapses the photo list to give the map more room.

<!-- screenshot: map in 3D terrain with the photo path, open pin popup and the "Map:" style menu -->

### Pins and the photo list

- Click a photo in the list to fly to its pin. Click a pin to see its thumbnail, date and coordinates. Only one pin popup is open at a time. After you add photos or open a trip, the first photo's popup opens automatically.
- Use the pin menu next to each photo to choose its pin style: red or blue pin, green circle, orange star, purple diamond or teal camera. Your choice is kept in downloaded and saved KMZ files.
- Untick a photo's checkbox (*Include in map & KMZ*) to hide it from the map and from KMZ files and saves without removing it.
- Click **×** to remove a photo from the list.

### The photo viewer

Click a thumbnail, the **Open** button, or the image in a pin popup to open the full-size viewer.

- Use **← Previous** / **Next →**, the side arrows, or the left and right arrow keys to move between photos. The map follows along.
- **Download** saves the photo you're viewing.
- Click **×** or press **Esc** to close it. On phones the viewer opens over the page, so closing it returns you to the same spot on the map.

<!-- screenshot: full-size photo viewer with Previous / Next / Download buttons -->

### Examples

Open **Examples** in the top bar and choose a sample trip to try the map without your own photos.

---

<a id="save-share"></a>
## 4. Save and share

### Compact vs original resolution

- **Compact:** photos are resized (about 1000 pixels wide) to keep files small. Available to everyone, with or without an account.
- **Original resolution:** keeps your photos at full size.
  - Download an **Original-quality KMZ**: any signed-in account, free or paid.
  - Host originals on PhotoOnMaps: **Pro** or **Lifetime Pro** only.

### Download a .KMZ

Open **Download .KMZ** in the top bar:

- **Compact KMZ:** for everyone. The file is saved as `photoonmaps_trip_compact.kmz`.
- **Original-quality KMZ:** shown when you're signed in. It embeds your full-size photos (saved as `photoonmaps_trip_original.kmz`), which is best for offline use in Google Earth.
- **Sign in for Original quality:** shown when you're signed out. It opens the sign-in window.

Only photos that are ticked in the list are included.

<!-- screenshot: open "Download .KMZ" menu showing Compact KMZ and Original-quality KMZ -->

### Save to Site

You need to be signed in with a confirmed email address.

1. Click **Save to Site**.
2. Enter a **Trip Name** (for example `sanitas-hike-2026`). It's turned into lowercase letters, numbers, `-` and `_`, up to 60 characters. If you leave it blank, a name like `trip-1767225600000` is used.
3. Under **Image quality for this save**, choose **Compact — resized to save storage**, or (Pro only) **Original resolution — larger files**.
4. Click **Save .KMZ** to create a shareable 3D map. **Save Images** only stores the photos in your folder (see below).

Saving again with the same **Trip Name** replaces that trip's KMZ.

When the save finishes you'll see **Saved .KMZ! Share this 3D Map Link:** with the link, a **Copy Link** button and **Download Hosted .KMZ**.

With **Original resolution**, each full-size photo is uploaded separately (you'll see *"Checking original 1..."* progress). The map stays fast because it uses compact thumbnails and loads the full-size original only when someone opens a photo.

**Save Images** stores the photos as files in your trip folder without a map. Its link points to that folder and does not show a 3D map. To share a map, use **Save .KMZ**.

<!-- screenshot: "Save to Your Directory" window after saving, with the share link and Copy Link button -->

### Copy the share link

- Right after saving, click **Copy Link** (it changes to *"Copied!"*).
- Later: open **My Trips**, click **Load on Map** next to the trip, then copy the address from your browser's address bar. It's the same share link.

Share links look like `https://www.photoonmaps.com/?kmz=trip/<your-folder>/<trip-name>/<trip-name>.kmz`.

### What people with the link can see

**Anyone who has the link can open the trip. They don't need an account, and there is no password.** They can see:

- every photo in the trip, its file name, date taken and **exact GPS coordinates**, plus the path between photos;
- the **full-size original** photos, if you saved with Original resolution;
- the trip name and your folder name, which is based on the part of your email address before the `@`.

They can also download the photos and the KMZ.

Before sharing, untick or remove any photos that show places you want to keep private, such as your home. Delete a trip to take its link down.

### My Trips

**My Trips** appears in the top bar when you're signed in. It lists your saved trips (newest first) with their size, image count and date.

- **Load on Map** opens a saved trip in 3D.
- **Delete** removes the trip and all its files after you confirm. This frees storage and stops its share link from working. It can't be undone.

<!-- screenshot: "My Saved Trips" window with Load on Map and Delete buttons -->

### Open the KMZ in Google Earth

- **Google Earth Pro (desktop):** choose **File → Open** and pick the `.kmz` file, or double-click the file.
- **Google Earth on the web** (earth.google.com): open **Projects**, create a new project and choose the option to import a KML/KMZ file from your computer. The exact wording can change.
- **Google Earth mobile app:** open the downloaded `.kmz` from your Files or Downloads app and choose Google Earth, or import it from **Projects** in the app.

Each photo appears in Google Earth with the pin style you chose. The first photo's popup opens when the file opens; click any pin to see its popup with the photo's name, a thumbnail, the date and the coordinates.

KMZ files saved with Original resolution contain compact photos plus a **View full-size original** link that opens the full-size photo from PhotoOnMaps, which needs an internet connection. For fully offline use, download an **Original-quality KMZ** instead.

---

<a id="plans"></a>
## 5. Plans and billing

Open **Service → Subscription plan** to see **Your Plan & Storage**: your current plan, a **Saved storage** bar, and the upgrade options. You need to be signed in with a confirmed email address to buy a plan.

| | Free | Pro (subscription) | Lifetime Pro (one-time) |
|---|---|---|---|
| Map photos and download Compact KMZ | Yes | Yes | Yes |
| Download Original-quality KMZ (signed in) | Yes | Yes | Yes |
| Saved storage | 1 GB | 20 GB | 20 GB |
| Largest single image | 16 MB | 64 MB | 64 MB |
| Largest saved KMZ | 64 MB | 64 MB | 64 MB |
| Host original-resolution photos | No | Yes | Yes |

### Upgrade

- **Subscribe to Pro — 20 GB storage:** a recurring subscription. Stripe Checkout shows the billing interval and price before you pay.
- **Buy Lifetime Pro — one-time payment:** one payment permanently enables Pro limits. Stripe shows the final price before you pay.

Payment is handled securely by Stripe. PhotoOnMaps never sees your card details. Promotion codes can be entered on the Stripe page. When you return, the panel shows *"Payment confirmed. Pro is active on your account."* If it says it's still waiting for confirmation, refresh the panel after a moment.

<!-- screenshot: "Your Plan & Storage" window on the Free plan with the Subscribe and Lifetime buttons -->

### Manage or cancel a subscription

Click **Manage Billing** in **Your Plan & Storage** to open Stripe's billing portal, where you can update your card, see invoices or cancel. **Manage Billing** appears once you have made a purchase.

- After you cancel, Pro normally stays active until the end of the period you've paid for, then your account returns to Free.
- Your saved trips are not deleted. If you're over the Free storage limit, you won't be able to save new trips until you delete some.
- Buying Lifetime Pro does **not** cancel an existing subscription. Cancel it yourself in **Manage Billing**.
- Lifetime Pro is not a subscription, so there's nothing to cancel.

---

<a id="faq"></a>
## 6. Privacy, troubleshooting and FAQ

### Privacy

- GPS data is read in your browser. Photos are uploaded only when you choose **Save to Site**.
- Saved trips can be opened by anyone who has the link (see [What people with the link can see](#save-share)).
- Map tiles come from third-party providers, which receive normal map-tile requests from your browser.
- Site visitor counts are approximate: one visit per browser session per UTC day. Only daily totals are stored. We don't record visitor IP addresses or device fingerprints.
- **Service → Usage** shows your own sign-ins, saved links and storage.

### My photos don't show on the map

- The photo has no GPS data. It's listed as *"No GPS metadata found"*. Check that location tagging was on when it was taken (see [Add photos](#add-photos)).
- Location was removed when the photo was shared or picked. Try the original file, or choose it from the Files app.
- The photo's checkbox is unticked. Tick it again.
- Your photos are in the list but you can't see the pins. Click **Reset 3D View**.

### HEIC photos

If HEIC photos show *"No GPS metadata found"* or no thumbnail, your browser can't display HEIC. Use Safari, or convert the photos to JPEG (on iPhone, **Settings → Camera → Formats → Most Compatible** makes new photos JPEG).

### Large uploads and save errors

- *"KMZ files are limited to 64.0 MB"*: untick some photos, split the trip into several saves, or use **Compact**.
- *"This upload would exceed your ... storage limit"*: delete trips in **My Trips** or upgrade.
- *"Each image is limited to ... on your current plan"*: use **Compact**, or upgrade to Pro for 64 MB images.
- *"Please confirm your email address first"*: click **Resend email** in the yellow banner and open the link.
- *"Original-resolution server hosting requires a Pro plan"*: choose **Compact**, or upgrade.
- Original-resolution saves upload one photo at a time. Keep the page open until the save finishes. If it fails, save again with the same **Trip Name**: photos already uploaded are skipped.

### A KMZ path won't load

The status returns to *Ready* and nothing appears. Check the path, or download the file and open it with **+ Select or Drop Photos** instead.

### Can I delete my account?

There's no self-service account deletion yet. Delete your trips in **My Trips**, then contact us to remove the account.

### Contact

Choose **Service → Contact Us** in the top bar to email the PhotoOnMaps team.
