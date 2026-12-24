import { expect, it } from 'vitest';
import type { Plan, PlanWorkout } from '../src/shared/api.ts';
import { afterCheck, afterFailure, type Memory } from '../src/app/check.ts';

const NOW = Date.parse('2026-12-24T11:00:00Z');
const steps = (km: number): PlanWorkout['steps'] => [{ kind: 'step', intensity: 'INTERVAL', duration: { type: 'distance', meters: km * 1000 }, target: { type: 'easy' }, note: '' }];
const w = (over: Partial<PlanWorkout> = {}): PlanWorkout => ({ key: 'a', date: '2026-12-24', name: 'קל', notes: '', steps: steps(10), done: false, movedTo: null, change: null, garmin: null, ...over });
const plan = (...workouts: PlanWorkout[]): Plan => ({ workouts, removed: [], races: [], trackedFrom: null, sync: { lastSuccess: NOW, error: null, errorSince: null }, settings: { timeZone: 'Asia/Jerusalem', weekStart: 0, checks: '3', thresholdPace: null, loadOff: false } });
const memory = (over: Partial<Memory> = {}): Memory => ({ announced: 100, day: '2026-12-24', checks: '3', timeZone: 'Asia/Jerusalem', ...over });
const changed = (at: number, key = 'a', from = 5) => w({ key, change: { at, before: { date: '2026-12-24', name: 'קל', notes: '', steps: steps(from) } } });
const shownFrom = ({ notice }: ReturnType<typeof afterCheck>) => ({ title: notice.title, body: notice.body, url: notice.url, since: notice.since! });

it('is silent when nothing changed', () => {
  expect(afterCheck(plan(w()), memory(), null, NOW).notice).toEqual({ title: 'Plan checked 13:00', body: 'No changes', url: '/', sound: false });
});
it('starts the day with today’s workouts, on the day the runner chose', () => {
  const morning = (...x: PlanWorkout[]) => afterCheck(plan(...x), memory({ day: '2026-12-23' }), null, NOW).notice;
  expect(morning(w())).toMatchObject({ title: 'Today: 10 km easy', body: 'Plan checked, no changes', sound: false });
  expect(morning(w({ movedTo: '2026-12-26' })).title).toBe('Nothing planned today');
  expect(morning(w({ date: '2026-12-22', movedTo: '2026-12-24' })).title).toBe('Today: 10 km easy');
  expect(morning(w({ done: true })).title).toBe('Today’s workout is done');
  expect(morning(changed(200))).toMatchObject({ title: 'Your coach changed Thursday 24', body: expect.stringContaining('\nToday: 10 km easy'), sound: true });
});
it('makes a sound once for a change, then keeps it until it is opened', () => {
  const first = afterCheck(plan(changed(200)), memory(), null, NOW);
  expect(first.notice).toMatchObject({ title: 'Your coach changed Thursday 24', sound: true, since: 100 });
  const again = afterCheck(plan(changed(200)), first.memory, shownFrom(first), NOW);
  expect(again.notice).toMatchObject({ title: 'Your coach changed Thursday 24', sound: false, since: 100 });
  // Swiped away, or acknowledged in the app: back to normal.
  expect(afterCheck(plan(changed(200)), first.memory, null, NOW).notice.body).toBe('No changes');
  expect(afterCheck(plan(w()), first.memory, shownFrom(first), NOW).notice.body).toBe('No changes');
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
  expect(afterCheck(plan(changed(200, 'a', 10)), memory(), null, NOW).notice).toMatchObject({ body: 'No changes', sound: false });
});
it('explains a failed check without hiding unopened news', () => {
  expect(afterFailure(memory(), null, Date.parse('2026-12-24T17:00:00Z'), false)).toEqual({ title: 'Couldn’t check your plan at 19:00', body: 'Sub-x didn’t answer. Next check at 07:00.', url: '/', sound: false });
  expect(afterFailure(memory(), null, NOW, true).body).toContain('blocking automatic checks');
  const news = shownFrom(afterCheck(plan(changed(200)), memory(), null, NOW));
  expect(afterFailure(memory(), news, NOW, false)).toEqual({ ...news, sound: false });
});
it('takes check times and time zone from the plan', () => {
  const p = plan(w());
  p.settings = { timeZone: 'Europe/Paris', weekStart: 0, checks: 'h', thresholdPace: null, loadOff: false };
  expect(afterCheck(p, memory(), null, NOW)).toMatchObject({ memory: { checks: 'h', timeZone: 'Europe/Paris' }, notice: { title: 'Plan checked 12:00' } });
});
