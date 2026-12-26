import { Hono, type Context } from 'hono';
import type { Plan, PlanWorkout, Race, RaceList, Snapshot } from '../shared/api.ts';
import { addDays, isDate, localDate, utcDate, weekStart } from '../shared/dates.ts';
import { isThresholdPace } from '../shared/load.ts';
import { areHeartRates } from '../shared/performance.ts';
import type { WorkoutContent } from '../shared/plan.ts';
import { type Checks, isChecks } from '../shared/schedule.ts';
import { buildCalendar, calendarToken, isCalendarToken } from './calendar.ts';
import { loadRuns, MAX_RUN_DAYS } from './runs.ts';
import { sendToGarmin, sentJson } from './garmin.ts';
import { isPushAddress } from './push.ts';
import { syncPlan, type SyncEnv } from './sync.ts';

export interface AppEnv extends SyncEnv {
  /** False before the first sign-in and after "Delete my data". */
  exists(): boolean;
  create(): void;
  erase(): Promise<void>;
  /** sub-x showed a bot check recently, to anyone. */
  paused(): Promise<boolean>;
  pause(): Promise<void>;
  pushKey(): Promise<string>;
  /** Races from other sites, to add from. */
  raceList(): Promise<RaceList>;
  /** Wakes one device now. */
  wake(endpoint: string): Promise<boolean>;
  /** Works out the next wake-up again. */
  reschedule(): Promise<void>;
  listCalendar(current: string, previous: string | null): Promise<void>;
}

const HISTORY_DAYS = 26 * 7;
const MAX_DEVICES = 10;
const MAX_BODY = 16_384;
const MAX_RACES = 100;

export const app = new Hono<{ Bindings: AppEnv }>();

app.onError((_e, c) => c.json({ error: 'server' }, 500));

app.use('/api/*', async (c, next) => {
  c.header('cache-control', 'no-store');
  if (c.req.method !== 'GET' && c.req.header('origin') !== new URL(c.req.url).origin) return c.json({ error: 'origin' }, 403);
  // Only signing in creates data. Otherwise a second device could bring back what the runner deleted.
  if (c.req.path !== '/api/start' && !c.env.exists()) return c.json({ error: 'no-data' }, 410);
  return next();
});

/** Stops at the limit, whatever length the request claims to have. */
async function readText(body: ReadableStream<Uint8Array> | null): Promise<string> {
  const decoder = new TextDecoder();
  let [text, size] = ['', 0];
  // Leaving the loop early also stops the sender.
  for await (const part of body ?? []) {
    size += part.length;
    if (size > MAX_BODY) return '';
    text += decoder.decode(part, { stream: true });
  }
  return text + decoder.decode();
}

async function readBody(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await readText(c.req.raw.body as ReadableStream<Uint8Array> | null).then(JSON.parse).catch(() => null);
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
}

function isTimeZone(v: unknown): v is string {
  if (typeof v !== 'string' || !v) return false;
  try {
    return Boolean(new Intl.DateTimeFormat('en', { timeZone: v }));
  } catch {
    return false;
  }
}

app.post('/api/start', async (c) => {
  const { timeZone } = await readBody(c);
  if (!isTimeZone(timeZone)) return c.json({ error: 'invalid' }, 400);
  c.env.create();
  await c.env.DB.prepare('UPDATE settings SET time_zone = ? WHERE time_zone IS NULL').bind(timeZone).run();
  return c.json({ ok: true });
});

app.delete('/api/data', async (c) => {
  await c.env.erase();
  return c.json({ ok: true });
});

app.get('/api/plan', async (c) => c.json(await readPlan(c.env.DB)));

async function pauseOnBotCheck<T>(env: AppEnv, work: Promise<T>): Promise<T> {
  const result = await work;
  if (result === 'bot-check') await env.pause();
  return result;
}

app.post('/api/refresh', async (c) => {
  if (await c.env.paused()) return c.json({ result: 'bot-check' });
  const sync = pauseOnBotCheck(c.env, syncPlan(c.env));
  try {
    // Finish the check even if the app is closed meanwhile.
    c.executionCtx.waitUntil(sync.catch(() => {}));
  } catch { /* no execution context in tests */ }
  return c.json({ result: await sync });
});

