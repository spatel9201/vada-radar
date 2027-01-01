/* ==========================================================================
   VADA RADAR — server (Bun + SQLite)
   Serves the static site and the live rankings API.

   Run:  bun server.js
   Optional env:
     PORT=4173            port to listen on
     HOST=127.0.0.1       interface to bind
     VADA_DB=vada-radar.sqlite   SQLite file (":memory:" for a throwaway tally)
     TRUST_PROXY=1        read the client IP from X-Forwarded-For
     VADA_SALT=<hex>      stable salt for IP hashes across restarts
     VADA_REPORT_WEBHOOK=<url>  optional webhook URL for new report alerts

   Integrity model
   - Every vouch/review write needs a voter token in an HttpOnly cookie.
     The database stores only a SHA-256 hash of that token.
   - Votes are keyed (voter, stall), so one device gets one vouch per stall.
     Re-vouching edits the same row; it never adds a second vote.
   - The database is the source of truth. The client never sends a count.
   - Voters, new vouches and new reviews from one network are capped each
     day (IPv6 addresses are grouped by /64 prefix), and writes are
     rate-limited per network. Clearing cookies does not give unlimited votes.
   - Reviews are one per stall per voter, length-limited, link-free and
     stored server-side. They render as text, never as HTML.
   - Readers can report a review. Reported reviews stay up until the
     operator removes them with `bun moderate.js remove <id>`.
   - Readers can report a problem with a curated stall (closed, moved,
     wrong timings, wrong details, other). Reports are kept for the
     operator to check with `bun moderate.js reports`.
   - Community pins are shared. Anyone can add a pin, give one "Good spot"
     vote per pin, report a pin, or remove a pin they created. Three Good
     spot votes mark a pin as a Community pick.
   - No emails, accounts or location data are collected for rankings.
   ========================================================================== */

import { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir);
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || "127.0.0.1";
const DB_ENV = process.env.VADA_DB || "vada-radar.sqlite";
const DB_FILE = DB_ENV === ":memory:" ? ":memory:" : path.resolve(process.cwd(), DB_ENV);
const TRUST_PROXY = process.env.TRUST_PROXY === "1";
const REPORT_WEBHOOK = (process.env.VADA_REPORT_WEBHOOK || "").trim();

const DAY_MS = 24 * 60 * 60 * 1000;
const LIMITS = {
  newVotersPerIp: { limit: 20, windowMs: DAY_MS },
  newVotesPerIp: { limit: 60, windowMs: DAY_MS },
  newReviewsPerIp: { limit: 20, windowMs: DAY_MS },
  newPinsPerIp: { limit: 10, windowMs: DAY_MS },
  newPinVotesPerIp: { limit: 60, windowMs: DAY_MS },
  voteWrites: { limit: 60, windowMs: 10 * 60 * 1000 },
  reviewWrites: { limit: 12, windowMs: 10 * 60 * 1000 },
  pinWrites: { limit: 12, windowMs: 10 * 60 * 1000 },
  pinVotes: { limit: 60, windowMs: 10 * 60 * 1000 },
  reviewReports: { limit: 30, windowMs: DAY_MS },
  stallReports: { limit: 20, windowMs: DAY_MS },
  pinReports: { limit: 20, windowMs: DAY_MS }
};

const MAX_NAME = 24;
const MAX_REVIEW = 280;
const MIN_REVIEW = 4;
const MAX_REPORT_DETAILS = 200;
const REPORT_REASONS = new Set(["closed", "moved", "timings", "details", "other"]);
const PIN_MAX_NAME = 48;
const PIN_MAX_AREA = 64;
const PIN_MAX_NOTE = 140;
const PIN_MAX_BY = 24;
const PIN_PICK_MIN = 3;
const MAX_BODY_BYTES = 8192;
const COOKIE_NAME = "vr_voter";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/* ---------- Curated data: single source of truth is data.js ---------- */
const dataSource = await Bun.file(path.join(ROOT, "data.js")).text();
const sandbox = {};
new Function("window", dataSource)(sandbox);
const DATA = sandbox.VADA_DATA;
if (!DATA || !Array.isArray(DATA.stalls)) {
  throw new Error("data.js did not expose VADA_DATA.stalls");
}
const CURATED = DATA.stalls;
const STALL_BY_ID = new Map(CURATED.map((s) => [s.id, s]));
const STALL_IDS = new Set(CURATED.map((s) => s.id));
const TAG_LIST = Array.isArray(DATA.rankTags) ? DATA.rankTags.map((t) => t.id) : [];
const TAG_IDS = new Set(TAG_LIST);

