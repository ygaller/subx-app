import { expect, it } from 'vitest';
import { applyQueue } from '../src/app/queue.ts';
import type { Plan, PlanWorkout } from '../src/shared/api.ts';

const w = (key: string, date: string): PlanWorkout => ({ key, date, name: key, notes: '', steps: [], done: false, movedTo: null, change: null, garmin: null });
const plan: Plan = { workouts: [w('a', '2026-12-21'), w('b', '2026-12-22')], removed: [], races: [], trackedFrom: null, sync: { lastSuccess: 1, error: null, errorSince: null }, settings: { timeZone: 'UTC', weekStart: 0, checks: '3', thresholdPace: null, loadOff: false, restingHeartRate: null, maxHeartRate: null } };

it('shows waiting ticks and moves on top of the saved plan', () => {
  const shown = applyQueue(plan, [{ key: 'a', at: 1, done: true }, { key: 'a', at: 2, movedTo: '2026-12-24' }, { key: 'a', at: 3, done: false }, { key: 'missing', at: 4, done: true }]);
  expect(shown.workouts.map((x) => [x.key, x.done, x.movedTo])).toEqual([['a', false, '2026-12-24'], ['b', false, null]]);
  expect(plan.workouts[0]!.movedTo).toBeNull();
});
it('treats a move back to the coach’s day as not moved', () => {
  expect(applyQueue(plan, [{ key: 'a', at: 1, movedTo: '2026-12-21' }]).workouts[0]!.movedTo).toBeNull();
});
