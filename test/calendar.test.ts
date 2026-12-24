import { beforeEach, expect, it } from 'vitest';
import { app, type AppEnv } from '../src/worker/routes.ts';
import { buildCalendar } from '../src/worker/calendar.ts';
import { testEnv, useDatabase } from './db.ts';

const w = (over = {}) => ({ key: 'a', date: '2026-12-31', movedTo: null, name: 'קל', notes: 'שורה, אחת; 4:35\nLine two \\ end', steps: [
  { kind: 'step' as const, intensity: 'WARMUP', duration: { type: 'time' as const, seconds: 1200 }, target: { type: 'easy' as const }, note: '' },
  { kind: 'repeat' as const, times: 5, steps: [{ kind: 'step' as const, intensity: 'INTERVAL', duration: { type: 'distance' as const, meters: 600 }, target: { type: 'pace' as const, secPerKm: 330, offset: 0 }, note: '' }] },
], ...over });
const unfold = (s: string) => s.replaceAll('\r\n ', '');

it('writes an all-day event with steps and escaped notes', () => {
  const lines = unfold(buildCalendar([w()], Date.parse('2026-12-23T10:00:00Z'))).split('\r\n');
  expect(lines).toContain('DTSTART;VALUE=DATE:20261231');
  expect(lines).toContain('DTEND;VALUE=DATE:20270101');
  expect(lines).toContain('DTSTAMP:20261223T100000Z');
  expect(lines).toContain('SUMMARY:\u2068קל\u2069: 5 × 600 m at 5:30');
  const description = lines.find((l) => l.startsWith('DESCRIPTION:'))!;
  expect(description).toContain('Warm-up: 20 min\\, Easy\\n5 ×\\n   Run: 600 m\\, 5:30 per km');
  expect(description).toContain('שורה\\, אחת\\; 4:35\\nLine two \\\\ end');
});
it('uses the day the user chose', () => {
  expect(buildCalendar([w({ movedTo: '2026-12-29' })], 0)).toContain('DTSTART;VALUE=DATE:20261229');
});
it('folds long lines without splitting Hebrew letters', () => {
  const text = buildCalendar([w({ notes: 'אבג '.repeat(200) })], 0);
  for (const line of text.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  expect(unfold(text)).toContain('אבג '.repeat(199));
  expect(text).not.toContain('\uFFFD');
});

const database = useDatabase();
const ORIGIN = 'https://app.example.com';
let env: AppEnv;
const call = (method: string, path: string, body?: unknown) =>
  app.request(ORIGIN + path, { method, headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }, env);
beforeEach(async () => { env = testEnv(await database.reset()); });

it('opens only with the current link, and replacing it stops the old one', async () => {
  const listed: unknown[] = [];
  env.listCalendar = async (...tokens) => { listed.push(tokens); };
  const { path } = await (await call('POST', '/api/calendar', {})).json<{ path: string }>();
  expect(path).toMatch(/^\/calendar\/[\w-]{43}\.ics$/);
  expect((await (await call('POST', '/api/calendar', {})).json<{ path: string }>()).path).toBe(path);
  const res = await call('GET', path);
  expect([res.status, res.headers.get('content-type'), res.headers.get('cache-control')]).toEqual([200, 'text/calendar; charset=utf-8', 'private, no-store']);
  const next = (await (await call('POST', '/api/calendar', { replace: true })).json<{ path: string }>()).path;
  expect(next).not.toBe(path);
  expect((await call('GET', path)).status).toBe(404);
  expect((await call('GET', next)).status).toBe(200);
  const [old, current] = [path, next].map((x) => x.slice(10, -4));
  expect(listed).toEqual([[old, null], [old, old], [current, old]]);
});
it('gives nothing away before a link exists', async () => {
  for (const p of ['/calendar/.ics', '/calendar/null.ics', '/calendar/x', `/calendar/${'a'.repeat(43)}.ics`]) expect((await call('GET', p)).status).toBe(404);
});

it('keeps any kind of line break in a coach’s text from starting a new calendar line', () => {
  const text = buildCalendar([{ key: 'a', date: '2026-12-24', name: 'x\rDTSTART:1', notes: 'one\r\ntwo\rEND:VEVENT\nthree', steps: [], movedTo: null }], 0);
  expect(text.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
  expect(text.match(/^END:VEVENT/gm)).toHaveLength(1);
});
