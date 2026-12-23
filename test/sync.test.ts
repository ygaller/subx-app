import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { syncPlan, type SyncEnv } from '../src/worker/sync.ts';
import { envelope, rawWorkout } from './fixtures.ts';

const NOW = Date.parse('2026-12-23T10:00:00Z');
const HOUR = 3_600_000;
const KEY = 'AI' + 'za' + 'x'.repeat(35);
const mon = (id: string, name = 'Easy') => rawWorkout(id, '2026-12-20T22:00:00.000Z', { workoutName: name });
const thu = (id: string) => rawWorkout(id, '2026-12-23T22:00:00.000Z');
const nextMon = (id: string) => rawWorkout(id, '2026-12-27T22:00:00.000Z');

let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;
let env: SyncEnv;
let calls: string[];
let plan: () => Response;

const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const fetcher = (async (input: RequestInfo | URL) => {
  const url = String(input);
  calls.push(new URL(url).pathname);
  if (url.includes('signInWithPassword')) return json({ idToken: 'token' });
  if (url.endsWith('.js')) return new Response(KEY);
  if (url.includes('www.sub.cx')) return new Response('/static/js/main.abc.js');
  return plan();
}) as typeof fetch;

const returns = (...records: unknown[]) => { plan = () => json(envelope(records)); };
const sync = (hours = 0) => syncPlan(env, { now: NOW + hours * HOUR, fetcher });
const rows = async <T = Record<string, unknown>>(sql: string) => (await env.DB.prepare(sql).all<T>()).results;
const live = async () => (await rows<{ key: string }>('SELECT key FROM workouts WHERE removed = 0 ORDER BY date')).map((r) => r.key);
const changes = async () => (await rows<{ kind: string; key: string }>('SELECT kind, key FROM changes ORDER BY id')).map((r) => `${r.kind} ${r.key}`);

beforeAll(async () => {
  proxy = await getPlatformProxy<{ DB: D1Database }>({ persist: false });
});
afterAll(() => proxy.dispose());

