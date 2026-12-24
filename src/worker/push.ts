const HOSTS = /^(fcm\.googleapis\.com|([\w-]+\.)+push\.services\.mozilla\.com|([\w-]+\.)+push\.apple\.com|([\w-]+\.)+notify\.windows\.com)$/;
const TIMEOUT = 10_000;

/** Only the browsers' own push services. Anything else could turn the server against other sites. */
export function isPushAddress(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 2000 || !URL.canParse(v)) return false;
  const { protocol, hostname, port, username, password } = new URL(v);
  return protocol === 'https:' && !port && !username && !password && HOSTS.test(hostname);
}

/** Sends an empty message that only wakes the device up. "gone" means the address will never work again. */
export async function wake(endpoint: string, authorization: string, ttl: number, fetcher = ((i, o) => fetch(i, o)) as typeof fetch): Promise<'sent' | 'gone' | 'failed'> {
  try {
    const res = await fetcher(endpoint, {
      method: 'POST',
      // A newer wake-up replaces one the phone hasn't received yet.
      headers: { authorization, ttl: String(ttl), urgency: 'high', topic: 'check' },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    await res.body?.cancel();
    if (res.ok) return 'sent';
    return res.status === 404 || res.status === 410 ? 'gone' : 'failed';
  } catch {
    return 'failed';
  }
}
