import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { forgetKeys, verifyToken } from '../src/worker/verify.ts';

const NOW = Date.parse('2026-12-24T10:00:00Z');
const s = NOW / 1000;
const b64 = (v: string | ArrayBuffer) => Buffer.from(typeof v === 'string' ? v : new Uint8Array(v)).toString('base64url');
let google: CryptoKeyPair, stranger: CryptoKeyPair, published: object;
let requests = 0, answer: () => Response;

const make = async (claims: object = {}, { pair = google, header = { alg: 'RS256', kid: 'one' } as object } = {}) => {
  const body = `${b64(JSON.stringify(header))}.${b64(JSON.stringify({ iss: 'https://securetoken.google.com/sub-x-1', aud: 'sub-x-1', sub: 'runner-a', iat: s - 10, exp: s + 3600, ...claims }))}`;
  return `${body}.${b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(body)))}`;
};
const fetcher = (async () => { requests++; return answer(); }) as typeof fetch;
const check = (token: string, now = NOW) => verifyToken(token, { now, fetcher });

beforeAll(async () => {
  const pair = () => crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']) as Promise<CryptoKeyPair>;
  [google, stranger] = await Promise.all([pair(), pair()]);
  published = { keys: [{ ...(await crypto.subtle.exportKey('jwk', google.publicKey)), kid: 'one' }] };
});
beforeEach(() => { forgetKeys(); requests = 0; answer = () => Response.json(published); });

it('accepts a token Google signed for sub-x', async () => expect(await check(await make())).toBe('runner-a'));

it.each([
  ['expired', { exp: s - 1 }], ['without an end', { exp: undefined }], ['from the future', { iat: s + 3600 }],
  ['for another app', { aud: 'other' }], ['from another issuer', { iss: 'https://securetoken.google.com/other' }],
  ['without an account', { sub: '' }], ['with a strange account', { sub: { a: 1 } }],
])('refuses one that is %s', async (_n, claims) => expect(await check(await make(claims))).toBeNull());

it('refuses forged and altered tokens', async () => {
  expect(await check(await make({}, { pair: stranger }))).toBeNull();
  expect(await check(await make({}, { header: { alg: 'none', kid: 'one' } }))).toBeNull();
  expect(await check(await make({}, { header: { alg: 'HS256', kid: 'one' } }))).toBeNull();
  const [h, , sig] = (await make()).split('.');
  const [, other] = (await make({ sub: 'runner-b' })).split('.');
  expect(await check(`${h}.${other}.${sig}`)).toBeNull();
  for (const t of ['', 'a.b', 'a.b.c', 'a.b.c.d', `${await make()}.x`, 'x'.repeat(9000)]) expect(await check(t)).toBeNull();
});

it('asks Google for keys rarely, even when flooded with unknown ones', async () => {
  const token = await make();
  await check(token);
  await check(token);
  for (let i = 0; i < 5; i++) await check(await make({}, { header: { alg: 'RS256', kid: `x${i}` } }));
  expect(requests).toBe(1);
  await check(await make({}, { header: { alg: 'RS256', kid: 'two' } }), NOW + 61_000);
  expect(requests).toBe(2);
});

it('keeps working when Google briefly fails, but not for ever', async () => {
  const token = await make({ exp: s + 200_000 });
  await check(token);
  answer = () => new Response('', { status: 503 });
  expect(await check(token, NOW + 2 * 3_600_000)).toBe('runner-a');
  await expect(check(token, NOW + 25 * 3_600_000)).rejects.toThrow();
  vi.restoreAllMocks();
});

it('doesn’t mistake missing keys for a bad token, which would sign everyone out', async () => {
  const token = await make({ exp: s + 200_000 });
  answer = () => { throw new TypeError('network'); };
  await expect(check(token)).rejects.toThrow();
  // Nonsense is still refused without needing the keys.
  expect(await check('a.b.c')).toBeNull();
  answer = () => Response.json(published);
  expect(await check(token)).toBe('runner-a');
  answer = () => { throw new TypeError('network'); };
  expect(await check(token, NOW + 2 * 3_600_000)).toBe('runner-a');
});
