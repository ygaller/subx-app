import { classifyAccess } from './access.ts';

export type ErrorKind = 'login' | 'bot-check' | 'unavailable' | 'malformed' | 'key';

/** Messages never include the login, the token or a response body. */
export class SubxError extends Error {
  constructor(readonly kind: ErrorKind, message: string) {
    super(message);
    this.name = 'SubxError';
  }
}

const SITE = 'https://www.sub.cx';
const API = 'https://serversubx.onrender.com';
const SIGN_IN = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword';
const USER_AGENT = 'subx-app (unofficial personal client)';
// sub-x's server can take most of a minute to wake up.
const TIMEOUT_MS = 90_000;

async function request(fetcher: typeof fetch, url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('user-agent', USER_AGENT);
  let res: Response;
  try {
    res = await fetcher(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new SubxError('unavailable', 'No answer from sub-x');
  }
  if (classifyAccess(res) === 'bot-check') throw new SubxError('bot-check', 'sub-x showed a bot check');
  return res;
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    throw new SubxError('malformed', 'sub-x sent something other than JSON');
  }
}

/** The key is public: sub-x's site sends it to every visitor. Reading it there avoids keeping a copy in this repo. */
export async function findApiKey(fetcher: typeof fetch): Promise<string> {
  const get = async (path: string) => {
    const res = await request(fetcher, SITE + path);
    if (!res.ok) throw new SubxError('unavailable', `sub-x's site answered ${res.status}`);
    return res.text();
  };
  const bundle = (await get('/')).match(/\/static\/js\/main\.[\w-]+\.js/)?.[0];
  const key = bundle && (await get(bundle)).match(/AIza[\w-]{35}/)?.[0];
  if (!key) throw new SubxError('malformed', "Couldn't find the sign-in key on sub-x's site");
  return key;
}

const LOGIN_CODES = /^(INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND|INVALID_EMAIL|MISSING_|USER_DISABLED)/;

export async function signIn(fetcher: typeof fetch, key: string, email: string, password: string): Promise<string> {
  const res = await request(fetcher, `${SIGN_IN}?key=${key}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  if (res.status >= 500) throw new SubxError('unavailable', `Sign-in answered ${res.status}`);
  const body = (await readJson(res)) as { idToken?: unknown; error?: { message?: unknown } } | null;
  if (res.ok && typeof body?.idToken === 'string') return body.idToken;
  const code = String(body?.error?.message ?? '');
  if (LOGIN_CODES.test(code)) throw new SubxError('login', 'sub-x rejected the login');
  if (/api key/i.test(code)) throw new SubxError('key', 'The sign-in key is no longer valid');
  if (/^TOO_MANY_ATTEMPTS/.test(code)) throw new SubxError('unavailable', 'Too many sign-in attempts');
  throw new SubxError('malformed', 'Unexpected sign-in answer');
}

const isOff = (body: unknown) => body === false || (typeof body === 'object' && body !== null && 'value' in body && body.value === false);

/** False only when sub-x clearly says that no Garmin account is connected. */
export async function hasGarmin(fetcher: typeof fetch, token: string): Promise<boolean> {
  const res = await request(fetcher, `${API}/hasGarminOAuth`, { headers: { authorization: `Bearer ${token}` } });
  if (res.status === 401) throw new SubxError('login', 'sub-x rejected the login');
  if (!res.ok) throw new SubxError('unavailable', `sub-x answered ${res.status}`);
  return !isOff(await readJson(res));
}

/** The same request as "Sync workout to watch" on sub-x's site. "unknown" means it may have worked. */
export async function postGarminSync(fetcher: typeof fetch, token: string, record: unknown): Promise<'sent' | 'failed' | 'unknown'> {
  let res: Response;
  try {
    res = await request(fetcher, `${API}/workout/garminSync`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(record),
    });
  } catch (e) {
    if (e instanceof SubxError && e.kind === 'unavailable') return 'unknown';
    throw e;
  }
  if (res.status >= 500) return 'unknown';
  if (!res.ok) return 'failed';
  const body = (await res.json().catch(() => null)) as { success?: unknown } | null;
  if (body?.success === true) return 'sent';
  return body?.success === false ? 'failed' : 'unknown';
}

export async function getWorkouts(fetcher: typeof fetch, token: string, from: Date, to: Date): Promise<unknown> {
  const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
  const res = await request(fetcher, `${API}/workout/getWorkouts?${query}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (res.status === 401) throw new SubxError('login', 'sub-x rejected the login');
  if (!res.ok) throw new SubxError('unavailable', `sub-x answered ${res.status}`);
  return readJson(res);
}
