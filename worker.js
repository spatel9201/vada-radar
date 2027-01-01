/* ==========================================================================
   VADA RADAR — Cloudflare Worker (static assets + live API on D1)

   Mirrors the API in server.js, with data stored in Cloudflare D1.
   Static files and web assets are served by the ASSETS binding. Requests to
   /api and /api/* run this Worker first.

   Optional env:
     VADA_SALT=<hex>             stable salt for network hashes (default: one
                                 random salt kept in the meta table)
     VADA_REPORT_WEBHOOK=<url>   optional webhook URL for new report alerts
     VADA_REPORT_EMAIL=<address> optional email address for report alerts
                                 (uses the REPORT_EMAIL send_email binding;
                                 Free plan needs a verified destination address)
     VADA_REPORT_FROM=<address>  optional From for report alert emails
                                 (default: Vada Radar <reports@vadaradar.com>)

   Integrity model: same as server.js.
   - Every vouch/review write needs a voter token in an HttpOnly cookie.
     The database stores only a SHA-256 hash of that token.
   - Votes/reviews are keyed (voter, stall), one per device per stall.
   - The database is the source of truth. The client never sends a count.
   - Per-network daily caps and short-term write rate limits (rate_events
     table) apply; IPv6 addresses are grouped by /64 prefix.
   - Community pins: one Good spot vote per pin per device, 3 votes mark a
     Community pick, creators can remove their own pin, readers can report
     pins written by others.
   - No emails, accounts or location data are collected for rankings.
   ========================================================================== */

import { BOUNDS, STALL_IDS, STALL_NAMES, TAG_IDS } from "./catalog.js";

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
const REPORT_REASON_LABELS = {
  closed: "Permanently closed",
  moved: "Moved somewhere else",
  timings: "Wrong timings",
  details: "Wrong details",
  other: "Something else"
};
const REPORT_FROM_DEFAULT = { name: "Vada Radar", email: "reports@vadaradar.com" };
const REPORT_FOOTER = "Reports stay in D1 until you check them. See README > Moderation > Live site for SQL.";
const SITE_URL = "https://vadaradar.com";
const PIN_MAX_NAME = 48;
const PIN_MAX_AREA = 64;
const PIN_MAX_NOTE = 140;
const PIN_MAX_BY = 24;
const PIN_PICK_MIN = 3;
const MAX_BODY_BYTES = 8192;
const COOKIE_NAME = "vr_voter";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/* ---------- Crypto helpers ---------- */
function bytesToHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function randomHex(byteCount) {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

async function sha256Hex(value) {
  const data = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bytesToHex(new Uint8Array(digest));
}

/* The IP salt must survive restarts and isolate changes, otherwise each
   network's daily new-voter quota would reset. Keep one random salt in the
   database unless the operator provides VADA_SALT. */
let saltPromise = null;

async function loadSalt(env) {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'ip_salt'").first();
  if (row && /^[a-f0-9]{32,}$/.test(row.value)) return row.value;
  const fresh = randomHex(16);
  await env.DB.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('ip_salt', ?)").bind(fresh).run();
  const saved = await env.DB.prepare("SELECT value FROM meta WHERE key = 'ip_salt'").first();
  return saved && saved.value ? saved.value : fresh;
}

function getSalt(env) {
  if (env.VADA_SALT) return Promise.resolve(String(env.VADA_SALT));
  if (!saltPromise) {
    saltPromise = loadSalt(env).catch((err) => {
      saltPromise = null;
      throw err;
    });
  }
  return saltPromise;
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

async function hashIp(env, ip) {
  const salt = await getSalt(env);
  return sha256Hex(salt + ":" + ipBucket(ip));
}

function clientIp(req) {
  const direct = req.headers.get("cf-connecting-ip");
  if (direct && direct.trim()) return direct.trim();
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0].trim();
    if (first) return first;
  }
  return "unknown";
}

/* ---------- Input helpers ---------- */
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
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= BOUNDS.south &&
    lat <= BOUNDS.north &&
    lng >= BOUNDS.west &&
    lng <= BOUNDS.east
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

/* ---------- HTTP helpers ---------- */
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

