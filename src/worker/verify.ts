const PROJECT = 'sub-x-1';
const ISSUER = `https://securetoken.google.com/${PROJECT}`;
const KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const HOUR = 3_600_000;
const MINUTE = 60_000;

type SigningKey = JsonWebKey & { kid: string };
let cache: { at: number; keys: SigningKey[] } = { at: -Infinity, keys: [] };

const bytes = (s: string) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const parse = (s: string) => JSON.parse(new TextDecoder().decode(bytes(s))) as Record<string, unknown>;

/** Says nothing about the token. Treating it as a bad one would sign everyone out. */
class KeysUnavailable extends Error {}

async function findKey(kid: unknown, fetcher: typeof fetch, now: number): Promise<SigningKey | undefined> {
  const find = () => cache.keys.find((k) => k.kid === kid);
  const age = now - cache.at;
  // Google replaces its keys regularly. An unknown one is worth another look, but not for every forged token.
  if (age > HOUR || (!find() && age > MINUTE)) {
    try {
      const res = await fetcher(KEYS_URL);
      if (!res.ok) throw new Error(`Google answered ${res.status}`);
      cache = { at: now, keys: ((await res.json()) as { keys: SigningKey[] }).keys };
    } catch (e) {
      if (age > 24 * HOUR) throw new KeysUnavailable('No current signing keys', { cause: e });
    }
  }
  return find();
}

/** The sub-x account number from a valid token signed by Google for sub-x, otherwise null. Throws when Google's keys can't be loaded. */
export async function verifyToken(token: string, { now = Date.now(), fetcher = ((i, o) => fetch(i, o)) as typeof fetch } = {}): Promise<string | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || token.length > 8192) return null;
    const [header, payload, signature] = parts as [string, string, string];
    const { alg, kid } = parse(header);
    const { iss, aud, sub, exp, iat } = parse(payload);
    const seconds = now / 1000;
    if (alg !== 'RS256' || iss !== ISSUER || aud !== PROJECT) return null;
    if (typeof exp !== 'number' || exp <= seconds || typeof iat !== 'number' || iat > seconds + 60) return null;
    if (typeof sub !== 'string' || !sub || sub.length > 128) return null;
    const jwk = await findKey(kid, fetcher, now);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(signature), new TextEncoder().encode(`${header}.${payload}`));
    return valid ? sub : null;
  } catch (e) {
    if (e instanceof KeysUnavailable) throw e;
    return null;
  }
}

export const forgetKeys = () => { cache = { at: -Infinity, keys: [] }; };
