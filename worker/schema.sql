CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  ip_hash TEXT,
  course TEXT NOT NULL,
  dive_date TEXT NOT NULL,
  people INTEGER NOT NULL,
  experience TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  lang TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  delivered_at INTEGER,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS bookings_fingerprint ON bookings (fingerprint, created_at);
CREATE INDEX IF NOT EXISTS bookings_ip ON bookings (ip_hash, created_at);
CREATE INDEX IF NOT EXISTS bookings_created ON bookings (created_at);
CREATE INDEX IF NOT EXISTS bookings_pending ON bookings (next_attempt_at) WHERE delivered_at IS NULL;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