/* The live site answers on both vadaradar.com and www.vadaradar.com. Set the
   voter cookie on the parent domain so both names share one vouch and one
   review per device. Other hosts (local dev, workers.dev) use a host-only
   cookie. */
function cookieDomain(url) {
  const host = url.hostname.toLowerCase();
  return host === "vadaradar.com" || host === "www.vadaradar.com" ? "vadaradar.com" : "";
}

function voterCookie(token, secure, domain) {
  return `${COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}${
    domain ? "; Domain=" + domain : ""
  }${secure ? "; Secure" : ""}`;
}

function sameOrigin(req, url) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === url.host;
  } catch (err) {
    return false;
  }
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

function reportReasonLabel(reason) {
  return REPORT_REASON_LABELS[reason] || cleanText(reason) || "Something else";
}

function isEmailAddress(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/* The send_email binding accepts a plain address or { name, email }. */
function reportFromAddress(value) {
  const raw = cleanText(value || "");
  if (!raw) return REPORT_FROM_DEFAULT;
  const named = /^(.*?)\s*<([^<>\s]+@[^<>\s]+)>$/.exec(raw);
  if (named && named[1]) return { name: named[1], email: named[2] };
  if (isEmailAddress(raw)) return raw;
  console.warn("Report email note: VADA_REPORT_FROM is not a valid email address; using the default sender.");
  return REPORT_FROM_DEFAULT;
}

/* One alert per new report, shared by both channels: a short chat-friendly
   line for webhooks and a fuller plain-text email for the operator. */
function buildReportAlert(payload) {
  const stallId = cleanText(payload.stallId || "");
  const stallName = cleanText(STALL_NAMES[payload.stallId] || stallId || "Unknown stall");
  const reasonText = reportReasonLabel(payload.reason);
  const details = cleanText(payload.details || "");

  if (payload.type === "stall") {
    return {
      subject: "[Vada Radar] Stall report: " + stallName + " - " + reasonText,
      text: [
        "New stall report on Vada Radar.",
        "",
        "Stall: " + stallName + " (" + stallId + ")",
        "Reason: " + reasonText,
        "Details: " + (details || "(none)"),
        "",
        "Open the stall: " + SITE_URL + "/?stall=" + encodeURIComponent(stallId),
        "",
        REPORT_FOOTER
      ].join("\n"),
      message:
        "Vada Radar stall report: " + stallName + " (" + stallId + ") \u2014 " + reasonText +
        (details ? " \u2014 " + details : "")
    };
  }

  if (payload.type === "pin") {
    const pinId = cleanText(payload.pinId || "");
    const pinName = cleanText(payload.pinName || "") || pinId || "Unknown pin";
    return {
      subject: "[Vada Radar] Pin report: " + pinName + " - " + reasonText,
      text: [
        "New community pin report on Vada Radar.",
        "",
        "Pin: " + pinName + " (" + pinId + ")",
        "Area: " + (cleanText(payload.pinArea || "") || "(not given)"),
        "Note: " + (cleanText(payload.pinNote || "") || "(none)"),
        "Reason: " + reasonText,
        "Details: " + (details || "(none)"),
        "",
        "Open the pin: " + SITE_URL + "/?pin=" + encodeURIComponent(pinId),
        "",
        REPORT_FOOTER
      ].join("\n"),
      message:
        "Vada Radar pin report: " + pinName + " (" + pinId + ") \u2014 " + reasonText +
        (details ? " \u2014 " + details : "")
    };
  }

  const reviewText = cleanText(payload.reviewText || "");
  return {
    subject: "[Vada Radar] Review report: " + stallName,
    text: [
      "New review report on Vada Radar.",
      "",
      "Stall: " + stallName + " (" + stallId + ")",
      "Review #" + payload.reviewId + (reviewText ? ': "' + reviewText + '"' : ""),
      "",
      "Open the stall's reviews: " + SITE_URL + "/rankings?stall=" + encodeURIComponent(stallId),
      "",
      REPORT_FOOTER
    ].join("\n"),
    message:
      "Vada Radar review report: review #" + payload.reviewId +
      " (stall: " + stallName + " / " + stallId + ")"
  };
}

async function sendReportWebhook(webhook, alert, payload) {
  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: alert.message, content: alert.message, ...payload }),
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) console.warn("Report webhook failed: HTTP " + res.status);
  } catch (err) {
    console.warn("Report webhook failed:", err && err.message ? err.message : err);
  }
}

