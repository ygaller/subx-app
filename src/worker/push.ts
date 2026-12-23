import { buildPushPayload, type VapidKeys } from '@block65/webcrypto-web-push';

export interface Alert {
  title: string;
  body: string;
  url: string;
}

interface Device { endpoint: string; p256dh: string; auth: string }

// Push services want a contact for the sender. This names the software, not the person using it.
const SUBJECT = 'https://github.com/ygaller/subx-app';
const TTL = 86_400;
const TIMEOUT = 10_000;

const base64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
function byteLength(value: unknown): number {
  if (typeof value !== 'string' || !/^[\w-]+=*$/.test(value)) return -1;
  return Math.floor((value.replace(/=+$/, '').length * 3) / 4);
}

/** This copy's own signing keys, made the first time they are needed. */
export async function pushKeys(DB: D1Database): Promise<VapidKeys & { publicKey: string }> {
  const read = () => DB.prepare('SELECT push_public_key AS publicKey, push_private_key AS privateKey FROM settings')
    .first<{ publicKey: string | null; privateKey: string | null }>();
  let row = (await read())!;
  if (!row.publicKey) {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const raw = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
    const { d } = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
    await DB.prepare('UPDATE settings SET push_public_key = ?, push_private_key = ? WHERE push_public_key IS NULL').bind(base64Url(raw), d!).run();
    row = (await read())!;
  }
  return { subject: SUBJECT, publicKey: row.publicKey!, privateKey: row.privateKey! };
}

export async function saveSubscription(DB: D1Database, value: unknown, now = Date.now()): Promise<boolean> {
  const { endpoint, keys } = (value ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof endpoint !== 'string' || endpoint.length > 2000 || !URL.canParse(endpoint) || new URL(endpoint).protocol !== 'https:') return false;
  if (byteLength(keys?.p256dh) !== 65 || byteLength(keys?.auth) !== 16) return false;
  await DB.batch([
    // Changes found while no device had alerts on are old news.
    DB.prepare('UPDATE changes SET notified_at = ? WHERE notified_at IS NULL AND NOT EXISTS (SELECT 1 FROM push_subscriptions)').bind(now),
    DB.prepare('INSERT OR REPLACE INTO push_subscriptions (endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?)').bind(endpoint, keys!.p256dh, keys!.auth, now),
  ]);
  return true;
}

export const removeSubscription = (DB: D1Database, endpoint: string) =>
  DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();

/** Sends to every device, or only to `endpoint`. Returns how many accepted it and how many may accept it later. */
export async function deliver(DB: D1Database, alert: Alert, { fetcher, endpoint }: { fetcher: typeof fetch; endpoint?: string }) {
  const { results } = await DB.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE ?1 IS NULL OR endpoint = ?1').bind(endpoint ?? null).all<Device>();
  const keys = await pushKeys(DB);
  const outcomes = await Promise.all(results.map(async (d) => {
    try {
      const { headers, method, body } = await buildPushPayload(
        { data: { ...alert }, options: { ttl: TTL, urgency: 'normal' } },
        { endpoint: d.endpoint, expirationTime: null, keys: { p256dh: d.p256dh, auth: d.auth } },
        keys,
      );
      const res = await fetcher(d.endpoint, { method, headers: headers as Record<string, string>, body, signal: AbortSignal.timeout(TIMEOUT) });
      if (res.ok) return 'accepted';
      if (res.status !== 404 && res.status !== 410) return 'later';
      await removeSubscription(DB, d.endpoint);
      return 'gone';
    } catch {
      return 'later';
    }
  }));
  const count = (o: string) => outcomes.filter((x) => x === o).length;
  return { accepted: count('accepted'), later: count('later') };
}
