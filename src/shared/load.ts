import { flatten, OPEN_STEP_METERS } from './format.ts';
import type { Step, WorkoutContent } from './plan.ts';

/** Speeds as a share of threshold speed, for steps without a pace. */
const EASY = 0.7;
const ZONES = [0.7, 0.77, 0.87, 1, 1.08];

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

/** Hours, weighted by the square of speed relative to threshold. An hour at threshold is 1. */
function stepLoad(step: Step, threshold: number): number {
  const { duration } = step;
  const speed = share(step, threshold);
  if (!speed || duration.type === 'unknown') return 0;
  const seconds = duration.type === 'time' ? duration.seconds
    : ((duration.type === 'open' ? OPEN_STEP_METERS : duration.meters) / 1000) * (threshold / speed);
  return (seconds / 3600) * speed ** 2;
}

export const workoutLoad = (steps: WorkoutContent['steps'], threshold: number) =>
  flatten(steps).reduce((sum, s) => sum + stepLoad(s, threshold), 0);

export const formatLoad = (load: number) => load.toFixed(2);

/** Empty without a threshold pace. Plans saved on a device by an older version don't have one. */
export function loadText(workouts: Pick<WorkoutContent, 'steps'>[], threshold: number | null | undefined): string {
  const load = threshold ? workouts.reduce((sum, w) => sum + workoutLoad(w.steps, threshold), 0) : 0;
  return load ? `Load ${formatLoad(load)}` : '';
}
