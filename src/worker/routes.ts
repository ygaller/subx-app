import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Plan, PlanWorkout, Snapshot } from '../shared/api.ts';
import { addDays, localDate, weekStart } from '../shared/dates.ts';
import type { WorkoutContent } from '../shared/plan.ts';
import { COOKIE, COOKIE_OPTIONS, createSession, isUsableKey, isValidSession, tryKey } from './auth.ts';
import { buildCalendar, calendarPath, isCalendarToken } from './calendar.ts';
import { sendToGarmin, sentJson } from './garmin.ts';
import { deliver, pushKeys, removeSubscription, saveSubscription } from './push.ts';
import { syncPlan, type SyncEnv } from './sync.ts';

export interface AppEnv extends SyncEnv {
  APP_KEY?: string;
}

const HISTORY_DAYS = 26 * 7;

export const app = new Hono<{ Bindings: AppEnv }>();

app.onError((_e, c) => c.json({ error: 'server' }, 500));

app.use('/api/*', async (c, next) => {
  c.header('cache-control', 'no-store');
  const key = c.env.APP_KEY;
  if (!isUsableKey(key)) return c.json({ error: 'not-set-up' }, 503);
  const open = c.req.path === '/api/unlock';
  if (!open && !(await isValidSession(c.env.DB, key, getCookie(c, COOKIE)))) return c.json({ error: 'locked' }, 401);
  if (c.req.method !== 'GET' && c.req.header('origin') !== new URL(c.req.url).origin) return c.json({ error: 'origin' }, 403);
  return next();
});

async function readBody(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null);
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

app.post('/api/unlock', async (c) => {
  const { key, timeZone } = await readBody(c);
  const appKey = c.env.APP_KEY!;
  const result = await tryKey(c.env.DB, appKey, typeof key === 'string' ? key : '', c.req.header('cf-connecting-ip') ?? '');
  if (result === 'too-many') return c.json({ error: 'too-many' }, 429);
  if (result === 'wrong') return c.json({ error: 'wrong-key' }, 403);
  if (isTimeZone(timeZone)) {
    await c.env.DB.prepare('UPDATE settings SET time_zone = ? WHERE time_zone IS NULL').bind(timeZone).run();
  }
  setCookie(c, COOKIE, await createSession(c.env.DB, appKey), COOKIE_OPTIONS);
  return c.json({ ok: true });
});

app.post('/api/lock', (c) => {
  deleteCookie(c, COOKIE, { path: '/', secure: true });
  return c.json({ ok: true });
});

app.get('/api/plan', async (c) => c.json(await readPlan(c.env.DB)));

app.post('/api/refresh', async (c) => {
  const sync = syncPlan(c.env);
  try {
    // Finish the check even if the app is closed meanwhile.
    c.executionCtx.waitUntil(sync.catch(() => {}));
  } catch { /* no execution context in tests */ }
  return c.json({ result: await sync });
});

app.post('/api/garmin', async (c) => {
  const { key } = await readBody(c);
  if (typeof key !== 'string') return c.json({ error: 'invalid' }, 400);
  const send = sendToGarmin(c.env, key);
  try {
    c.executionCtx.waitUntil(send.catch(() => {}));
  } catch { /* no execution context in tests */ }
  return c.json({ result: await send });
});

app.post('/api/calendar', async (c) => c.json({ path: await calendarPath(c.env.DB, (await readBody(c)).replace === true) }));

// Google Calendar can't sign in, so this address is the secret.
app.get('/calendar/:file', async (c) => {
  const token = /^([\w-]+)\.ics$/.exec(c.req.param('file'))?.[1] ?? '';
  if (!(await isCalendarToken(c.env.DB, token))) return c.text('Not found', 404);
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
  const { weekStart: day, timeZone, quietFrom, quietTo } = await readBody(c);
  const badTime = (v: unknown) => v !== undefined && !(typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v));
  if (badTime(quietFrom) || badTime(quietTo) || (day !== undefined && ![0, 1, 6].includes(day as number)) || (timeZone !== undefined && !isTimeZone(timeZone))) {
    return c.json({ error: 'invalid' }, 400);
  }
  await c.env.DB.prepare('UPDATE settings SET week_start = COALESCE(?, week_start), time_zone = COALESCE(?, time_zone), quiet_from = COALESCE(?, quiet_from), quiet_to = COALESCE(?, quiet_to)')
    .bind(...[day, timeZone, quietFrom, quietTo].map((v) => v ?? null)).run();
  return c.json({ ok: true });
});

app.get('/api/push', async (c) => c.json({ publicKey: (await pushKeys(c.env.DB)).publicKey }));

app.post('/api/push', async (c) =>
  (await saveSubscription(c.env.DB, await readBody(c))) ? c.json({ ok: true }) : c.json({ error: 'invalid' }, 400));

app.delete('/api/push', async (c) => {
  const { endpoint } = await readBody(c);
  if (typeof endpoint !== 'string') return c.json({ error: 'invalid' }, 400);
  await removeSubscription(c.env.DB, endpoint);
  return c.json({ ok: true });
});

app.post('/api/push/test', async (c) => {
  const { endpoint } = await readBody(c);
  if (typeof endpoint !== 'string') return c.json({ error: 'invalid' }, 400);
  const alert = { title: 'Notifications work', body: 'You’ll get one like this when your coach changes the plan.', url: '/' };
  const { accepted } = await deliver(c.env.DB, alert, { fetcher: (input, init) => fetch(input, init), endpoint });
  return c.json({ sent: accepted > 0 });
});

app.all('/api/*', (c) => c.json({ error: 'not-found' }, 404));

interface WorkoutRow { key: string; date: string; content: string; done: number | null; moved_to: string | null; result: 'sent' | 'unknown' | null; sent_at: number | null; sent: string | null }
interface ChangeRow { key: string; kind: string; before: string | null; detected_at: number }
interface StateRow { last_success: number | null; error: string | null; error_since: number | null; time_zone: string | null; week_start: number; tracked_from: string | null; quiet_from: string; quiet_to: string }

export async function readPlan(DB: D1Database): Promise<Plan> {
  const since = addDays(localDate(new Date(), 'UTC'), -HISTORY_DAYS);
  const [workouts, changes, state] = await DB.batch([
    DB.prepare(`SELECT w.key, w.date, w.content, u.done, u.moved_to, g.result, g.sent_at, g.content AS sent
      FROM workouts w LEFT JOIN user_state u USING (key) LEFT JOIN garmin_sends g USING (key)
      WHERE w.removed = 0 AND w.date >= ? ORDER BY w.date`).bind(since),
    DB.prepare('SELECT key, kind, before, detected_at FROM changes WHERE seen_at IS NULL ORDER BY id'),
    DB.prepare('SELECT last_success, error, error_since, time_zone, week_start, tracked_from, quiet_from, quiet_to FROM sync_state JOIN settings USING (id)'),
  ]) as [D1Result<WorkoutRow>, D1Result<ChangeRow>, D1Result<StateRow>];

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
    trackedFrom: s.tracked_from,
    sync: { lastSuccess: s.last_success, error: s.error, errorSince: s.error_since },
    settings: { timeZone: s.time_zone, weekStart: s.week_start, quietFrom: s.quiet_from, quietTo: s.quiet_to },
  };
}

const content = ({ date, name, notes, steps }: Snapshot) => [date, name, notes, steps];
