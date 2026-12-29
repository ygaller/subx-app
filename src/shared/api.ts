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

/** A race the runner added. */
export interface Race {
  id: string;
  name: string;
  date: string;
  /** Kilometers. */
  distance: number | null;
  url: string | null;
  /** The one to count down to. At most one race is. */
  primary: boolean;
}

/** A run recorded by Garmin. Kept on the runner's devices only, never on the server. */
export interface Run {
  id: string;
  name: string;
  /** Seconds since 1970. */
  start: number;
  /** Seconds to add for the local time where it started, if known. */
  offset: number | null;
  /** 0 when it wasn't measured. */
  meters: number;
  seconds: number;
  /** Average beats per minute. */
  heartRate: number | null;
  /** Highest beats per minute. Runs saved on a device by an older version don't have it. */
  maxHeartRate?: number | null;
}

export type RaceSource = 'runpanel' | 'rundida';

/** A race from one of the sites, to add from. */
export interface FoundRace {
  name: string;
  date: string;
  distances: number[];
  url: string | null;
  city: string;
  /** Two letters. */
  country: string;
  source: RaceSource;
}

/** `updated` is when each site last answered, or null if it never did. */
export interface RaceList { races: FoundRace[]; updated: Record<RaceSource, number | null> }

export interface Plan {
  workouts: PlanWorkout[];
  /** Workouts the coach removed and the user hasn't acknowledged. */
  removed: { key: string; at: number; date: string; name: string }[];
  races: Race[];
  /** First day covered by regular checks. Earlier workouts were loaded as history. */
  trackedFrom: string | null;
  sync: { lastSuccess: number | null; error: string | null; errorSince: number | null };
  settings: { timeZone: string | null; weekStart: number; checks: Checks; /** Seconds per km. */ thresholdPace: number | null; /** The runner doesn't want to see load. */ loadOff: boolean; /** Beats per minute, entered by the runner. Both or neither. */ restingHeartRate: number | null; maxHeartRate: number | null };
}

/** One tick or move. `at` decides which one wins, separately for each field. */
export type StateChange = { key: string; at: number } & ({ done: boolean } | { movedTo: string | null });
