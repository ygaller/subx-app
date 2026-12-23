import { beforeEach, describe, expect, it } from 'vitest';
import type { Plan } from '../src/shared/api.ts';
import { app } from '../src/worker/routes.ts';
import type { AppEnv } from '../src/worker/routes.ts';
import { useDatabase } from './db.ts';

const ORIGIN = 'https://app.example.com';
const APP_KEY = 'invented-test-key-0123456789';
const database = useDatabase();
let env: AppEnv;

const call = (method: string, path: string, { body, cookie, origin = ORIGIN, ip = '1.1.1.1' }: { body?: unknown; cookie?: string; origin?: string | null; ip?: string } = {}) => {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'cf-connecting-ip': ip };
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  return app.request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, env);
};
const unlock = async (key = APP_KEY, ip?: string, timeZone = 'Asia/Jerusalem') => call('POST', '/api/unlock', { body: { key, timeZone }, ip });
const session = async () => (await unlock()).headers.get('set-cookie')!.split(';')[0]!;
const plan = async (cookie: string) => (await call('GET', '/api/plan', { cookie })).json<Plan>();

beforeEach(async () => {
  const DB = await database.reset();
  env = { DB, APP_KEY } as AppEnv;
  const content = JSON.stringify({ name: 'Easy', notes: '', steps: [] });
  await DB.batch([
    DB.prepare("INSERT INTO workouts (key, subx_id, date, content) VALUES ('a', 'a', date('now'), ?)").bind(content),
    DB.prepare("INSERT INTO workouts (key, subx_id, date, content, removed) VALUES ('gone', 'gone', date('now'), ?, 1)").bind(content),
  ]);
});

describe('unlocking', () => {
  it('gives a protected one-year session', async () => {
    const cookie = (await unlock()).headers.get('set-cookie')!;
    expect(cookie).toMatch(/^__Host-session=/);
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/', 'Max-Age=31536000']) expect(cookie).toContain(part);
    expect(cookie).not.toContain(APP_KEY);
  });
  it('rejects a wrong key', async () => {
    const res = await unlock('wrong');
    expect(res.status).toBe(403);
    expect(res.headers.get('set-cookie')).toBeNull();
  });
  it('limits guessing per address, and does not disturb others', async () => {
    const cookie = await session();
    for (let i = 0; i < 10; i++) await unlock('wrong', '9.9.9.9');
    expect((await unlock(APP_KEY, '9.9.9.9')).status).toBe(429);
    expect((await unlock(APP_KEY, '2.2.2.2')).status).toBe(200);
    expect((await call('GET', '/api/plan', { cookie })).status).toBe(200);
  });
  it('refuses to run with a missing or short key', async () => {
    env.APP_KEY = 'short';
    expect((await unlock('short')).status).toBe(503);
    env.APP_KEY = undefined;
    expect((await unlock('')).status).toBe(503);
  });
  it('takes the time zone from the first device only', async () => {
    await unlock(APP_KEY, undefined, 'Not/AZone');
    expect((await plan(await session())).settings.timeZone).toBe('Asia/Jerusalem');
    await unlock(APP_KEY, undefined, 'Europe/Paris');
    expect((await plan(await session())).settings.timeZone).toBe('Asia/Jerusalem');
  });
});

describe('protection', () => {
  it.each([['GET', '/api/plan'], ['POST', '/api/refresh'], ['POST', '/api/state'], ['POST', '/api/seen'], ['PUT', '/api/settings'], ['GET', '/api/anything']])('%s %s needs a session', async (m, p) => {
    expect((await call(m, p, { body: m === 'GET' ? undefined : {} })).status).toBe(401);
    expect((await call(m, p, { body: m === 'GET' ? undefined : {}, cookie: '__Host-session=99999999999999.abc' })).status).toBe(401);
  });
  it('changing the key signs every device out', async () => {
    const cookie = await session();
    env.APP_KEY = `${APP_KEY}-changed`;
    expect((await call('GET', '/api/plan', { cookie })).status).toBe(401);
  });
  it.each(['https://evil.example.com', null])('rejects writes from %s', async (origin) => {
    expect((await call('POST', '/api/seen', { cookie: await session(), body: { key: 'a' }, origin })).status).toBe(403);
  });
  it('is never cached', async () => {
    expect((await call('GET', '/api/plan', { cookie: await session() })).headers.get('cache-control')).toBe('no-store');
  });
});

