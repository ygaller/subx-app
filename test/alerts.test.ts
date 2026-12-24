import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '../src/shared/api.ts';
import { lookUpZone } from '../src/shared/zone.ts';
import { composeAlert, isQuiet, type News, sendAlerts } from '../src/worker/alerts.ts';
import { pushKeys, saveSubscription } from '../src/worker/push.ts';
import { useDatabase } from './db.ts';

const snap = (date: string, name = 'Threshold', meters = 5000, notes = ''): Snapshot =>
  ({ date, name, notes, steps: [{ kind: 'step', intensity: 'INTERVAL', duration: { type: 'distance', meters }, target: { type: 'easy' }, note: '' }] });
const news = (over: Partial<News>): News => ({ key: 'k', before: null, now: null, movedTo: null, ...over });
const plain = (s: string) => s.replace(/[\u2068\u2069]/g, '');

describe('alert text', () => {
  it('shows before and after for one changed workout', () => {
    const a = composeAlert([news({ before: snap('2026-12-23'), now: snap('2026-12-23', 'Threshold', 8000) })])!;
    expect([a.title, plain(a.body), a.url]).toEqual(['Your coach changed Wednesday 23', 'Threshold\nWorkout: 5 km easy → 8 km easy', '/#workout%2Fk']);
  });
  it('describes one new and one removed workout', () => {
    const added = composeAlert([news({ now: snap('2026-12-24', 'קל') })])!;
    expect([added.title, plain(added.body)]).toEqual(['New workout on Thursday 24', 'קל\n5 km easy']);
    expect(added.body).toContain('\u2068קל\u2069');
    const removed = composeAlert([news({ before: snap('2026-12-25', 'Hills') })])!;
    expect([removed.title, plain(removed.body), removed.url]).toEqual(['Workout removed from Friday 25', 'Hills', '/#week%2F2026-12-25']);
  });
  it('groups several, in date order, and opens the first week', () => {
    const a = composeAlert([
      news({ key: 'b', before: snap('2026-12-25', 'Hills') }),
      news({ key: 'a', before: snap('2026-12-23'), now: snap('2026-12-23', 'Threshold', 8000) }),
    ])!;
    expect([a.title, plain(a.body), a.url]).toEqual(['2 changes to your plan', 'Wed 23: Threshold changed\nFri 25: Hills removed', '/#week%2F2026-12-23']);
  });
  it('announces a new week and shortens a long list', () => {
    const a = composeAlert(Array.from({ length: 9 }, (_, i) => news({ key: String(i), now: snap(`2026-12-2${i}`, 'x'.repeat(500)) })))!;
    expect(a.title).toBe('9 new workouts');
    expect(a.body.split('\n')).toHaveLength(7);
    expect(a.body).toMatch(/and 3 more$/);
    expect(new TextEncoder().encode(JSON.stringify(a)).length).toBeLessThan(3000);
  });
  it('says that a moved day is kept', () => {
    const a = composeAlert([news({ before: snap('2026-12-23'), now: snap('2026-12-24'), movedTo: '2026-12-22' })])!;
    expect(plain(a.body)).toContain('Day: Wednesday → Thursday');
    expect(a.body).toContain('You moved this to Tuesday. Your day is kept.');
  });
  it('is silent when a change was undone', () => {
    expect(composeAlert([news({ before: snap('2026-12-23'), now: snap('2026-12-23') }), news({ key: 'x' })])).toBeNull();
  });
  it('stays small with a very long Hebrew note', () => {
    const a = composeAlert([news({ before: snap('2026-12-23'), now: snap('2026-12-23', 'T', 5000, 'אבג '.repeat(3000)) })])!;
    expect(new TextEncoder().encode(JSON.stringify(a)).length).toBeLessThan(3000);
  });
});

describe('quiet hours', () => {
  const at = (iso: string, from = '22:00', to = '07:00') => isQuiet(Date.parse(iso), lookUpZone('Asia/Jerusalem', Date.parse(iso)).offset, from, to);
  it('covers the night in winter and summer time', () => {
    expect(at('2026-12-23T19:59:00Z')).toBe(false);
    expect(at('2026-12-23T20:00:00Z')).toBe(true);
    expect(at('2026-12-24T04:59:00Z')).toBe(true);
    expect(at('2026-12-24T05:00:00Z')).toBe(false);
    expect(at('2026-07-01T19:00:00Z')).toBe(true);
    expect(at('2026-07-01T04:00:00Z')).toBe(false);
  });
  it('can be within one day or turned off', () => {
    expect(at('2026-12-23T11:00:00Z', '12:00', '14:00')).toBe(true);
    expect(at('2026-12-23T13:00:00Z', '12:00', '14:00')).toBe(false);
    expect(at('2026-12-23T22:00:00Z', '00:00', '00:00')).toBe(false);
  });
});

describe('time zone lookup', () => {
  const HOUR = 3_600_000;
  it('ends exactly when daylight saving time starts or ends', () => {
    const winter = lookUpZone('Asia/Jerusalem', Date.parse('2026-12-23T10:00:30Z'));
    expect([winter.offset / HOUR, new Date(winter.until).toISOString()]).toEqual([2, '2027-03-26T00:00:00.000Z']);
    const summer = lookUpZone('Asia/Jerusalem', winter.until);
    expect([summer.offset / HOUR, new Date(summer.until).toISOString()]).toEqual([3, '2027-10-30T23:00:00.000Z']);
  });
  it('handles zones without daylight saving time and with half hours', () => {
    const now = Date.parse('2026-12-23T10:00:00Z');
    const { offset, until } = lookUpZone('Asia/Kolkata', now);
    expect(offset / HOUR).toBe(5.5);
    expect(until - now).toBe(364 * 24 * HOUR);
  });
});

