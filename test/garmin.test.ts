import { beforeEach, describe, expect, it } from 'vitest';
import { readPlan } from '../src/worker/routes.ts';
import { sendToGarmin } from '../src/worker/garmin.ts';
import { syncPlan, type SyncEnv } from '../src/worker/sync.ts';
import { useDatabase } from './db.ts';
import { envelope, rawWorkout } from './fixtures.ts';

const NOW = Date.parse('2026-12-23T10:00:00Z');
const KEY = 'AI' + 'za' + 'x'.repeat(35);
const record = (name = 'Easy') => rawWorkout('a', '2026-12-23T22:00:00.000Z', { workoutName: name });
const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });

const database = useDatabase();
let env: SyncEnv;
let posts: { body: unknown; auth: string | null }[];
let current: unknown[];
let linked: () => Response;
let answer: () => Response | Promise<Response>;
const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url.includes('signInWithPassword')) return json({ idToken: 'token' });
  if (url.endsWith('.js')) return new Response(KEY);
  if (url.includes('www.sub.cx')) return new Response('/static/js/main.abc.js');
  if (url.endsWith('/hasGarminOAuth')) return linked();
  if (url.endsWith('/workout/garminSync')) {
    posts.push({ body: JSON.parse(String(init!.body)), auth: new Headers(init!.headers).get('authorization') });
    return answer();
  }
  return json(envelope(current));
}) as typeof fetch;
const send = (now = NOW, key = 'a') => sendToGarmin(env, key, { now, fetcher });
const garmin = async () => (await readPlan(env.DB)).workouts.find((w) => w.key === 'a')!.garmin;

beforeEach(async () => {
  const DB = await database.reset();
  await DB.prepare("UPDATE settings SET time_zone = 'Asia/Jerusalem'").run();
  env = { DB, SUBX_EMAIL: 'me@example.com', SUBX_PASSWORD: 'secret-pass' };
  posts = [];
  current = [record()];
  linked = () => json(true);
  answer = () => json(envelope(null));
  await syncPlan(env, { now: NOW, fetcher });
});

describe('sending to Garmin', () => {
  it('sends the whole fresh record once and remembers it', async () => {
    expect(await send()).toBe('sent');
    expect(posts).toEqual([{ body: record(), auth: 'Bearer token' }]);
    expect(await garmin()).toEqual({ result: 'sent', at: NOW, changed: false });
  });
  it('does not send a version the user has not seen', async () => {
    current = [record('Hard')];
    expect(await send()).toBe('plan-changed');
    current = [];
    expect(await send(NOW + 1000)).toBe('plan-changed');
    expect(posts).toEqual([]);
  });
  it('notices a later change by the coach', async () => {
    await send();
    current = [record('Hard')];
    await syncPlan(env, { now: NOW + 3_600_000, fetcher });
    expect(await garmin()).toMatchObject({ result: 'sent', changed: true });
  });
  it('never retries, and says when the outcome is unclear', async () => {
    for (const unclear of [() => json({}, 502), () => json({}, 500), () => Promise.reject(new Error('timeout')), () => new Response('<html>')]) {
      posts = [];
      answer = unclear;
      expect(await send()).toBe('unknown');
      expect(posts).toHaveLength(1);
      expect(await garmin()).toMatchObject({ result: 'unknown' });
    }
  });
  it('reports a refusal and keeps what was sent before', async () => {
    await send();
    answer = () => json({ ...envelope(null), success: false });
    expect(await send(NOW + 5000)).toBe('failed');
    answer = () => json({}, 400);
    expect(await send(NOW + 5000)).toBe('failed');
    expect(await garmin()).toMatchObject({ result: 'sent', at: NOW });
  });
  it('ignores a second tap while sending', async () => {
    expect((await Promise.all([send(), send()])).sort()).toEqual(['busy', 'sent']);
    expect(posts).toHaveLength(1);
  });
  it('stops when Garmin is not connected or sub-x cannot be reached', async () => {
    linked = () => json(false);
    expect(await send()).toBe('not-connected');
    linked = () => json(envelope(false));
    expect(await send()).toBe('not-connected');
    linked = () => json({}, 429, { 'cf-mitigated': 'challenge' });
    expect(await send()).toBe('bot-check');
    expect(await send(NOW + 60_000)).toBe('bot-check');
    await env.DB.prepare('UPDATE sync_state SET retry_after = 0').run();
    linked = () => json({}, 503);
    expect(await send()).toBe('unavailable');
    expect(await send(NOW, 'nope')).toBe('missing');
    expect(posts).toEqual([]);
  });
});
