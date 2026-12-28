CREATE TABLE sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  starts_at INTEGER NOT NULL,
  places INTEGER NOT NULL,
  update_id INTEGER NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  cancelled_at INTEGER
);

CREATE UNIQUE INDEX sessions_active ON sessions (starts_at) WHERE cancelled_at IS NULL;

ALTER TABLE bookings ADD COLUMN reminder_message_id INTEGER;

CREATE TABLE refusals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  received_at INTEGER NOT NULL
);

CREATE TABLE message_removals (
  message_id INTEGER PRIMARY KEY,
  next_attempt_at INTEGER NOT NULL DEFAULT 0
);

INSERT INTO refusals (received_at) SELECT created_at FROM bookings WHERE status = 'отказ';

INSERT INTO message_removals (message_id)
  SELECT message_id FROM bookings WHERE status = 'отказ' AND message_id IS NOT NULL;

DELETE FROM bookings WHERE status = 'отказ';
