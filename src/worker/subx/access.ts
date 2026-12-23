export type Access = 'ok' | 'signed-out' | 'bot-check' | 'unavailable';

const API = 'https://serversubx.onrender.com';
// sub-x's server can take most of a minute to wake up.
const TIMEOUT_MS = 90_000;

export function classifyAccess(res: Response): Access {
  if (res.headers.get('cf-mitigated') === 'challenge') return 'bot-check';
  if (res.ok) return 'ok';
  if (res.status === 401) return 'signed-out';
  return 'unavailable';
}

/** Makes one request without credentials. "signed-out" means sub-x is reachable. */
export async function checkAccess(
  fetcher: typeof fetch = (input, init) => fetch(input, init),
): Promise<{ result: Access; status: number }> {
  try {
    const res = await fetcher(`${API}/preferences`, {
      headers: { 'user-agent': 'subx-app (unofficial personal client)' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await res.body?.cancel();
    return { result: classifyAccess(res), status: res.status };
  } catch {
    return { result: 'unavailable', status: 0 };
  }
}