/* Cloudflare Email Service (Workers send_email binding). Optional: skips when
   VADA_REPORT_EMAIL or the binding is missing, and never throws. */
async function sendReportEmail(env, alert) {
  const recipient = cleanText(env.VADA_REPORT_EMAIL || "");
  if (!recipient) return;
  if (!isEmailAddress(recipient)) {
    console.warn("Report email skipped: VADA_REPORT_EMAIL is not a valid email address.");
    return;
  }
  if (!env.REPORT_EMAIL || typeof env.REPORT_EMAIL.send !== "function") {
    console.warn("Report email skipped: the REPORT_EMAIL send_email binding is missing.");
    return;
  }
  try {
    await env.REPORT_EMAIL.send({
      from: reportFromAddress(env.VADA_REPORT_FROM),
      to: recipient,
      replyTo: recipient,
      subject: alert.subject,
      text: alert.text
    });
  } catch (err) {
    const code = err && err.code ? err.code + ": " : "";
    console.warn("Report email failed:", code + (err && err.message ? err.message : err));
  }
}

/* Email and webhook are optional and independent. Each channel catches its
   own errors, so one failing never blocks the other or the report itself. */
async function notifyReport(env, payload) {
  const alert = buildReportAlert(payload);
  const jobs = [];
  const webhook = String(env.VADA_REPORT_WEBHOOK || "").trim();
  if (webhook) jobs.push(sendReportWebhook(webhook, alert, payload));
  if (env.VADA_REPORT_EMAIL) jobs.push(sendReportEmail(env, alert));
  if (jobs.length) await Promise.allSettled(jobs);
}

/* ---------- D1 helpers ---------- */
function allRows(result) {
  return (result && result.results) || [];
}

function changesOf(result) {
  return (result && result.meta && result.meta.changes) || 0;
}

/* Per-network write rate limit stored in D1, so it holds across Workers
   isolates. The count and the insert are one statement, so parallel
   requests cannot all pass the same check. Old rows are trimmed now and
   then to keep the table small. */
async function allowWrite(env, scope, ipHash, cfg, now) {
  const info = await env.DB.prepare(
    `INSERT INTO rate_events (scope, ip_hash, created_at)
     SELECT ?, ?, ?
     WHERE (SELECT COUNT(*) FROM rate_events WHERE scope = ? AND ip_hash = ? AND created_at > ?) < ?`
  )
    .bind(scope, ipHash, now, scope, ipHash, now - cfg.windowMs, cfg.limit)
    .run();
  if (!changesOf(info)) return false;
  if (Math.random() < 0.02) {
    await env.DB.prepare("DELETE FROM rate_events WHERE created_at < ?").bind(now - DAY_MS).run();
  }
  return true;
}

/* Existing voter from the cookie, or null. Never creates a row. */
async function getVoter(env, req) {
  const token = getCookie(req, COOKIE_NAME);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const id = await sha256Hex(token);
  return (await env.DB.prepare("SELECT id, ip_hash FROM voters WHERE id = ?").bind(id).first()) || null;
}

/* Existing voter, or a new one if this network has daily quota left. The
   cap check and the insert are one statement, so parallel first-time
   requests cannot both claim the last slot. */
async function getOrCreateVoter(env, req, ipHash, now) {
  const existing = await getVoter(env, req);
  if (existing) return { voter: existing, newToken: null };

  const token = randomHex(32);
  const id = await sha256Hex(token);
  const info = await env.DB.prepare(
    `INSERT INTO voters (id, ip_hash, created_at)
     SELECT ?, ?, ?
     WHERE (SELECT COUNT(*) FROM voters WHERE ip_hash = ? AND created_at > ?) < ?`
  )
    .bind(
      id,
      ipHash,
      now,
      ipHash,
      now - LIMITS.newVotersPerIp.windowMs,
      LIMITS.newVotersPerIp.limit
    )
    .run();
  if (!changesOf(info)) {
    return { error: "This network has added a lot of new vada voters today. Try again tomorrow." };
  }
  return { voter: { id, ip_hash: ipHash }, newToken: token };
}

