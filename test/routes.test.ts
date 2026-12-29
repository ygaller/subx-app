import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Plan } from '../src/shared/api.ts';
import { app, type AppEnv } from '../src/worker/routes.ts';
import { testEnv, useDatabase } from './db.ts';

const ORIGIN = 'https://app.example.com';
const database = useDatabase();
let env: AppEnv;

const call = (method: string, path: string, { body, origin = ORIGIN }: { body?: unknown; origin?: string | null } = {}) => {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (origin) headers.origin = origin;
  return app.request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, env);
};
const plan = async () => (await call('GET', '/api/plan')).json<Plan>();

beforeEach(async () => {
  const DB = await database.reset();
  env = testEnv(DB);
  const content = JSON.stringify({ name: 'Easy', notes: '', steps: [] });
  await DB.batch([
    DB.prepare("INSERT INTO workouts (key, subx_id, date, content) VALUES ('a', 'a', date('now'), ?)").bind(content),
    DB.prepare("INSERT INTO workouts (key, subx_id, date, content, removed) VALUES ('gone', 'gone', date('now'), ?, 1)").bind(content),
  ]);
});

describe('signing in', () => {
  it('takes the time zone from the first device only', async () => {
    expect((await call('POST', '/api/start', { body: { timeZone: 'Not/AZone' } })).status).toBe(400);
    await call('POST', '/api/start', { body: { timeZone: 'Asia/Jerusalem' } });
    await call('POST', '/api/start', { body: { timeZone: 'Europe/Paris' } });
    expect((await plan()).settings.timeZone).toBe('Asia/Jerusalem');
  });
  it('is the only thing that creates data', async () => {
    env = testEnv(env.DB, { exists: () => false, create: vi.fn() });
    for (const [m, p] of [['GET', '/api/plan'], ['POST', '/api/refresh'], ['POST', '/api/state'], ['PUT', '/api/settings'], ['POST', '/api/calendar'], ['POST', '/api/garmin'], ['DELETE', '/api/data']] as const) {
      expect((await call(m, p, { body: m === 'GET' ? undefined : {} })).status).toBe(410);
    }
    expect((await call('GET', `/calendar/${'a'.repeat(43)}.ics`)).status).toBe(404);
    expect(env.create).not.toHaveBeenCalled();
    await call('POST', '/api/start', { body: { timeZone: 'Asia/Jerusalem' } });
    expect(env.create).toHaveBeenCalledTimes(1);
  });
});

describe('protection', () => {
  it.each(['https://evil.example.com', null])('rejects writes from %s', async (origin) => {
    expect((await call('POST', '/api/seen', { body: { key: 'a' }, origin })).status).toBe(403);
    expect((await call('DELETE', '/api/data', { origin })).status).toBe(403);
  });
  it('is never cached', async () => {
    expect((await call('GET', '/api/plan')).headers.get('cache-control')).toBe('no-store');
  });
  it('leaves sub-x alone after a bot check, whoever saw it', async () => {
    const seen = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('', { status: 403, headers: { 'cf-mitigated': 'challenge' } }));
    try {
      env.pause = vi.fn(async () => {});
      expect(await (await call('POST', '/api/refresh')).json()).toEqual({ result: 'bot-check' });
      expect(env.pause).toHaveBeenCalledTimes(1);
      const before = seen.mock.calls.length;
      env.paused = async () => true;
      expect(await (await call('POST', '/api/refresh')).json()).toEqual({ result: 'bot-check' });
      expect(await (await call('POST', '/api/garmin', { body: { key: 'a' } })).json()).toEqual({ result: 'bot-check' });
      expect(seen).toHaveBeenCalledTimes(before);
    } finally {
      seen.mockRestore();
    }
  });
});

