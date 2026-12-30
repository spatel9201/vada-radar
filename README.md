# VADA RADAR

A fun Mumbai vada pav locator and the live **People's Ranking** board.

- **Map page** (`index.html`): 40+ hand-picked stalls across Mumbai and MMR (outlets of the same brand get their own entry), landmarks, GPS nearest-stall, search, and community pins shared by everyone (with “Good spot” votes and a **Community pick** badge at 3 votes). Every stall card has an **Invite a friend** button: it opens the phone share sheet or copies a short "meet me" invite with a link back to that stall. Every curated stall card has a **Report a problem** button (closed, moved, wrong timings, wrong details, or something else); shared pins added by other people have a **Report pin** button, and you can remove pins you added. Reports go to the server for checking. It also has a **Reviews & vouches** link that opens the Rankings page at that stall (`rankings.html?stall=<id>`). The footer has a short note on adding the site to a phone's home screen. The pin picker has + / − and reset controls (plus wheel and pinch zoom) so you can mark an exact spot without location access.
- **Rankings page** (`rankings.html`): live votes ("vouches"), best-part highlights (the vada, crust, dry garlic chutney, green chutney, sweet chutney, paisa vasool), and short reviews. Pick as many best-part tags as fit — no two-tag limit.

## Try it online

The site's new home is <https://vadaradar.com/>. It is set up for Cloudflare Workers as static assets, with auto-deploys from `main` once the Worker is connected (see [Deploy to Cloudflare](#deploy-to-cloudflare)). The old GitHub Pages copy at <https://spatel9201.github.io/vada-radar/> still works.

