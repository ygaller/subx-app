import type { Plan } from './api.ts';
import { flatten, OPEN_STEP_METERS } from './format.ts';
import type { Step, WorkoutContent } from './plan.ts';

/** Speeds as a share of threshold speed, for steps without a pace. */
const EASY = 0.7;
const ZONES = [0.7, 0.77, 0.87, 1, 1.08];

/** The load of one hour at threshold pace. */
const HOUR_AT_THRESHOLD = 10;

const SLOWEST = 900;
const FASTEST = 120;
export const isThresholdPace = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= FASTEST && (v as number) <= SLOWEST;

/** Seconds per km from text such as 4:30, or null if it isn't a possible threshold pace. */
export function parsePace(text: string): number | null {
  const [, minutes, seconds] = /^(\d{1,2}):([0-5]\d)$/.exec(text.trim()) ?? [];
  const pace = Number(minutes) * 60 + Number(seconds);
  return isThresholdPace(pace) ? pace : null;
}

function share({ target }: Step, threshold: number): number {
  switch (target.type) {
    case 'rest': return 0;
    case 'pace': return target.secPerKm > 0 ? threshold / target.secPerKm : 0;
    case 'zone': return ZONES[Math.min(5, Math.max(1, Math.round(target.zone))) - 1]!;
    default: return EASY;
  }
}

/** Hours, weighted by the square of speed relative to threshold. */
function stepLoad(step: Step, threshold: number): number {
  const { duration } = step;
  const speed = share(step, threshold);
  if (!speed || duration.type === 'unknown') return 0;
  const seconds = duration.type === 'time' ? duration.seconds
    : ((duration.type === 'open' ? OPEN_STEP_METERS : duration.meters) / 1000) * (threshold / speed);
  return HOUR_AT_THRESHOLD * (seconds / 3600) * speed ** 2;
}

export const workoutLoad = (steps: WorkoutContent['steps'], threshold: number) =>
  flatten(steps).reduce((sum, s) => sum + stepLoad(s, threshold), 0);

export const formatLoad = (load: number) => load.toFixed(1);

export const SET_THRESHOLD = 'Set threshold pace in Settings to see load';

type Steps = Pick<WorkoutContent, 'steps'>;
/** Plans saved on a device by an older version have neither setting. */
type LoadSettings = Partial<Pick<Plan['settings'], 'thresholdPace' | 'loadOff'>>;

/** The load of several workouts together. Empty without a threshold pace, or when load is turned off. */
export function weekLoadText(workouts: Steps[], { thresholdPace, loadOff }: LoadSettings): string {
  if (loadOff || !thresholdPace) return '';
  const load = workouts.reduce((sum, w) => sum + workoutLoad(w.steps, thresholdPace), 0);
  return load ? `Load ${formatLoad(load)}` : '';
}

/** One workout's load, or how to get it. */
export function workoutLoadText(workout: Steps, settings: LoadSettings): string {
  if (settings.loadOff || settings.thresholdPace) return weekLoadText([workout], settings);
  // Any pace tells whether this workout would have a load.
  return workoutLoad(workout.steps, SLOWEST) ? SET_THRESHOLD : '';
}