describe('plan', () => {
  it('returns live workouts without internal data', async () => {
    const p = await plan();
    expect(p.workouts).toMatchObject([{ key: 'a', name: 'Easy', done: false, movedTo: null, change: null }]);
    expect(JSON.stringify(p)).not.toMatch(/calendar_token|subx_id/);
  });
  it('shows unseen changes from the oldest version until acknowledged', async () => {
    const v = (name: string) => JSON.stringify({ date: '2026-12-23', name, notes: '', steps: [] });
    await env.DB.batch([
      env.DB.prepare("INSERT INTO changes (key, kind, before, after, detected_at) VALUES ('a', 'changed', ?, ?, 1)").bind(v('One'), v('Two')),
      env.DB.prepare("INSERT INTO changes (key, kind, before, after, detected_at) VALUES ('a', 'changed', ?, ?, 2)").bind(v('Two'), v('Easy')),
      env.DB.prepare("INSERT INTO changes (key, kind, before, detected_at) VALUES ('gone', 'removed', ?, 3)").bind(v('Old')),
    ]);
    const before = await plan();
    expect(before.workouts[0]!.change).toMatchObject({ at: 2, before: { name: 'One' } });
    expect(before.removed).toEqual([{ key: 'gone', at: 3, date: '2026-12-23', name: 'Old' }]);
    await call('POST', '/api/seen', { body: { key: 'a', at: 2 } });
    await call('POST', '/api/seen', { body: { key: 'gone', at: 3 } });
    const after = await plan();
    expect([after.workouts[0]!.change, after.removed]).toEqual([null, []]);
  });
  it('does not acknowledge a change that arrived later', async () => {
    const v = JSON.stringify({ date: '2026-12-23', name: 'One', notes: '', steps: [] });
    await env.DB.prepare("INSERT INTO changes (key, kind, before, after, detected_at) VALUES ('a', 'changed', ?1, ?1, 5)").bind(v).run();
    await call('POST', '/api/seen', { body: { key: 'a', at: 4 } });
    expect((await plan()).workouts[0]!.change).not.toBeNull();
  });
});

describe('ticks and moves', () => {
  it('the newest wins, separately for each field', async () => {
    const send = (body: unknown) => call('POST', '/api/state', { body });
    const date = (await plan()).workouts[0]!.date;
    await send({ key: 'a', at: 200, done: true });
    await send({ key: 'a', at: 100, done: false });
    expect((await send({ key: 'a', at: 150, movedTo: date })).status).toBe(200);
    expect((await plan()).workouts[0]).toMatchObject({ done: true, movedTo: null });
    expect((await env.DB.prepare('SELECT done_at, moved_at FROM user_state').first())).toEqual({ done_at: 200, moved_at: 150 });
  });
  it('rejects a day outside the week, an unknown workout and nonsense', async () => {
    for (const body of [{ key: 'a', at: 1, movedTo: '2020-01-01' }, { key: 'a', at: 1, movedTo: 'x' }, { key: 'nope', at: 1, done: true }, { key: 'a', done: true }, { key: 'a', at: 1 }, 5]) {
      expect((await call('POST', '/api/state', { body })).status).toBe(400);
    }
  });
  it('a clock set in the future cannot block later ticks', async () => {
    await call('POST', '/api/state', { body: { key: 'a', at: Date.now() * 2, done: true } });
    await new Promise((r) => setTimeout(r, 5));
    await call('POST', '/api/state', { body: { key: 'a', at: Date.now(), done: false } });
    expect((await plan()).workouts[0]!.done).toBe(false);
  });
});

it('saves settings', async () => {
  expect((await call('PUT', '/api/settings', { body: { weekStart: 1, timeZone: 'Europe/Paris', checks: 'h' } })).status).toBe(200);
  expect((await call('PUT', '/api/settings', { body: { checks: '2' } })).status).toBe(400);
  expect((await call('PUT', '/api/settings', { body: { weekStart: 9 } })).status).toBe(400);
  expect((await call('PUT', '/api/settings', { body: { timeZone: 'Mars/Base' } })).status).toBe(400);
  expect((await plan()).settings).toEqual({ weekStart: 1, timeZone: 'Europe/Paris', checks: 'h', thresholdPace: null, loadOff: false, restingHeartRate: null, maxHeartRate: null });
});

it('saves, keeps and clears the threshold pace', async () => {
  const put = async (body: unknown) => (await call('PUT', '/api/settings', { body })).status;
  const saved = async () => (await plan()).settings.thresholdPace;
  expect([await put({ thresholdPace: 270 }), await saved()]).toEqual([200, 270]);
  for (const thresholdPace of [0, 119, 901, 270.5, '270', true]) expect(await put({ thresholdPace })).toBe(400);
  expect([await put({ weekStart: 1 }), await saved()]).toEqual([200, 270]);
  expect([await put({ thresholdPace: null }), await saved()]).toEqual([200, null]);
});

it('saves, keeps and clears the heart rates together', async () => {
  const put = async (body: unknown) => (await call('PUT', '/api/settings', { body })).status;
  const saved = async () => { const { restingHeartRate, maxHeartRate } = (await plan()).settings; return [restingHeartRate, maxHeartRate]; };
  expect([await put({ restingHeartRate: 50, maxHeartRate: 185 }), await saved()]).toEqual([200, [50, 185]]);
  for (const bad of [{ restingHeartRate: 50 }, { maxHeartRate: null }, { restingHeartRate: null, maxHeartRate: 185 }, { restingHeartRate: 10, maxHeartRate: 185 }, { restingHeartRate: '50', maxHeartRate: 185 }]) expect(await put(bad)).toBe(400);
  expect([await put({ weekStart: 1 }), await saved()]).toEqual([200, [50, 185]]);
  expect([await put({ restingHeartRate: null, maxHeartRate: null }), await saved()]).toEqual([200, [null, null]]);
});