describe('plan', () => {
  it('returns live workouts without internal data', async () => {
    const p = await plan(await session());
    expect(p.workouts).toMatchObject([{ key: 'a', name: 'Easy', done: false, movedTo: null, change: null }]);
    expect(JSON.stringify(p)).not.toMatch(/session_secret|api_key|subx_id/);
  });
  it('shows unseen changes from the oldest version until acknowledged', async () => {
    const cookie = await session();
    const v = (name: string) => JSON.stringify({ date: '2026-12-23', name, notes: '', steps: [] });
    await env.DB.batch([
      env.DB.prepare("INSERT INTO changes (key, kind, before, after, detected_at) VALUES ('a', 'changed', ?, ?, 1)").bind(v('One'), v('Two')),
      env.DB.prepare("INSERT INTO changes (key, kind, before, after, detected_at) VALUES ('a', 'changed', ?, ?, 2)").bind(v('Two'), v('Easy')),
      env.DB.prepare("INSERT INTO changes (key, kind, before, detected_at) VALUES ('gone', 'removed', ?, 3)").bind(v('Old')),
    ]);
    const before = await plan(cookie);
    expect(before.workouts[0]!.change).toMatchObject({ at: 2, before: { name: 'One' } });
    expect(before.removed).toEqual([{ key: 'gone', at: 3, date: '2026-12-23', name: 'Old' }]);
    await call('POST', '/api/seen', { cookie, body: { key: 'a', at: 2 } });
    await call('POST', '/api/seen', { cookie, body: { key: 'gone', at: 3 } });
    const after = await plan(cookie);
    expect([after.workouts[0]!.change, after.removed]).toEqual([null, []]);
  });
  it('does not acknowledge a change that arrived later', async () => {
    const cookie = await session();
    const v = JSON.stringify({ date: '2026-12-23', name: 'One', notes: '', steps: [] });
    await env.DB.prepare("INSERT INTO changes (key, kind, before, after, detected_at) VALUES ('a', 'changed', ?1, ?1, 5)").bind(v).run();
    await call('POST', '/api/seen', { cookie, body: { key: 'a', at: 4 } });
    expect((await plan(cookie)).workouts[0]!.change).not.toBeNull();
  });
});

describe('ticks and moves', () => {
  it('the newest wins, separately for each field', async () => {
    const cookie = await session();
    const send = (body: unknown) => call('POST', '/api/state', { cookie, body });
    const date = (await plan(cookie)).workouts[0]!.date;
    await send({ key: 'a', at: 200, done: true });
    await send({ key: 'a', at: 100, done: false });
    expect((await send({ key: 'a', at: 150, movedTo: date })).status).toBe(200);
    expect((await plan(cookie)).workouts[0]).toMatchObject({ done: true, movedTo: null });
    expect((await env.DB.prepare('SELECT done_at, moved_at FROM user_state').first())).toEqual({ done_at: 200, moved_at: 150 });
  });
  it('rejects a day outside the week, an unknown workout and nonsense', async () => {
    const cookie = await session();
    for (const body of [{ key: 'a', at: 1, movedTo: '2020-01-01' }, { key: 'a', at: 1, movedTo: 'x' }, { key: 'nope', at: 1, done: true }, { key: 'a', done: true }, { key: 'a', at: 1 }, 5]) {
      expect((await call('POST', '/api/state', { cookie, body })).status).toBe(400);
    }
  });
  it('a clock set in the future cannot block later ticks', async () => {
    const cookie = await session();
    await call('POST', '/api/state', { cookie, body: { key: 'a', at: Date.now() * 2, done: true } });
    await new Promise((r) => setTimeout(r, 5));
    await call('POST', '/api/state', { cookie, body: { key: 'a', at: Date.now(), done: false } });
    expect((await plan(cookie)).workouts[0]!.done).toBe(false);
  });
});

it('saves settings', async () => {
  const cookie = await session();
  expect((await call('PUT', '/api/settings', { cookie, body: { weekStart: 1, timeZone: 'Europe/Paris' } })).status).toBe(200);
  expect((await plan(cookie)).settings).toEqual({ weekStart: 1, timeZone: 'Europe/Paris', quietFrom: '22:00', quietTo: '07:00' });
  expect((await call('PUT', '/api/settings', { cookie, body: { quietFrom: '23:30' } })).status).toBe(200);
  expect((await plan(cookie)).settings).toMatchObject({ weekStart: 1, quietFrom: '23:30', quietTo: '07:00' });
  expect((await call('PUT', '/api/settings', { cookie, body: { quietTo: '25:00' } })).status).toBe(400);
  expect((await call('PUT', '/api/settings', { cookie, body: { weekStart: 9 } })).status).toBe(400);
});

it('keeps notification routes private and never returns the private key', async () => {
  expect((await call('GET', '/api/push')).status).toBe(401);
  expect((await call('POST', '/api/push', { body: {} })).status).toBe(401);
  const cookie = await session();
  expect(Object.keys(await (await call('GET', '/api/push', { cookie })).json())).toEqual(['publicKey']);
  expect((await call('POST', '/api/push', { cookie, body: { endpoint: 'https://push.example.com' } })).status).toBe(400);
  expect(await (await call('POST', '/api/push/test', { cookie, body: { endpoint: 'https://push.example.com/unknown' } })).json()).toEqual({ sent: false });
});

it('says when the sub-x login is missing', async () => {
  expect(await (await call('POST', '/api/refresh', { cookie: await session() })).json()).toEqual({ result: 'not-set-up' });
});
