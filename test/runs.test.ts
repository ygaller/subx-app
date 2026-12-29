import { describe, expect, it } from 'vitest';
import type { Run } from '../src/shared/api.ts';
import { combineRuns, isRunType, mergeRuns, placeRuns, runText, runTotal } from '../src/shared/runs.ts';

const at = (iso: string) => Date.parse(iso) / 1000;
const run = (id: string, iso: string, over: Partial<Run> = {}): Run =>
  ({ id, name: 'Run', start: at(iso), offset: 0, meters: 10_000, seconds: 3000, heartRate: 150, ...over });
const ZONE = 'Asia/Jerusalem';

it('knows runs from other activities', () => {
  for (const t of ['RUNNING', 'TRAIL_RUNNING', 'TREADMILL_RUNNING', 'VIRTUAL_RUN', 'ULTRA_RUN', 'Track Running', 'running']) expect(isRunType(t), t).toBe(true);
  for (const t of ['WALKING', 'CYCLING', 'HIKING', 'RUNNING_SHOES', 'TRUNK', '', null, undefined, 5]) expect(isRunType(t), String(t)).toBe(false);
});

describe('dates', () => {
  it('uses the place where the run started, or else the plan’s time zone', () => {
    const late = '2026-12-14T22:30:00Z';
    expect(placeRuns([run('a', late, { offset: 7200 })], 'America/New_York')[0]!.date).toBe('2026-12-15');
    expect(placeRuns([run('a', late, { offset: -18_000 })], ZONE)[0]!.date).toBe('2026-12-14');
    expect(placeRuns([run('a', late, { offset: null })], ZONE)[0]!.date).toBe('2026-12-15');
    expect(placeRuns([run('a', '2026-07-14T21:30:00Z', { offset: null })], ZONE)[0]!.date).toBe('2026-07-15');
  });
  it('sorts oldest first', () => {
    expect(placeRuns([run('b', '2026-12-15T05:00:00Z'), run('a', '2026-12-14T05:00:00Z')], ZONE).map((r) => r.id)).toEqual(['a', 'b']);
  });
});

describe('mergeRuns', () => {
  const saved = [run('old', '2026-11-30T08:00:00Z'), run('deleted', '2026-12-05T08:00:00Z'), run('renamed', '2026-12-06T08:00:00Z')];
  it('replaces everything in the range and nothing outside it', () => {
    const fetched = [run('renamed', '2026-12-06T08:00:00Z', { name: 'New' }), run('added', '2026-12-31T08:00:00Z'), run('outside', '2027-01-01T08:00:00Z')];
    const merged = mergeRuns(saved, fetched, '2026-12-01', '2027-01-01', ZONE);
    expect(merged.map((r) => [r.id, r.name])).toEqual([['old', 'Run'], ['renamed', 'New'], ['added', 'Run']]);
  });
  it('never has the same run twice', () => {
    const moved = run('old', '2026-12-02T08:00:00Z');
    expect(mergeRuns(saved, [moved, moved], '2026-12-01', '2027-01-01', ZONE)).toEqual([moved]);
  });
});

describe('combineRuns', () => {
  const place = (r: Run[]) => placeRuns(r, ZONE);
  it('shows a run from both places once, from sub-x', () => {
    const subx = place([run('subx', '2026-12-14T04:30:10Z', { offset: 7200, meters: 12_310 })]);
    const file = place([run('file', '2026-12-14T06:31:00Z', { meters: 12_300 })]);
    expect(combineRuns(subx, file).map((r) => r.id)).toEqual(['subx']);
  });
  it('takes the highest heart rate and the name in the file along', () => {
    const subx = place([run('subx', '2026-12-14T06:30:00Z')]);
    const file = place([run('file', '2026-12-14T06:30:20Z', { name: 'Tempo', maxHeartRate: 171 })]);
    expect(combineRuns(subx, file)).toMatchObject([{ id: 'subx', name: 'Run', maxHeartRate: 171, copy: { id: 'file', name: 'Tempo' } }]);
    expect(combineRuns(place([run('subx', '2026-12-14T06:30:00Z', { maxHeartRate: 180 })]), file)[0]!.maxHeartRate).toBe(180);
  });
  it('keeps different runs', () => {
    const subx = place([run('subx', '2026-12-14T06:30:00Z')]);
    const file = place([run('later', '2026-12-14T06:40:00Z'), run('longer', '2026-12-14T06:30:30Z', { meters: 12_000 }), run('old', '2020-01-01T06:30:00Z')]);
    expect(combineRuns(subx, file).map((r) => r.id)).toEqual(['old', 'subx', 'longer', 'later']);
  });
});

it('describes a run, leaving out what is missing', () => {
  expect(runText(run('a', '2026-12-14T06:30:00Z', { meters: 12_310, seconds: 3730, heartRate: 152 }))).toBe('12.31 km · 1:02:10 · 5:03 per km · 152 bpm');
  expect(runText(run('a', '2026-12-14T06:30:00Z', { meters: 0, seconds: 1799.6, heartRate: null }))).toBe('30:00');
  expect(runText(run('a', '2026-12-14T06:30:00Z', { meters: 1000, seconds: 359.8, heartRate: null }))).toBe('1 km · 6:00 · 6:00 per km');
  expect(runTotal([run('a', '2026-12-14T06:30:00Z', { meters: 12_310 }), run('b', '2026-12-14T06:30:00Z', { meters: 8_070 })])).toBe('20.4 km run');
  expect(runTotal([])).toBe('');
});