app.post('/api/garmin', async (c) => {
  const { key } = await readBody(c);
  if (typeof key !== 'string') return c.json({ error: 'invalid' }, 400);
  if (await c.env.paused()) return c.json({ result: 'bot-check' });
  const send = pauseOnBotCheck(c.env, sendToGarmin(c.env, key));
  try {
    c.executionCtx.waitUntil(send.catch(() => {}));
  } catch { /* no execution context in tests */ }
  return c.json({ result: await send });
});

// Runs pass through to the device. Nothing about them is stored or logged here.
app.get('/api/runs', async (c) => {
  const { from, to } = c.req.query();
  if (!isDate(from) || !isDate(to) || from >= to || addDays(from, MAX_RUN_DAYS) < to) return c.json({ error: 'invalid' }, 400);
  if (await c.env.paused()) return c.json({ result: 'bot-check', runs: [] });
  const answer = await loadRuns(c.env.token, from, to);
  await pauseOnBotCheck(c.env, Promise.resolve(answer.result));
  return c.json(answer);
});

app.post('/api/calendar', async (c) => {
  const { token, previous } = await calendarToken(c.env.DB, (await readBody(c)).replace === true);
  await c.env.listCalendar(token, previous);
  return c.json({ path: `/calendar/${token}.ics` });
});

// Google Calendar can't sign in, so this address is the secret.
app.get('/calendar/:file', async (c) => {
  const token = /^([\w-]+)\.ics$/.exec(c.req.param('file'))?.[1] ?? '';
  if (!c.env.exists() || !(await isCalendarToken(c.env.DB, token))) return c.text('Not found', 404);
  const { workouts, sync } = await readPlan(c.env.DB);
  return c.body(buildCalendar(workouts, sync.lastSuccess ?? 0), 200, {
    'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex',
  });
});

app.post('/api/state', async (c) => {
  const { key, at, done, movedTo } = await readBody(c);
  const { DB } = c.env;
  const bad = () => c.json({ error: 'invalid' }, 400);
  if (typeof key !== 'string' || typeof at !== 'number' || !Number.isFinite(at)) return bad();
  const workout = await DB.prepare('SELECT date FROM workouts WHERE key = ?').bind(key).first<{ date: string }>();
  if (!workout) return bad();
  // A device clock set in the future must not win forever.
  const time = Math.min(at, Date.now());

  if (typeof done === 'boolean') {
    await DB.prepare(
      `INSERT INTO user_state (key, done, done_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE
       SET done = excluded.done, done_at = excluded.done_at WHERE excluded.done_at >= user_state.done_at`,
    ).bind(key, Number(done), time).run();
    return c.json({ ok: true });
  }
  if (movedTo === null || typeof movedTo === 'string') {
    if (movedTo !== null) {
      const { week_start } = (await DB.prepare('SELECT week_start FROM settings').first<{ week_start: number }>())!;
      const first = weekStart(workout.date, week_start);
      if (!Array.from({ length: 7 }, (_, i) => addDays(first, i)).includes(movedTo)) return bad();
    }
    await DB.prepare(
      `INSERT INTO user_state (key, moved_to, moved_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE
       SET moved_to = excluded.moved_to, moved_at = excluded.moved_at WHERE excluded.moved_at >= user_state.moved_at`,
    ).bind(key, movedTo === workout.date ? null : movedTo, time).run();
    return c.json({ ok: true });
  }
  return bad();
});

app.post('/api/seen', async (c) => {
  const { key, at } = await readBody(c);
  if (typeof key !== 'string' || typeof at !== 'number') return c.json({ error: 'invalid' }, 400);
  await c.env.DB.prepare('UPDATE changes SET seen_at = ? WHERE key = ? AND seen_at IS NULL AND detected_at <= ?')
    .bind(Date.now(), key, at).run();
  return c.json({ ok: true });
});