Static hosts serve files only, so the rankings page (for example at <https://vadaradar.com/rankings>) shows "The live tally is offline." until the tally moves to a hosted API (Cloudflare Workers + D1). On a static host the map still works, but community pins stay in each visitor's browser and Good spot votes are off. Run the Bun server below for the full shared map and live rankings.

## Run it

Needs [Bun](https://bun.sh) (tested on 1.4) — no npm packages.

```bash
git clone https://github.com/spatel9201/vada-radar.git
cd vada-radar
bun server.js
```

Open <http://127.0.0.1:4173/> for the map and <http://127.0.0.1:4173/rankings> for the live board.

The rankings, shared community pins, Good spot votes and reports need this server because data lives in SQLite. If you upload only the static files to a static host, the map still works with pins saved in the browser only, and the rankings page shows a clear offline notice instead of fake numbers.

### Settings (environment variables)

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `4173` | Port to listen on |
| `HOST` | `127.0.0.1` | Interface to bind. Use `0.0.0.0` (or put it behind a reverse proxy) to take it live |
| `VADA_DB` | `vada-radar.sqlite` | SQLite file, relative to where you start the server. `:memory:` makes a throwaway tally |
| `VADA_SALT` | generated | Stable salt for network hashes. If unset, one random salt is generated and kept in the database |
| `TRUST_PROXY` | off | Set to `1` behind a reverse proxy to read the client IP from `X-Forwarded-For` (and HTTPS from `X-Forwarded-Proto`) |
| `VADA_REPORT_WEBHOOK` | off | Optional webhook URL. Each new review, stall report or pin report sends a JSON POST there (with `text` and `content` fields for chat bots that use incoming webhooks) |

If you expose the server to the internet, run it behind HTTPS (for example a reverse proxy) so the voter cookie gets its `Secure` flag, and back up the `.sqlite` file (plus `-wal`/`-shm` while it is running).

## Deploy to Cloudflare

The repo deploys as a static-assets-only Worker. No server code runs there yet, so the map works (pins stay in each browser) and the rankings page shows its offline notice.

| File | Role |
| --- | --- |
| `wrangler.jsonc` | Worker config: name `vada-radar`, assets from the repo root |
| `.assetsignore` | Keeps server code, docs, config, dotfiles and database files out of the upload |

With Cloudflare Workers Builds (Git integration). Use the Workers Git import, not the "Continue to Pages" link: Pages does not read `.assetsignore` and would publish `server.js`, the README and the other repo files.

1. In the dashboard, go to **Workers & Pages** > **Create application** > **GitHub**, allow access to `spatel9201/vada-radar`, and import it.
2. Keep the Worker name `vada-radar` and the production branch `main`. Leave the build command empty and keep the deploy command `npx wrangler deploy`. Select **Save and Deploy**.
3. Open the Worker > **Settings** > **Domains & Routes** > **Add** > **Custom Domain**, enter `vadaradar.com`, and select **Add Custom Domain**. Cloudflare creates the DNS record and certificate because the domain is in the same account.
4. For `www.vadaradar.com`, pick one option:
   - Add it as a second Custom Domain (repeat step 3). Both names serve the site, and the canonical tags point search engines to `vadaradar.com`.
   - Or redirect it to the apex. In the `vadaradar.com` zone, add a proxied DNS record for `www` (type `AAAA`, value `100::`, or type `A`, value `192.0.2.0`), then add a Redirect Rule that sends `www.vadaradar.com` to `https://vadaradar.com/` with status 301. Do not also add `www` as a Custom Domain.
5. In **Web Analytics**, select **Add a site** and pick `vadaradar.com`. Automatic setup is on by default for proxied domains. After the site is live, check the page source for `beacon.min.js`; if it is missing, set the site to **Enable with JS Snippet installation** and add the snippet to both HTML pages.

Every push to `main` deploys again. Workers static assets redirect `/index.html` to `/` and `/rankings.html` to `/rankings` (307), so the links in the pages keep working. Free plan limits: 3,000 build minutes a month, and requests for static assets are free and unlimited. A future API Worker has 100,000 requests a day on the free plan.

## What is public

Static file serving is an allowlist: only the eight site files (`index.html`, `rankings.html`, `manifest.webmanifest`, `styles.css`, `rankings.css`, `app.js`, `rankings.js`, `data.js`) and known web assets under `assets/` can be fetched. `server.js`, `moderate.js`, the database, docs and dotfiles return 404. `/rankings/` redirects to `/rankings` so relative assets load.

On Cloudflare, `.assetsignore` limits the upload to the same eight site files plus `assets/`. `server.js`, `moderate.js`, `package.json`, `wrangler.jsonc`, the README, dotfiles and database files are not uploaded, so they cannot be fetched from <https://vadaradar.com/>.

## How the tally stays fair

- **Server-counted.** The browser never sends a count. Counts are added and returned by `server.js` from SQLite.
- **One vouch per stall per device.** A random token lives in an `HttpOnly`, `SameSite=Lax` cookie; the database stores only its SHA-256 hash. Re-vouching edits the same row. One review per stall per device too (edit or delete it anytime).
- **Best-part highlights count people, not clicks.** Pick any number of best parts; a voter who picks the same tag in both a vouch and a review counts once for that tag.
- **Daily per-network caps.** One network can add at most 20 new devices, 60 new vouches and 20 new reviews per 24 hours. IPv6 addresses are grouped by `/64` prefix so rotating the lower bits does not reset the quota.
- **Short-term rate limits.** 60 vouch writes and 12 review writes per network per 10 minutes; 30 review reports and 20 stall reports per network per day. Writes must come from the same origin.
- **One Good spot per pin per device.** Votes use the same cookie voter id as the ranking. A pin becomes a **Community pick** at 3 Good spot votes and loses the badge if votes fall below 3. A creator can remove their own pin at any time.
- **Pin limits.** Per network: 10 new pins and 60 new Good spot votes per 24 hours, 12 pin writes and 60 Good spot changes per 10 minutes, and 20 pin reports per day. Pin names top out at 48 characters, areas at 64, notes at 140 and names at 24; links are blocked in pins and reports.
- **Clean input, clean output.** Names are optional (max 24 chars), reviews are 4–280 chars and cannot contain links (`http://`, `https://`, `www.`). Reviews and names are stored as plain text and escaped on render, never treated as HTML.
- **Honest limits.** No system is perfect: someone with many devices across many networks could still stuff the ballot. These checks stop casual spam and keep the board honest enough for Mumbai food gossip. This is a fun poll, not a scientific survey.

To change the limits, edit `LIMITS` at the top of `server.js`.

## Moderation

Every review written by someone else has a **Report** button, every curated stall card has a **Report a problem** button (permanently closed, moved, wrong timings, wrong details, or something else), and every shared pin added by someone else has a **Report pin** button. Reports do not hide anything automatically (so nobody can silence a rival with one click). They are stored in SQLite for the operator. New reports print a line in the server log, and if `VADA_REPORT_WEBHOOK` is set, the server also POSTs a small JSON alert to that URL. No email is sent by default. You can also list everything in the server folder with the same `VADA_DB` value as the running server:

```bash
bun moderate.js list                            # reviews, most reported first
bun moderate.js remove <id>                     # delete a review and its reports
bun moderate.js reports                         # stall reports, most reported stall first
bun moderate.js clear-reports <stallId>         # delete stall reports after checking
bun moderate.js pins                            # community pins, good spots and report counts
bun moderate.js remove-pin <pinId>              # delete a pin, its votes and its reports
bun moderate.js pin-reports                     # pin reports with details
bun moderate.js clear-pin-reports <pinId>       # delete pin reports after checking
```

Run `bun moderate.js` with no arguments for usage. Reports, shared pins and Good spot votes need the Bun server; on a static-only host the report form shows an offline message and pins stay in the browser.

## Files

| File | Role |
| --- | --- |
| `server.js` | Bun static server + SQLite + `/api/rankings`, `/api/vote`, `/api/review`, `/api/review/report`, `/api/stall-report`, `/api/pins`, `/api/pins/vote`, `/api/pin-report` |
| `moderate.js` | Operator CLI to list reviews, stall reports and pins, remove reviews and pins, and clear reports |
| `index.html`, `styles.css`, `app.js` | Map page |
| `rankings.html`, `rankings.css`, `rankings.js` | Live ranking page |
| `data.js` | Shared stall data and best-part tags (used by browser and server) |
| `manifest.webmanifest`, `assets/icons/` | Home-screen app info and PNG icons rendered from `assets/icons/icon.svg` (iOS and Android) |
| `assets/` | Fonts, Leaflet, favicon and icons (all local; only map tiles come from OpenStreetMap) |
| `wrangler.jsonc`, `.assetsignore` | Cloudflare Workers static-assets config and upload exclusions |

Share links use `/?stall=<id>` for a curated stall or `/?pin=<pinId>` for a shared community pin (legacy local pins still use `/?pin=<code>`); the map opens with that spot selected. Rankings links accept `rankings.html?stall=<id>` (or `/rankings?stall=<id>`) and open that stall's review dialog once the live tally is running. Both footers hide the home-screen note when the site already runs as an installed app.

Community pins are shared through the Bun server when it is running. If the pin API is offline, new pins fall back to this browser's `localStorage` and are marked as local-only; pins saved earlier in a browser stay visible as local-only next to shared pins. Community pins are not part of the stall ranking.
