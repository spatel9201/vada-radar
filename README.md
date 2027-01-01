# VADA RADAR

A fun Mumbai vada pav locator and the live **People's Ranking** board.

- **Map page** (`index.html`): 40+ hand-picked stalls across Mumbai and MMR (outlets of the same brand get their own entry), landmarks, GPS nearest-stall, search, and community pins shared by everyone (with “Good spot” votes and a **Community pick** badge at 3 votes). Every stall card has an **Invite a friend** button: it opens the phone share sheet or copies a short "meet me" invite with a link back to that stall. Every curated stall card has a **Report a problem** button (closed, moved, wrong timings, wrong details, or something else); shared pins added by other people have a **Report pin** button, and you can remove pins you added. Reports go to the server for checking. It also has a **Reviews & vouches** link that opens the Rankings page at that stall (`rankings.html?stall=<id>`). The footer has a short note on adding the site to a phone's home screen. The pin picker has + / − and reset controls (plus wheel and pinch zoom) so you can mark an exact spot without location access.
- **Rankings page** (`rankings.html`): live votes ("vouches"), best-part highlights (the vada, crust, dry garlic chutney, green chutney, sweet chutney, paisa vasool), and short reviews. Pick as many best-part tags as fit — no two-tag limit.

## Try it online

The site is live at <https://vadaradar.com/> (also <https://www.vadaradar.com/>). A Cloudflare Worker serves the static site and runs the live API (`worker.js`) with data in Cloudflare D1. Rankings, reviews, reports and shared community pins are shared by every visitor. The old GitHub Pages copy at <https://spatel9201.github.io/vada-radar/> is static only: the map still works, but pins stay in each browser and the rankings page shows its offline notice.

## Run it locally

