import { describe, expect, it } from 'vitest';
import type { Race, Run } from '../src/shared/api.ts';
import { type Backup, joinRuns, putRaces, readBackup, writeBackup } from '../src/shared/backup.ts';

const run = (id: string, over: Partial<Run> = {}): Run => ({ id, name: 'Run', start: 1_790_000_000, offset: null, meters: 5000, seconds: 1500, heartRate: 150, maxHeartRate: null, ...over });
const race = (id: string, over: Partial<Race> = {}): Race => ({ id, name: 'City run', date: '2027-03-01', distance: 10, url: 'https://example.com/', primary: false, ...over });
const backup: Backup = {
  runs: [run('a')], imported: [run('file-1', { offset: 0 })], types: { a: 'tempo' }, races: [race('race-0001')],
  settings: { weekStart: 1, timeZone: 'Europe/Paris', restingHeartRate: 50, maxHeartRate: 190 },
};
const changed = (change: object) => readBackup(JSON.stringify({ ...(JSON.parse(writeBackup(backup)) as object), ...change }));

it('reads what it wrote', () => { expect(readBackup(writeBackup(backup))).toEqual(backup); });

describe('a file from anywhere', () => {
  it.each([
    ['nothing', ''], ['a list', '[]'], ['something else', '{"a":1}'],
  ])('refuses %s', (_what, text) => { expect(readBackup(text)).toBeNull(); });
  it.each([
    ['another app', { app: 'x' }], ['a later version', { version: 2 }], ['no runs', { runs: undefined }],
    ['a run without a start', { runs: [{ ...run('a'), start: null }] }], ['a run with a negative distance', { runs: [run('a', { meters: -1 })] }],
    ['a link that runs a script', { races: [race('race-0001', { url: 'javascript:alert(1)' })] }], ['a day that doesn’t exist', { races: [race('race-0001', { date: '2027-02-30' })] }],
  ])('refuses %s', (_what, change) => { expect(changed(change)).toBeNull(); });
  it('leaves out what it doesn’t know', () => {
    expect(changed({ types: { a: 'tempo', b: 'swim', c: 1 } })!.types).toEqual({ a: 'tempo' });
    expect(changed({ settings: { weekStart: 4, timeZone: 'Nowhere', restingHeartRate: 5, maxHeartRate: 190 } })!.settings).toEqual({ weekStart: 0, timeZone: null, restingHeartRate: null, maxHeartRate: null });
    expect(changed({ runs: [{ ...run('a'), secret: 1 }] })!.runs[0]).not.toHaveProperty('secret');
  });
});

it('joins runs without repeating them', () => {
  expect(joinRuns([run('a'), run('b', { start: 5 })], [run('a', { name: 'New' }), run('c', { start: 1 })]).map((r) => `${r.id} ${r.name}`)).toEqual(['c Run', 'b Run', 'a New']);
});

it('keeps one upcoming primary race, and the marks of past ones', () => {
  const past = race('race-past', { date: '2026-01-01', primary: true });
  const all = putRaces([past, race('race-0001', { primary: true })], [race('race-0002', { primary: true })], '2026-12-29');
  expect(all.map((r) => r.primary)).toEqual([true, false, true]);
  expect(putRaces(all, [race('race-0002', { name: 'Renamed' })], '2026-12-29').map((r) => r.name)).toEqual(['City run', 'City run', 'Renamed']);
});