describe('runs', () => {
  const get = (query: string) => call('GET', `/api/runs?${query}`);
  const range = 'from=2026-06-01&to=2026-12-01';
  const answer = (make: () => Response) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => make());
  it('passes runs through and stores nothing', async () => {
    const seen = answer(() => Response.json({ success: true, value: [
      { _id: 'a', runnerId: 'r', activityName: 'Morning', activityType: 'RUNNING', startTimeInSeconds: 1_790_000_000, startTimeOffsetInSeconds: 7200, distanceInMeters: 5000, durationInSeconds: 1500, averageHeartRateInBeatsPerMinute: 150 },
      { _id: 'w', runnerId: 'r', activityName: 'Walk', activityType: 'WALKING', startTimeInSeconds: 1_790_000_000 },
    ] }));
    try {
      const before = await plan();
      expect(await (await get(range)).json()).toEqual({ result: 'ok', runs: [{ id: 'a', name: 'Morning', start: 1_790_000_000, offset: 7200, meters: 5000, seconds: 1500, heartRate: 150, maxHeartRate: null }] });
      const url = new URL(String(seen.mock.calls[0]![0]));
      expect(url.pathname).toBe('/activity/getSummaries');
      // A day more on each side, so time zones can't cut off an edge.
      expect([url.searchParams.get('from'), url.searchParams.get('to')]).toEqual(['2026-05-31T00:00:00.000Z', '2026-12-02T00:00:00.000Z']);
      expect(await plan()).toEqual(before);
    } finally { seen.mockRestore(); }
  });
  it('rejects a missing, reversed or long range', async () => {
    for (const q of ['', 'from=2026-06-01', 'from=x&to=y', 'from=2026-06-01&to=2026-06-01', 'from=2026-06-02&to=2026-06-01', 'from=2025-01-01&to=2026-01-01']) expect((await get(q)).status, q).toBe(400);
  });
  it.each([
    [() => Response.json({}, { status: 401 }), 'login'], [() => Response.json({}, { status: 503 }), 'unavailable'], [() => new Response('<html>'), 'malformed'],
    [() => Response.json({ success: true, value: [{ _id: 'a', runnerId: '1' }, { _id: 'b', runnerId: '2' }] }), 'several-runners'],
  ])('says what went wrong %#', async (make, result) => {
    const seen = answer(make);
    try { expect(await (await get(range)).json()).toEqual({ result, runs: [] }); } finally { seen.mockRestore(); }
  });
  it('leaves sub-x alone after a bot check', async () => {
    const seen = answer(() => new Response('', { status: 403, headers: { 'cf-mitigated': 'challenge' } }));
    try {
      env.pause = vi.fn(async () => {});
      expect(await (await get(range)).json()).toEqual({ result: 'bot-check', runs: [] });
      expect(env.pause).toHaveBeenCalledTimes(1);
      env.paused = async () => true;
      expect(await (await get(range)).json()).toEqual({ result: 'bot-check', runs: [] });
      expect(seen).toHaveBeenCalledTimes(1);
    } finally { seen.mockRestore(); }
  });
});

it('turns load off and on without losing the threshold pace', async () => {
  const put = async (body: unknown) => (await call('PUT', '/api/settings', { body })).status;
  await put({ thresholdPace: 270 });
  expect(await put({ loadOff: true })).toBe(200);
  expect(await put({ weekStart: 1 })).toBe(200);
  expect((await plan()).settings).toMatchObject({ thresholdPace: 270, loadOff: true });
  for (const loadOff of [1, 'true', null]) expect(await put({ loadOff })).toBe(400);
  expect(await put({ loadOff: false })).toBe(200);
  expect((await plan()).settings).toMatchObject({ thresholdPace: 270, loadOff: false });
});

it('keeps at most ten devices, the newest ones', async () => {
  for (let i = 0; i < 12; i++) expect((await call('POST', '/api/push', { body: { endpoint: `https://fcm.googleapis.com/${i}` } })).status).toBe(200);
  const { results } = await env.DB.prepare('SELECT endpoint FROM push_devices').all<{ endpoint: string }>();
  expect(results).toHaveLength(10);
  expect(results.map((r) => r.endpoint)).toContain('https://fcm.googleapis.com/11');
  expect(results.map((r) => r.endpoint)).not.toContain('https://fcm.googleapis.com/0');
});

