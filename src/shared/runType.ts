import type { Plan, Race } from './api.ts';
import { effort as stepEffort, estimate, flatten } from './format.ts';
import type { WorkoutContent } from './plan.ts';
import type { PlacedRun } from './runs.ts';

export const RUN_TYPES = { recovery: 'Recovery', easy: 'Zone 2', tempo: 'Tempo', intervals: 'Intervals', long: 'Long run', race: 'Race' };
export type RunType = keyof typeof RUN_TYPES;

/** What decided the type. */
export const REASONS = { you: 'Chosen by you', race: 'From your races', plan: 'From your coach’s plan', name: 'From its name', numbers: 'From its distance, pace and heart rate' };
export interface Typed { type: RunType; from: keyof typeof REASONS }
/** The runner's own choices, by the run's id. */
export type Choices = Record<string, RunType>;

const NAMES: [RunType, RegExp][] = [
  ['easy', /\b(warm|cool)(ing)?[ -]?(up|down)\b|חימום|שחרור/],
  ['long', /\blong run\b|ריצה ארוכה|נפח/],
  ['tempo', /\btempo\b|טמפו/],
  // Also written as repeats, such as 5x900.
  ['intervals', /\bintervals?\b|\bvo2|\bthreshold\b|\b\d+ ?[x×] ?\d|אינטרוול|הפוגות/],
  ['tempo', /\b[hm]mp\b|\d ?k mp\b|@ ?mp\b|\bmarathon (hr|pace)\b/],
  ['race', /\b(race|parkrun|marathon)\b(?! (prep|training|plan))|מרוץ|מרתון/],
  ['recovery', /\brecovery\b|\blight (run|jog)\b|התאוששות/],
  ['easy', /\bzone ?2\b|\bz2\b|\beasy\b|^base\b/],
];

/** The type that a name says, or null. */
export function typeInName(name: string): RunType | null {
  const text = name.toLowerCase();
  return NAMES.find(([, words]) => words.test(text))?.[0] ?? null;
}

type Planned = Pick<WorkoutContent, 'name' | 'steps'>;
/** The kind of hard work in a workout, or null when all of it is easy. */
function hardWork({ steps }: Planned): RunType | null {
  const isHard = (list: Planned['steps']) => flatten(list).filter((s) => ['steady', 'hard'].includes(stepEffort(s)) && !['WARMUP', 'COOLDOWN'].includes(s.intensity));
  const hard = isHard(steps);
  if (!hard.length) return null;
  return steps.some((s) => s.kind === 'repeat' && s.times > 1 && isHard([s]).length) ? 'intervals' : 'tempo';
}

const DAY = 86_400;
/** What a run is compared with: the runner's own runs of the last three months. */
const RECENT = 90 * DAY;
const ENOUGH = 10;
const YEAR = 365 * DAY;
/** Shorter ones are mistakes, or a part of something else. */
const SHORTEST = 1000;

/** Numbers that enter and leave one at a time, always in order. */
class Sorted {
  readonly all: number[] = [];
  private at(v: number) {
    let [low, high] = [0, this.all.length];
    while (low < high) { const mid = (low + high) >> 1; if (this.all[mid]! < v) low = mid + 1; else high = mid; }
    return low;
  }
  add(v: number) { this.all.splice(this.at(v), 0, v); }
  remove(v: number) { this.all.splice(this.at(v), 1); }
  part(share: number) { return this.all[Math.floor(share * (this.all.length - 1))]!; }
}

const pace = (r: PlacedRun) => r.seconds / r.meters;

/** Each run's distance and pace as a share of what was usual, and its highest heart rate as a share of the year's. */
function compare(runs: PlacedRun[]): Map<string, { distance: number; pace: number; peak: number | null }> {
  const measured = runs.filter((r) => r.meters >= SHORTEST && r.seconds > 0);
  const [meters, paces, peaks] = [new Sorted(), new Sorted(), new Sorted()];
  const result = new Map<string, { distance: number; pace: number; peak: number | null }>();
  const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1]!;
  let [added, dropped, old] = [0, 0, 0];
  for (const r of measured) {
    // Runs of the same day wait, because parts of one workout say nothing about what is usual.
    while (measured[added]!.date < r.date) { meters.add(measured[added]!.meters); paces.add(pace(measured[added]!)); added++; }
    while (measured[dropped]!.local < r.local - RECENT) { meters.remove(measured[dropped]!.meters); paces.remove(pace(measured[dropped]!)); dropped++; }
    if (r.maxHeartRate) peaks.add(r.maxHeartRate);
    while (measured[old]!.local < r.local - YEAR) { const gone = measured[old++]!.maxHeartRate; if (gone) peaks.remove(gone); }
    let usual = { meters: meters.part(0.5), pace: paces.part(0.5) };
    if (meters.all.length < ENOUGH) {
      // At the beginning, also what came after.
      const near = measured.filter((q) => Math.abs(q.local - r.local) <= RECENT);
      usual = { meters: middle(near.map((q) => q.meters)), pace: middle(near.map(pace)) };
    }
    // One wrong reading must not lower every other run.
    result.set(r.id, { distance: r.meters / usual.meters, pace: pace(r) / usual.pace, peak: r.maxHeartRate ? r.maxHeartRate / Math.max(peaks.part(0.97), r.maxHeartRate) : null });
  }
  return result;
}

