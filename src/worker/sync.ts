import { addDays, addMonths, utcDate, weekStart } from '../shared/dates.ts';
import type { Workout, WorkoutContent } from '../shared/plan.ts';
import { diffPlan, type StoredWorkout } from './diff.ts';
import { type ErrorKind, getWorkouts, SubxError } from './subx/client.ts';
import { normalizeWorkouts } from './subx/normalize.ts';

export interface SyncEnv {
  DB: D1Database;
  /** The runner's one-hour token. Used for this request only, never stored. */
  token: string;
}

export type SyncResult = 'synced' | 'skipped' | ErrorKind;

const MINUTE = 60_000;
const MIN_INTERVAL = MINUTE;
const MAX_RUN = 5 * MINUTE;

interface State {
  last_success: number | null;
  empty_weeks: string;
  tracked_from: string | null;
}

const HISTORY_MONTHS = 3;

export async function syncPlan(
  env: SyncEnv,
  { now = Date.now(), fetcher = ((input, init) => fetch(input, init)) as typeof fetch } = {},
): Promise<SyncResult> {
  const { DB, token } = env;
  const { week_start } = (await DB.prepare('SELECT week_start FROM settings').first<{ week_start: number }>())!;

  // Claiming the run in one statement stops the schedule and an open app from syncing at the same time.
  const claim = await DB.prepare(
    'UPDATE sync_state SET last_attempt = ?1, running_until = ?2 WHERE running_until <= ?1 AND last_attempt <= ?3',
  ).bind(now, now + MAX_RUN, now - MIN_INTERVAL).run();
  if (claim.meta.changes === 0) return 'skipped';

  try {
    const state = (await DB.prepare('SELECT last_success, empty_weeks, tracked_from FROM sync_state').first<State>())!;
    // The date in UTC is close enough: the range has whole weeks to spare on both sides.
    const from = addDays(weekStart(utcDate(now), week_start), -7);
    const to = addDays(from, 7 * 7);
    const fetched = await fetchRange(fetcher, token, from, to);
    await save(DB, fetched, { from, to, now, weekStartDay: week_start, state });
    if (!state.tracked_from) await loadHistory(DB, fetcher, token, from);
    return 'synced';
  } catch (e) {
    const kind = e instanceof SubxError ? e.kind : 'malformed';
    await DB.prepare(
      'UPDATE sync_state SET running_until = 0, error = ?, error_since = COALESCE(error_since, ?)',
    ).bind(kind, now).run();
    if (!(e instanceof SubxError)) throw e;
    return kind;
  }
}

/** Asks for a day more on each side, so time zones can't cut off an edge. */
export const fetchRaw = (fetcher: typeof fetch, token: string, from: string, to: string) =>
  getWorkouts(fetcher, token, new Date(`${addDays(from, -1)}T00:00:00Z`), new Date(`${addDays(to, 1)}T00:00:00Z`));

async function fetchRange(fetcher: typeof fetch, token: string, from: string, to: string) {
  return normalizeWorkouts(await fetchRaw(fetcher, token, from, to)).filter((w) => w.date >= from && w.date < to);
}

/** Loads the months before the first check, once. The plan is already saved, so a failure only means trying again next time. */
async function loadHistory(DB: D1Database, fetcher: typeof fetch, token: string, until: string) {
  try {
    const old = await fetchRange(fetcher, token, addMonths(until, -HISTORY_MONTHS), until);
    await DB.batch([
      ...old.map((w) => DB.prepare(
        `INSERT INTO workouts (key, subx_id, date, content) SELECT ?1, ?1, ?2, ?3
         WHERE NOT EXISTS (SELECT 1 FROM workouts WHERE key = ?1 OR subx_id = ?1)`,
      ).bind(w.id, w.date, contentJson(w))),
      DB.prepare('UPDATE sync_state SET tracked_from = ?').bind(until),
    ]);
  } catch (e) {
    // A bot check must reach the caller, so that nobody's requests continue.
    if (!(e instanceof SubxError) || e.kind === 'bot-check') throw e;
  }
}

interface SaveOptions {
  from: string;
  to: string;
  now: number;
  weekStartDay: number;
  state: State;
}

async function save(DB: D1Database, fetched: Workout[], { from, to, now, weekStartDay, state }: SaveOptions) {
  const { results } = await DB.prepare(
    'SELECT key, subx_id, date, content FROM workouts WHERE removed = 0 AND date >= ? AND date < ?',
  ).bind(from, to).all<{ key: string; subx_id: string; date: string; content: string }>();
  const stored: StoredWorkout[] = results.map((r) => ({
    key: r.key, id: r.subx_id, date: r.date, ...(JSON.parse(r.content) as WorkoutContent),
  }));
  const diff = diffPlan(stored, fetched);

  // A week that suddenly has no workouts must look the same on the next check before it is believed.
  const week = (date: string) => weekStart(date, weekStartDay);
  const filled = new Set(fetched.map((w) => week(w.date)));
  const seenEmpty = new Set(JSON.parse(state.empty_weeks) as string[]);
  const held = new Set(diff.removed.map((w) => week(w.date)).filter((w) => !filled.has(w) && !seenEmpty.has(w)));
  const removed = diff.removed.filter((w) => !held.has(week(w.date)));

  const statements: D1PreparedStatement[] = [];
  const put = (key: string, w: Workout) =>
    statements.push(
      DB.prepare(
        `INSERT INTO workouts (key, subx_id, date, content) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (key) DO UPDATE SET subx_id = ?2, date = ?3, content = ?4, removed = 0`,
      ).bind(key, w.id, w.date, contentJson(w)),
    );
  const record = (key: string, kind: 'added' | 'changed' | 'removed', before: Workout | null, after: Workout | null) => {
    // The first import is not news.
    if (state.last_success === null) return;
    statements.push(
      DB.prepare('INSERT INTO changes (key, kind, before, after, detected_at) VALUES (?, ?, ?, ?, ?)')
        .bind(key, kind, before && changeJson(before), after && changeJson(after), now),
    );
  };

  for (const w of diff.added) {
    put(w.id, w);
    record(w.id, 'added', null, w);
  }
  for (const { before, after } of diff.changed) {
    put(before.key, after);
    record(before.key, 'changed', before, after);
    if (week(before.date) !== week(after.date)) {
      statements.push(DB.prepare('UPDATE user_state SET moved_to = NULL, moved_at = ? WHERE key = ?').bind(now, before.key));
    }
  }
  for (const { before, after } of diff.replaced) put(before.key, after);
  for (const w of removed) {
    statements.push(DB.prepare('UPDATE workouts SET removed = 1 WHERE key = ?').bind(w.key));
    record(w.key, 'removed', w, null);
  }
  statements.push(
    DB.prepare(
      'UPDATE sync_state SET running_until = 0, last_success = ?, error = NULL, error_since = NULL, empty_weeks = ?',
    ).bind(now, JSON.stringify([...held])),
  );
  await DB.batch(statements);
}

export const contentJson = ({ name, notes, steps }: Workout) => JSON.stringify({ name, notes, steps } satisfies WorkoutContent);
const changeJson = ({ date, name, notes, steps }: Workout) => JSON.stringify({ date, name, notes, steps });
