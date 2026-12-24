INSERT INTO workouts (key, subx_id, date, content) VALUES ('old-key', 'new-subx-id', date('now'), '{"name":"Moved over","notes":"","steps":[]}');
INSERT INTO workouts (key, subx_id, date, content, removed) VALUES ('removed', 'removed', date('now'), '{"name":"Removed","notes":"","steps":[]}', 1);
INSERT INTO user_state (key, done, done_at, moved_to, moved_at) VALUES ('old-key', 1, 100, date('now', '+1 day'), 100);
INSERT INTO changes (key, kind, before, after, detected_at) VALUES ('old-key', 'changed', '{"date":"2026-12-01","name":"Before","notes":"","steps":[]}', '{}', 50);
INSERT INTO garmin_sends (key, result, sent_at, content) VALUES ('old-key', 'sent', 70, 'x');
UPDATE settings SET time_zone = 'Europe/Paris', week_start = 1, session_secret = 'invented-session-secret', calendar_token = 'invented-old-calendar-link-000000000000000-';
UPDATE sync_state SET last_success = 60, tracked_from = '2026-12-13';
