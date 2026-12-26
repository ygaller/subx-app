/** Changes to a runner's database, oldest first. Never edit one that has been released: add another. */
export const MIGRATIONS = [`
CREATE TABLE workouts (
  key TEXT PRIMARY KEY,
  subx_id TEXT NOT NULL,
  date TEXT NOT NULL,
  content TEXT NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX workouts_date ON workouts (date);
CREATE TABLE user_state (
  key TEXT PRIMARY KEY,
  done INTEGER NOT NULL DEFAULT 0,
  done_at INTEGER NOT NULL DEFAULT 0,
  moved_to TEXT,
  moved_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE changes (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('added', 'changed', 'removed')),
  before TEXT,
  after TEXT,
  detected_at INTEGER NOT NULL,
  seen_at INTEGER
);
CREATE INDEX changes_key ON changes (key);
CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  time_zone TEXT,
  week_start INTEGER NOT NULL DEFAULT 0,
  calendar_token TEXT,
  checks TEXT NOT NULL DEFAULT '3',
  -- The time zone's current offset and when it ends. Looking it up is slow.
  zone_clock TEXT,
  next_wake INTEGER,
  last_used INTEGER NOT NULL DEFAULT 0
);
INSERT INTO settings (id) VALUES (1);
CREATE TABLE sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_attempt INTEGER NOT NULL DEFAULT 0,
  running_until INTEGER NOT NULL DEFAULT 0,
  last_success INTEGER,
  error TEXT,
  error_since INTEGER,
  empty_weeks TEXT NOT NULL DEFAULT '[]',
  tracked_from TEXT
);
INSERT INTO sync_state (id) VALUES (1);
CREATE TABLE push_devices (
  endpoint TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
CREATE TABLE garmin_sends (
  key TEXT PRIMARY KEY,
  sending_since INTEGER NOT NULL DEFAULT 0,
  result TEXT CHECK (result IN ('sent', 'unknown')),
  sent_at INTEGER,
  content TEXT
);
`, `
CREATE TABLE races (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  date TEXT NOT NULL,
  distance REAL,
  url TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX races_primary ON races (is_primary) WHERE is_primary = 1;
`, `
ALTER TABLE settings ADD COLUMN threshold_pace INTEGER;
`, `
ALTER TABLE settings ADD COLUMN load_off INTEGER NOT NULL DEFAULT 0;
`, `
DROP INDEX races_primary;
`, `
ALTER TABLE settings ADD COLUMN resting_heart_rate INTEGER;
ALTER TABLE settings ADD COLUMN max_heart_rate INTEGER;
`];
