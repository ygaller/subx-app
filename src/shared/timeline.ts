import { addDays, addMonths, monthStart, weekStart } from './dates.ts';

/** Dates are counted in days since 1970, so that a graph can lie between two of them. */
export interface View { from: number; to: number }

const DAY = 86_400_000;
export const dayOf = (date: string) => Date.parse(date) / DAY;
export const dateOf = (day: number) => new Date(Math.floor(day) * DAY).toISOString().slice(0, 10);

const NARROWEST = 14;
/** Days of space beside the first and last thing. */
const MARGIN = 3;
const length = (v: View) => v.to - v.from;

/** How far the graph can be moved. */
export function limitsOf(runs: string[], races: string[], today: string): View {
  const all = [...runs, ...races, today].sort();
  const to = dayOf(all.at(-1)!) + MARGIN;
  return { from: Math.min(dayOf(all[0]!) - MARGIN, to - NARROWEST), to };
}

export function clampView(view: View, limits: View): View {
  const size = Math.min(Math.max(length(view), NARROWEST), length(limits));
  const from = Math.min(Math.max(view.from, limits.from), limits.to - size);
  return { from, to: from + size };
}

/** `factor` below 1 zooms in. `at` stays where it is, unless that would leave the limits. */
export function zoom(view: View, limits: View, factor: number, at = (view.from + view.to) / 2): View {
  const size = Math.min(Math.max(length(view) * factor, NARROWEST), length(limits));
  const from = at - ((at - view.from) / length(view)) * size;
  return clampView({ from, to: from + size }, limits);
}

export const pan = (view: View, limits: View, days: number) => clampView({ from: view.from + days, to: view.to + days }, limits);

/** The last `days` until today, or null for every run. */
export function startView(days: number | null, limits: View, firstRun: string, today: string): View {
  const to = dayOf(today) + MARGIN;
  return clampView({ from: days === null ? dayOf(firstRun) - MARGIN : to - days, to }, limits);
}

const label = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(date));

/** Dates to write below the graph, as close together as `most` allows. */
export function dateMarks(view: View, most: number): { day: number; label: string }[] {
  const [first, last] = [dateOf(Math.ceil(view.from)), dateOf(view.to)];
  const fit = (dates: string[]) => dates.filter((d) => d >= first && d <= last);
  // Close up, only a short range is looked at day by day.
  if (length(view) < 200) {
    const days = Array.from({ length: Math.ceil(length(view)) + 1 }, (_, i) => addDays(first, i));
    for (const on of [null, [1, 5, 9, 13, 17, 21, 25], [1, 8, 15, 22], [1, 15]]) {
      const dates = fit(days).filter((d) => !on || on.includes(Number(d.slice(8))));
      if (dates.length > 1 && dates.length <= most) return dates.map((d) => ({ day: dayOf(d), label: label(d, { day: 'numeric', month: 'short' }) }));
    }
  }
  for (const step of [1, 2, 3, 6, 12, 24, 60, 120]) {
    const dates: string[] = [];
    const year = Number(first.slice(0, 4));
    const years = Math.max(1, step / 12);
    for (let d = `${year - (year % years)}-01-01`; d <= last; d = addMonths(d, step)) dates.push(d);
    const shown = fit(dates);
    if (shown.length <= most) return shown.map((d) => ({ day: dayOf(d), label: d.slice(5, 7) === '01' ? d.slice(0, 4) : label(d, { month: 'short' }) }));
  }
  return [];
}

/** Round numbers around the scores. It doesn't start at zero, because scores differ by little. */
export function scoreAxis(scores: number[]): { low: number; high: number; marks: number[] } {
  let [low, high] = [Math.min(...scores), Math.max(...scores)];
  if (high - low < 4) [low, high] = [(low + high) / 2 - 2, (low + high) / 2 + 2];
  for (const step of [1, 2, 5, 10, 20, 50]) {
    const [bottom, top] = [Math.floor(low / step) * step, Math.ceil(high / step) * step];
    const marks = Array.from({ length: (top - bottom) / step + 1 }, (_, i) => bottom + i * step);
    if (marks.length <= 7) return { low: bottom, high: top, marks };
  }
  return { low, high, marks: [low, high] };
}

export interface Point { day: number; score: number }
const SIX_WEEKS = 42;
const ENOUGH = 3;

/** The median of the six weeks up to each run, in pieces where there were enough runs. Points are oldest first. */
export function trend(points: Point[]): Point[][] {
  const pieces: Point[][] = [];
  let piece: Point[] | null = null;
  let start = 0;
  points.forEach(({ day }, i) => {
    while (points[start]!.day <= day - SIX_WEEKS) start++;
    const scores = points.slice(start, i + 1).map((p) => p.score).sort((a, b) => a - b);
    if (scores.length < ENOUGH) { piece = null; return; }
    const middle = scores.length >> 1;
    const score = scores.length % 2 ? scores[middle]! : (scores[middle - 1]! + scores[middle]!) / 2;
    if (!piece) pieces.push((piece = []));
    piece.push({ day, score });
  });
  return pieces;
}

