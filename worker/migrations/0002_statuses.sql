ALTER TABLE bookings ADD COLUMN status TEXT NOT NULL DEFAULT 'новая';
ALTER TABLE bookings ADD COLUMN status_changed_at INTEGER;
ALTER TABLE bookings ADD COLUMN message_id INTEGER;
ALTER TABLE bookings ADD COLUMN message_status TEXT;

CREATE INDEX bookings_unsynced ON bookings (next_attempt_at)
  WHERE message_id IS NOT NULL AND message_status IS NOT status;

CREATE TABLE telegram_updates (
  update_id INTEGER PRIMARY KEY,
  created_at INTEGER NOT NULL
);

CREATE TABLE errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  source TEXT NOT NULL,
  detail TEXT NOT NULL,
  booking_id TEXT
);
