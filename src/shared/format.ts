import type { Snapshot } from './api.ts';
import type { Duration, Repeat, Step, WorkoutContent } from './plan.ts';

type Steps = WorkoutContent['steps'];
export type Effort = 'rest' | 'easy' | 'steady' | 'hard';

const DEFAULT_BASE_PACE = 360;
export const OPEN_STEP_METERS = 1000;

const trim = (n: number, digits: number) => String(Number(n.toFixed(digits)));
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

export const formatDistance = (meters: number) => (meters >= 1000 ? `${trim(meters / 1000, 2)} km` : `${trim(meters, 0)} m`);
export const formatPace = clock;

function formatDuration(d: Duration): string {
  switch (d.type) {
    case 'distance': return formatDistance(d.meters);
    case 'time':
      if (d.seconds < 60) return `${d.seconds} sec`;
      return d.seconds % 60 ? `${clock(d.seconds)} min` : `${d.seconds / 60} min`;
    case 'open': return 'Until lap press';
    case 'unknown': return d.raw || 'Unknown length';
  }
}

export function stepText({ duration, target }: Step): { duration: string; target: string; unit: string } {
  const text = { duration: formatDuration(duration), target: '', unit: '' };
  switch (target.type) {
    case 'easy': return { ...text, target: 'Easy' };
    case 'rest': return { ...text, target: 'Rest' };
    case 'pace': return { ...text, target: formatPace(target.secPerKm), unit: 'per km' };
    case 'zone': return { ...text, target: `Zone ${target.zone}`, unit: 'heart rate' };
    case 'unknown': return { ...text, target: target.raw };
    case 'none': return text;
  }
}

function phrase(step: Step): string {
  const length = formatDuration(step.duration);
  const words = step.duration.type === 'open' ? ', ' : ' ';
  switch (step.target.type) {
    case 'easy': return `${length}${words}easy`;
    case 'rest': return `${length}${words}rest`;
    case 'pace': return `${length} at ${formatPace(step.target.secPerKm)}`;
    case 'zone': return `${length} in zone ${step.target.zone}`;
    case 'unknown': return step.target.raw ? `${length}, ${step.target.raw}` : length;
    case 'none': return length;
  }
}

const isRest = (s: Step) => s.intensity === 'RECOVERY' || s.intensity === 'REST' || s.target.type === 'rest';
const isEnd = (s: Step | Repeat) => s.kind === 'step' && (s.intensity === 'WARMUP' || s.intensity === 'COOLDOWN');

function repeatPhrase(r: Repeat, steps: Step[]): string {
  const inner = steps.map(phrase).join(' + ');
  return `${r.times} × ${steps.length > 1 ? `(${inner})` : inner}`;
}

/** The main part of a workout in one line. Coaches' names are often shorthand, so this comes from the steps. */
export function summarize(steps: Steps): string {
  const main = steps.filter((s) => !isEnd(s));
  const shown = main.length ? main : steps;
  if (!shown.length) return 'No steps';
  return shown.map((s) => {
    if (s.kind === 'step') return phrase(s);
    const work = s.steps.filter((x) => !isRest(x));
    return repeatPhrase(s, work.length ? work : s.steps);
  }).join(', ');
}

const fullText = (steps: Steps) => steps.map((s) => (s.kind === 'step' ? phrase(s) : repeatPhrase(s, s.steps))).join(', ');

/** The whole workout as plain text, one line for each step. */
export function stepLines(steps: Steps): string[] {
  const line = (s: Step) => {
    const { duration, target, unit } = stepText(s);
    return `${stepName(s)}: ${[duration, [target, unit].filter(Boolean).join(' ')].filter(Boolean).join(', ')}${s.note ? ` (${s.note})` : ''}`;
  };
  return steps.flatMap((s) => (s.kind === 'step' ? [line(s)] : [`${s.times} ×`, ...s.steps.map((x) => `   ${line(x)}`)]));
}

export const flatten = (steps: Steps): Step[] =>
  steps.flatMap((s) => (s.kind === 'step' ? [s] : Array.from({ length: s.times }, () => s.steps).flat()));

/** The athlete's base pace, taken from any step whose pace is relative to it. */
export function findBasePace(workouts: { steps: Steps }[]): number {
  for (const { target } of workouts.flatMap((w) => flatten(w.steps))) {
    if (target.type === 'pace' && target.offset !== null) return target.secPerKm - target.offset;
  }
  return DEFAULT_BASE_PACE;
}

