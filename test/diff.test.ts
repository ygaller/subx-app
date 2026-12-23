import { expect, it } from 'vitest';
import type { Workout } from '../src/shared/plan.ts';
import { diffPlan, type StoredWorkout } from '../src/worker/diff.ts';

const w = (id: string, date: string, name = 'Easy'): Workout => ({ id, date, name, notes: '', steps: [] });
const s = (id: string, date: string, name = 'Easy'): StoredWorkout => ({ ...w(id, date, name), key: `key-${id}` });

it('reports nothing when the plan is the same', () => {
  expect(diffPlan([s('a', '2026-12-21')], [w('a', '2026-12-21')])).toEqual({ added: [], changed: [], replaced: [], removed: [] });
});
it('finds added, changed and removed workouts', () => {
  const d = diffPlan([s('a', '2026-12-21'), s('b', '2026-12-22')], [w('a', '2026-12-21', 'Hard'), w('c', '2026-12-24')]);
  expect(d.added.map((x) => x.id)).toEqual(['c']);
  expect(d.changed.map((x) => [x.before.key, x.after.name])).toEqual([['key-a', 'Hard']]);
  expect(d.removed.map((x) => x.key)).toEqual(['key-b']);
});
it('treats a new date as a change', () => {
  expect(diffPlan([s('a', '2026-12-21')], [w('a', '2026-12-23')]).changed).toHaveLength(1);
});
it('matches a replaced record by date', () => {
  const edited = diffPlan([s('a', '2026-12-21')], [w('z', '2026-12-21', 'Hard')]);
  expect(edited.changed.map((x) => [x.before.key, x.after.id])).toEqual([['key-a', 'z']]);
  const same = diffPlan([s('a', '2026-12-21')], [w('z', '2026-12-21')]);
  expect(same.changed).toEqual([]);
  expect(same.replaced.map((x) => [x.before.key, x.after.id])).toEqual([['key-a', 'z']]);
});
it('prefers the same id over the same date', () => {
  const d = diffPlan([s('a', '2026-12-21'), s('b', '2026-12-22')], [w('b', '2026-12-21'), w('c', '2026-12-22')]);
  expect(d.changed.map((x) => x.before.key)).toEqual(['key-b']);
  expect(d.added.map((x) => x.id)).toEqual(['c']);
  expect(d.removed.map((x) => x.key)).toEqual(['key-a']);
});