app.put('/api/settings', async (c) => {
  const { weekStart: day, timeZone, checks, thresholdPace: pace, loadOff, restingHeartRate: resting, maxHeartRate: max } = await readBody(c);
  if ((checks !== undefined && !isChecks(checks)) || (day !== undefined && ![0, 1, 6].includes(day as number)) || (timeZone !== undefined && !isTimeZone(timeZone))) return c.json({ error: 'invalid' }, 400);
  if (pace !== undefined && pace !== null && !isThresholdPace(pace)) return c.json({ error: 'invalid' }, 400);
  if (loadOff !== undefined && typeof loadOff !== 'boolean') return c.json({ error: 'invalid' }, 400);
  const rates = resting !== undefined || max !== undefined;
  if (rates && !areHeartRates(resting, max)) return c.json({ error: 'invalid' }, 400);
  // Null clears the threshold pace and the heart rates. Leaving them out keeps them.
  await c.env.DB.prepare('UPDATE settings SET week_start = COALESCE(?, week_start), time_zone = COALESCE(?, time_zone), checks = COALESCE(?, checks), threshold_pace = CASE WHEN ? THEN ? ELSE threshold_pace END, load_off = COALESCE(?, load_off), resting_heart_rate = CASE WHEN ? THEN ? ELSE resting_heart_rate END, max_heart_rate = CASE WHEN ? THEN ? ELSE max_heart_rate END')
    .bind((day as number | undefined) ?? null, timeZone ?? null, checks ?? null, Number(pace !== undefined), pace ?? null, loadOff === undefined ? null : Number(loadOff), Number(rates), resting ?? null, Number(rates), max ?? null).run();
  await c.env.reschedule();
  return c.json({ ok: true });
});

app.get('/api/race-search', async (c) => c.json(await c.env.raceList()));

const isWebAddress = (v: unknown) => typeof v === 'string' && v.length <= 2000 && v.startsWith('https://') && URL.canParse(v);

app.put('/api/races/:id', async (c) => {
  // The device chooses the id, so sending the same race twice doesn't add it twice.
  const id = c.req.param('id');
  const { name, date, distance, url, primary } = await readBody(c);
  const title = typeof name === 'string' ? name.trim() : '';
  const okDistance = distance === null || (typeof distance === 'number' && distance > 0 && distance <= 1000);
  if (!/^[\w-]{8,64}$/.test(id) || !title || title.length > 200 || !isDate(date) || !okDistance || (url !== null && !isWebAddress(url)) || typeof primary !== 'boolean') {
    return c.json({ error: 'invalid' }, 400);
  }
  const { DB } = c.env;
  const others = await DB.prepare('SELECT COUNT(*) AS n FROM races WHERE id != ?').bind(id).first<{ n: number }>();
  if (others!.n >= MAX_RACES) return c.json({ error: 'too-many' }, 400);
  const zone = await DB.prepare('SELECT time_zone FROM settings').first<{ time_zone: string | null }>();
  const today = localDate(new Date(), zone?.time_zone ?? 'UTC');
  await DB.batch([
    // One upcoming primary race at most. Past ones keep their mark.
    ...(primary && date >= today ? [DB.prepare('UPDATE races SET is_primary = 0 WHERE id != ? AND date >= ?').bind(id, today)] : []),
    DB.prepare(`INSERT INTO races (id, name, date, distance, url, is_primary) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE
      SET name = excluded.name, date = excluded.date, distance = excluded.distance, url = excluded.url, is_primary = excluded.is_primary`)
      .bind(id, title, date, distance as number | null, url as string | null, Number(primary)),
  ]);
  return c.json({ ok: true });
});