/** The distance run from `day` until before `end`. */
export interface Distance { day: number; end: number; km: number }
export type Period = 'week' | 'month';

const PERIODS = {
  week: { start: (date: string) => weekStart(date, 0), next: (start: string) => addDays(start, 7) },
  month: { start: monthStart, next: (start: string) => addMonths(start, 1) },
};
/** Pixels. Narrower weeks make the line too jagged to read. */
const NARROWEST_WEEK = 10;

/** Weeks while they are wide enough to tell apart, otherwise months. `width` is in pixels. */
export const periodFor = (view: View, width: number): Period => ((width / length(view)) * 7 < NARROWEST_WEEK ? 'month' : 'week');

/** The distance of each week, from Sunday, or month. From the first run's to today's, with the empty ones between. Runs are oldest first. */
export function distances(runs: { date: string; meters: number }[], period: Period, today: string): Distance[] {
  if (!runs.length) return [];
  const { start, next } = PERIODS[period];
  const last = [runs.at(-1)!.date, today].sort()[1]!;
  const all: Distance[] = [];
  let i = 0;
  for (let from = start(runs[0]!.date); from <= last; from = next(from)) {
    const until = next(from);
    let meters = 0;
    for (; i < runs.length && runs[i]!.date < until; i++) meters += runs[i]!.meters;
    all.push({ day: dayOf(from), end: dayOf(until), km: meters / 1000 });
  }
  return all;
}

/** Such as "20–26 Dec 2026" or "Dec 2026". */
export function periodText({ day, end }: Distance, period: Period): string {
  const format = new Intl.DateTimeFormat('en-GB', { ...(period === 'week' && { day: 'numeric' }), month: 'short', year: 'numeric', timeZone: 'UTC' });
  return format.formatRange(new Date(dateOf(day)), new Date(dateOf(end - 1)));
}

/** Those at least partly in view. */
export const distancesIn = (all: Distance[], view: View) => all.filter((d) => d.day < view.to && d.end > view.from);

export const BUCKET = 10;

/** How many there are of each distance, in steps of 10 km: 10 belongs to 10–20. From the shortest to the longest, with the empty steps between. */
export function histogram(all: Distance[]): { from: number; count: number }[] {
  if (!all.length) return [];
  const steps = all.map((d) => Math.floor(d.km / BUCKET));
  const first = Math.min(...steps);
  const counts = Array.from({ length: Math.max(...steps) - first + 1 }, () => 0);
  for (const step of steps) counts[step - first]!++;
  return counts.map((count, i) => ({ from: (first + i) * BUCKET, count }));
}

/** From zero to exactly `most`, with round numbers between them. */
export function distanceAxis(most: number): number[] {
  for (const step of [1, 2, 5, 10, 20, 50, 100, 200]) {
    const marks = [0];
    while (marks.at(-1)! + step <= most - step / 2) marks.push(marks.at(-1)! + step);
    if (marks.length <= 4) return [...marks, most];
  }
  return [0, most];
}

const GAP = 6;
/** Where each race's name starts, or null if it has no room. Primary races choose first. */
export function chooseLabels(races: { x: number; width: number; primary: boolean }[], width: number): (number | null)[] {
  const left: (number | null)[] = races.map(() => null);
  const order = races.map((_, i) => i).filter((i) => races[i]!.x >= 0 && races[i]!.x <= width).sort((a, b) => Number(races[b]!.primary) - Number(races[a]!.primary));
  for (const i of order) {
    const { x, width: size } = races[i]!;
    const at = Math.max(0, Math.min(x - size / 2, width - size));
    if (left.every((other, j) => other === null || at + size + GAP <= other || at >= other + races[j]!.width + GAP)) left[i] = at;
  }
  return left;
}

const FINGER = 24;
const BESIDE_LINE = 12;
/** What a tap means, in pixels: a run under the finger, else a race line, else the closest run. */
export function nearest(points: { x: number; y: number }[], lines: number[], x: number, y: number): { kind: 'run' | 'race'; index: number } | null {
  const closest = (distances: number[]) => distances.reduce((best, d, i) => (best < 0 || d < distances[best]! ? i : best), -1);
  const away = points.map((p) => Math.hypot(p.x - x, p.y - y));
  const beside = lines.map((line) => Math.abs(line - x));
  const [run, race] = [closest(away), closest(beside)];
  if (run >= 0 && away[run]! <= FINGER) return { kind: 'run', index: run };
  if (race >= 0 && beside[race]! <= BESIDE_LINE) return { kind: 'race', index: race };
  return run >= 0 ? { kind: 'run', index: run } : null;
}
