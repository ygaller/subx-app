import { type APIRequestContext, expect, test } from '@playwright/test';
import type { Plan, RaceList } from '../src/shared/api.ts';
import { mint } from './keys.ts';

const ORIGIN = 'http://localhost:8798';
let count = 0;

/** A new invented runner, signed in and with a plan. */
async function runner(request: APIRequestContext, { ready = true } = {}) {
  const name = `runner-${test.info().workerIndex}-${Date.now()}-${count++}`;
  const token = await mint(name);
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    request.fetch(path, { method, data: body, headers: { origin: ORIGIN, authorization: `Bearer ${token}`, ...headers } });
  const plan = async () => (await (await call('GET', '/api/plan')).json()) as Plan;
  if (ready) {
    expect((await call('POST', '/api/start', { timeZone: 'Asia/Jerusalem' })).status()).toBe(200);
    expect(await (await call('POST', '/api/refresh')).json()).toEqual({ result: 'synced' });
  }
  return { name, token, call, plan };
}
const ROUTES: [string, string, unknown?][] = [
  ['GET', '/api/plan'], ['POST', '/api/start', { timeZone: 'Asia/Jerusalem' }], ['POST', '/api/refresh'], ['POST', '/api/state', {}], ['POST', '/api/seen', {}],
  ['PUT', '/api/settings', {}], ['POST', '/api/garmin', {}], ['POST', '/api/calendar', {}], ['GET', '/api/runs?from=2026-06-01&to=2026-12-01'], ['GET', '/api/race-search'], ['PUT', '/api/races/shared-id', {}], ['DELETE', '/api/races/shared-id'], ['GET', '/api/push'], ['POST', '/api/push', {}], ['DELETE', '/api/push', {}], ['POST', '/api/push/test', {}], ['DELETE', '/api/data'], ['GET', '/api/anything'],
];

test('each runner sees and changes only their own data', async ({ request }) => {
  const [a, b] = await Promise.all([runner(request), runner(request)]);
  const before = await b.plan();
  expect(before.workouts).toHaveLength(3);
  expect(JSON.stringify(before)).not.toContain(a.name);
  expect(JSON.stringify(await a.plan())).not.toContain(b.name);

  const day = before.workouts[0]!.date;
  const key = `${a.name}-zones`;
  // B knows the names of A's workouts, and tries every route that takes one.
  expect((await b.call('POST', '/api/state', { key, at: Date.now(), done: true })).status()).toBe(400);
  expect((await b.call('POST', '/api/state', { key, at: Date.now(), movedTo: day })).status()).toBe(400);
  await b.call('POST', '/api/seen', { key, at: Date.now() * 2 });
  expect(await (await b.call('POST', '/api/garmin', { key })).json()).toEqual({ result: 'missing' });
  // Naming another runner anywhere in a request changes nothing.
  for (const headers of [{ 'x-runner': a.name }, { 'x-user-id': a.name }, { cookie: `account=${a.name}` }]) {
    expect(await (await b.call('GET', `/api/plan?runner=${a.name}&account=${a.name}`, undefined, headers)).json()).toEqual(before);
  }

  await a.call('POST', '/api/state', { key, at: Date.now(), done: true });
  await a.call('PUT', '/api/settings', { weekStart: 1, timeZone: 'Europe/Paris' });
  expect((await a.plan()).workouts.find((w) => w.key === key)!.done).toBe(true);
  expect(await b.plan()).toEqual(before);

  expect(await (await a.call('POST', '/api/garmin', { key })).json()).toEqual({ result: 'sent' });
  const sends = (await (await request.get('/test/sends')).json()) as string[];
  expect(sends.filter((s) => s.includes(a.name))).toEqual([`${a.name} sent ${key}`]);
  expect(sends.filter((s) => s.includes(b.name))).toEqual([]);
});

test('many runners at once never get each other’s answers', async ({ request }) => {
  const all = await Promise.all(Array.from({ length: 6 }, () => runner(request)));
  const plans = await Promise.all([...all, ...all, ...all].map(async (r) => [r.name, await r.plan()] as const));
  for (const [name, plan] of plans) expect(new Set(plan.workouts.map((w) => w.notes))).toEqual(new Set([`only for ${name}`]));
});

