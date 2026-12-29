import type { Run } from '../../shared/api.ts';
import { isRunType } from '../../shared/runs.ts';
import { SubxError } from './client.ts';

type Raw = Record<string, unknown>;

const malformed = (what: string) => new SubxError('malformed', `Unexpected activity format: ${what}`);
const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const positive = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** Only the runs, and only what the app shows. Everything else in the answer, such as the location, is dropped here. */
export function normalizeActivities(body: unknown): Run[] {
  if (!isRaw(body) || body.success !== true || !Array.isArray(body.value)) throw malformed('response');
  const records = body.value.map((r: unknown) => { if (!isRaw(r)) throw malformed('record'); return r; });
  // A coach gets everyone's activities. Mixing them would be wrong, and they aren't this user's to keep.
  if (new Set(records.map((r) => r.runnerId).filter((id) => id != null)).size > 1) throw new SubxError('several-runners', 'Activities of several runners');
  const runs = new Map<string, Run>();
  for (const r of records) {
    if (!isRunType(r.activityType)) continue;
    const start = positive(r.startTimeInSeconds);
    if (typeof r._id !== 'string' || !start) throw malformed('run');
    runs.set(r._id, {
      id: r._id,
      name: typeof r.activityName === 'string' ? r.activityName.trim() : '',
      start,
      offset: typeof r.startTimeOffsetInSeconds === 'number' && Number.isFinite(r.startTimeOffsetInSeconds) ? r.startTimeOffsetInSeconds : null,
      meters: positive(r.distanceInMeters),
      seconds: positive(r.durationInSeconds),
      heartRate: positive(r.averageHeartRateInBeatsPerMinute) || null,
      maxHeartRate: positive(r.maxHeartRateInBeatsPerMinute) || null,
    });
  }
  return [...runs.values()];
}