/* ---------- Database ---------- */
const db = new Database(DB_FILE, { create: true });
if (DB_FILE !== ":memory:") {
  try {
    db.exec("PRAGMA journal_mode = WAL;");
  } catch (err) {
    console.warn("Could not enable WAL mode:", err.message);
  }
}
db.exec(`
  CREATE TABLE IF NOT EXISTS voters (
    id TEXT PRIMARY KEY,
    ip_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_voters_ip_created ON voters (ip_hash, created_at);

  CREATE TABLE IF NOT EXISTS votes (
    voter_id TEXT NOT NULL,
    stall_id TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    ip_hash TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (voter_id, stall_id)
  );
  CREATE INDEX IF NOT EXISTS idx_votes_stall ON votes (stall_id);

  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    voter_id TEXT NOT NULL,
    stall_id TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    ip_hash TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (voter_id, stall_id)
  );
  CREATE INDEX IF NOT EXISTS idx_reviews_stall_updated ON reviews (stall_id, updated_at DESC);

  CREATE TABLE IF NOT EXISTS review_reports (
    review_id INTEGER NOT NULL,
    voter_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (review_id, voter_id)
  );
  CREATE INDEX IF NOT EXISTS idx_review_reports_review ON review_reports (review_id);

  CREATE TABLE IF NOT EXISTS stall_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stall_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    voter_id TEXT NOT NULL,
    ip_hash TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    UNIQUE (stall_id, voter_id)
  );
  CREATE INDEX IF NOT EXISTS idx_stall_reports_stall ON stall_reports (stall_id);

  CREATE TABLE IF NOT EXISTS community_pins (
    id TEXT PRIMARY KEY,
    voter_id TEXT NOT NULL,
    name TEXT NOT NULL,
    area TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    added_by TEXT NOT NULL DEFAULT '',
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    ip_hash TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_community_pins_created ON community_pins (created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_community_pins_ip_created ON community_pins (ip_hash, created_at);

  CREATE TABLE IF NOT EXISTS community_pin_votes (
    pin_id TEXT NOT NULL,
    voter_id TEXT NOT NULL,
    ip_hash TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    PRIMARY KEY (pin_id, voter_id)
  );
  CREATE INDEX IF NOT EXISTS idx_community_pin_votes_pin ON community_pin_votes (pin_id);
  CREATE INDEX IF NOT EXISTS idx_community_pin_votes_ip_created ON community_pin_votes (ip_hash, created_at);

  CREATE TABLE IF NOT EXISTS community_pin_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pin_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    voter_id TEXT NOT NULL,
    ip_hash TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    UNIQUE (pin_id, voter_id)
  );
  CREATE INDEX IF NOT EXISTS idx_community_pin_reports_pin ON community_pin_reports (pin_id);

  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

/* Database files from an earlier build may lack the daily-quota ip_hash columns. */
function ensureColumn(table, column, ddl) {
  const cols = db.query("PRAGMA table_info(" + table + ")").all();
  if (!cols.some((c) => c.name === column)) db.exec("ALTER TABLE " + table + " ADD COLUMN " + ddl);
}
ensureColumn("votes", "ip_hash", "ip_hash TEXT NOT NULL DEFAULT ''");
ensureColumn("reviews", "ip_hash", "ip_hash TEXT NOT NULL DEFAULT ''");
/* Indexes on ip_hash come after ensureColumn so older database files upgrade cleanly. */
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_votes_ip_created ON votes (ip_hash, created_at);
  CREATE INDEX IF NOT EXISTS idx_reviews_ip_created ON reviews (ip_hash, created_at);
`);

/* The IP salt must survive restarts, otherwise restarting the server would
   reset each network's daily new-voter quota. Keep one random salt in the DB
   unless the operator provides VADA_SALT. */
let IP_SALT = process.env.VADA_SALT || "";
if (!IP_SALT) {
  const qMetaSalt = db.query("SELECT value FROM meta WHERE key = 'ip_salt'");
  const existingSalt = qMetaSalt.get();
  if (existingSalt && /^[a-f0-9]{32,}$/.test(existingSalt.value)) {
    IP_SALT = existingSalt.value;
  } else {
    IP_SALT = randomBytes(16).toString("hex");
    db.query("INSERT INTO meta (key, value) VALUES ('ip_salt', ?) ON CONFLICT(key) DO NOTHING").run(
      IP_SALT
    );
  }
}

const qVoterById = db.query("SELECT id, ip_hash FROM voters WHERE id = ?");
const qVoterCountByIp = db.query(
  "SELECT COUNT(*) AS n FROM voters WHERE ip_hash = ? AND created_at > ?"
);
const qInsertVoter = db.query("INSERT INTO voters (id, ip_hash, created_at) VALUES (?, ?, ?)");
const qVoteByVoterStall = db.query("SELECT 1 AS found FROM votes WHERE voter_id = ? AND stall_id = ?");
const qReviewByVoterStall = db.query("SELECT id FROM reviews WHERE voter_id = ? AND stall_id = ?");
const qVoteCountByIp = db.query("SELECT COUNT(*) AS n FROM votes WHERE ip_hash = ? AND created_at > ?");
const qReviewCountByIp = db.query("SELECT COUNT(*) AS n FROM reviews WHERE ip_hash = ? AND created_at > ?");
const qUpsertVote = db.query(`
  INSERT INTO votes (voter_id, stall_id, tags, ip_hash, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT(voter_id, stall_id) DO UPDATE SET tags = excluded.tags, updated_at = excluded.updated_at
`);
const qDeleteVote = db.query("DELETE FROM votes WHERE voter_id = ? AND stall_id = ?");
const qAllVotes = db.query("SELECT voter_id, stall_id, tags, created_at, updated_at FROM votes");
const qUpsertReview = db.query(`
  INSERT INTO reviews (voter_id, stall_id, name, body, tags, ip_hash, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(voter_id, stall_id) DO UPDATE SET
    name = excluded.name, body = excluded.body, tags = excluded.tags, updated_at = excluded.updated_at
`);
const qDeleteReview = db.query("DELETE FROM reviews WHERE voter_id = ? AND stall_id = ?");
const qAllReviews = db.query(`
  SELECT id, voter_id, stall_id, name, body, tags, created_at, updated_at
  FROM reviews
  ORDER BY updated_at DESC, id DESC
`);
const qReviewById = db.query("SELECT id, voter_id, stall_id FROM reviews WHERE id = ?");
const qInsertReport = db.query(
  "INSERT OR IGNORE INTO review_reports (review_id, voter_id, created_at) VALUES (?, ?, ?)"
);
const qInsertStallReport = db.query(
  "INSERT OR IGNORE INTO stall_reports (stall_id, reason, details, voter_id, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)"
);
const qPinById = db.query("SELECT id, voter_id, name FROM community_pins WHERE id = ?");
const qPinCountByIp = db.query("SELECT COUNT(*) AS n FROM community_pins WHERE ip_hash = ? AND created_at > ?");
const qPinVoteCountByIp = db.query(
  "SELECT COUNT(*) AS n FROM community_pin_votes WHERE ip_hash = ? AND created_at > ?"
);
const qPinVoteByVoterPin = db.query(
  "SELECT 1 AS found FROM community_pin_votes WHERE pin_id = ? AND voter_id = ?"
);
const qInsertPin = db.query(
  "INSERT INTO community_pins (id, voter_id, name, area, note, added_by, lat, lng, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
);
const qDeletePin = db.query("DELETE FROM community_pins WHERE id = ?");
const qDeletePinVotes = db.query("DELETE FROM community_pin_votes WHERE pin_id = ?");
const qDeletePinReports = db.query("DELETE FROM community_pin_reports WHERE pin_id = ?");
const qAllPins = db.query(
  "SELECT id, voter_id, name, area, note, added_by, lat, lng, created_at FROM community_pins ORDER BY created_at DESC, id DESC LIMIT 500"
);
const qInsertPinVote = db.query(
  "INSERT OR IGNORE INTO community_pin_votes (pin_id, voter_id, ip_hash, created_at) VALUES (?, ?, ?, ?)"
);
const qDeletePinVote = db.query("DELETE FROM community_pin_votes WHERE pin_id = ? AND voter_id = ?");
const qPinVoteCounts = db.query("SELECT pin_id, COUNT(*) AS n FROM community_pin_votes GROUP BY pin_id");
const qMyPinVotes = db.query("SELECT pin_id FROM community_pin_votes WHERE voter_id = ?");
const qInsertPinReport = db.query(
  "INSERT OR IGNORE INTO community_pin_reports (pin_id, reason, details, voter_id, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)"
);