app.delete('/api/races/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM races WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

app.get('/api/push', async (c) => c.json({ publicKey: await c.env.pushKey() }));

app.post('/api/push', async (c) => {
  const { endpoint } = await readBody(c);
  if (!isPushAddress(endpoint)) return c.json({ error: 'invalid' }, 400);
  const { DB } = c.env;
  await DB.batch([
    DB.prepare('INSERT OR REPLACE INTO push_devices (endpoint, created_at) VALUES (?, ?)').bind(endpoint, Date.now()),
    DB.prepare('DELETE FROM push_devices WHERE endpoint NOT IN (SELECT endpoint FROM push_devices ORDER BY created_at DESC, rowid DESC LIMIT ?)').bind(MAX_DEVICES),
  ]);
  await c.env.reschedule();
  return c.json({ ok: true });
});

app.delete('/api/push', async (c) => {
  const { endpoint } = await readBody(c);
  if (typeof endpoint !== 'string') return c.json({ error: 'invalid' }, 400);
  await c.env.DB.prepare('DELETE FROM push_devices WHERE endpoint = ?').bind(endpoint).run();
  await c.env.reschedule();
  return c.json({ ok: true });
});

app.post('/api/push/test', async (c) => {
  const { endpoint } = await readBody(c);
  const known = typeof endpoint === 'string' && (await c.env.DB.prepare('SELECT 1 FROM push_devices WHERE endpoint = ?').bind(endpoint).first());
  return c.json({ sent: Boolean(known) && (await c.env.wake(endpoint as string)) });
});

app.all('/api/*', (c) => c.json({ error: 'not-found' }, 404));

interface WorkoutRow { key: string; date: string; content: string; done: number | null; moved_to: string | null; result: 'sent' | 'unknown' | null; sent_at: number | null; sent: string | null }
interface ChangeRow { key: string; kind: string; before: string | null; detected_at: number }
interface StateRow { last_success: number | null; error: string | null; error_since: number | null; time_zone: string | null; week_start: number; tracked_from: string | null; checks: Checks; threshold_pace: number | null; load_off: number; resting_heart_rate: number | null; max_heart_rate: number | null }

interface RaceRow extends Omit<Race, 'primary'> { is_primary: number }

export async function readPlan(DB: D1Database): Promise<Plan> {
  const since = addDays(utcDate(Date.now()), -HISTORY_DAYS);
  const [workouts, changes, state, races] = await DB.batch([
    DB.prepare(`SELECT w.key, w.date, w.content, u.done, u.moved_to, g.result, g.sent_at, g.content AS sent
      FROM workouts w LEFT JOIN user_state u USING (key) LEFT JOIN garmin_sends g USING (key)
      WHERE w.removed = 0 AND w.date >= ? ORDER BY w.date`).bind(since),
    DB.prepare('SELECT key, kind, before, detected_at FROM changes WHERE seen_at IS NULL ORDER BY id'),
    DB.prepare('SELECT last_success, error, error_since, time_zone, week_start, tracked_from, checks, threshold_pace, load_off, resting_heart_rate, max_heart_rate FROM sync_state JOIN settings USING (id)'),
    DB.prepare('SELECT id, name, date, distance, url, is_primary FROM races ORDER BY date, name'),
  ]) as [D1Result<WorkoutRow>, D1Result<ChangeRow>, D1Result<StateRow>, D1Result<RaceRow>];

  const news = new Map<string, ChangeRow[]>();
  for (const row of changes.results) news.set(row.key, [...(news.get(row.key) ?? []), row]);
  const parse = (json: string | null) => (json ? (JSON.parse(json) as Snapshot) : null);

  const shown = workouts.results.map((r): PlanWorkout => {
    const current: Snapshot = { date: r.date, ...(JSON.parse(r.content) as WorkoutContent) };
    const rows = news.get(r.key);
    const before = parse(rows?.[0]?.before ?? null);
    // Changed and then changed back is not news.
    const same = before && JSON.stringify(content(before)) === JSON.stringify(content(current));
    return {
      key: r.key,
      ...current,
      done: r.done === 1,
      movedTo: r.moved_to,
      garmin: r.result && { result: r.result, at: r.sent_at!, changed: r.sent !== sentJson(r.date, r.content) },
      change: rows && !same ? { at: rows.at(-1)!.detected_at, before } : null,
    };
  });
  const removed = [...news].flatMap(([key, rows]) => {
    const last = rows.at(-1)!;
    // Added and removed again before the user saw it is not news either.
    if (last.kind !== 'removed' || rows[0]!.kind === 'added') return [];
    const { date, name } = parse(last.before)!;
    return [{ key, at: last.detected_at, date, name }];
  });
  const s = state.results[0]!;
  return {
    workouts: shown,
    removed,
    races: races.results.map(({ is_primary, ...r }) => ({ ...r, primary: is_primary === 1 })),
    trackedFrom: s.tracked_from,
    sync: { lastSuccess: s.last_success, error: s.error, errorSince: s.error_since },
    settings: { timeZone: s.time_zone, weekStart: s.week_start, checks: s.checks, thresholdPace: s.threshold_pace, loadOff: s.load_off === 1, restingHeartRate: s.resting_heart_rate, maxHeartRate: s.max_heart_rate },
  };
}

const content = ({ date, name, notes, steps }: Snapshot) => [date, name, notes, steps];
