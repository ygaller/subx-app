/**
 * Temporary: moves the owner's data from the app-key version into their own database, once. The proof that it is
 * theirs is a device that was unlocked with the app key. Remove this file, OLD_DB and APP_KEY after the move.
 */
export interface OldData {
  workouts: { key: string; subx_id: string; date: string; content: string; removed: number }[];
  states: { key: string; done: number; done_at: number; moved_to: string | null; moved_at: number }[];
  changes: { key: string; kind: string; before: string | null; after: string | null; detected_at: number }[];
  sends: { key: string; result: string; sent_at: number; content: string }[];
  settings: { time_zone: string | null; week_start: number; calendar_token: string | null };
  sync: { last_success: number | null; tracked_from: string | null };
}

const encoder = new TextEncoder();

/** The check the app-key version made for each request. */
export async function wasUnlocked(DB: D1Database, appKey: string, cookies: string, now = Date.now()): Promise<boolean> {
  const [, expires, signature] = /(?:^|;\s*)__Host-session=(\d+)\.([0-9a-f]{64})(?:;|$)/.exec(cookies) ?? [];
  if (appKey.length < 20 || !expires || !signature || Number(expires) <= now) return false;
  const row = await DB.prepare('SELECT session_secret FROM settings').first<{ session_secret: string | null }>();
  if (!row?.session_secret) return false;
  const key = await crypto.subtle.importKey('raw', encoder.encode(`${row.session_secret}.${appKey}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, Uint8Array.from(signature.match(/../g)!, (x) => parseInt(x, 16)), encoder.encode(expires));
}

/** Hands the old data to `receive`, for the first account only. The old database keeps its copy. */
export async function moveOnce(DB: D1Database, receive: (data: OldData) => Promise<void>, now = Date.now()): Promise<boolean> {
  await DB.prepare('CREATE TABLE IF NOT EXISTS moved (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL)').run();
  const claim = await DB.prepare('INSERT OR IGNORE INTO moved VALUES (1, ?)').bind(now).run();
  if (claim.meta.changes === 0) return false;
  try {
    const [workouts, states, changes, sends, settings, sync] = await DB.batch([
      DB.prepare('SELECT key, subx_id, date, content, removed FROM workouts'),
      DB.prepare('SELECT key, done, done_at, moved_to, moved_at FROM user_state'),
      DB.prepare('SELECT key, kind, before, after, detected_at FROM changes WHERE seen_at IS NULL ORDER BY id'),
      DB.prepare('SELECT key, result, sent_at, content FROM garmin_sends WHERE result IS NOT NULL'),
      DB.prepare('SELECT time_zone, week_start, calendar_token FROM settings'),
      DB.prepare('SELECT last_success, tracked_from FROM sync_state'),
    ]) as D1Result<never>[];
    await receive({
      workouts: workouts!.results, states: states!.results, changes: changes!.results, sends: sends!.results, settings: settings!.results[0]!, sync: sync!.results[0]!,
    });
    return true;
  } catch (e) {
    await DB.prepare('DELETE FROM moved').run();
    throw e;
  }
}

/** Replaces the plan. Ticks and moves made in the new version since then win if they are newer. */
export async function receiveOld(DB: D1Database, d: OldData): Promise<void> {
  await DB.batch([
    DB.prepare('DELETE FROM workouts'),
    DB.prepare('DELETE FROM changes'),
    ...d.workouts.map((w) => DB.prepare('INSERT INTO workouts (key, subx_id, date, content, removed) VALUES (?, ?, ?, ?, ?)').bind(w.key, w.subx_id, w.date, w.content, w.removed)),
    ...d.changes.map((c) => DB.prepare('INSERT INTO changes (key, kind, before, after, detected_at) VALUES (?, ?, ?, ?, ?)').bind(c.key, c.kind, c.before, c.after, c.detected_at)),
    ...d.states.map((s) => DB.prepare(
      `INSERT INTO user_state (key, done, done_at, moved_to, moved_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET
       done = iif(excluded.done_at > done_at, excluded.done, done), done_at = max(excluded.done_at, done_at),
       moved_to = iif(excluded.moved_at > moved_at, excluded.moved_to, moved_to), moved_at = max(excluded.moved_at, moved_at)`,
    ).bind(s.key, s.done, s.done_at, s.moved_to, s.moved_at)),
    ...d.sends.map((g) => DB.prepare('INSERT OR REPLACE INTO garmin_sends (key, result, sent_at, content) VALUES (?, ?, ?, ?)').bind(g.key, g.result, g.sent_at, g.content)),
    DB.prepare('UPDATE settings SET time_zone = COALESCE(?, time_zone), week_start = ?, calendar_token = COALESCE(calendar_token, ?)')
      .bind(d.settings.time_zone, d.settings.week_start, d.settings.calendar_token),
    DB.prepare('UPDATE sync_state SET last_success = ?, tracked_from = ?').bind(d.sync.last_success, d.sync.tracked_from),
  ]);
}
