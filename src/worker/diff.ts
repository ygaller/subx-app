import type { Workout } from '../shared/plan.ts';

/** `key` is this app's own id. It stays the same when sub-x replaces a record. */
export interface StoredWorkout extends Workout {
  key: string;
}

interface Match {
  before: StoredWorkout;
  after: Workout;
}

export interface PlanDiff {
  added: Workout[];
  changed: Match[];
  /** Same workout under a new sub-x id. */
  replaced: Match[];
  removed: StoredWorkout[];
}

const content = (w: Workout) => JSON.stringify([w.date, w.name, w.notes, w.steps]);

export function diffPlan(stored: StoredWorkout[], fetched: Workout[]): PlanDiff {
  const left = new Map(stored.map((s) => [s.id, s]));
  const matches: Match[] = [];
  const unmatched: Workout[] = [];
  for (const after of fetched) {
    const before = left.get(after.id);
    if (before) {
      matches.push({ before, after });
      left.delete(after.id);
    } else unmatched.push(after);
  }
  const added: Workout[] = [];
  for (const after of unmatched) {
    const before = [...left.values()].find((s) => s.date === after.date);
    if (before) {
      matches.push({ before, after });
      left.delete(before.id);
    } else added.push(after);
  }
  const changed = matches.filter((m) => content(m.before) !== content(m.after));
  return {
    added,
    changed,
    replaced: matches.filter((m) => m.before.id !== m.after.id && !changed.includes(m)),
    removed: [...left.values()],
  };
}
