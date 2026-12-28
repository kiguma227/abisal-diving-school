ALTER TABLE bookings ADD COLUMN reminded_at INTEGER;

CREATE INDEX bookings_waiting ON bookings (created_at)
  WHERE status = 'новая' AND reminded_at IS NULL AND message_id IS NOT NULL;
