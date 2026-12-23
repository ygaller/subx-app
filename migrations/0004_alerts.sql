CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
ALTER TABLE settings ADD COLUMN quiet_from TEXT NOT NULL DEFAULT '22:00';
ALTER TABLE settings ADD COLUMN quiet_to TEXT NOT NULL DEFAULT '07:00';
ALTER TABLE settings ADD COLUMN push_public_key TEXT;
ALTER TABLE settings ADD COLUMN push_private_key TEXT;
-- The error_since of the problem the user was last alerted about.
ALTER TABLE sync_state ADD COLUMN alerted_error_since INTEGER;
