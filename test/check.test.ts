import { expect, it } from 'vitest';
import type { Plan, PlanWorkout } from '../src/shared/api.ts';
import { afterCheck, afterFailure, type Memory } from '../src/app/check.ts';

const NOW = Date.parse('2026-12-24T11:00:00Z');
const steps = (km: number): PlanWorkout['steps'] => [{ kind: 'step', intensity: 'INTERVAL', duration: { type: 'distance', meters: km * 1000 }, target: { type: 'easy' }, note: '' }];
const w = (over: Partial<PlanWorkout> = {}): PlanWorkout => ({ key: 'a', date: '2026-12-24', name: 'קל', notes: '', steps: steps(10), done: false, movedTo: null, change: null, garmin: null, ...over });
const plan = (...workouts: PlanWorkout[]): Plan => ({ workouts, removed: [], races: [], trackedFrom: null, sync: { lastSuccess: NOW, error: null, errorSince: null }, settings: { timeZone: 'Asia/Jerusalem', weekStart: 0, checks: '3', thresholdPace: null, loadOff: false, restingHeartRate: null, maxHeartRate: null } });
const memory = (over: Partial<Memory> = {}): Memory => ({ announced: 100, day: '2026-12-24', checks: '3', timeZone: 'Asia/Jerusalem', ...over });
const changed = (at: number, key = 'a', from = 5) => w({ key, change: { at, before: { date: '2026-12-24', name: 'קל', notes: '', steps: steps(from) } } });
const shownFrom = ({ notice }: ReturnType<typeof afterCheck>) => ({ title: notice!.title, body: notice!.body, url: notice!.url, since: notice!.since! });

it('shows nothing when nothing changed, also at the first check of a day', () => {
  expect(afterCheck(plan(w()), memory(), null, NOW).notice).toBeNull();
  expect(afterCheck(plan(w()), memory({ day: '2026-12-23' }), null, NOW)).toMatchObject({ notice: null, memory: { day: '2026-12-24' } });
});
it('adds today’s workouts to the first news of a day, on the day the runner chose', () => {
  const morning = (...x: PlanWorkout[]) => afterCheck(plan(...x), memory({ day: '2026-12-23' }), null, NOW).notice;
  const other = { ...changed(200, 'b'), date: '2026-12-25' };
  const body = (x: PlanWorkout) => morning(x, other)!.body.split('\n').at(-1);
  expect(body(w())).toBe('Today: 10 km easy');
  expect(body(w({ movedTo: '2026-12-26' }))).toBe('Nothing planned today');
  expect(body(w({ date: '2026-12-22', movedTo: '2026-12-24' }))).toBe('Today: 10 km easy');
  expect(body(w({ done: true }))).toBe('Today’s workout is done');
  expect(morning(changed(200))).toMatchObject({ title: 'Your coach changed Thursday 24', body: expect.stringContaining('\nToday: 10 km easy'), sound: true });
});
it('makes a sound once for a change, then keeps it until it is opened', () => {
  const first = afterCheck(plan(changed(200)), memory(), null, NOW);
  expect(first.notice).toMatchObject({ title: 'Your coach changed Thursday 24', sound: true, since: 100 });
  const again = afterCheck(plan(changed(200)), first.memory, shownFrom(first), NOW);
  expect(again.notice).toMatchObject({ title: 'Your coach changed Thursday 24', sound: false, since: 100 });
  // Swiped away, or acknowledged in the app: nothing left to show.
  expect(afterCheck(plan(changed(200)), first.memory, null, NOW).notice).toBeNull();
  expect(afterCheck(plan(w()), first.memory, shownFrom(first), NOW).notice).toBeNull();
});
it('adds new changes to unopened ones', () => {
  const first = afterCheck(plan(changed(200)), memory(), null, NOW);
  const more = afterCheck(plan(changed(200), changed(300, 'b')), first.memory, shownFrom(first), NOW);
  expect(more.notice).toMatchObject({ title: '2 changes to your plan', sound: true, since: 100 });
  expect(more.memory.announced).toBe(300);
});
it('announces a removed workout, and ignores a change that was undone', () => {
  const removed = { ...plan(), removed: [{ key: 'x', at: 200, date: '2026-12-25', name: 'Hills' }] };
  expect(afterCheck(removed, memory(), null, NOW).notice).toMatchObject({ title: 'Workout removed from Friday 25', sound: true });
  expect(afterCheck(plan(changed(200, 'a', 10)), memory(), null, NOW).notice).toBeNull();
});
it('explains a test that couldn’t check the plan', () => {
  expect(afterFailure(memory(), Date.parse('2026-12-24T17:00:00Z'), false)).toEqual({ title: 'Couldn’t check your plan at 19:00', body: 'Sub-x didn’t answer. Next check at 07:00.', url: '/', sound: false });
  expect(afterFailure(memory(), NOW, true).body).toContain('blocking automatic checks');
});
it('takes check times and time zone from the plan', () => {
  const p = plan(w());
  p.settings = { timeZone: 'Europe/Paris', weekStart: 0, checks: 'h', thresholdPace: null, loadOff: false, restingHeartRate: null, maxHeartRate: null };
  const { memory: next } = afterCheck(p, memory(), null, NOW);
  expect(next).toMatchObject({ checks: 'h', timeZone: 'Europe/Paris' });
  expect(afterFailure(next, NOW, false)).toMatchObject({ title: 'Couldn’t check your plan at 12:00', body: expect.stringContaining('Next check at 13:00') });
});