test('no route opens without a valid token', async ({ request }) => {
  const a = await runner(request);
  const before = await a.plan();
  const [head, , signature] = a.token.split('.');
  const other = (await mint('someone-else')).split('.');
  const second = 1000;
  const bad = {
    none: '', nonsense: 'abc', expired: await mint(a.name, { exp: Math.floor(Date.now() / second) - 1 }), 'another app': await mint(a.name, { aud: 'other' }),
    'another issuer': await mint(a.name, { iss: 'https://example.com' }), 'signed by someone else': await mint(a.name, {}, true),
    'altered account': `${head}.${other[1]}.${signature}`, 'swapped signature': `${a.token.split('.').slice(0, 2).join('.')}.${other[2]}`,
    unsigned: `${Buffer.from('{"alg":"none"}').toString('base64url')}.${a.token.split('.')[1]}.`,
  };
  await Promise.all(Object.entries(bad).flatMap(([why, token]) => ROUTES.map(async ([method, path, body]) => {
    const res = await a.call(method, path, body, { authorization: `Bearer ${token}` });
    expect(`${why} ${method} ${path} ${res.status()} ${await res.text()}`).toBe(`${why} ${method} ${path} 401 {"error":"signed-out"}`);
  })));
  expect(await a.plan()).toEqual(before);
});

test('requests from another website can’t change anything', async ({ request }) => {
  const a = await runner(request);
  for (const [method, path, body] of ROUTES.filter(([m]) => m !== 'GET')) expect((await a.call(method, path, body, { origin: 'https://evil.example.com' })).status()).toBe(403);
});

test('a calendar link opens one runner’s workouts, and only the current link', async ({ request }) => {
  const [a, b] = await Promise.all([runner(request), runner(request)]);
  const link = async (r: typeof a, replace = false) => ((await (await r.call('POST', '/api/calendar', { replace })).json()) as { path: string }).path;
  const [ofA, ofB] = [await link(a), await link(b)];
  const text = async (path: string) => { const res = await request.get(path); return `${res.status()} ${(await res.text()).replaceAll('\r\n ', '')}`; };
  expect(await text(ofA)).toContain(`only for ${a.name}`);
  expect(await text(ofA)).not.toContain(b.name);
  const next = await link(a, true);
  expect(await text(ofA)).toBe('404 Not found');
  expect(await text(next)).toContain(`only for ${a.name}`);
  expect(await text(ofB)).toContain(`only for ${b.name}`);
  expect(await text(`/calendar/${'a'.repeat(43)}.ics`)).toBe('404 Not found');
});

test('the server keeps no token, email, account number or profile details', async ({ request }) => {
  const a = await runner(request);
  await a.call('POST', '/api/garmin', { key: `${a.name}-zones` });
  const { path } = (await (await a.call('POST', '/api/calendar', {})).json()) as { path: string };
  const { dump, due } = (await (await request.get(`/test/dump?calendar=${path.slice(10, -4)}`)).json()) as { dump: string; due: number };
  const directory = await (await request.get('/test/directory')).text();
  expect(dump).toContain('Threshold');
  for (const secret of [a.token, a.token.split('.')[2]!, `${a.name}@example.com`, 'PHONE-IN-ANSWER', 'eyJ']) {
    expect(dump).not.toContain(secret);
    expect(directory).not.toContain(secret);
  }
  // The invented workouts carry the runner's name. The shared directory must not.
  expect(directory).not.toContain(a.name);
  expect(directory).not.toContain(path.slice(10, -4));
  // Unused data goes after about six months.
  expect(Math.round((due - Date.now()) / 86_400_000)).toBe(183);
});

test('deleting removes everything, stays deleted, and leaves others alone', async ({ request }) => {
  const [a, b, c] = await Promise.all([runner(request), runner(request), runner(request)]);
  const before = await b.plan();
  await a.call('POST', '/api/state', { key: `${a.name}-zones`, at: Date.now(), done: true });
  const link = async (r: typeof a) => ((await (await r.call('POST', '/api/calendar', {})).json()) as { path: string }).path;
  const [ofA, ofC] = [await link(a), await link(c)];
  expect((await a.call('DELETE', '/api/data')).status()).toBe(200);
  expect((await request.get(ofA)).status()).toBe(404);
  // Another device that is still signed in can't bring it back.
  for (const [method, path, body] of ROUTES.filter(([, p]) => p !== '/api/start')) expect(`${path} ${(await a.call(method, path, body)).status()}`).toBe(`${path} 410`);
  expect(await b.plan()).toEqual(before);
  // Signing in again starts fresh.
  await a.call('POST', '/api/start', { timeZone: 'Asia/Jerusalem' });
  expect((await a.plan()).workouts).toEqual([]);
  // Six months without use does the same.
  expect(await (await request.get(`/test/expire?calendar=${ofC.slice(10, -4)}`)).json()).toEqual({ dump: '[]', due: null });
  expect((await c.call('GET', '/api/plan')).status()).toBe(410);
  expect((await request.get(ofC)).status()).toBe(404);
});

