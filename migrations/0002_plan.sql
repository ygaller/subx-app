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
  seen_at INTEGER,
  notified_at INTEGER
);
CREATE INDEX changes_key ON changes (key);

CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  time_zone TEXT,
  week_start INTEGER NOT NULL DEFAULT 0,
  session_secret TEXT
);
INSERT INTO settings (id) VALUES (1);

CREATE TABLE sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_attempt INTEGER NOT NULL DEFAULT 0,
  running_until INTEGER NOT NULL DEFAULT 0,
  retry_after INTEGER NOT NULL DEFAULT 0,
  last_success INTEGER,
  error TEXT,
  error_since INTEGER,
  api_key TEXT,
  empty_weeks TEXT NOT NULL DEFAULT '[]'
);
INSERT INTO sync_state (id) VALUES (1);

CREATE TABLE unlock_failures (
  address TEXT NOT NULL,
  at INTEGER NOT NULL
);