describe('sending', () => {
  const database = useDatabase();
  const DAY = Date.parse('2026-12-23T10:00:00Z');
  const NIGHT = Date.parse('2026-12-23T22:00:00Z');
  let DB: D1Database;
  let sent: { url: string; init: RequestInit }[];
  let status: (url: string) => number;
  const fetcher = (async (url: string, init: RequestInit) => { sent.push({ url, init }); return new Response(null, { status: status(url) }); }) as unknown as typeof fetch;
  const send = (now = DAY) => sendAlerts({ DB }, { now, fetcher });
  const b64 = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as Uint8Array).toString('base64url');
  const subscribe = async (endpoint = 'https://push.example.com/1') => {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    const p256dh = b64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer));
    expect(await saveSubscription(DB, { endpoint, keys: { p256dh, auth: b64(crypto.getRandomValues(new Uint8Array(16))) } }, DAY)).toBe(true);
  };
  const change = async (key = 'a') => {
    const { date, ...content } = snap('2026-12-23');
    await DB.batch([
      DB.prepare('INSERT OR IGNORE INTO workouts (key, subx_id, date, content) VALUES (?1, ?1, ?2, ?3)').bind(key, date, JSON.stringify(content)),
      DB.prepare("INSERT INTO changes (key, kind, detected_at) VALUES (?, 'added', 1)").bind(key),
    ]);
  };
  const pending = async () => (await DB.prepare('SELECT COUNT(*) AS n FROM changes WHERE notified_at IS NULL').first<{ n: number }>())!.n;

  beforeEach(async () => {
    DB = await database.reset();
    await DB.prepare("UPDATE settings SET time_zone = 'Asia/Jerusalem'").run();
    sent = [];
    status = () => 201;
  });

  it('sends one encrypted message to each device, once', async () => {
    await subscribe();
    await subscribe('https://push.example.com/2');
    await change('a');
    await change('b');
    await send();
    expect(sent.map((s) => s.url).sort()).toEqual(['https://push.example.com/1', 'https://push.example.com/2']);
    expect(Buffer.from(sent[0]!.init.body as Uint8Array).toString('latin1')).not.toContain('Threshold');
    await send();
    expect(sent).toHaveLength(2);
  });
  it('waits through quiet hours', async () => {
    await subscribe();
    await change();
    await send(NIGHT);
    expect(sent).toHaveLength(0);
    await send(NIGHT + 8 * 3_600_000);
    expect(sent).toHaveLength(1);
  });
  it('looks up the time zone once, and again only when it changes', async () => {
    const zones = vi.spyOn(Intl, 'DateTimeFormat');
    try {
      await subscribe();
      await send();
      expect(zones).not.toHaveBeenCalled();
      await change();
      await send(NIGHT);
      expect(zones).toHaveBeenCalledTimes(1);
      await send(NIGHT + 3_600_000);
      await send(NIGHT + 8 * 3_600_000);
      expect(sent).toHaveLength(1);
      expect(zones).toHaveBeenCalledTimes(1);
      await DB.prepare("UPDATE settings SET time_zone = 'America/New_York'").run();
      await change('b');
      await send(NIGHT + 9 * 3_600_000);
      expect(sent).toHaveLength(1);
      expect(zones).toHaveBeenCalledTimes(2);
    } finally {
      zones.mockRestore();
    }
  });
  it('does not announce what was found before alerts were on, or already seen', async () => {
    await change('old');
    await subscribe();
    await send();
    await change('new');
    await DB.prepare("UPDATE changes SET seen_at = 5 WHERE key = 'new'").run();
    await send();
    expect(sent).toHaveLength(0);
  });
  it('forgets a device that is gone and retries one that is unreachable', async () => {
    await subscribe();
    await change();
    status = () => 503;
    await send();
    expect(await pending()).toBe(1);
    status = () => 410;
    await send();
    expect(await DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first()).toEqual({ n: 0 });
  });
  it('one unreachable device does not repeat the alert on the others', async () => {
    await subscribe();
    await subscribe('https://push.example.com/2');
    await change();
    status = (url) => (url.endsWith('1') ? 503 : 201);
    await send();
    await send();
    expect(sent).toHaveLength(2);
  });
  it('reports a rejected login at once and other problems after a day, one time each', async () => {
    await subscribe();
    const problem = (kind: string, since: number) => DB.prepare('UPDATE sync_state SET error = ?, error_since = ?').bind(kind, since).run();
    await problem('unavailable', DAY - 23 * 3_600_000);
    await send();
    expect(sent).toHaveLength(0);
    await problem('unavailable', DAY - 25 * 3_600_000);
    await send();
    await send();
    expect(sent).toHaveLength(1);
    await problem('login', DAY - 1000);
    await send();
    await send();
    expect(sent).toHaveLength(2);
  });
  it('makes its keys once', async () => {
    const [a, b] = await Promise.all([pushKeys(DB), pushKeys(DB)]);
    expect(a).toEqual(b);
    expect(Buffer.from(a.publicKey, 'base64url')).toHaveLength(65);
  });
  it('refuses a malformed subscription', async () => {
    for (const bad of [null, {}, { endpoint: 'http://push.example.com', keys: { p256dh: 'a', auth: 'b' } }, { endpoint: 'https://push.example.com', keys: { p256dh: 'a', auth: 'b' } }]) {
      expect(await saveSubscription(DB, bad, DAY)).toBe(false);
    }
  });
});