test('a change by the coach is found, shown and acknowledged', async ({ request }) => {
  const a = await runner(request);
  const { path } = (await (await a.call('POST', '/api/calendar', {})).json()) as { path: string };
  expect(await (await a.call('POST', '/api/refresh')).json()).toEqual({ result: 'skipped' });
  await request.get(`/test/rewind?calendar=${path.slice(10, -4)}`);
  expect(await (await a.call('POST', '/api/refresh')).json()).toEqual({ result: 'synced' });
  const changed = (await a.plan()).workouts.filter((w) => w.change);
  expect(changed.map((w) => w.key)).toEqual([`${a.name}-threshold`]);
  expect(changed[0]!.steps[0]).toMatchObject({ duration: { meters: 5000 } });
  expect(changed[0]!.change!.before!.steps[0]).toMatchObject({ duration: { meters: 4000 } });
  await a.call('POST', '/api/seen', { key: changed[0]!.key, at: changed[0]!.change!.at });
  expect((await a.plan()).workouts.filter((w) => w.change)).toEqual([]);
});

test('wake-ups go only to the runner’s own devices, say nothing, and stop when asked', async ({ request }) => {
  const [a, b] = await Promise.all([runner(request), runner(request)]);
  const link = async (r: typeof a) => ((await (await r.call('POST', '/api/calendar', {})).json()) as { path: string }).path.slice(10, -4);
  const [ofA, ofB] = [await link(a), await link(b)];
  const state = async (l: string, action = 'dump') => (await (await request.get(`/test/${action}?calendar=${l}`)).json()) as { dump: string; due: number };
  const address = (r: typeof a, end: string) => `https://fcm.googleapis.com/fcm/send/${r.name}/${end}`;
  const wakes = async (r: typeof a) => ((await (await request.get('/test/wakes')).json()) as { to: string; body: unknown; headers: Record<string, string> }[]).filter((w) => w.to.includes(r.name));

  for (const bad of ['https://example.com/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.example.com/x', `https://x${'@'}fcm.googleapis.com/x`, 'https://localhost/x', 5]) {
    expect((await a.call('POST', '/api/push', { endpoint: bad })).status()).toBe(400);
  }
  for (const end of ['one', 'gone']) expect((await a.call('POST', '/api/push', { endpoint: address(a, end) })).status()).toBe(200);
  await b.call('POST', '/api/push', { endpoint: address(b, 'one') });
  // Planned for one of the coming check times, not six months away.
  expect((await state(ofA)).due - Date.now()).toBeLessThan(13 * 3_600_000);

  // B can't wake A's device.
  expect(await (await b.call('POST', '/api/push/test', { endpoint: address(a, 'one') })).json()).toEqual({ sent: false });
  await b.call('DELETE', '/api/push', { endpoint: address(a, 'one') });

  const { due } = await state(ofA, 'wake');
  expect(due).toBeGreaterThan(Date.now());
  const sent = await wakes(a);
  expect(sent.map((w) => w.to).sort()).toEqual([address(a, 'gone'), address(a, 'one')]);
  expect(sent.map((w) => w.body)).toEqual([null, null]);
  expect(sent[0]!.headers.authorization).toMatch(/^vapid t=[\w.-]+, k=[\w-]+$/);
  expect(JSON.stringify(sent)).not.toContain('Bearer');
  expect(await wakes(b)).toEqual([]);
  // The dead address is forgotten, and an alarm that comes early wakes nobody.
  await state(ofA, 'alarm');
  await state(ofA, 'wake');
  expect((await wakes(a)).slice(2).map((w) => w.to)).toEqual([address(a, 'one')]);

  await a.call('DELETE', '/api/push', { endpoint: address(a, 'one') });
  expect(Math.round(((await state(ofA)).due - Date.now()) / 86_400_000)).toBe(183);
  await state(ofA, 'wake');
  expect(await wakes(a)).toHaveLength(3);
});