it('stops reading a request that is too large, even when it doesn’t say so', async () => {
  let sent = 0;
  const body = new ReadableStream({ pull(c) { sent += 4096; c.enqueue(new TextEncoder().encode(' '.repeat(4096))); if (sent > 4_000_000) c.close(); } });
  const res = await app.request(`${ORIGIN}/api/seen`, { method: 'POST', headers: { origin: ORIGIN }, body, duplex: 'half' } as RequestInit, env);
  expect(res.status).toBe(400);
  expect(sent).toBeLessThan(200_000);
});

describe('races', () => {
  const race = { name: ' מרתון ', date: '2027-02-26', distance: 42.2, url: 'https://race.example.com/', primary: true };
  const put = (id: string, over: object = {}) => call('PUT', `/api/races/${id}`, { body: { ...race, ...over } });
  it('adds, edits and removes, and a repeated request changes nothing', async () => {
    expect((await plan()).races).toEqual([]);
    expect((await put('race-one')).status).toBe(200);
    expect((await put('race-one')).status).toBe(200);
    expect((await plan()).races).toEqual([{ id: 'race-one', ...race, name: 'מרתון' }]);
    await put('race-one', { date: '2027-02-27', distance: null, url: null, primary: false });
    expect((await plan()).races).toMatchObject([{ date: '2027-02-27', distance: null, url: null, primary: false }]);
    for (let i = 0; i < 2; i++) expect((await call('DELETE', '/api/races/race-one')).status).toBe(200);
    expect((await plan()).races).toEqual([]);
  });
  it('has one upcoming primary race at most, sorted by date', async () => {
    await put('race-one', { date: '2088-02-26' });
    await put('race-two', { date: '2088-01-08' });
    expect((await plan()).races.map((r) => [r.id, r.primary])).toEqual([['race-two', true], ['race-one', false]]);
    await put('race-two', { date: '2088-01-08', primary: false });
    expect((await plan()).races.filter((r) => r.primary)).toEqual([]);
  });
  const primaries = async () => (await plan()).races.filter((r) => r.primary).map((r) => r.id);
  it('keeps every past primary race beside the upcoming one', async () => {
    await put('upcoming', { date: '2088-01-08' });
    await put('past-one', { date: '2020-01-08' });
    await put('past-two', { date: '2021-01-08' });
    expect(await primaries()).toEqual(['past-one', 'past-two', 'upcoming']);
    await put('upcoming-two', { date: '2088-02-08' });
    expect(await primaries()).toEqual(['past-one', 'past-two', 'upcoming-two']);
    await put('past-one', { date: '2088-03-08' });
    expect(await primaries()).toEqual(['past-two', 'past-one']);
  });
  it('counts a race today as upcoming, in the runner’s time zone', async () => {
    await call('PUT', '/api/settings', { body: { timeZone: 'Pacific/Kiritimati' } });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-03-10T12:00:00Z') }); // Already 11 March there.
    try {
      await put('yesterday', { date: '2027-03-10' });
      await put('race-today', { date: '2027-03-11' });
      expect(await primaries()).toEqual(['yesterday', 'race-today']);
      await put('race-later', { date: '2027-04-01' });
      expect(await primaries()).toEqual(['yesterday', 'race-later']);
    } finally {
      vi.useRealTimers();
    }
  });
  it.each([
    { name: ' ' }, { name: 5 }, { name: 'x'.repeat(201) }, { date: '2027-02-30' }, { date: '27-02-26' }, { date: '9999-01-01' }, { distance: 0 }, { distance: '5' }, { distance: 5000 },
    { url: 'http://race.example.com' }, { url: 'javascript:alert(1)' }, { url: 'x' }, { url: `https://e.com/${'x'.repeat(2000)}` }, { primary: 1 },
  ])('rejects %j', async (over) => {
    expect((await put('race-one', over)).status).toBe(400);
    expect((await plan()).races).toEqual([]);
  });
  it('rejects strange ids and more than 100 races', async () => {
    expect((await put('a')).status).toBe(400);
    expect((await put('x'.repeat(80))).status).toBe(400);
    await env.DB.batch(Array.from({ length: 100 }, (_, i) => env.DB.prepare("INSERT INTO races (id, name, date) VALUES (?, 'x', '2027-01-01')").bind(`number-${i}`)));
    expect(await (await put('one-more-race')).json()).toEqual({ error: 'too-many' });
    expect((await put('number-5')).status).toBe(200);
  });
  it('passes on the race list', async () => {
    const list = { races: [], updated: { runpanel: 1, rundida: null } };
    env.raceList = async () => list;
    expect(await (await call('GET', '/api/race-search')).json()).toEqual(list);
  });
});