export function stepMeters(step: Step, basePace: number): { meters: number; exact: boolean } {
  const { duration, target } = step;
  if (duration.type === 'distance') return { meters: duration.meters, exact: true };
  if (duration.type === 'open') return { meters: OPEN_STEP_METERS, exact: false };
  if (duration.type === 'unknown' || target.type === 'rest') return { meters: 0, exact: false };
  const pace = target.type === 'pace' ? target.secPerKm : basePace + 60;
  return { meters: (duration.seconds / pace) * 1000, exact: false };
}

export function estimate(steps: Steps, basePace: number): { meters: number; exact: boolean } {
  const all = flatten(steps).map((s) => stepMeters(s, basePace));
  return { meters: all.reduce((sum, s) => sum + s.meters, 0), exact: all.every((s) => s.exact) };
}

export function totalText(steps: Steps, basePace: number): string {
  const text = weekDistance([{ steps }], basePace);
  return text && `${text} in total`;
}

export const wholeKm = (meters: number) => `${Math.max(1, Math.round(meters / 1000))} km`;

/** The distance of several workouts together, or nothing if there is none. */
export function weekDistance(workouts: { steps: Steps }[], basePace: number): string {
  const { meters, exact } = estimate(workouts.flatMap((w) => w.steps), basePace);
  if (!meters) return '';
  return exact ? formatDistance(meters) : `About ${wholeKm(meters)}`;
}

export function effort(step: Step): Effort {
  if (isRest(step)) return 'rest';
  const { target } = step;
  if (target.type === 'zone') return target.zone <= 2 ? 'easy' : target.zone === 3 ? 'steady' : 'hard';
  if (target.type !== 'pace') return 'easy';
  if (target.offset === null) return 'steady';
  return target.offset >= 20 ? 'easy' : target.offset < -10 ? 'hard' : 'steady';
}

/** Percent. Follows pace continuously, so a gradual progression is visible. */
export function barHeight(step: Step): number {
  if (isRest(step)) return 18;
  const { target } = step;
  if (target.type === 'zone') return [30, 38, 62, 84, 100][Math.min(5, Math.max(1, target.zone)) - 1]!;
  if (target.type !== 'pace') return 38;
  return Math.min(100, Math.max(28, 62 - (target.offset ?? 0) * 0.6));
}

export function stepName(step: Step): string {
  if (step.intensity === 'WARMUP') return 'Warm-up';
  if (step.intensity === 'COOLDOWN') return 'Cool-down';
  return isRest(step) ? 'Recovery' : 'Run';
}

const DAY = 86_400_000;
const formatDate = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export function weekday(date: string, style: 'long' | 'short' = 'long'): string {
  const name = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
  return style === 'long' ? name : name.slice(0, 3);
}
export const dayNumber = (date: string) => Number(date.slice(8));

export function weekLabel(first: string, last: string): string {
  const end = formatDate(last, { day: 'numeric', month: 'long' });
  return first.slice(0, 7) === last.slice(0, 7)
    ? `${dayNumber(first)}–${end}`
    : `${formatDate(first, { day: 'numeric', month: 'long' })} – ${end}`;
}

/** "Fri 26 Feb 2027". Given today, the year is left out unless the date is more than ten months away. */
export function raceDate(date: string, today?: string): string {
  const near = today && date >= today && Date.parse(date) - Date.parse(today) < 300 * DAY;
  return `${weekday(date, 'short')} ${formatDate(date, { day: 'numeric', month: 'short', ...(near ? {} : { year: 'numeric' }) })}`;
}

export const monthLabel = (month: string, today: string) =>
  formatDate(month, { month: 'long', ...(month.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) });

export interface ChangeLine {
  label: string;
  before: string;
  after: string;
}

export function describeChange(before: Snapshot, after: Snapshot): ChangeLine[] {
  const lines: ChangeLine[] = [];
  const add = (label: string, a: string, b: string) => {
    if (a !== b) lines.push({ label, before: a || 'None', after: b || 'None' });
  };
  const far = Math.abs(Date.parse(after.date) - Date.parse(before.date)) >= 7 * DAY;
  const day = (d: string) => (far ? formatDate(d, { weekday: 'long', day: 'numeric', month: 'long' }) : weekday(d));
  add('Day', day(before.date), day(after.date));
  add('Name', before.name, after.name);

  const found = lines.length;
  const part = (w: Snapshot, intensity: string) => fullText(w.steps.filter((s) => s.kind === 'step' && s.intensity === intensity));
  add('Workout', summarize(before.steps), summarize(after.steps));
  add('Warm-up', part(before, 'WARMUP'), part(after, 'WARMUP'));
  add('Cool-down', part(before, 'COOLDOWN'), part(after, 'COOLDOWN'));
  if (lines.length === found) add('Steps', fullText(before.steps), fullText(after.steps));
  add('Note', before.notes, after.notes);
  return lines;
}