/* ---------- Helpers ---------- */
function sha256(value) {
  return createHash("sha256").update(String(value)).digest("hex");
}

function hashToken(token) {
  return sha256(token);
}

/* Group IPv6 clients by their /64 prefix, so rotating the lower bits of an
   address does not hand out a fresh daily quota. IPv4 stays exact. */
function ipBucket(ip) {
  let value = String(ip || "unknown").trim().toLowerCase();
  const zone = value.indexOf("%");
  if (zone !== -1) value = value.slice(0, zone);
  if (value.startsWith("::ffff:") && value.indexOf(".") !== -1) value = value.slice(7);
  if (value.indexOf(".") !== -1) {
    const dotted = value.replace(/^\[|\]$/g, "");
    const colon = dotted.lastIndexOf(":");
    return colon === -1 ? dotted : dotted.slice(0, colon);
  }
  if (value.indexOf(":") === -1) return value;
  const bare = value.replace(/^\[|\]$/g, "");
  const halves = bare.split("::");
  if (halves.length === 1) return bare.split(":").slice(0, 4).join(":") + "::/64";
  if (halves.length > 2) return bare;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves[1] ? halves[1].split(":") : [];
  const fill = Math.max(0, 8 - head.length - tail.length);
  const groups = head.concat(new Array(fill).fill("0")).concat(tail);
  return groups.slice(0, 4).join(":") + "::/64";
}

function hashIp(ip) {
  return sha256(IP_SALT + ":" + ipBucket(ip));
}

function cleanText(value) {
  return String(value == null ? "" : value)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseTags(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id) => typeof id === "string" && TAG_IDS.has(id));
  } catch (err) {
    return [];
  }
}

function normalizeTags(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) return null;
  const out = [];
  for (const tag of value) {
    if (typeof tag !== "string" || !TAG_IDS.has(tag)) return null;
    if (!out.includes(tag)) out.push(tag);
  }
  return out;
}

function inMapBounds(lat, lng) {
  const b = DATA.bounds;
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= b.south &&
    lat <= b.north &&
    lng >= b.west &&
    lng <= b.east
  );
}

function roundCoord(value) {
  return Math.round(value * 1e5) / 1e5;
}

function cleanPinFields(body) {
  const name = cleanText(body.name);
  const area = cleanText(body.area);
  const note = cleanText(body.note);
  const addedBy = cleanText(body.addedBy);
  if (!name) return { error: "Give this stall a name." };
  if (name.length > PIN_MAX_NAME) return { error: "Keep the name to " + PIN_MAX_NAME + " characters or less." };
  if (!area) return { error: "Add the area or nearest landmark." };
  if (area.length > PIN_MAX_AREA) return { error: "Keep the area to " + PIN_MAX_AREA + " characters or less." };
  if (note.length > PIN_MAX_NOTE) return { error: "Keep it short: " + PIN_MAX_NOTE + " characters or less." };
  if (addedBy.length > PIN_MAX_BY) return { error: "Keep your name to " + PIN_MAX_BY + " characters or less." };
  if (/(https?:\/\/|www\.)/i.test([name, area, note, addedBy].join(" "))) {
    return { error: "Links are not allowed in pins." };
  }
  const latRaw = Number(body.lat);
  const lngRaw = Number(body.lng);
  if (!Number.isFinite(latRaw) || !Number.isFinite(lngRaw)) return { error: "Drop a pin on the map." };
  const lat = roundCoord(latRaw);
  const lng = roundCoord(lngRaw);
  if (!inMapBounds(lat, lng)) return { error: "That spot is outside Mumbai & MMR." };
  return { name, area, note, addedBy, lat, lng };
}

function json(data, status = 200, extraHeaders = {}) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex",
    ...extraHeaders
  };
  return new Response(JSON.stringify(data), { status, headers });
}

function jsonError(status, message, extraHeaders = {}) {
  return json({ ok: false, error: message }, status, extraHeaders);
}

/* Optional alert for the operator. Fire-and-forget so a slow or broken
   webhook never blocks a reader's report. */
