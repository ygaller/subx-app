import type { Plan, Race, Run } from './api.ts';
import { isDate } from './dates.ts';
import { areHeartRates } from './performance.ts';
import { type Choices, RUN_TYPES, type RunType } from './runType.ts';

export const MAX_RACES = 100;

type Settings = Pick<Plan['settings'], 'weekStart' | 'timeZone' | 'restingHeartRate' | 'maxHeartRate'>;
/** Everything that has its only copy on a device. */
export interface Backup {
  /** From sub-x. */
  runs: Run[];
  /** From Garmin's file. */
  imported: Run[];
  types: Choices;
  races: Race[];
  settings: Settings;
}

const APP = 'subx-app';
const VERSION = 1;

export const writeBackup = ({ runs, imported, types, races, settings: s }: Backup): string => JSON.stringify({
  app: APP, version: VERSION, runs, imported, types, races,
  settings: { weekStart: s.weekStart, timeZone: s.timeZone, restingHeartRate: s.restingHeartRate, maxHeartRate: s.maxHeartRate },
});

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const rate = (v: unknown) => (isNumber(v, 1, 300) ? v : null);

function readRun(v: unknown): Run | null {
  if (!isObject(v)) return null;
  const { id, name, start, offset, meters, seconds, heartRate, maxHeartRate } = v;
  if (!isText(id, 200) || !id || !isText(name, 1000) || !isNumber(start, 0, 4_102_444_800) || !isNumber(meters, 0, 10_000_000) || !isNumber(seconds, 0, 10_000_000)) return null;
  if (offset !== null && !isNumber(offset, -86_400, 86_400)) return null;
  return { id, name, start, offset, meters, seconds, heartRate: rate(heartRate), maxHeartRate: rate(maxHeartRate) };
}

function readRace(v: unknown): Race | null {
  if (!isObject(v)) return null;
  const { id, name, date, distance, url, primary } = v;
  if (!isText(id, 64) || !/^[\w-]{8,64}$/.test(id) || !isText(name, 200) || !name.trim() || !isDate(date) || typeof primary !== 'boolean') return null;
  if (distance !== null && !(isNumber(distance, 0, 1000) && distance > 0)) return null;
  // It becomes a link, so nothing but a web address may pass.
  if (url !== null && !(isText(url, 2000) && url.startsWith('https://') && URL.canParse(url))) return null;
  return { id, name, date, distance, url, primary };
}

function isTimeZone(v: unknown): v is string {
  try {
    return typeof v === 'string' && v !== '' && Boolean(new Intl.DateTimeFormat('en', { timeZone: v }));
  } catch {
    return false;
  }
}

/** Null when it isn't a whole backup. A file can come from anywhere, so every value is checked. */
export function readBackup(text: string): Backup | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isObject(raw) || raw.app !== APP || raw.version !== VERSION || !isObject(raw.settings) || !isObject(raw.types)) return null;
  const list = <T>(v: unknown, one: (v: unknown) => T | null): T[] | null => {
    const all = Array.isArray(v) ? v.map(one) : [null];
    return all.includes(null) ? null : (all as T[]);
  };
  const [runs, imported, races] = [list(raw.runs, readRun), list(raw.imported, readRun), list(raw.races, readRace)];
  if (!runs || !imported || !races) return null;
  const { weekStart, timeZone, restingHeartRate: resting, maxHeartRate: max } = raw.settings;
  const rates = areHeartRates(resting, max);
  return {
    runs, imported, races,
    types: Object.fromEntries(Object.entries(raw.types).filter((e): e is [string, RunType] => typeof e[1] === 'string' && Object.hasOwn(RUN_TYPES, e[1]))),
    settings: {
      weekStart: weekStart === 1 || weekStart === 6 ? weekStart : 0, timeZone: isTimeZone(timeZone) ? timeZone : null,
      restingHeartRate: rates ? (resting as number | null) : null, maxHeartRate: rates ? (max as number | null) : null,
    },
  };
}

/** `added` wins where both have the same run. */
export const joinRuns = (here: Run[], added: Run[]): Run[] =>
  [...new Map([...here, ...added].map((r) => [r.id, r])).values()].sort((a, b) => a.start - b.start);

/** Adds or replaces races, as the server does: at most one upcoming race is primary, and past ones keep their mark. */
export function putRaces(races: Race[], added: Race[], today: string): Race[] {
  let all = races;
  for (const race of added) {
    const alone = race.primary && race.date >= today;
    all = [...all.filter((r) => r.id !== race.id).map((r) => (alone && r.date >= today ? { ...r, primary: false } : r)), race];
  }
  return all;
}