/* ---------- Snapshots ---------- */
async function buildSnapshot(env, voterId) {
  const byStall = new Map();
  for (const id of STALL_IDS) {
    byStall.set(id, {
      id,
      votes: 0,
      tagVoters: Object.create(null),
      reviewCount: 0,
      reviews: []
    });
  }
  const you = { votes: {}, reviews: {} };
  let totalVotes = 0;
  let totalReviews = 0;

  const [voteResult, reviewResult] = await Promise.all([
    env.DB.prepare("SELECT voter_id, stall_id, tags, created_at, updated_at FROM votes").all(),
    env.DB.prepare(
      `SELECT id, voter_id, stall_id, name, body, tags, created_at, updated_at
       FROM reviews
       ORDER BY updated_at DESC, id DESC`
    ).all()
  ]);

  for (const row of allRows(voteResult)) {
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

  for (const row of allRows(reviewResult)) {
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
  const tagOrder = Array.from(TAG_IDS);
  for (const stat of byStall.values()) {
    const tags = Object.keys(stat.tagVoters)
      .map((id) => ({ id, count: stat.tagVoters[id].size }))
      .sort((a, b) => b.count - a.count || tagOrder.indexOf(a.id) - tagOrder.indexOf(b.id));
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

async function buildPinsSnapshot(env, voterId) {
  const [countResult, pinsResult, myResult] = await Promise.all([
    env.DB.prepare("SELECT pin_id, COUNT(*) AS n FROM community_pin_votes GROUP BY pin_id").all(),
    env.DB.prepare(
      `SELECT id, voter_id, name, area, note, added_by, lat, lng, created_at
       FROM community_pins
       ORDER BY created_at DESC, id DESC
       LIMIT 500`
    ).all(),
    voterId
      ? env.DB.prepare("SELECT pin_id FROM community_pin_votes WHERE voter_id = ?").bind(voterId).all()
      : Promise.resolve({ results: [] })
  ]);

  const counts = new Map();
  for (const row of allRows(countResult)) counts.set(row.pin_id, row.n);
  const myVotes = new Set();
  for (const row of allRows(myResult)) myVotes.add(row.pin_id);

  const pins = [];
  for (const row of allRows(pinsResult)) {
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

function cookieHeader(resolved, url) {
  const headers = {};
  if (resolved.newToken) {
    headers["Set-Cookie"] = voterCookie(resolved.newToken, url.protocol === "https:", cookieDomain(url));
  }
  return headers;
}

/* ---------- API handlers ---------- */
async function handleVotePost(req, env, url, now) {
  const parsed = await readJson(req);
  if (parsed.error) return jsonError(400, parsed.error);
  const body = parsed.body;
  const stallId = typeof body.stallId === "string" ? body.stallId : "";
  if (!STALL_IDS.has(stallId)) return jsonError(400, "Unknown stall.");
  const tags = normalizeTags(body.tags);
  if (!tags) return jsonError(400, "Pick best parts from the list.");

  const ipHash = await hashIp(env, clientIp(req));
  if (!(await allowWrite(env, "vote", ipHash, LIMITS.voteWrites, now))) {
    return jsonError(429, "Slow down a little. Too many vouch changes. Try again in a few minutes.");
  }
  const resolved = await getOrCreateVoter(env, req, ipHash, now);
  if (resolved.error) return jsonError(429, resolved.error);

  /* One statement: add a new vouch only while this network is under its
     daily new-vouch cap, or update this voter's existing vouch. */
  const info = await env.DB.prepare(
    `INSERT INTO votes (voter_id, stall_id, tags, ip_hash, created_at, updated_at)
     SELECT ?, ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM votes WHERE ip_hash = ? AND created_at > ?) < ?
        OR EXISTS (SELECT 1 FROM votes WHERE voter_id = ? AND stall_id = ?)
     ON CONFLICT(voter_id, stall_id) DO UPDATE SET tags = excluded.tags, updated_at = excluded.updated_at`
  )
    .bind(
      resolved.voter.id,
      stallId,
      JSON.stringify(tags),
      ipHash,
      now,
      now,
      ipHash,
      now - LIMITS.newVotesPerIp.windowMs,
      LIMITS.newVotesPerIp.limit,
      resolved.voter.id,
      stallId
    )
    .run();
  if (!changesOf(info)) {
    return jsonError(429, "This network has cast a lot of new vouches today. Try again tomorrow.");
  }
  return json(await buildSnapshot(env, resolved.voter.id), 200, cookieHeader(resolved, url));
}

async function handleVoteDelete(req, env, url, now) {
  const stallId = url.searchParams.get("stallId") || "";
  if (!STALL_IDS.has(stallId)) return jsonError(400, "Unknown stall.");
  const ipHash = await hashIp(env, clientIp(req));
  if (!(await allowWrite(env, "vote", ipHash, LIMITS.voteWrites, now))) {
    return jsonError(429, "Slow down a little. Too many vouch changes. Try again in a few minutes.");
  }
  const voter = await getVoter(env, req);
  if (voter) {
    await env.DB.prepare("DELETE FROM votes WHERE voter_id = ? AND stall_id = ?").bind(voter.id, stallId).run();
  }
  return json(await buildSnapshot(env, voter ? voter.id : null));
}

async function handleReviewPost(req, env, url, now) {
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

  const ipHash = await hashIp(env, clientIp(req));
  if (!(await allowWrite(env, "review", ipHash, LIMITS.reviewWrites, now))) {
    return jsonError(429, "Slow down a little. Too many review changes. Try again in a few minutes.");
  }
  const resolved = await getOrCreateVoter(env, req, ipHash, now);
  if (resolved.error) return jsonError(429, resolved.error);

  /* Add a new review only while this network is under its daily new-review
     cap, or update this voter's existing review. */
  const info = await env.DB.prepare(
    `INSERT INTO reviews (voter_id, stall_id, name, body, tags, ip_hash, created_at, updated_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM reviews WHERE ip_hash = ? AND created_at > ?) < ?
        OR EXISTS (SELECT 1 FROM reviews WHERE voter_id = ? AND stall_id = ?)
     ON CONFLICT(voter_id, stall_id) DO UPDATE SET
       name = excluded.name, body = excluded.body, tags = excluded.tags, updated_at = excluded.updated_at`
  )
    .bind(
      resolved.voter.id,
      stallId,
      name,
      text,
      JSON.stringify(tags),
      ipHash,
      now,
      now,
      ipHash,
      now - LIMITS.newReviewsPerIp.windowMs,
      LIMITS.newReviewsPerIp.limit,
      resolved.voter.id,
      stallId
    )
    .run();
  if (!changesOf(info)) {
    return jsonError(429, "This network has posted a lot of new reviews today. Try again tomorrow.");
  }
  return json(await buildSnapshot(env, resolved.voter.id), 200, cookieHeader(resolved, url));
}

async function handleReviewDelete(req, env, url, now) {
  const stallId = url.searchParams.get("stallId") || "";
  if (!STALL_IDS.has(stallId)) return jsonError(400, "Unknown stall.");
  const ipHash = await hashIp(env, clientIp(req));
  if (!(await allowWrite(env, "review", ipHash, LIMITS.reviewWrites, now))) {
    return jsonError(429, "Slow down a little. Too many review changes. Try again in a few minutes.");
  }
  const voter = await getVoter(env, req);
  if (voter) {
    await env.DB.prepare("DELETE FROM reviews WHERE voter_id = ? AND stall_id = ?").bind(voter.id, stallId).run();
  }
  return json(await buildSnapshot(env, voter ? voter.id : null));
}

async function handleReviewReport(req, env, ctx, url, now) {
  const parsed = await readJson(req);
  if (parsed.error) return jsonError(400, parsed.error);
  const reviewId = Number(parsed.body.reviewId);
  if (!Number.isInteger(reviewId) || reviewId <= 0) return jsonError(400, "Unknown review.");

  const ipHash = await hashIp(env, clientIp(req));
  if (!(await allowWrite(env, "report", ipHash, LIMITS.reviewReports, now))) {
    return jsonError(429, "Too many reports from this network today. Try again tomorrow.");
  }
  const review = await env.DB.prepare("SELECT id, voter_id, stall_id, body FROM reviews WHERE id = ?")
    .bind(reviewId)
    .first();
  if (!review) return jsonError(404, "That review is no longer there.");

  const existing = await getVoter(env, req);
  if (existing && review.voter_id === existing.id) {
    return jsonError(400, "You cannot report your own review.");
  }
  const resolved = existing ? { voter: existing, newToken: null } : await getOrCreateVoter(env, req, ipHash, now);
  if (resolved.error) return jsonError(429, resolved.error);

  const info = await env.DB.prepare(
    "INSERT OR IGNORE INTO review_reports (review_id, voter_id, created_at) VALUES (?, ?, ?)"
  )
    .bind(reviewId, resolved.voter.id, now)
    .run();
  if (changesOf(info)) {
    console.log(`Review report received: review #${reviewId} (stall: ${review.stall_id}).`);
    ctx.waitUntil(
      notifyReport(env, {
        type: "review",
        reviewId,
        stallId: review.stall_id,
        stallName: STALL_NAMES[review.stall_id] || review.stall_id,
        reviewText: review.body
      })
    );
  }
  const snap = await buildSnapshot(env, resolved.voter.id);
  snap.reported = reviewId;
  return json(snap, 200, cookieHeader(resolved, url));
}

async function handleStallReport(req, env, ctx, url, now) {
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

  const ipHash = await hashIp(env, clientIp(req));
  if (!(await allowWrite(env, "stall-report", ipHash, LIMITS.stallReports, now))) {
    return jsonError(429, "Too many reports from this network today. Try again tomorrow.");
  }
  const existing = await getVoter(env, req);
  const resolved = existing ? { voter: existing, newToken: null } : await getOrCreateVoter(env, req, ipHash, now);
  if (resolved.error) return jsonError(429, resolved.error);

  const info = await env.DB.prepare(
    "INSERT OR IGNORE INTO stall_reports (stall_id, reason, details, voter_id, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  )
    .bind(stallId, reason, details, resolved.voter.id, ipHash, now)
    .run();
  const changed = changesOf(info);
  if (changed) {
    console.log(`Stall report received: ${stallId} (${reason}).`);
    ctx.waitUntil(
      notifyReport(env, {
        type: "stall",
        stallId,
        stallName: STALL_NAMES[stallId] || stallId,
        reason,
        details
      })
    );
  }
  return json({ ok: true, already: changed === 0 }, 200, cookieHeader(resolved, url));
}

async function handlePinsGet(req, env) {
  const voter = await getVoter(env, req);
  return json(await buildPinsSnapshot(env, voter ? voter.id : null));
}

async function handlePinPost(req, env, url, now) {
  const parsed = await readJson(req);
  if (parsed.error) return jsonError(400, parsed.error);
  const fields = cleanPinFields(parsed.body);
  if (fields.error) return jsonError(400, fields.error);

  const ipHash = await hashIp(env, clientIp(req));
  if (!(await allowWrite(env, "pin", ipHash, LIMITS.pinWrites, now))) {
    return jsonError(429, "Slow down a little. Too many new pins. Try again in a few minutes.");
  }
  const resolved = await getOrCreateVoter(env, req, ipHash, now);
  if (resolved.error) return jsonError(429, resolved.error);

  let id = "";
  do {
    id = "c_" + randomHex(8);
    const clash = await env.DB.prepare("SELECT id FROM community_pins WHERE id = ?").bind(id).first();
    if (!clash) break;
  } while (true);

  const info = await env.DB.prepare(
    `INSERT INTO community_pins (id, voter_id, name, area, note, added_by, lat, lng, ip_hash, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM community_pins WHERE ip_hash = ? AND created_at > ?) < ?`
  )
    .bind(
      id,
      resolved.voter.id,
      fields.name,
      fields.area,
      fields.note,
      fields.addedBy,
      fields.lat,
      fields.lng,
      ipHash,
      now,
      ipHash,
      now - LIMITS.newPinsPerIp.windowMs,
      LIMITS.newPinsPerIp.limit
    )
    .run();
  if (!changesOf(info)) {
    return jsonError(429, "This network has pinned a lot of new stalls today. Try again tomorrow.");
  }
  const snap = await buildPinsSnapshot(env, resolved.voter.id);
  snap.created = id;
  return json(snap, 200, cookieHeader(resolved, url));
}

async function handlePinDelete(req, env, url, now) {
  const pinId = url.searchParams.get("pinId") || "";
  if (!pinId) return jsonError(400, "Unknown pin.");
  const ipHash = await hashIp(env, clientIp(req));
  if (!(await allowWrite(env, "pin", ipHash, LIMITS.pinWrites, now))) {
    return jsonError(429, "Slow down a little. Too many pin changes. Try again in a few minutes.");
  }
  const pin = await env.DB.prepare("SELECT id, voter_id, name FROM community_pins WHERE id = ?").bind(pinId).first();
  if (!pin) return jsonError(404, "That pin is no longer there.");
  const voter = await getVoter(env, req);
  if (!voter || pin.voter_id !== voter.id) {
    return jsonError(403, "You can only remove pins you added.");
  }
  await env.DB.batch([
    env.DB.prepare("DELETE FROM community_pin_votes WHERE pin_id = ?").bind(pinId),
    env.DB.prepare("DELETE FROM community_pin_reports WHERE pin_id = ?").bind(pinId),
    env.DB.prepare("DELETE FROM community_pins WHERE id = ?").bind(pinId)
  ]);
  return json(await buildPinsSnapshot(env, voter.id));
}

async function handlePinVotePost(req, env, url, now) {
  const parsed = await readJson(req);
  if (parsed.error) return jsonError(400, parsed.error);
  const pinId = typeof parsed.body.pinId === "string" ? parsed.body.pinId : "";
  const pin = pinId
    ? await env.DB.prepare("SELECT id, voter_id, name FROM community_pins WHERE id = ?").bind(pinId).first()
    : null;
  if (!pin) return jsonError(404, "That pin is no longer there.");

  const ipHash = await hashIp(env, clientIp(req));
  if (!(await allowWrite(env, "pin-vote", ipHash, LIMITS.pinVotes, now))) {
    return jsonError(429, "Slow down a little. Too many Good spot votes. Try again in a few minutes.");
  }
  const resolved = await getOrCreateVoter(env, req, ipHash, now);
  if (resolved.error) return jsonError(429, resolved.error);

  const info = await env.DB.prepare(
    `INSERT OR IGNORE INTO community_pin_votes (pin_id, voter_id, ip_hash, created_at)
     SELECT ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM community_pin_votes WHERE ip_hash = ? AND created_at > ?) < ?
        OR EXISTS (SELECT 1 FROM community_pin_votes WHERE pin_id = ? AND voter_id = ?)`
  )
    .bind(
      pinId,
      resolved.voter.id,
      ipHash,
      now,
      ipHash,
      now - LIMITS.newPinVotesPerIp.windowMs,
      LIMITS.newPinVotesPerIp.limit,
      pinId,
      resolved.voter.id
    )
    .run();
  if (!changesOf(info)) {
    const already = await env.DB.prepare(
      "SELECT 1 AS found FROM community_pin_votes WHERE pin_id = ? AND voter_id = ?"
    )
      .bind(pinId, resolved.voter.id)
      .first();
    if (!already) {
      return jsonError(429, "This network has cast a lot of Good spot votes today. Try again tomorrow.");
    }
  }
  return json(await buildPinsSnapshot(env, resolved.voter.id), 200, cookieHeader(resolved, url));
}

async function handlePinVoteDelete(req, env, url, now) {
  const pinId = url.searchParams.get("pinId") || "";
  if (!pinId) return jsonError(400, "Unknown pin.");
  const ipHash = await hashIp(env, clientIp(req));
  if (!(await allowWrite(env, "pin-vote", ipHash, LIMITS.pinVotes, now))) {
    return jsonError(429, "Slow down a little. Too many Good spot changes. Try again in a few minutes.");
  }
  const voter = await getVoter(env, req);
  if (voter) {
    await env.DB.prepare("DELETE FROM community_pin_votes WHERE pin_id = ? AND voter_id = ?")
      .bind(pinId, voter.id)
      .run();
  }
  return json(await buildPinsSnapshot(env, voter ? voter.id : null));
}

async function handlePinReport(req, env, ctx, url, now) {
  const parsed = await readJson(req);
  if (parsed.error) return jsonError(400, parsed.error);
  const body = parsed.body;
  const pinId = typeof body.pinId === "string" ? body.pinId : "";
  const pin = pinId
    ? await env.DB.prepare("SELECT id, voter_id, name, area, note FROM community_pins WHERE id = ?").bind(pinId).first()
    : null;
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

  const ipHash = await hashIp(env, clientIp(req));
  if (!(await allowWrite(env, "pin-report", ipHash, LIMITS.pinReports, now))) {
    return jsonError(429, "Too many reports from this network today. Try again tomorrow.");
  }
  const existing = await getVoter(env, req);
  if (existing && pin.voter_id === existing.id) {
    return jsonError(400, "You cannot report your own pin.");
  }
  const resolved = existing ? { voter: existing, newToken: null } : await getOrCreateVoter(env, req, ipHash, now);
  if (resolved.error) return jsonError(429, resolved.error);

  const info = await env.DB.prepare(
    "INSERT OR IGNORE INTO community_pin_reports (pin_id, reason, details, voter_id, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  )
    .bind(pinId, reason, details, resolved.voter.id, ipHash, now)
    .run();
  const changed = changesOf(info);
  if (changed) {
    console.log(`Pin report received: ${pinId} (${reason}).`);
    ctx.waitUntil(
      notifyReport(env, {
        type: "pin",
        pinId,
        pinName: pin.name,
        pinArea: pin.area,
        pinNote: pin.note,
        reason,
        details
      })
    );
  }
  return json({ ok: true, already: changed === 0 }, 200, cookieHeader(resolved, url));
}

async function handleApi(req, env, ctx, url) {
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const method = req.method;
  const now = Date.now();

  if (method !== "GET" && method !== "HEAD" && !sameOrigin(req, url)) {
    return jsonError(403, "Cross-site requests are not allowed.");
  }

  if (pathname === "/api/rankings" && (method === "GET" || method === "HEAD")) {
    const voter = await getVoter(env, req);
    return json(await buildSnapshot(env, voter ? voter.id : null));
  }
  if (pathname === "/api/vote") {
    if (method === "POST") return handleVotePost(req, env, url, now);
    if (method === "DELETE") return handleVoteDelete(req, env, url, now);
    return jsonError(405, "Method not allowed.");
  }
  if (pathname === "/api/review") {
    if (method === "POST") return handleReviewPost(req, env, url, now);
    if (method === "DELETE") return handleReviewDelete(req, env, url, now);
    return jsonError(405, "Method not allowed.");
  }
  if (pathname === "/api/review/report") {
    if (method === "POST") return handleReviewReport(req, env, ctx, url, now);
    return jsonError(405, "Method not allowed.");
  }
  if (pathname === "/api/stall-report") {
    if (method === "POST") return handleStallReport(req, env, ctx, url, now);
    return jsonError(405, "Method not allowed.");
  }
  if (pathname === "/api/pins") {
    if (method === "GET" || method === "HEAD") return handlePinsGet(req, env);
    if (method === "POST") return handlePinPost(req, env, url, now);
    if (method === "DELETE") return handlePinDelete(req, env, url, now);
    return jsonError(405, "Method not allowed.");
  }
  if (pathname === "/api/pins/vote") {
    if (method === "POST") return handlePinVotePost(req, env, url, now);
    if (method === "DELETE") return handlePinVoteDelete(req, env, url, now);
    return jsonError(405, "Method not allowed.");
  }
  if (pathname === "/api/pin-report") {
    if (method === "POST") return handlePinReport(req, env, ctx, url, now);
    return jsonError(405, "Method not allowed.");
  }
  return jsonError(404, "Unknown API route.");
}

/* ---------- Worker entry ---------- */
export default {
  async fetch(request, env, ctx) {
    let url;
    try {
      url = new URL(request.url);
    } catch (err) {
      return new Response("Bad request", { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env, ctx, url);
      } catch (err) {
        console.error("API error:", err && err.stack ? err.stack : err);
        return jsonError(500, "Something went wrong. Try again.");
      }
    }
    return env.ASSETS.fetch(request);
  }
};
