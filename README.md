# VADA RADAR

A fun Mumbai vada pav locator and the live **People's Ranking** board.

- **Map page** (`index.html`): 33 hand-picked stalls, landmarks, GPS nearest-stall, search, and your own community pins saved in this browser. The pin picker has + / − and reset controls (plus wheel and pinch zoom) so you can mark an exact spot without location access.
- **Rankings page** (`rankings.html`): live votes ("vouches"), best-part highlights (the vada, crust, dry garlic chutney, green chutney, sweet chutney, paisa vasool), and short reviews. Pick as many best-part tags as fit — no two-tag limit.

## Try it online

The map is live on GitHub Pages at <https://spatel9201.github.io/vada-radar/>. GitHub Pages only serves static files, so the rankings page at <https://spatel9201.github.io/vada-radar/rankings.html> shows "The live tally is offline." Run the server below for the full map and live rankings.

## Run it

Needs [Bun](https://bun.sh) (tested on 1.4) — no npm packages.

```bash
git clone https://github.com/spatel9201/vada-radar.git
cd vada-radar
bun server.js
```

Open <http://127.0.0.1:4173/> for the map and <http://127.0.0.1:4173/rankings> for the live board.

The rankings need this server because counts live in SQLite. If you upload only the static files to a static host, the map still works and the rankings page shows a clear "needs the live server" notice instead of fake numbers.

### Settings (environment variables)

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `4173` | Port to listen on |
| `HOST` | `127.0.0.1` | Interface to bind. Use `0.0.0.0` (or put it behind a reverse proxy) to take it live |
| `VADA_DB` | `vada-radar.sqlite` | SQLite file, relative to where you start the server. `:memory:` makes a throwaway tally |
| `VADA_SALT` | generated | Stable salt for network hashes. If unset, one random salt is generated and kept in the database |
| `TRUST_PROXY` | off | Set to `1` behind a reverse proxy to read the client IP from `X-Forwarded-For` (and HTTPS from `X-Forwarded-Proto`) |

If you expose the server to the internet, run it behind HTTPS (for example a reverse proxy) so the voter cookie gets its `Secure` flag, and back up the `.sqlite` file (plus `-wal`/`-shm` while it is running).

## What is public

Static file serving is an allowlist: only the seven site files (`index.html`, `rankings.html`, `styles.css`, `rankings.css`, `app.js`, `rankings.js`, `data.js`) and known web assets under `assets/` can be fetched. `server.js`, `moderate.js`, the database, docs and dotfiles return 404. `/rankings/` redirects to `/rankings` so relative assets load.

## How the tally stays fair

- **Server-counted.** The browser never sends a count. Counts are added and returned by `server.js` from SQLite.
- **One vouch per stall per device.** A random token lives in an `HttpOnly`, `SameSite=Lax` cookie; the database stores only its SHA-256 hash. Re-vouching edits the same row. One review per stall per device too (edit or delete it anytime).
- **Best-part highlights count people, not clicks.** Pick any number of best parts; a voter who picks the same tag in both a vouch and a review counts once for that tag.
- **Daily per-network caps.** One network can add at most 20 new devices, 60 new vouches and 20 new reviews per 24 hours. IPv6 addresses are grouped by `/64` prefix so rotating the lower bits does not reset the quota.
- **Short-term rate limits.** 60 vouch writes and 12 review writes per network per 10 minutes; 30 review reports per network per day. Writes must come from the same origin.
- **Clean input, clean output.** Names are optional (max 24 chars), reviews are 4–280 chars and cannot contain links (`http://`, `https://`, `www.`). Reviews and names are stored as plain text and escaped on render, never treated as HTML.
- **Honest limits.** No system is perfect: someone with many devices across many networks could still stuff the ballot. These checks stop casual spam and keep the board honest enough for Mumbai food gossip. This is a fun poll, not a scientific survey.

To change the limits, edit `LIMITS` at the top of `server.js`.

## Moderation

Every review written by someone else has a **Report** button. Reports do not auto-hide a review (so nobody can silence a rival with one click). They are stored for the operator, who can review and remove them from the server folder:

```bash
bun moderate.js list            # all reviews, most reported first
bun moderate.js remove <id>     # delete a review and its reports
```

Use the same `VADA_DB` value as the running server. Run `bun moderate.js` with no arguments for usage.

## Files

| File | Role |
| --- | --- |
| `server.js` | Bun static server + SQLite + `/api/rankings`, `/api/vote`, `/api/review`, `/api/review/report` |
| `moderate.js` | Operator CLI to list and remove reviews |
| `index.html`, `styles.css`, `app.js` | Map page |
| `rankings.html`, `rankings.css`, `rankings.js` | Live ranking page |
| `data.js` | Shared stall data and best-part tags (used by browser and server) |
| `assets/` | Fonts, Leaflet, favicon (all local; only map tiles come from OpenStreetMap) |

Community pins are local to each browser (`localStorage`) and are not part of the ranking.
