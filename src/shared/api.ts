import type { WorkoutContent } from './plan.ts';
import type { Checks } from './schedule.ts';

export type Snapshot = WorkoutContent & { date: string };

export interface PlanWorkout extends Snapshot {
  key: string;
  done: boolean;
  movedTo: string | null;
  /** Unseen news from the coach. `before` is null for a new workout. */
  change: { at: number; before: Snapshot | null } | null;
  /** The last time it was sent to the watch. `changed` means the coach edited it afterwards. */
  garmin: { result: 'sent' | 'unknown'; at: number; changed: boolean } | null;
}

export interface Plan {
  workouts: PlanWorkout[];
  /** Workouts the coach removed and the user hasn't acknowledged. */
  removed: { key: string; at: number; date: string; name: string }[];
  /** First day covered by regular checks. Earlier workouts were loaded as history. */
  trackedFrom: string | null;
  sync: { lastSuccess: number | null; error: string | null; errorSince: number | null };
  settings: { timeZone: string | null; weekStart: number; checks: Checks };
}

/** One tick or move. `at` decides which one wins, separately for each field. */
export type StateChange = { key: string; at: number } & ({ done: boolean } | { movedTo: string | null });
