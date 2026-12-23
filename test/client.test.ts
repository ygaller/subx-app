import { describe, expect, it } from 'vitest';
import { findApiKey, getWorkouts, signIn } from '../src/worker/subx/client.ts';
import { envelope } from './fixtures.ts';

const json = (status: number, body: unknown, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const always = (res: () => Response) => (async () => res()) as typeof fetch;
const KEY = 'AI' + 'za' + 'x'.repeat(35);

describe('findApiKey', () => {
  it('reads the public key from the site bundle', async () => {
    const f = (async (url) => new Response(String(url).endsWith('.js') ? `a="${KEY}"` : '<script src="/static/js/main.1a2b.js">')) as typeof fetch;
    expect(await findApiKey(f)).toBe(KEY);
  });
  it('fails clearly when the site changes', async () => {
    await expect(findApiKey(always(() => new Response('<html>')))).rejects.toMatchObject({ kind: 'malformed' });
  });
});

describe('signIn', () => {
  const run = (f: typeof fetch) => signIn(f, KEY, 'me@example.com', 'secret-pass');
  it('returns the token', async () => expect(await run(always(() => json(200, { idToken: 't' })))).toBe('t'));
  it.each([
    ['INVALID_LOGIN_CREDENTIALS', 'login'],
    ['USER_DISABLED', 'login'],
    ['TOO_MANY_ATTEMPTS_TRY_LATER : try later', 'unavailable'],
    ['API key not valid. Please pass a valid API key.', 'key'],
  ])('%s is %s, without exposing the login', async (message, kind) => {
    const err = await run(always(() => json(400, { error: { message } }))).catch((e) => e);
    expect(err).toMatchObject({ kind });
    expect(String(err)).not.toMatch(/secret-pass|me@example/);
  });
});

describe('getWorkouts', () => {
  const run = (f: typeof fetch) => getWorkouts(f, 't', new Date('2026-12-13T00:00:00Z'), new Date('2027-01-24T00:00:00Z'));
  it('sends the token and range', async () => {
    let seen: Request | undefined;
    await run((async (u, i) => { seen = new Request(u as string, i); return json(200, envelope([])); }) as typeof fetch);
    expect(seen!.headers.get('authorization')).toBe('Bearer t');
    expect(new URL(seen!.url).searchParams.get('from')).toBe('2026-12-13T00:00:00.000Z');
  });
  it.each([
    [() => json(401, {}), 'login'],
    [() => json(503, {}), 'unavailable'],
    [() => json(429, {}, { 'cf-mitigated': 'challenge' }), 'bot-check'],
    [() => new Response('<html>', { status: 200 }), 'malformed'],
    [() => { throw new TypeError('net'); }, 'unavailable'],
  ])('failure %#', async (res, kind) => {
    await expect(run(always(res as () => Response))).rejects.toMatchObject({ kind });
  });
});