type Rates = Partial<Pick<Plan['settings'], 'restingHeartRate' | 'maxHeartRate'>>;
const LONG = { meters: 15_000, share: 1.9 };
const FAST = 0.96;
const HIGH_PEAK = 0.88;
/** Between the average and the highest heart rate, as a share of the highest. More means breaks between hard parts. */
const UNEVEN = 0.14;
/** Speed as a share of the usual, times effort as a share of the heart rate range. Neither tells recovery from zone 2 as well alone. */
const RECOVERY = 0.59;

function typeInNumbers(run: PlacedRun, usual: { distance: number; pace: number; peak: number | null } | undefined, { restingHeartRate: resting, maxHeartRate: max }: Rates): RunType {
  if (!usual) return 'easy';
  if (run.meters >= LONG.meters && usual.distance >= LONG.share) return 'long';
  if (usual.pace < FAST && (usual.peak === null || usual.peak > HIGH_PEAK)) {
    return usual.peak !== null && run.heartRate && (1 - run.heartRate / run.maxHeartRate!) * usual.peak > UNEVEN ? 'intervals' : 'tempo';
  }
  if (!run.heartRate || !resting || !max) return 'easy';
  return (run.heartRate - resting) / (max - resting) / usual.pace < RECOVERY ? 'recovery' : 'easy';
}

const byDate = <T>(items: T[], date: (item: T) => string) => {
  const days = new Map<string, T[]>();
  for (const item of items) { const day = days.get(date(item)); if (day) day.push(item); else days.set(date(item), [item]); }
  return days;
};

/** Pairs what was planned for a day with the runs of that day, by how close their lengths are. Null is a length nobody gave. */
function pair<T>(runs: PlacedRun[], planned: { item: T; meters: number | null }[], most: number): Map<string, T> {
  const pairs = planned.flatMap(({ item, meters }) => runs.filter((r) => r.meters).map((run) => ({ item, run, off: meters ? Math.abs(Math.log(run.meters / meters)) : 0 })))
    .filter((p) => p.off <= most).sort((a, b) => a.off - b.off || b.run.meters - a.run.meters);
  const result = new Map<string, T>();
  const used = new Set<T>();
  for (const { item, run } of pairs) if (!used.has(item) && !result.has(run.id)) { used.add(item); result.set(run.id, item); }
  return result;
}

const SAME_RACE = Math.log(1.1);
const SAME_WORKOUT = Math.log(1.35);

/** The runner's own choice for a run, also when it was made before sub-x had the run. */
export const chosenType = (run: PlacedRun, choices: Choices): RunType | undefined => choices[run.id] ?? (run.copy && choices[run.copy.id]);

/** The type of every run, unless the runner chose another. Runs are oldest first. What is known about a run comes before its numbers. */
export function runTypes(runs: PlacedRun[], { races, workouts, settings }: Pick<Plan, 'races' | 'workouts'> & { settings: Rates }, basePace: number): Map<string, Typed> {
  const usual = compare(runs);
  const [raceDays, workoutDays] = [byDate(races, (r) => r.date), byDate(workouts, (w) => w.movedTo ?? w.date)];
  const [raced, planned] = [new Map<string, Race>(), new Map<string, Planned>()];
  for (const [day, own] of byDate(runs, (r) => r.date)) {
    const [r, w] = [raceDays.get(day), workoutDays.get(day)];
    if (r) for (const [id, race] of pair(own, r.map((item) => ({ item, meters: item.distance && item.distance * 1000 })), SAME_RACE)) raced.set(id, race);
    // Without a length, a workout could be any run.
    if (w) for (const [id, workout] of pair(own, w.map((item) => ({ item, meters: estimate(item.steps, basePace).meters })).filter((p) => p.meters), SAME_WORKOUT)) planned.set(id, workout);
  }
  const decide = (run: PlacedRun): Typed => {
    if (raced.has(run.id)) return { type: 'race', from: 'race' };
    const numbers = typeInNumbers(run, usual.get(run.id), settings);
    const workout = planned.get(run.id);
    if (workout) {
      const type = typeInName(workout.name) ?? (numbers === 'long' ? 'long' : hardWork(workout));
      if (type) return { type, from: 'plan' };
    }
    const named = typeInName(run.name) ?? (run.copy ? typeInName(run.copy.name) : null);
    if (named) return { type: named, from: 'name' };
    // The plan had nothing hard, so a fast day was still an easy run.
    if (workout) return { type: numbers === 'recovery' ? 'recovery' : 'easy', from: 'plan' };
    return { type: numbers, from: 'numbers' };
  };
  return new Map(runs.map((r) => [r.id, decide(r)]));
}
