/**
 * Signing in. The password goes to Google, which runs sub-x's sign-in, and is then forgotten. The renewal token stays
 * in this browser and goes only to Google. Our server gets nothing but the one-hour token.
 */
interface Session { key: string; refresh: string; account: string }

export type SignInProblem = 'offline' | 'rejected' | 'too-many' | 'ended' | 'failed';
export class SessionError extends Error {
  constructor(readonly problem: SignInProblem) { super(problem); }
}

const EARLY = 5 * 60_000;

// IndexedDB rather than localStorage, because background checks can read it too.
function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('session', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('session');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error!);
  });
}
async function store<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openStore();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction('session', mode);
      const r = act(t.objectStore('session'));
      t.oncomplete = () => resolve(r.result as T);
      t.onabort = t.onerror = () => reject(t.error!);
    });
  } finally {
    db.close();
  }
}
const load = () => store<Session | undefined>('readonly', (s) => s.get('current'));
const save = (session: Session) => store('readwrite', (s) => s.put(session, 'current'));

async function google(url: string, body: BodyInit, type: string): Promise<Record<string, string>> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': type }, body, credentials: 'omit' });
  } catch {
    throw new SessionError('offline');
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, string> & { error?: { message?: string } };
  if (res.ok) return data;
  const code = data.error?.message ?? '';
  if (/^(INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND|INVALID_EMAIL|MISSING_|USER_DISABLED)/.test(code)) throw new SessionError('rejected');
  if (/^TOO_MANY_ATTEMPTS/.test(code)) throw new SessionError('too-many');
  if (/^(TOKEN_EXPIRED|INVALID_REFRESH_TOKEN|USER_NOT_FOUND)/.test(code)) throw new SessionError('ended');
  throw new SessionError('failed');
}

async function signInKey(): Promise<string> {
  const res = await fetch('/api/config').catch(() => { throw new SessionError('offline'); });
  if (!res.ok) throw new SessionError('failed');
  return ((await res.json()) as { key: string }).key;
}

let token: { account: string; value: string; until: number } | null = null;
const remember = (account: string, value: string, seconds: string) => { token = { account, value, until: Date.now() + Number(seconds) * 1000 - EARLY }; };

/** `prepare` runs with the new token before the session is saved, so a half-finished sign-in leaves nothing behind. */
export async function signIn(email: string, password: string, prepare: (token: string, account: string) => Promise<void>): Promise<void> {
  const key = await signInKey();
  const url = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${key}`;
  const d = await google(url, JSON.stringify({ email, password, returnSecureToken: true }), 'application/json');
  await prepare(d.idToken!, d.localId!);
  await save({ key, refresh: d.refreshToken!, account: d.localId! });
  remember(d.localId!, d.idToken!, d.expiresIn!);
}

/** What the background checks remember. Signing out removes it together with the session. */
export const getMemory = <T>() => store<T | undefined>('readonly', (s) => s.get('checks'));
export const saveMemory = (memory: object) => store('readwrite', (s) => s.put(memory, 'checks'));

export const isSignedIn = async () => Boolean(await load());

let renewing: Promise<string> | null = null;
async function renew(): Promise<string> {
  const session = await load();
  if (!session) throw new SessionError('ended');
  const request = (key: string) => google(`https://securetoken.googleapis.com/v1/token?key=${key}`,
    new URLSearchParams({ grant_type: 'refresh_token', refresh_token: session.refresh }), 'application/x-www-form-urlencoded');
  let { key } = session;
  let d: Record<string, string>;
  try {
    d = await request(key);
  } catch (e) {
    // sub-x may have replaced its public key since this device signed in.
    const current = e instanceof SessionError && e.problem === 'failed' ? await signInKey() : key;
    if (current === key) throw e;
    key = current;
    d = await request(key);
  }
  // Signed out meanwhile, perhaps in another tab.
  if ((await load())?.account !== session.account) throw new SessionError('ended');
  await save({ ...session, key, refresh: d.refresh_token! });
  remember(session.account, d.id_token!, d.expires_in!);
  return d.id_token!;
}

/** A token our server accepts. `fresh` skips the one in memory. */
export async function getToken(fresh = false): Promise<string> {
  // Another tab may have signed out, or signed someone else in.
  const account = (await load())?.account;
  if (!account) throw new SessionError('ended');
  if (!fresh && token?.account === account && Date.now() < token.until) return token.value;
  renewing ??= renew().finally(() => { renewing = null; });
  return renewing;
}

export async function endSession(): Promise<void> {
  token = null;
  await store('readwrite', (s) => s.clear());
}