function notifyReport(payload) {
  if (!REPORT_WEBHOOK) return;
  const stallName = STALL_BY_ID.get(payload.stallId) ? STALL_BY_ID.get(payload.stallId).name : payload.stallId;
  const message =
    payload.type === "stall"
      ? `Vada Radar stall report: ${stallName} (${payload.stallId}) \u2014 ${payload.reason}` +
        (payload.details ? ` \u2014 ${payload.details}` : "")
      : payload.type === "pin"
        ? `Vada Radar pin report: ${payload.pinName || payload.pinId} (${payload.pinId}) \u2014 ${payload.reason}` +
          (payload.details ? ` \u2014 ${payload.details}` : "")
        : `Vada Radar review report: review #${payload.reviewId} (stall: ${payload.stallId})`;
  const opts = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: message, content: message, ...payload })
  };
  if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) opts.signal = AbortSignal.timeout(5000);
  fetch(REPORT_WEBHOOK, opts).catch((err) => {
    console.warn("Report webhook failed:", err && err.message ? err.message : err);
  });
}

function getCookie(req, name) {
  const raw = req.headers.get("cookie");
  if (!raw) return "";
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const value = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch (err) {
      return "";
    }
  }
  return "";
}

function isSecureRequest(req) {
  if (new URL(req.url).protocol === "https:") return true;
  return TRUST_PROXY && req.headers.get("x-forwarded-proto") === "https";
}

function voterCookie(token, secure) {
  return `${COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}${
    secure ? "; Secure" : ""
  }`;
}

function sameOrigin(req) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    const host = req.headers.get("host") || "";
    return new URL(origin).host === host;
  } catch (err) {
    return false;
  }
}

function clientIp(req, srv) {
  if (TRUST_PROXY) {
    const forwarded = req.headers.get("x-forwarded-for");
    if (forwarded) {
      const first = forwarded.split(",")[0].trim();
      if (first) return first;
    }
  }
  try {
    const info = srv.requestIP(req);
    if (info && info.address) return info.address;
  } catch (err) {
    /* fall through */
  }
  return "unknown";
}

/* In-memory write rate limiter, keyed by IP hash. */
const writeBuckets = new Map();

function allowWrite(scope, ipHash, limit, windowMs) {
  const now = Date.now();
  const key = scope + ":" + ipHash;
  const recent = (writeBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= limit) {
    writeBuckets.set(key, recent);
    return false;
  }
  recent.push(now);
  writeBuckets.set(key, recent);
  if (writeBuckets.size > 5000) {
    for (const [bucketKey, stamps] of writeBuckets) {
      if (!stamps.some((ts) => now - ts < windowMs)) writeBuckets.delete(bucketKey);
    }
  }
  return true;
}

/* Existing voter from the cookie, or null. Never creates a row. */
function getVoter(req) {
  const token = getCookie(req, COOKIE_NAME);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  return qVoterById.get(hashToken(token)) || null;
}

/* Existing voter, or a new one if this network has daily quota left. */
function getOrCreateVoter(req, ipHash) {
  const existing = getVoter(req);
  if (existing) return { voter: existing, newToken: null };

  const now = Date.now();
  const since = now - LIMITS.newVotersPerIp.windowMs;
  const row = qVoterCountByIp.get(ipHash, since);
  if (row && row.n >= LIMITS.newVotersPerIp.limit) {
    return { error: "This network has added a lot of new vada voters today. Try again tomorrow." };
  }

  const token = randomBytes(32).toString("hex");
  const id = hashToken(token);
  qInsertVoter.run(id, ipHash, now);
  return { voter: { id, ip_hash: ipHash }, newToken: token };
}

function dailyCount(query, ipHash, cfg) {
  const row = query.get(ipHash, Date.now() - cfg.windowMs);
  return (row && row.n) || 0;
}

function buildSnapshot(voterId) {
  const byStall = new Map();
  for (const spot of CURATED) {
    byStall.set(spot.id, {
      id: spot.id,
      votes: 0,
      tagVoters: Object.create(null),
      reviewCount: 0,
      reviews: []
    });
  }
  const you = { votes: {}, reviews: {} };
  let totalVotes = 0;
  let totalReviews = 0;

  for (const row of qAllVotes.all()) {
    const stat = byStall.get(row.stall_id);
    if (!stat) continue;
    const tags = parseTags(row.tags);
    stat.votes += 1;
    totalVotes += 1;
    for (const tag of tags) {
      if (!stat.tagVoters[tag]) stat.tagVoters[tag] = new Set();
      stat.tagVoters[tag].add(row.voter_id);
    }
    if (voterId && row.voter_id === voterId) you.votes[row.stall_id] = tags;
  }

  for (const row of qAllReviews.all()) {
    const stat = byStall.get(row.stall_id);
    if (!stat) continue;
    const tags = parseTags(row.tags);
    const mine = !!(voterId && row.voter_id === voterId);
    stat.reviewCount += 1;
    totalReviews += 1;
    /* Best-part picks count people, not clicks: a voter who picks the same
       tag in both a vouch and a review is counted once for that tag. */
    for (const tag of tags) {
      if (!stat.tagVoters[tag]) stat.tagVoters[tag] = new Set();
      stat.tagVoters[tag].add(row.voter_id);
    }
    if (stat.reviews.length < 60) {
      stat.reviews.push({
        id: row.id,
        name: row.name,
        body: row.body,
        tags,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        isYours: mine
      });
    }
    if (mine) {
      you.reviews[row.stall_id] = {
        name: row.name,
        body: row.body,
        tags,
        updatedAt: row.updated_at
      };
    }
  }

  const stalls = [];
  for (const stat of byStall.values()) {
    const tags = Object.keys(stat.tagVoters)
      .map((id) => ({ id, count: stat.tagVoters[id].size }))
      .sort((a, b) => b.count - a.count || TAG_LIST.indexOf(a.id) - TAG_LIST.indexOf(b.id));
    stalls.push({
      id: stat.id,
      votes: stat.votes,
      tags,
      reviewCount: stat.reviewCount,
      reviews: stat.reviews
    });
  }

  return { ok: true, updatedAt: Date.now(), totalVotes, totalReviews, stalls, you };
}

