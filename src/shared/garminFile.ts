import type { Run } from './api.ts';
import { isRunType } from './runs.ts';

export type FileProblem = 'columns' | 'unreadable' | 'no-runs';
export type FileResult = { runs: Run[]; others: number; unreadable: number } | { problem: FileProblem };

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  // A quoted value may hold commas, line breaks and doubled quotes.
  for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    row.push((quoted === undefined ? plain! : quoted.replaceAll('""', '"')).trim());
    if (end === ',') continue;
    if (row.some(Boolean)) rows.push(row);
    row = [];
  }
  return rows;
}

function seconds(text: string): number | null {
  if (!/^(\d+:)?\d{1,2}:\d{1,2}(\.\d+)?$/.test(text)) return null;
  return text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
}

/** Commas separate thousands. */
function number(text: string): number | null {
  const plain = text.replace(/,(?=\d{3}(\D|$))/g, '');
  return /^\d+(\.\d+)?$/.test(plain) ? Number(plain) : null;
}

const MILE = 1609.344;
/** Meters per second. Nobody runs this fast for long, so the distance must have been in meters, as on a track. */
const IMPOSSIBLE = 12;

/** Reads the activity list that Garmin Connect's website exports, in English. It doesn't say which unit it uses. */
export function readGarminFile(text: string, unit: 'km' | 'mi'): FileResult {
  const [head, ...rows] = parseCsv(text.replace(/^\uFEFF/, ''));
  const column = (name: string) => head?.findIndex((h) => h.toLowerCase() === name) ?? -1;
  const [type, date, title, distance, time, heart, highest] = ['activity type', 'date', 'title', 'distance', 'time', 'avg hr', 'max hr'].map(column) as [number, number, number, number, number, number, number];
  if ([type, date, distance, time].includes(-1)) return { problem: 'columns' };

  const runs = new Map<string, Run>();
  let [others, unreadable] = [0, 0];
  for (const row of rows) {
    if (!isRunType(row[type])) { others++; continue; }
    const [, day, clock] = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d(?::\d\d)?)$/.exec(row[date] ?? '') ?? [];
    const start = Date.parse(`${day}T${clock}Z`) / 1000;
    const length = seconds(row[time] ?? '');
    const far = number(row[distance] ?? '');
    if (Number.isNaN(start) || length === null || far === null) { unreadable++; continue; }
    const meters = far * (unit === 'mi' ? MILE : 1000);
    // The file has local times. The start names the run, so importing it again with another unit corrects it.
    const id = `file-${start}`;
    runs.set(id, {
      id, name: (row[title] ?? '').replace(/\s+/g, ' '), start, offset: 0,
      meters: meters / length > IMPOSSIBLE ? far : meters, seconds: length, heartRate: number(row[heart] ?? '') || null, maxHeartRate: number(row[highest] ?? '') || null,
    });
  }
  if (!runs.size) return { problem: unreadable ? 'unreadable' : 'no-runs' };
  return { runs: [...runs.values()], others, unreadable };
}
