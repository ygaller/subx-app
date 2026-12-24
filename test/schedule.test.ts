import { expect, it } from 'vitest';
import { type Checks, nextSlot, nextWake } from '../src/shared/schedule.ts';
import { lookUpZone } from '../src/shared/zone.ts';

const ZONE = 'Asia/Jerusalem';
const next = (now: string, checks: Checks = '3', delay = 0, zone = ZONE) =>
  new Date(nextWake(Date.parse(now), checks, delay, (t) => lookUpZone(zone, t).offset)).toISOString().slice(0, 16);

it('uses the runner’s own morning and evening', () => {
  expect(next('2026-12-24T04:00:00Z')).toBe('2026-12-24T05:00');
  expect(next('2026-12-24T05:00:00Z')).toBe('2026-12-24T08:00');
  expect(next('2026-12-24T17:00:00Z')).toBe('2026-12-25T05:00');
  expect(next('2026-12-24T05:00:00Z', '1')).toBe('2026-12-25T05:00');
  expect(next('2026-12-24T18:30:00Z', 'h')).toBe('2026-12-24T19:00');
  expect(next('2026-12-24T19:00:00Z', 'h')).toBe('2026-12-25T05:00');
  expect(next('2026-12-24T12:01:00Z', '3', 0, 'America/New_York')).toBe('2026-12-24T15:00');
});
it('stays at 07:00 when the clocks change overnight', () => {
  expect(next('2027-03-25T18:00:00Z')).toBe('2027-03-26T04:00');
  expect(next('2026-10-24T18:00:00Z')).toBe('2026-10-25T05:00');
});
it('spreads runners out without skipping or repeating a check', () => {
  expect(next('2026-12-24T05:01:00Z', '3', 120_000)).toBe('2026-12-24T05:02');
  expect(next('2026-12-24T05:02:00Z', '3', 120_000)).toBe('2026-12-24T08:02');
});
it('names the next check', () => {
  expect([nextSlot('07:04', '3'), nextSlot('19:02', '3'), nextSlot('13:00', 'h'), nextSlot('07:00', '1')]).toEqual(['10:00', '07:00', '14:00', '07:00']);
});
it('remembers an offset exactly until the clocks change', () => {
  const winter = lookUpZone(ZONE, Date.parse('2026-12-23T10:00:30Z'));
  expect([winter.offset / 3_600_000, new Date(winter.until).toISOString()]).toEqual([2, '2027-03-26T00:00:00.000Z']);
  expect(lookUpZone(ZONE, winter.until).offset / 3_600_000).toBe(3);
});