function buildPinsSnapshot(voterId) {
  const counts = new Map();
  for (const row of qPinVoteCounts.all()) counts.set(row.pin_id, row.n);
  const myVotes = new Set();
  if (voterId) {
    for (const row of qMyPinVotes.all(voterId)) myVotes.add(row.pin_id);
  }
  const pins = [];
  for (const row of qAllPins.all()) {
    const votes = counts.get(row.id) || 0;
    pins.push({
      id: row.id,
      name: row.name,
      area: row.area,
      note: row.note,
      addedBy: row.added_by,
      lat: row.lat,
      lng: row.lng,
      votes,
      isPick: votes >= PIN_PICK_MIN,
      isYours: !!(voterId && row.voter_id === voterId),
      youVoted: myVotes.has(row.id),
      addedAt: row.created_at
    });
  }
  return { ok: true, updatedAt: Date.now(), pins, you: { pinVotes: Array.from(myVotes) } };
}

async function readJson(req) {
  const declared = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return { error: "Request too large." };
  let raw = "";
  try {
    /* Read the stream in chunks and stop as soon as it passes the limit,
       so a chunked request without Content-Length cannot balloon memory. */
    if (req.body && typeof req.body.getReader === "function") {
      const reader = req.body.getReader();
      const decoder = new TextDecoder();
      let total = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        total += chunk.value && chunk.value.byteLength ? chunk.value.byteLength : 0;
        if (total > MAX_BODY_BYTES) {
          try {
            await reader.cancel();
          } catch (err) {
            /* stream already closed */
          }
          return { error: "Request too large." };
        }
        raw += decoder.decode(chunk.value, { stream: true });
      }
      raw += decoder.decode();
    } else {
      raw = await req.text();
    }
  } catch (err) {
    return { error: "Invalid request." };
  }
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return { error: "Request too large." };
  try {
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return { error: "Invalid request." };
    }
    return { body };
  } catch (err) {
    return { error: "Invalid request." };
  }
}

/* ---------- API ---------- */
async function handleVotePost(req, srv) {
  const parsed = await readJson(req);
  if (parsed.error) return jsonError(400, parsed.error);
  const body = parsed.body;
  const stallId = typeof body.stallId === "string" ? body.stallId : "";
  if (!STALL_IDS.has(stallId)) return jsonError(400, "Unknown stall.");
  const tags = normalizeTags(body.tags);
  if (!tags) return jsonError(400, "Pick best parts from the list.");

  const ipHash = hashIp(clientIp(req, srv));
  if (!allowWrite("vote", ipHash, LIMITS.voteWrites.limit, LIMITS.voteWrites.windowMs)) {
    return jsonError(429, "Slow down a little. Too many vouch changes. Try again in a few minutes.");
  }
  const existing = getVoter(req);
  const isNewVote = !(existing && qVoteByVoterStall.get(existing.id, stallId));
  if (isNewVote && dailyCount(qVoteCountByIp, ipHash, LIMITS.newVotesPerIp) >= LIMITS.newVotesPerIp.limit) {
    return jsonError(429, "This network has cast a lot of new vouches today. Try again tomorrow.");
  }
  const resolved = existing ? { voter: existing, newToken: null } : getOrCreateVoter(req, ipHash);
  if (resolved.error) return jsonError(429, resolved.error);

  const now = Date.now();
  qUpsertVote.run(resolved.voter.id, stallId, JSON.stringify(tags), ipHash, now, now);
  const headers = {};
  if (resolved.newToken) headers["Set-Cookie"] = voterCookie(resolved.newToken, isSecureRequest(req));
  return json(buildSnapshot(resolved.voter.id), 200, headers);
}

function handleVoteDelete(req, srv, url) {
  const stallId = url.searchParams.get("stallId") || "";
  if (!STALL_IDS.has(stallId)) return jsonError(400, "Unknown stall.");
  const ipHash = hashIp(clientIp(req, srv));
  if (!allowWrite("vote", ipHash, LIMITS.voteWrites.limit, LIMITS.voteWrites.windowMs)) {
    return jsonError(429, "Slow down a little. Too many vouch changes. Try again in a few minutes.");
  }
  const voter = getVoter(req);
  if (voter) qDeleteVote.run(voter.id, stallId);
  return json(buildSnapshot(voter ? voter.id : null));
}

async function handleReviewPost(req, srv) {
  const parsed = await readJson(req);
  if (parsed.error) return jsonError(400, parsed.error);
  const body = parsed.body;
  const stallId = typeof body.stallId === "string" ? body.stallId : "";
  if (!STALL_IDS.has(stallId)) return jsonError(400, "Unknown stall.");
  const tags = normalizeTags(body.tags);
  if (!tags) return jsonError(400, "Pick best parts from the list.");

  const rawName = typeof body.name === "string" ? body.name : "";
  const rawText = typeof body.text === "string" ? body.text : "";
  const name = cleanText(rawName);
  const text = cleanText(rawText);
  if (name.length > MAX_NAME) return jsonError(400, "Keep your name to " + MAX_NAME + " characters or less.");
  if (text.length < MIN_REVIEW) {
    return jsonError(400, "Write a few words about the stall, at least " + MIN_REVIEW + " characters.");
  }
  if (text.length > MAX_REVIEW) return jsonError(400, "Keep reviews to " + MAX_REVIEW + " characters or less.");
  if (/(https?:\/\/|www\.)/i.test(text) || /(https?:\/\/|www\.)/i.test(name)) {
    return jsonError(400, "Links are not allowed in reviews.");
  }

  const ipHash = hashIp(clientIp(req, srv));
  if (!allowWrite("review", ipHash, LIMITS.reviewWrites.limit, LIMITS.reviewWrites.windowMs)) {
    return jsonError(429, "Slow down a little. Too many review changes. Try again in a few minutes.");
  }
  const existing = getVoter(req);
  const isNewReview = !(existing && qReviewByVoterStall.get(existing.id, stallId));
  if (
    isNewReview &&
    dailyCount(qReviewCountByIp, ipHash, LIMITS.newReviewsPerIp) >= LIMITS.newReviewsPerIp.limit
  ) {
    return jsonError(429, "This network has posted a lot of new reviews today. Try again tomorrow.");
  }
  const resolved = existing ? { voter: existing, newToken: null } : getOrCreateVoter(req, ipHash);
  if (resolved.error) return jsonError(429, resolved.error);

  const now = Date.now();
  qUpsertReview.run(resolved.voter.id, stallId, name, text, JSON.stringify(tags), ipHash, now, now);
  const headers = {};
  if (resolved.newToken) headers["Set-Cookie"] = voterCookie(resolved.newToken, isSecureRequest(req));
  return json(buildSnapshot(resolved.voter.id), 200, headers);
}