beforeEach(async () => {
  const DB = proxy.env.DB;
  const old = (await DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'").all<{ name: string }>()).results;
  const sql = readdirSync('migrations').sort().map((f) => readFileSync(`migrations/${f}`, 'utf8')).join('\n');
  await DB.batch([
    ...old.map((t) => DB.prepare(`DROP TABLE "${t.name}"`)),
    ...sql.split(/;\s*(?:\n|$)/).filter((s) => s.trim()).map((s) => DB.prepare(s)),
    DB.prepare("UPDATE settings SET time_zone = 'Asia/Jerusalem'"),
  ]);
  env = { DB, SUBX_EMAIL: 'me@example.com', SUBX_PASSWORD: 'secret-pass' };
  calls = [];
  returns(mon('a'), thu('b'));
});

describe('syncPlan', () => {
  it('imports the plan without reporting it as news', async () => {
    expect(await sync()).toBe('synced');
    expect(await live()).toEqual(['a', 'b']);
    expect(await changes()).toEqual([]);
  });

  it('does nothing until the login and time zone are known', async () => {
    await env.DB.prepare('UPDATE settings SET time_zone = NULL').run();
    expect(await sync()).toBe('not-set-up');
    expect(calls).toEqual([]);
  });

  it('records what the coach changed', async () => {
    await sync();
    returns(mon('a', 'Hard'), nextMon('c'));
    await sync(1);
    expect(await live()).toEqual(['a', 'c']);
    expect(await changes()).toEqual(['added c', 'changed a', 'removed b']);
    const [row] = await rows<{ before: string; after: string }>("SELECT before, after FROM changes WHERE kind = 'changed'");
    expect([JSON.parse(row!.before).name, JSON.parse(row!.after).name]).toEqual(['Easy', 'Hard']);
  });

  it('keeps ticks and moved days when sub-x replaces the record', async () => {
    await sync();
    await env.DB.prepare("INSERT INTO user_state VALUES ('a', 1, '2026-12-22', 0)").run();
    returns(mon('new-id', 'Hard'), thu('b'));
    await sync(1);
    expect(await rows('SELECT w.key, w.subx_id, u.done, u.moved_to FROM workouts w JOIN user_state u USING (key)'))
      .toEqual([{ key: 'a', subx_id: 'new-id', done: 1, moved_to: '2026-12-22' }]);
  });

  it('clears a moved day only when the coach moves the workout to another week', async () => {
    await sync();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO user_state VALUES ('a', 0, '2026-12-22', 0)"),
      env.DB.prepare("INSERT INTO user_state VALUES ('b', 0, '2026-12-25', 0)"),
    ]);
    returns(nextMon('a'), rawWorkout('b', '2026-12-25T22:00:00.000Z'));
    await sync(1);
    expect(await rows('SELECT key, moved_to FROM user_state ORDER BY key'))
      .toEqual([{ key: 'a', moved_to: null }, { key: 'b', moved_to: '2026-12-25' }]);
  });

  it('believes an emptied week only on the second check', async () => {
    returns(mon('a'), nextMon('c'));
    await sync();
    returns(nextMon('c'));
    await sync(1);
    expect(await live()).toEqual(['a', 'c']);
    await sync(2);
    expect(await live()).toEqual(['c']);
    expect(await changes()).toEqual(['removed a']);
  });

  it('forgets an emptied week that came back', async () => {
    await sync();
    returns();
    await sync(1);
    returns(mon('a'), thu('b'));
    await sync(2);
    returns();
    await sync(3);
    expect(await live()).toEqual(['a', 'b']);
  });

  it('restores a removed workout with its tick', async () => {
    await sync();
    await env.DB.prepare("INSERT INTO user_state VALUES ('b', 1, NULL, 0)").run();
    returns(mon('a'));
    await sync(1);
    returns(mon('a'), thu('b'));
    await sync(2);
    expect(await live()).toEqual(['a', 'b']);
    expect(await rows('SELECT done FROM user_state')).toEqual([{ done: 1 }]);
  });

  it.each([
    ['unavailable', () => json({}, 503)],
    ['malformed', () => json({ success: false })],
    ['malformed', () => new Response('<html>')],
    ['login', () => json({}, 401)],
    ['bot-check', () => json({}, 429, { 'cf-mitigated': 'challenge' })],
  ] as const)('keeps the saved plan when sub-x is %s', async (kind, response) => {
    await sync();
    plan = response;
    expect(await sync(1)).toBe(kind);
    expect(await live()).toEqual(['a', 'b']);
    expect(await rows('SELECT error, error_since, last_success FROM sync_state'))
      .toEqual([{ error: kind, error_since: NOW + HOUR, last_success: NOW }]);
    returns(mon('a'), thu('b'));
    await sync(3);
    expect(await rows('SELECT error, error_since FROM sync_state')).toEqual([{ error: null, error_since: null }]);
  });

  it('waits an hour after a bot check', async () => {
    plan = () => json({}, 429, { 'cf-mitigated': 'challenge' });
    await sync();
    calls = [];
    expect(await sync(0.9)).toBe('skipped');
    expect(calls).toEqual([]);
    expect(await sync(1)).toBe('bot-check');
  });

  it('syncs at most once a minute, and only once at a time', async () => {
    const both = await Promise.all([sync(), sync()]);
    expect(both.sort()).toEqual(['skipped', 'synced']);
    expect(await sync(0.01)).toBe('skipped');
    expect(await sync(0.02)).toBe('synced');
  });

  it('reads the sign-in key from the site only once', async () => {
    await sync();
    calls = [];
    await sync(1);
    expect(calls).toEqual(['/v1/accounts:signInWithPassword', '/workout/getWorkouts']);
  });

  it('never stores the login or token', async () => {
    await sync();
    const all = JSON.stringify([await rows('SELECT * FROM sync_state'), await rows('SELECT * FROM workouts'), await rows('SELECT * FROM settings')]);
    expect(all).not.toMatch(/secret-pass|me@example|"token"/);
  });
});
