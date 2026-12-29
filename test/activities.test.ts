import { describe, expect, it } from 'vitest';
import { normalizeActivities } from '../src/worker/subx/activities.ts';

const activity = (over: object = {}) => ({
  _id: 'a', runnerId: 'r', activityId: 1, activityName: ' Morning run ', activityType: 'RUNNING', startTimeInSeconds: 1_765_000_000, startTimeOffsetInSeconds: 7200,
  distanceInMeters: 12_310.4, durationInSeconds: 3730, averageHeartRateInBeatsPerMinute: 152, maxHeartRateInBeatsPerMinute: 171, startingLatitudeInDegree: 32.1, userAccessToken: 'secret', ...over,
});
const body = (...value: unknown[]) => ({ success: true, value });

describe('normalizeActivities', () => {
  it('keeps only what the app shows', () => {
    expect(normalizeActivities(body(activity()))).toEqual([{ id: 'a', name: 'Morning run', start: 1_765_000_000, offset: 7200, meters: 12_310.4, seconds: 3730, heartRate: 152, maxHeartRate: 171 }]);
  });
  it('drops other activities and repeats', () => {
    const got = normalizeActivities(body(activity(), activity(), activity({ _id: 'w', activityType: 'WALKING' }), activity({ _id: 'x', activityType: undefined }), activity({ _id: 't', activityType: 'TRAIL_RUNNING' })));
    expect(got.map((r) => r.id)).toEqual(['a', 't']);
  });
  it('copes with missing details', () => {
    expect(normalizeActivities(body(activity({ activityName: undefined, startTimeOffsetInSeconds: undefined, distanceInMeters: undefined, averageHeartRateInBeatsPerMinute: 0, maxHeartRateInBeatsPerMinute: undefined }))))
      .toMatchObject([{ name: '', offset: null, meters: 0, heartRate: null, maxHeartRate: null }]);
  });
  it.each([[null], [{}], [{ success: false, value: [] }], [body('x')], [body(activity({ startTimeInSeconds: undefined }))], [body(activity({ _id: undefined }))]])('rejects %j', (b) => {
    expect(() => normalizeActivities(b)).toThrowError(expect.objectContaining({ kind: 'malformed' }));
  });
  it('refuses to mix several runners, whatever the activity', () => {
    expect(() => normalizeActivities(body(activity(), activity({ _id: 'b', runnerId: 's', activityType: 'WALKING' })))).toThrowError(expect.objectContaining({ kind: 'several-runners' }));
  });
});
