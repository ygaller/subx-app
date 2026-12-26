import type { Run } from '../shared/api.ts';
import { addDays } from '../shared/dates.ts';
import { normalizeActivities } from './subx/activities.ts';
import { type ErrorKind, getActivities, SubxError } from './subx/client.ts';

/** The app asks for about half a year at a time. */
export const MAX_RUN_DAYS = 190;

/** Asks for a day more on each side, so time zones can't cut off an edge. The device keeps the days it asked for. */
export async function loadRuns(token: string, from: string, to: string): Promise<{ result: 'ok' | ErrorKind; runs: Run[] }> {
  try {
    const body = await getActivities((input, init) => fetch(input, init), token, new Date(`${addDays(from, -1)}T00:00:00Z`), new Date(`${addDays(to, 1)}T00:00:00Z`));
    return { result: 'ok', runs: normalizeActivities(body) };
  } catch (e) {
    if (!(e instanceof SubxError)) throw e;
    return { result: e.kind, runs: [] };
  }
}
