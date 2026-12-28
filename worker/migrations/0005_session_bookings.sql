ALTER TABLE bookings ADD COLUMN session_id INTEGER;

ALTER TABLE bookings ADD COLUMN dive_time TEXT;

CREATE INDEX bookings_session ON bookings (session_id) WHERE session_id IS NOT NULL;