test('new data survives an alarm right after signing in', async ({ request }) => {
  const a = await runner(request, { ready: false });
  await a.call('POST', '/api/start', { timeZone: 'Asia/Jerusalem' });
  const { path } = (await (await a.call('POST', '/api/calendar', {})).json()) as { path: string };
  await request.get(`/test/alarm?calendar=${path.slice(10, -4)}`);
  expect((await a.call('GET', '/api/plan')).status()).toBe(200);
});

test('runs go only to their runner, and the server keeps nothing about them', async ({ request }) => {
  const [a, b] = await Promise.all([runner(request), runner(request)]);
  const today = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - 100 * 86_400_000).toISOString().slice(0, 10);
  const runs = async (r: typeof a, extra = '') => (await r.call('GET', `/api/runs?from=${from}&to=${today}${extra}`)).text();
  const own = (r: typeof a) => ({ id: `${r.name}-RUNNING`, name: `RUNNING of ${r.name}`, start: expect.any(Number), offset: 7200, meters: 7654, seconds: 2345, heartRate: 143, maxHeartRate: null });
  const answers = await Promise.all([a, b, a, b].map((r) => runs(r)));
  [a, b, a, b].forEach((r, i) => expect(JSON.parse(answers[i]!)).toEqual({ result: 'ok', runs: [own(r)] }));
  expect(await runs(b, `&runner=${a.name}&runnerId=${a.name}`)).not.toContain(a.name);

  const { path } = (await (await a.call('POST', '/api/calendar', {})).json()) as { path: string };
  const { dump } = (await (await request.get(`/test/dump?calendar=${path.slice(10, -4)}`)).json()) as { dump: string };
  const kept = dump + (await (await request.get('/test/directory')).text()) + JSON.stringify(await a.plan()) + (await (await request.get(path)).text());
  for (const part of ['RUNNING', 'WALKING', '12.345678']) expect(kept).not.toContain(part);
  // Whole numbers only, because random keys and hashes can have these digits inside.
  for (const number of [/\b7654\b/, /\b2345\b/]) expect(kept).not.toMatch(number);
});

test('races are private, and deleted with the rest', async ({ request }) => {
  const [a, b] = await Promise.all([runner(request), runner(request)]);
  const race = (name: string) => ({ name, date: '2088-06-01', distance: 42.2, url: null, primary: true });
  // The same id on purpose: it must only ever mean the runner's own race.
  expect((await a.call('PUT', '/api/races/shared-id', race('race of A'))).status()).toBe(200);
  expect((await b.plan()).races).toEqual([]);
  expect((await b.call('PUT', '/api/races/shared-id', race('race of B'))).status()).toBe(200);
  expect((await a.plan()).races).toMatchObject([{ name: 'race of A', primary: true }]);
  expect((await b.call('DELETE', '/api/races/shared-id')).status()).toBe(200);
  expect((await a.plan()).races).toHaveLength(1);
  const { path } = (await (await a.call('POST', '/api/calendar', {})).json()) as { path: string };
  expect(await (await request.get(path)).text()).not.toContain('race of A');
  await a.call('DELETE', '/api/data');
  await a.call('POST', '/api/start', { timeZone: 'Asia/Jerusalem' });
  expect((await a.plan()).races).toEqual([]);
});

test('everyone shares one download of the race lists, which says nothing about them', async ({ request }) => {
  const [a, b] = await Promise.all([runner(request), runner(request)]);
  const lists = await Promise.all([a, b, a].map(async (r) => (await (await r.call('GET', '/api/race-search')).json()) as RaceList));
  expect(lists[0]!.races).toHaveLength(57);
  expect(lists[1]).toEqual(lists[0]);
  const asked = (await (await request.get('/test/race-requests')).json()) as string[];
  expect(asked).toHaveLength(2);
  for (const secret of [a.name, b.name, a.token, 'authorization', 'cookie']) expect(asked.join().toLowerCase()).not.toContain(secret.toLowerCase());
});
