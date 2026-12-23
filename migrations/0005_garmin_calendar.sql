CREATE TABLE garmin_sends (
  key TEXT PRIMARY KEY,
  -- A send that is running, so a second tap can't create a duplicate on the watch.
  sending_since INTEGER NOT NULL DEFAULT 0,
  result TEXT CHECK (result IN ('sent', 'unknown')),
  sent_at INTEGER,
  -- What was sent, to notice later changes.
  content TEXT
);
ALTER TABLE settings ADD COLUMN calendar_token TEXT;