function handleReviewDelete(req, srv, url) {
  const stallId = url.searchParams.get("stallId") || "";
  if (!STALL_IDS.has(stallId)) return jsonError(400, "Unknown stall.");
  const ipHash = hashIp(clientIp(req, srv));
  if (!allowWrite("review", ipHash, LIMITS.reviewWrites.limit, LIMITS.reviewWrites.windowMs)) {
    return jsonError(429, "Slow down a little. Too many review changes. Try again in a few minutes.");
  }
  const voter = getVoter(req);
  if (voter) qDeleteReview.run(voter.id, stallId);
  return json(buildSnapshot(voter ? voter.id : null));
}

async function handleReviewReport(req, srv) {
  const parsed = await readJson(req);
  if (parsed.error) return jsonError(400, parsed.error);
  const reviewId = Number(parsed.body.reviewId);
  if (!Number.isInteger(reviewId) || reviewId <= 0) return jsonError(400, "Unknown review.");

  const ipHash = hashIp(clientIp(req, srv));
  if (!allowWrite("report", ipHash, LIMITS.reviewReports.limit, LIMITS.reviewReports.windowMs)) {
    return jsonError(429, "Too many reports from this network today. Try again tomorrow.");
  }
  const review = qReviewById.get(reviewId);
  if (!review) return jsonError(404, "That review is no longer there.");

  const existing = getVoter(req);
  if (existing && review.voter_id === existing.id) {
    return jsonError(400, "You cannot report your own review.");
  }
  const resolved = existing ? { voter: existing, newToken: null } : getOrCreateVoter(req, ipHash);
  if (resolved.error) return jsonError(429, resolved.error);

  const reportInfo = qInsertReport.run(reviewId, resolved.voter.id, Date.now());
  if (reportInfo.changes) {
    console.log(`Review report received: review #${reviewId} (stall: ${review.stall_id}). Run bun moderate.js list.`);
    notifyReport({ type: "review", reviewId, stallId: review.stall_id });
  }
  const snap = buildSnapshot(resolved.voter.id);
  snap.reported = reviewId;
  const headers = {};
  if (resolved.newToken) headers["Set-Cookie"] = voterCookie(resolved.newToken, isSecureRequest(req));
  return json(snap, 200, headers);
}

async function handleStallReport(req, srv) {
  const parsed = await readJson(req);
  if (parsed.error) return jsonError(400, parsed.error);
  const body = parsed.body;
  const stallId = typeof body.stallId === "string" ? body.stallId : "";
  if (!STALL_IDS.has(stallId)) return jsonError(400, "Unknown stall.");
  const reason = typeof body.reason === "string" ? body.reason : "";
  if (!REPORT_REASONS.has(reason)) return jsonError(400, "Pick what is wrong with this stall.");
  const details = cleanText(body.details);
  if (details.length > MAX_REPORT_DETAILS) {
    return jsonError(400, "Keep the note to " + MAX_REPORT_DETAILS + " characters or less.");
  }
  if (/(https?:\/\/|www\.)/i.test(details)) {
    return jsonError(400, "Links are not allowed in reports.");
  }

  const ipHash = hashIp(clientIp(req, srv));
  if (!allowWrite("stall-report", ipHash, LIMITS.stallReports.limit, LIMITS.stallReports.windowMs)) {
    return jsonError(429, "Too many reports from this network today. Try again tomorrow.");
  }
  const existing = getVoter(req);
  const resolved = existing ? { voter: existing, newToken: null } : getOrCreateVoter(req, ipHash);
  if (resolved.error) return jsonError(429, resolved.error);

  const info = qInsertStallReport.run(stallId, reason, details, resolved.voter.id, ipHash, Date.now());
  if (info.changes) {
    console.log(`Stall report received: ${stallId} (${reason}). Run bun moderate.js reports.`);
    notifyReport({ type: "stall", stallId, reason, details });
  }
  const headers = {};
  if (resolved.newToken) headers["Set-Cookie"] = voterCookie(resolved.newToken, isSecureRequest(req));
  return json({ ok: true, already: info.changes === 0 }, 200, headers);
}

function handlePinsGet(req) {
  const voter = getVoter(req);
  return json(buildPinsSnapshot(voter ? voter.id : null));
}

async function handlePinPost(req, srv) {
  const parsed = await readJson(req);
  if (parsed.error) return jsonError(400, parsed.error);
  const fields = cleanPinFields(parsed.body);
  if (fields.error) return jsonError(400, fields.error);

  const ipHash = hashIp(clientIp(req, srv));
  if (!allowWrite("pin", ipHash, LIMITS.pinWrites.limit, LIMITS.pinWrites.windowMs)) {
    return jsonError(429, "Slow down a little. Too many new pins. Try again in a few minutes.");
  }
  if (dailyCount(qPinCountByIp, ipHash, LIMITS.newPinsPerIp) >= LIMITS.newPinsPerIp.limit) {
    return jsonError(429, "This network has pinned a lot of new stalls today. Try again tomorrow.");
  }
  const existing = getVoter(req);
  const resolved = existing ? { voter: existing, newToken: null } : getOrCreateVoter(req, ipHash);
  if (resolved.error) return jsonError(429, resolved.error);

  let id = "";
  do {
    id = "c_" + randomBytes(8).toString("hex");
  } while (qPinById.get(id));

  qInsertPin.run(
    id,
    resolved.voter.id,
    fields.name,
    fields.area,
    fields.note,
    fields.addedBy,
    fields.lat,
    fields.lng,
    ipHash,
    Date.now()
  );
  const snap = buildPinsSnapshot(resolved.voter.id);
  snap.created = id;
  const headers = {};
  if (resolved.newToken) headers["Set-Cookie"] = voterCookie(resolved.newToken, isSecureRequest(req));
  return json(snap, 200, headers);
}

