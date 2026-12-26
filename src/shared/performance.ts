import type { Plan, Run } from './api.ts';

const whole = (v: unknown, low: number, high: number) => Number.isInteger(v) && (v as number) >= low && (v as number) <= high;
/** Both, or null for both. */
export const areHeartRates = (resting: unknown, max: unknown) =>
  (resting === null && max === null) || (whole(resting, 25, 110) && whole(max, 120, 230));

type Measured = Pick<Run, 'meters' | 'seconds' | 'heartRate'>;
/** Plans saved on a device by an older version have neither. */
type Rates = Partial<Pick<Plan['settings'], 'restingHeartRate' | 'maxHeartRate'>>;

const SHORTEST = 15 * 60;
const LEAST_EFFORT = 0.5;
/** Oxygen use at rest, in ml per kg per minute. */
const AT_REST = 3.5;

/** Oxygen that running at this average speed takes above rest (Daniels and Gilbert). Null when the run says too little. */
function demand({ meters, seconds, heartRate }: Measured): number | null {
  if (!heartRate || !meters || seconds < SHORTEST) return null;
  const speed = meters / (seconds / 60);
  const oxygen = -4.6 + 0.182258 * speed + 0.000104 * speed ** 2;
  return oxygen > AT_REST ? oxygen - AT_REST : null;
}

/** An estimate of VO2max from one run: its speed, for the share of the heart rate range it took. Null without a fair estimate. */
export function performance(run: Measured, { restingHeartRate: resting, maxHeartRate: max }: Rates): number | null {
  const oxygen = demand(run);
  if (oxygen === null || !resting || !max) return null;
  const effort = (run.heartRate! - resting) / (max - resting);
  return effort < LEAST_EFFORT || effort > 1 ? null : oxygen / effort + AT_REST;
}

export const SET_HEART_RATES = 'Set your heart rates in Settings to see performance';

/** The score, or how to get it. Empty when this run can't have one. */
export function performanceText(run: Measured, rates: Rates): string {
  if (!rates.restingHeartRate || !rates.maxHeartRate) return demand(run) === null ? '' : SET_HEART_RATES;
  const score = performance(run, rates);
  return score === null ? '' : `Performance ${Math.round(score)}`;
}
