-- Vada Radar — Cloudflare D1 schema.
-- Same tables as the Bun/SQLite server.js, plus rate_events for per-network
-- write rate limits (in-memory limits do not survive Workers isolates).
-- Apply with: bun x wrangler d1 migrations apply vada-radar --remote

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
CREATE INDEX IF NOT EXISTS idx_votes_ip_created ON votes (ip_hash, created_at);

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
CREATE INDEX IF NOT EXISTS idx_reviews_ip_created ON reviews (ip_hash, created_at);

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

CREATE TABLE IF NOT EXISTS rate_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_events_scope_ip ON rate_events (scope, ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_rate_events_created ON rate_events (created_at);
