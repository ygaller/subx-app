import type { Plan, PlanWorkout, StateChange } from '../shared/api.ts';

function apply(w: PlanWorkout, change: StateChange): PlanWorkout {
  if ('done' in change) return { ...w, done: change.done };
  return { ...w, movedTo: change.movedTo === w.date ? null : change.movedTo };
}

/** The saved plan with ticks and moves that haven't reached the server yet. */
export function applyQueue(plan: Plan, queue: StateChange[]): Plan {
  if (!queue.length) return plan;
  return {
    ...plan,
    workouts: plan.workouts.map((w) => queue.filter((c) => c.key === w.key).reduce(apply, w)),
  };
}
