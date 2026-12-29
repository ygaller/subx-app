import type { Run } from './api.ts';
import { formatDistance, formatPace } from './format.ts';

/** A run with its calendar date and local start time, in seconds as if that place used UTC. */
export type PlacedRun = Run & { date: string; local: number; /** The same run in the imported file, whose name may be newer. */ copy?: Pick<Run, 'id' | 'name'> };

/** Garmin's types, such as TRAIL_RUNNING, and the names in its export file, such as Trail Running. */
export const isRunType = (type: unknown) => typeof type === 'string' && /(^|_)RUN(NING)?$/.test(type.trim().toUpperCase().replace(/\W+/g, '_'));

/** Time zone rules are slow to load, so each is loaded once. */
const formats = new Map<string, Intl.DateTimeFormat>();
function zoneOffset(start: number, zone: string): number {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formats.set(zone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(start * 1000).map((p) => [p.type, Number(p.value)]));
  return Date.UTC(parts.year!, parts.month! - 1, parts.day, parts.hour, parts.minute, parts.second) / 1000 - Math.floor(start);
}

function place(run: Run, zone: string): PlacedRun {
  const local = run.start + (run.offset ?? zoneOffset(run.start, zone));
  return { ...run, local, date: new Date(local * 1000).toISOString().slice(0, 10) };
}

/** Oldest first. */
export const placeRuns = (runs: Run[], zone: string): PlacedRun[] => runs.map((r) => place(r, zone)).sort((a, b) => a.local - b.local);

/** Saved runs after asking sub-x for the days from `from` until before `to`. What it no longer has there is gone. */
export function mergeRuns(saved: Run[], fetched: Run[], from: string, to: string, zone: string): Run[] {
  const inside = (r: Run) => { const { date } = place(r, zone); return date >= from && date < to; };
  const fresh = new Map(fetched.filter(inside).map((r) => [r.id, r]));
  return [...saved.filter((r) => !inside(r) && !fresh.has(r.id)), ...fresh.values()].sort((a, b) => a.start - b.start);
}

const SAME_START = 120;
/** Rounding and unit conversion change the distance a little. */
const sameDistance = (a: number, b: number) => Math.abs(a - b) <= Math.max(50, 0.02 * Math.max(a, b));

/** Runs from sub-x together with those from a file. A run that is in both is shown once. Both lists are oldest first. */
export function combineRuns(subx: PlacedRun[], imported: PlacedRun[]): PlacedRun[] {
  let first = 0;
  const both = new Map<string, PlacedRun>();
  const extra = imported.filter((r) => {
    while (first < subx.length && subx[first]!.local < r.local - SAME_START) first++;
    for (let i = first; i < subx.length && subx[i]!.local <= r.local + SAME_START; i++) if (sameDistance(subx[i]!.meters, r.meters)) {
      const run = subx[i]!;
      both.set(run.id, { ...run, maxHeartRate: run.maxHeartRate ?? r.maxHeartRate ?? null, copy: { id: r.id, name: r.name } });
      return false;
    }
    return true;
  });
  return [...subx.map((r) => both.get(r.id) ?? r), ...extra].sort((a, b) => a.local - b.local);
}

function timeText(seconds: number): string {
  const s = Math.round(seconds);
  const two = (n: number) => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

export function runText({ meters, seconds, heartRate }: Pick<Run, 'meters' | 'seconds' | 'heartRate'>): string {
  return [
    meters && formatDistance(meters),
    seconds && timeText(seconds),
    meters && seconds && `${formatPace(Math.round(seconds / (meters / 1000)))} per km`,
    heartRate && `${Math.round(heartRate)} bpm`,
  ].filter(Boolean).join(' · ');
}

export const runKm = (runs: Pick<Run, 'meters'>[]) => {
  const meters = runs.reduce((sum, r) => sum + r.meters, 0);
  return meters ? `${Number((meters / 1000).toFixed(1))} km` : '';
};
export const runTotal = (runs: Pick<Run, 'meters'>[]) => (runKm(runs) ? `${runKm(runs)} run` : '');
export const runCount = (n: number) => `${n || 'No'} run${n === 1 ? '' : 's'}`;