function handlePinDelete(req, srv, url) {
  const pinId = url.searchParams.get("pinId") || "";
  if (!pinId) return jsonError(400, "Unknown pin.");
  const ipHash = hashIp(clientIp(req, srv));
  if (!allowWrite("pin", ipHash, LIMITS.pinWrites.limit, LIMITS.pinWrites.windowMs)) {
    return jsonError(429, "Slow down a little. Too many pin changes. Try again in a few minutes.");
  }
  const pin = qPinById.get(pinId);
  if (!pin) return jsonError(404, "That pin is no longer there.");
  const voter = getVoter(req);
  if (!voter || pin.voter_id !== voter.id) {
    return jsonError(403, "You can only remove pins you added.");
  }
  qDeletePinVotes.run(pinId);
  qDeletePinReports.run(pinId);
  qDeletePin.run(pinId);
  return json(buildPinsSnapshot(voter.id));
}

async function handlePinVotePost(req, srv) {
  const parsed = await readJson(req);
  if (parsed.error) return jsonError(400, parsed.error);
  const pinId = typeof parsed.body.pinId === "string" ? parsed.body.pinId : "";
  const pin = pinId ? qPinById.get(pinId) : null;
  if (!pin) return jsonError(404, "That pin is no longer there.");

  const ipHash = hashIp(clientIp(req, srv));
  if (!allowWrite("pin-vote", ipHash, LIMITS.pinVotes.limit, LIMITS.pinVotes.windowMs)) {
    return jsonError(429, "Slow down a little. Too many Good spot votes. Try again in a few minutes.");
  }
  const existing = getVoter(req);
  const isNewVote = !(existing && qPinVoteByVoterPin.get(pinId, existing.id));
  if (
    isNewVote &&
    dailyCount(qPinVoteCountByIp, ipHash, LIMITS.newPinVotesPerIp) >= LIMITS.newPinVotesPerIp.limit
  ) {
    return jsonError(429, "This network has cast a lot of Good spot votes today. Try again tomorrow.");
  }
  const resolved = existing ? { voter: existing, newToken: null } : getOrCreateVoter(req, ipHash);
  if (resolved.error) return jsonError(429, resolved.error);

  qInsertPinVote.run(pinId, resolved.voter.id, ipHash, Date.now());
  const headers = {};
  if (resolved.newToken) headers["Set-Cookie"] = voterCookie(resolved.newToken, isSecureRequest(req));
  return json(buildPinsSnapshot(resolved.voter.id), 200, headers);
}

function handlePinVoteDelete(req, srv, url) {
  const pinId = url.searchParams.get("pinId") || "";
  if (!pinId) return jsonError(400, "Unknown pin.");
  const ipHash = hashIp(clientIp(req, srv));
  if (!allowWrite("pin-vote", ipHash, LIMITS.pinVotes.limit, LIMITS.pinVotes.windowMs)) {
    return jsonError(429, "Slow down a little. Too many Good spot changes. Try again in a few minutes.");
  }
  const voter = getVoter(req);
  if (voter) qDeletePinVote.run(pinId, voter.id);
  return json(buildPinsSnapshot(voter ? voter.id : null));
}

async function handlePinReport(req, srv) {
  const parsed = await readJson(req);
  if (parsed.error) return jsonError(400, parsed.error);
  const body = parsed.body;
  const pinId = typeof body.pinId === "string" ? body.pinId : "";
  const pin = pinId ? qPinById.get(pinId) : null;
  if (!pin) return jsonError(404, "That pin is no longer there.");
  const reason = typeof body.reason === "string" ? body.reason : "";
  if (!REPORT_REASONS.has(reason)) return jsonError(400, "Pick what is wrong with this pin.");
  const details = cleanText(body.details);
  if (details.length > MAX_REPORT_DETAILS) {
    return jsonError(400, "Keep the note to " + MAX_REPORT_DETAILS + " characters or less.");
  }
  if (/(https?:\/\/|www\.)/i.test(details)) {
    return jsonError(400, "Links are not allowed in reports.");
  }

  const ipHash = hashIp(clientIp(req, srv));
  if (!allowWrite("pin-report", ipHash, LIMITS.pinReports.limit, LIMITS.pinReports.windowMs)) {
    return jsonError(429, "Too many reports from this network today. Try again tomorrow.");
  }
  const existing = getVoter(req);
  if (existing && pin.voter_id === existing.id) {
    return jsonError(400, "You cannot report your own pin.");
  }
  const resolved = existing ? { voter: existing, newToken: null } : getOrCreateVoter(req, ipHash);
  if (resolved.error) return jsonError(429, resolved.error);

  const info = qInsertPinReport.run(pinId, reason, details, resolved.voter.id, ipHash, Date.now());
  if (info.changes) {
    console.log(`Pin report received: ${pinId} (${reason}). Run bun moderate.js pin-reports.`);
    notifyReport({ type: "pin", pinId, pinName: pin.name, reason, details });
  }
  const headers = {};
  if (resolved.newToken) headers["Set-Cookie"] = voterCookie(resolved.newToken, isSecureRequest(req));
  return json({ ok: true, already: info.changes === 0 }, 200, headers);
}