Needs [Bun](https://bun.sh) (tested on 1.4) — no npm packages.

```bash
git clone https://github.com/spatel9201/vada-radar.git
cd vada-radar
bun server.js
```

Open <http://127.0.0.1:4173/> for the map and <http://127.0.0.1:4173/rankings> for the live board.

`server.js` runs the same API as the live Worker, but with a local SQLite file. The production site uses `worker.js` and D1. Both follow the same rules and return the same messages. If the API is offline or missing (for example on a static host), the map still works with pins saved in the browser only, and the rankings page shows a clear offline notice instead of fake numbers.

### Settings (environment variables)

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `4173` | Port to listen on (Bun server only) |
| `HOST` | `127.0.0.1` | Interface to bind (Bun server only). Use `0.0.0.0` (or put it behind a reverse proxy) to take it live |
| `VADA_DB` | `vada-radar.sqlite` | SQLite file for the Bun server, relative to where you start it. `:memory:` makes a throwaway tally |
| `VADA_SALT` | generated | Stable salt for network hashes. If unset, one random salt is generated and kept in the database (`meta` table on D1) |
| `TRUST_PROXY` | off | Set to `1` behind a reverse proxy to read the client IP from `X-Forwarded-For` (Bun server only) |
| `VADA_REPORT_WEBHOOK` | off | Optional webhook URL. Each new review, stall report or pin report sends a JSON POST there (with `text` and `content` fields for chat bots that use incoming webhooks). Works on the Worker and the Bun server |
| `VADA_REPORT_EMAIL` | off | Email address that receives an alert for each new review, stall or pin report. Needs the `REPORT_EMAIL` binding and Cloudflare Email Service with a sending domain onboarded (`vadaradar.com` for the default From) (Worker only). On Workers Free the address must be a verified destination address in your Cloudflare account |
| `VADA_REPORT_FROM` | `Vada Radar <reports@vadaradar.com>` | From address for report alert emails (Worker only). Must be on a domain onboarded to Cloudflare Email Service |

If you expose the Bun server to the internet, run it behind HTTPS (for example a reverse proxy) so the voter cookie gets its `Secure` flag, and back up the `.sqlite` file (plus `-wal`/`-shm` while it is running). On Cloudflare, set `VADA_SALT`, `VADA_REPORT_WEBHOOK` or `VADA_REPORT_EMAIL` as Worker secrets from the repo folder: `npx wrangler secret put VADA_REPORT_EMAIL` (or add them in the dashboard under the Worker's variables and secrets). Email alerts run only on the Cloudflare Worker; the local Bun server sends webhooks only.

## Deploy to Cloudflare

The live site runs as one Worker named `vada-radar`.

| Piece | Role |
| --- | --- |
| `worker.js` | Live API: rankings, vouches, reviews, review reports, stall reports, shared pins, Good spot votes and pin reports. Reads and writes D1; sends report alert emails when configured |
| `ASSETS` binding | Serves the static site files from the repo root (filtered by `.assetsignore`) |
| `DB` binding | Cloudflare D1 database `vada-radar` (APAC region, id `433a5fc1-00a4-4c00-9527-5b8cb86da3df`) |
| `migrations/` | D1 schema changes, applied with Wrangler |
| `catalog.js` | Curated stall ids, names, rank tags and map bounds for the Worker. Keep it in sync with `data.js` when you add or rename a stall or tag |
| `wrangler.jsonc` | Worker config: `main` is `worker.js`, assets come from `.`, `/api` and `/api/*` run the Worker first, `DB` is bound to the D1 database, and `REPORT_EMAIL` is a `send_email` binding for report alert emails |

### Deploy from your computer

Run these from the repo folder with Node 22.19 or newer, or replace `npx wrangler` with `bun x wrangler` if you use Bun (D1 commands and deploy work with Bun; for `wrangler login` and `wrangler dev`, use Node if Bun gives trouble).

```bash
npx wrangler login
npx wrangler d1 migrations apply vada-radar --remote   # once, and after each new migration
npx wrangler deploy
```

`wrangler deploy` uploads `worker.js` plus the static files. If you add a migration under `migrations/`, apply it to the remote database before or with the deploy; the deploy does not run migrations.

### Auto-deploy from GitHub

The Worker is connected to `spatel9201/vada-radar`, branch `main` (Workers Builds). Each push runs `npx wrangler deploy` using `wrangler.jsonc`. Keep the `database_id` in `wrangler.jsonc` in the repo so builds bind the right D1 database. Migrations are not part of the build; run `npx wrangler d1 migrations apply vada-radar --remote` yourself when the schema changes.

### Custom domains (apex and www)

`vadaradar.com` and `www.vadaradar.com` are both Custom Domains on the Worker. Both serve the full site and API, and the canonical links point search engines to `vadaradar.com`.

To add another subdomain:

1. Open the Worker > **Settings** > **Domains & Routes** > **Add Domain**.
2. Pick the zone `vadaradar.com` from the list. This popup searches your Cloudflare zones, so typing `www.vadaradar.com` here shows "No zones match" — the zone is `vadaradar.com`.
3. On the "Connect to vadaradar.com" screen, type `www` in the **Subdomain** box (leave it empty for the root domain) and select **Add domain**. Cloudflare creates the DNS record and certificate.

To redirect `www` to the apex instead of serving both: in the `vadaradar.com` zone, add a proxied DNS record for `www` (type `AAAA`, value `100::`, or type `A`, value `192.0.2.0`), then add a Redirect Rule that sends `www.vadaradar.com` to `https://vadaradar.com/` with status 301. Do not also add `www` as a Custom Domain if you use the redirect.

### Local Worker testing

Wrangler's local server does not work under Bun (it prints "Wrangler can't forward requests to your Worker under Bun"). Use Node for `wrangler dev`:

```bash
npx wrangler d1 migrations apply vada-radar --local
npx wrangler dev
```

This runs the Worker at <http://127.0.0.1:8787> with a local copy of D1. `npx wrangler deploy` and the D1 commands also work from Node if you prefer.

Free plan limits (check Cloudflare for current numbers): the Workers free plan includes 100,000 requests a day and static asset requests are free; D1 free includes 5 million rows read and 100,000 rows written a day.

## What is public

Static file serving by `server.js` is an allowlist: only the ten site files (`index.html`, `rankings.html`, `manifest.webmanifest`, `styles.css`, `rankings.css`, `app.js`, `rankings.js`, `data.js`, `robots.txt`, `sitemap.xml`) and known web assets under `assets/` can be fetched. `server.js`, `moderate.js`, the database, docs and dotfiles return 404. `/rankings/` redirects to `/rankings` so relative assets load.

On Cloudflare, `.assetsignore` limits the upload to the same ten site files plus `assets/`. `server.js`, `worker.js`, `catalog.js`, `moderate.js`, `migrations/`, `package.json`, `wrangler.jsonc`, the README, dotfiles and database files are not uploaded, so they cannot be fetched from <https://vadaradar.com/>.

## Search engines

`robots.txt` lets search engines crawl the site. API responses carry `X-Robots-Tag: noindex`, so they are not indexed as pages. `sitemap.xml` lists the two indexable pages: `/` and `/rankings`. Both pages have canonical links, Open Graph and Twitter card tags (with the app icon as the preview image) and schema.org structured data. Community pins and stall deep links (`/?stall=<id>`, `/rankings?stall=<id>`) point their canonical URL to the main page.

The hit list in `index.html` includes a static copy of the curated stalls (name, area, must-try) so search engines and no-JS visitors can read it. `app.js` replaces it with the live list on load. Update that list when you add or rename a stall in `data.js`.

After a deploy, submit `https://vadaradar.com/sitemap.xml` in Google Search Console and Bing Webmaster Tools to help the pages get indexed. The site does not verify itself with either service; add the domain there yourself.

## How the tally stays fair

- **Server-counted.** The browser never sends a count. Counts are added and returned by `server.js` from SQLite locally, and by `worker.js` from D1 on Cloudflare.
- **One vouch per stall per device.** A random token lives in an `HttpOnly`, `SameSite=Lax` cookie scoped to `vadaradar.com` (shared by the apex and `www`); the database stores only its SHA-256 hash. Re-vouching edits the same row. One review per stall per device too (edit or delete it anytime).
- **Best-part highlights count people, not clicks.** Pick any number of best parts; a voter who picks the same tag in both a vouch and a review counts once for that tag.
- **Daily per-network caps.** One network can add at most 20 new devices, 60 new vouches and 20 new reviews per 24 hours. IPv6 addresses are grouped by `/64` prefix so rotating the lower bits does not reset the quota.
- **Short-term rate limits.** 60 vouch writes and 12 review writes per network per 10 minutes; 30 review reports and 20 stall reports per network per day. Writes must come from the same origin. The Worker stores these short-term limits in a D1 `rate_events` table so they hold across Worker instances.
- **One Good spot per pin per device.** Votes use the same cookie voter id as the ranking. A pin becomes a **Community pick** at 3 Good spot votes and loses the badge if votes fall below 3. A creator can remove their own pin at any time.
- **Pin limits.** Per network: 10 new pins and 60 new Good spot votes per 24 hours, 12 pin writes and 60 Good spot changes per 10 minutes, and 20 pin reports per day. Pin names top out at 48 characters, areas at 64, notes at 140 and names at 24; links are blocked in pins and reports.
- **Clean input, clean output.** Names are optional (max 24 chars), reviews are 4–280 chars and cannot contain links (`http://`, `https://`, `www.`). Reviews and names are stored as plain text and escaped on render, never treated as HTML.
- **Honest limits.** No system is perfect: someone with many devices across many networks could still stuff the ballot. These checks stop casual spam and keep the board honest enough for Mumbai food gossip. This is a fun poll, not a scientific survey.

To change the limits, edit `LIMITS` at the top of `server.js` and `worker.js` (keep both in sync).

## Moderation

Every review written by someone else has a **Report** button, every curated stall card has a **Report a problem** button (permanently closed, moved, wrong timings, wrong details, or something else), and every shared pin added by someone else has a **Report pin** button. Reports do not hide anything automatically (so nobody can silence a rival with one click). They are stored for the operator. New reports print a line in the server log. If `VADA_REPORT_WEBHOOK` is set, the server also POSTs a small JSON alert to that URL. On Cloudflare, if `VADA_REPORT_EMAIL` is set, the Worker also emails the alert through Cloudflare Email Service. Alerts are optional and independent: each channel catches its own errors, so a failed alert never blocks a report or the other channel.

### Report alert email (Cloudflare Email Service)

The live Worker can send an email for every new review, stall or pin report. It uses Cloudflare Email Service through the `REPORT_EMAIL` binding in `wrangler.jsonc` (already part of the Worker). No npm package or third-party account is needed.

1. **Onboard the sending domain.** In the Cloudflare dashboard go to **Compute** > **Email Service** > **Email Sending**, select **Onboard Domain**, choose `vadaradar.com`, and select **Done**. Cloudflare adds MX, SPF and DKIM records on `cf-bounce.vadaradar.com` and adds a DMARC record if the domain has none. It does not change the root MX records, so another mail provider on the domain keeps working. DNS usually takes 5-15 minutes.
2. **Verify your PurelyMail inbox.** Go to **Compute** > **Email Service** > **Email Routing** > **Destination Addresses**, enter the PurelyMail address that should get alerts, and select **Verify email address** in the message Cloudflare sends to that inbox. Do not turn on Email Routing for `vadaradar.com` if another provider handles its inbound mail; you only need the destination address. On the Workers Free plan, Email Sending delivers only to verified destination addresses, and those sends are free (they do not count toward daily or monthly quotas).
3. **Set the recipient on the Worker.** In the dashboard open the `vada-radar` Worker > **Settings** > **Variables and Secrets** > **Add**, choose **Secret**, set the name to `VADA_REPORT_EMAIL` and the value to your verified PurelyMail address. Or run `npx wrangler secret put VADA_REPORT_EMAIL` from the repo folder. The address stays out of the repo and is never shown on the site.
4. **Optional: change the sender.** Alerts come from `Vada Radar <reports@vadaradar.com>` by default. Set the Worker text variable `VADA_REPORT_FROM` to another address on an onboarded domain if you want a different or fun internal name (for example `mirchi@vadaradar.com`). Cloudflare lets you send from any address on the onboarded domain; the address needs no mailbox. Replies go to `VADA_REPORT_EMAIL` (Reply-To).
5. **Test it.** Send a report from the live site and check the PurelyMail inbox. While testing, `npx wrangler tail` shows log lines; a failed email logs `Report email failed: <code>`. Common codes: `E_SENDER_DOMAIN_NOT_AVAILABLE` (domain not onboarded for sending), `E_RECIPIENT_PLAN_RESTRICTED` (destination not verified) and `E_EMAIL_SENDING_NOT_READY` (DNS still propagating).

To get a webhook instead (or as well), set `VADA_REPORT_WEBHOOK` to any URL that accepts a JSON POST. Each alert has `text` and `content` fields for chat incoming webhooks (Discord uses `content`, Slack uses `text`) plus the report fields.

### Bun server (local SQLite)

List and edit everything in the server folder with the same `VADA_DB` value as the running server:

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

Run `bun moderate.js` with no arguments for usage. This CLI reads only the local SQLite file, not the live D1 database.

### Live site (Cloudflare D1)

The live reports and pins are in D1. Run SQL with Wrangler from the repo folder (use `npx wrangler` or `bun x wrangler`):

```bash
npx wrangler d1 execute vada-radar --remote --command "SELECT r.id, r.stall_id, r.body, COUNT(p.voter_id) AS reports FROM reviews r LEFT JOIN review_reports p ON p.review_id = r.id GROUP BY r.id ORDER BY reports DESC, r.updated_at DESC"
```

Useful commands:

| Task | SQL |
| --- | --- |
| Reviews with report counts | `SELECT r.id, r.stall_id, r.name, r.body, COUNT(p.voter_id) AS reports FROM reviews r LEFT JOIN review_reports p ON p.review_id = r.id GROUP BY r.id ORDER BY reports DESC, r.updated_at DESC` |
| Delete a review and its reports | `DELETE FROM review_reports WHERE review_id = <id>` then `DELETE FROM reviews WHERE id = <id>` |
| Stall reports | `SELECT stall_id, reason, details, created_at FROM stall_reports ORDER BY created_at DESC` |
| Clear stall reports | `DELETE FROM stall_reports WHERE stall_id = '<stallId>'` |
| Pins with votes and reports | `SELECT p.id, p.name, p.area, p.added_by, (SELECT COUNT(*) FROM community_pin_votes v WHERE v.pin_id = p.id) AS votes, (SELECT COUNT(*) FROM community_pin_reports r WHERE r.pin_id = p.id) AS reports FROM community_pins p ORDER BY votes DESC, p.created_at DESC` |
| Pin reports | `SELECT pin_id, reason, details, created_at FROM community_pin_reports ORDER BY created_at DESC` |
| Delete a pin, its votes and reports | `DELETE FROM community_pin_votes WHERE pin_id = '<pinId>'` then `DELETE FROM community_pin_reports WHERE pin_id = '<pinId>'` then `DELETE FROM community_pins WHERE id = '<pinId>'` |
| Clear pin reports | `DELETE FROM community_pin_reports WHERE pin_id = '<pinId>'` |

`created_at` values are milliseconds since 1970; wrap them with `datetime(created_at / 1000, 'unixepoch')` to read them as times. Put each SQL statement inside the `--command "..."` quotes as shown above.

Report alerts are optional and independent: set `VADA_REPORT_WEBHOOK` for a webhook, `VADA_REPORT_EMAIL` for email, or both. To read report log lines, use `wrangler tail` or turn on Workers Logs in the Cloudflare dashboard.

## Files

| File | Role |
| --- | --- |
| `worker.js` | Cloudflare Worker: static assets fallback + `/api/rankings`, `/api/vote`, `/api/review`, `/api/review/report`, `/api/stall-report`, `/api/pins`, `/api/pins/vote`, `/api/pin-report` on D1; sends webhook and email report alerts when configured |
| `catalog.js` | Curated stall ids, names, tags and map bounds for `worker.js` (mirrors `data.js`) |
| `migrations/` | D1 schema migrations (`0001_init.sql`) |
| `server.js` | Bun local server: static files + the same API on SQLite |
| `moderate.js` | Operator CLI to list reviews, stall reports and pins, remove reviews and pins, and clear reports (local SQLite) |
| `index.html`, `styles.css`, `app.js` | Map page |
| `rankings.html`, `rankings.css`, `rankings.js` | Live ranking page |
| `data.js` | Shared stall data and best-part tags (used by browser, Bun server and CLI) |
| `robots.txt`, `sitemap.xml` | Crawl rules and the list of indexable pages for search engines |
| `manifest.webmanifest`, `assets/icons/` | Home-screen app info and PNG icons rendered from `assets/icons/icon.svg` (iOS and Android) |
| `assets/` | Fonts, Leaflet, favicons and icons (all local; only map tiles come from OpenStreetMap). `assets/favicon.svg` and the 32 px and 16 px PNG tab icons use the same vada pav glyph as `assets/icons/icon.svg`; update them together |
| `wrangler.jsonc`, `.assetsignore` | Cloudflare Worker config (static assets + D1 binding) and upload exclusions |

Share links use `/?stall=<id>` for a curated stall or `/?pin=<pinId>` for a shared community pin (legacy local pins still use `/?pin=<code>`); the map opens with that spot selected. Rankings links accept `rankings.html?stall=<id>` (or `/rankings?stall=<id>`) and open that stall's review dialog once the live tally is running. Both footers hide the home-screen note when the site already runs as an installed app.

Community pins are shared through the running API (`server.js` locally, `worker.js` on Cloudflare). If the pin API is offline, new pins fall back to this browser's `localStorage` and are marked as local-only; pins saved earlier in a browser stay visible as local-only next to shared pins. Community pins are not part of the stall ranking.
