const YEAR = 365 * 86_400;
const MIN_KEY_LENGTH = 20;
const WINDOW = 15 * 60_000;
const MAX_FAILURES = 10;

export const COOKIE = '__Host-session';
export const COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: YEAR } as const;

const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

/** Compares without revealing through timing how much matched. Inputs are digests, so lengths are equal. */
function sameDigest(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const isUsableKey = (key: string | undefined): key is string => (key?.length ?? 0) >= MIN_KEY_LENGTH;

/** Includes the app key, so changing it signs every device out. */
async function sessionSecret(DB: D1Database, appKey: string): Promise<string> {
  const row = await DB.prepare('UPDATE settings SET session_secret = COALESCE(session_secret, ?) RETURNING session_secret')
    .bind(hex(crypto.getRandomValues(new Uint8Array(32))))
    .first<{ session_secret: string }>();
  return `${row!.session_secret}.${appKey}`;
}

export async function createSession(DB: D1Database, appKey: string, now = Date.now()): Promise<string> {
  const expires = String(now + YEAR * 1000);
  return `${expires}.${await hmac(await sessionSecret(DB, appKey), expires)}`;
}

export async function isValidSession(DB: D1Database, appKey: string, cookie: string | undefined, now = Date.now()): Promise<boolean> {
  const [expires, signature] = cookie?.split('.') ?? [];
  if (!expires || !signature || !(Number(expires) > now)) return false;
  return sameDigest(signature, await hmac(await sessionSecret(DB, appKey), expires));
}

export async function tryKey(DB: D1Database, appKey: string, given: string, address: string, now = Date.now()): Promise<'ok' | 'wrong' | 'too-many'> {
  const recent = await DB.prepare('SELECT COUNT(*) AS n FROM unlock_failures WHERE address = ? AND at > ?')
    .bind(address, now - WINDOW).first<{ n: number }>();
  if (recent!.n >= MAX_FAILURES) return 'too-many';
  if (sameDigest(await hmac('compare', given), await hmac('compare', appKey))) return 'ok';
  await DB.batch([
    DB.prepare('DELETE FROM unlock_failures WHERE at <= ?').bind(now - WINDOW),
    DB.prepare('INSERT INTO unlock_failures (address, at) VALUES (?, ?)').bind(address, now),
  ]);
  return 'wrong';
}