async function handleApi(req, srv, url) {
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const method = req.method;

  if (method !== "GET" && method !== "HEAD" && !sameOrigin(req)) {
    return jsonError(403, "Cross-site requests are not allowed.");
  }

  if (pathname === "/api/rankings" && (method === "GET" || method === "HEAD")) {
    const voter = getVoter(req);
    return json(buildSnapshot(voter ? voter.id : null));
  }
  if (pathname === "/api/vote") {
    if (method === "POST") return handleVotePost(req, srv);
    if (method === "DELETE") return handleVoteDelete(req, srv, url);
    return jsonError(405, "Method not allowed.");
  }
  if (pathname === "/api/review") {
    if (method === "POST") return handleReviewPost(req, srv);
    if (method === "DELETE") return handleReviewDelete(req, srv, url);
    return jsonError(405, "Method not allowed.");
  }
  if (pathname === "/api/review/report") {
    if (method === "POST") return handleReviewReport(req, srv);
    return jsonError(405, "Method not allowed.");
  }
  if (pathname === "/api/stall-report") {
    if (method === "POST") return handleStallReport(req, srv);
    return jsonError(405, "Method not allowed.");
  }
  if (pathname === "/api/pins") {
    if (method === "GET" || method === "HEAD") return handlePinsGet(req);
    if (method === "POST") return handlePinPost(req, srv);
    if (method === "DELETE") return handlePinDelete(req, srv, url);
    return jsonError(405, "Method not allowed.");
  }
  if (pathname === "/api/pins/vote") {
    if (method === "POST") return handlePinVotePost(req, srv);
    if (method === "DELETE") return handlePinVoteDelete(req, srv, url);
    return jsonError(405, "Method not allowed.");
  }
  if (pathname === "/api/pin-report") {
    if (method === "POST") return handlePinReport(req, srv);
    return jsonError(405, "Method not allowed.");
  }
  return jsonError(404, "Unknown API route.");
}

/* ---------- Static files ---------- */
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2"
};
const NO_STORE = new Set([".html", ".css", ".js", ".json", ".webmanifest"]);

/* Static serving is an allowlist: only these exact site files and files under
   /assets/ with a known web extension can ever be fetched. Server code, the
   database, notes, dotfiles and anything else stay private even if the URL
   is odd (double slashes, trailing slash, encoded slashes, NTFS streams). */
const PUBLIC_FILES = new Set([
  "/index.html",
  "/rankings.html",
  "/manifest.webmanifest",
  "/styles.css",
  "/rankings.css",
  "/app.js",
  "/rankings.js",
  "/data.js",
  "/robots.txt",
  "/sitemap.xml"
]);
const PUBLIC_ASSET_EXTS = new Set([".css", ".js", ".svg", ".png", ".ico", ".woff2"]);

function textResponse(status, text) {
  return new Response(text, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

async function serveStatic(req, url) {
  if (req.method !== "GET" && req.method !== "HEAD") return textResponse(405, "Method not allowed");

  /* /rankings/ breaks relative asset URLs, so send it to the canonical path. */
  if (url.pathname === "/rankings/") {
    return new Response(null, { status: 308, headers: { Location: "/rankings", "Cache-Control": "no-store" } });
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch (err) {
    return textResponse(400, "Bad request");
  }
  /* Reject NUL, backslashes, drive letters and NTFS alternate data streams. */
  if (pathname.includes("\0") || pathname.includes("\\") || pathname.includes(":")) {
    return textResponse(404, "Not found");
  }
  if (pathname === "/" || pathname === "") pathname = "/index.html";
  else if (pathname === "/rankings") pathname = "/rankings.html";

  const isSiteFile = PUBLIC_FILES.has(pathname);
  const ext = path.extname(pathname).toLowerCase();
  const isAsset = pathname.startsWith("/assets/") && PUBLIC_ASSET_EXTS.has(ext);
  if (!isSiteFile && !isAsset) return textResponse(404, "Not found");
  if (pathname.includes("//") || /(^|\/)\.{1,2}(\/|$)/.test(pathname)) return textResponse(404, "Not found");

  const full = path.resolve(ROOT, "." + pathname);
  const relative = path.relative(ROOT, full).split(path.sep).join("/");
  /* The resolved file must sit exactly at the requested relative path. */
  if (relative !== pathname.slice(1)) return textResponse(404, "Not found");
  if (relative.split("/").some((seg) => !seg || seg.startsWith("."))) return textResponse(404, "Not found");
  if (isAsset && !relative.startsWith("assets/")) return textResponse(404, "Not found");

  const file = Bun.file(full);
  let exists = false;
  try {
    exists = await file.exists();
  } catch (err) {
    exists = false;
  }
  if (!exists) return textResponse(404, "Not found");
  let stat;
  try {
    stat = await file.stat();
  } catch (err) {
    return textResponse(404, "Not found");
  }
  if (!stat.isFile()) return textResponse(404, "Not found");

  const headers = {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": NO_STORE.has(ext) ? "no-store" : "public, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin"
  };
  return new Response(req.method === "HEAD" ? null : file, { status: 200, headers });
}

/* ---------- Server ---------- */
Bun.serve({
  port: PORT,
  hostname: HOST,
  async fetch(req, srv) {
    let url;
    try {
      url = new URL(req.url);
    } catch (err) {
      return textResponse(400, "Bad request");
    }
    try {
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        return await handleApi(req, srv, url);
      }
      return await serveStatic(req, url);
    } catch (err) {
      console.error("Request error:", err);
      if (url.pathname.startsWith("/api/")) return jsonError(500, "Something went wrong. Try again.");
      return textResponse(500, "Something went wrong.");
    }
  }
});

console.log(`Vada Radar is running at http://${HOST}:${PORT}`);
console.log(`Rankings database: ${DB_FILE}`);
