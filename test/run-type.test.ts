import { describe, expect, it } from 'vitest';
import type { PlanWorkout, Race, Run } from '../src/shared/api.ts';
import type { Step, WorkoutContent } from '../src/shared/plan.ts';
import { placeRuns } from '../src/shared/runs.ts';
import { chosenType, runTypes, typeInName } from '../src/shared/runType.ts';

const DAY = 86_400;
const FIRST = Date.parse('2026-01-01T07:00:00Z') / 1000;
const run = (id: string, day: number, km: number, secPerKm: number, heartRate: number | null, maxHeartRate: number | null, over: Partial<Run> = {}): Run =>
  ({ id, name: 'Running', start: FIRST + day * DAY, offset: 0, meters: km * 1000, seconds: km * secPerKm, heartRate, maxHeartRate, ...over });
/** Ten kilometers at 6:00 every other day, and a few hard finishes that show the highest heart rate. */
const usual = Array.from({ length: 30 }, (_, i) => run(`usual-${i}`, i * 2, 10, 360, 140, i % 10 === 5 ? 190 : 155));
const settings = { restingHeartRate: 50, maxHeartRate: 190 };
const types = (extra: Run[], { races = [], workouts = [] }: { races?: Race[]; workouts?: PlanWorkout[] } = {}, rates: object = settings) =>
  runTypes(placeRuns([...usual, ...extra], 'UTC'), { races, workouts, settings: rates }, 360);
const typeOf = (r: Run, plan = {}, rates?: object) => types([r], plan, rates).get(r.id);

const DATE = '2026-03-01'; // Day 59.
const step = (meters: number, target: Step['target'], intensity = 'ACTIVE'): Step => ({ kind: 'step', intensity, duration: { type: 'distance', meters }, target, note: '' });
const pace = (offset: number): Step['target'] => ({ type: 'pace', secPerKm: 360 + offset, offset });
const workout = (name: string, steps: WorkoutContent['steps'], over: Partial<PlanWorkout> = {}): PlanWorkout => ({ key: name, name, notes: '', date: DATE, steps, done: false, movedTo: null, change: null, garmin: null, ...over });
const race = (distance: number | null): Race => ({ id: 'r', name: 'City run', date: DATE, distance, url: null, primary: false });

it.each([
  ['Tempo 4/6/4', 'tempo'], ['Tempo 3x1800 @ 5\'12', 'tempo'], ['10K HMP @ 5\'10', 'tempo'], ['5K marathon HR', 'tempo'],
  ['Intervals 5x900 @ 4\'20', 'intervals'], ['VO2Max', 'intervals'], ['3WU + 5x600/400', 'intervals'], ['Threshold 4x2000', 'intervals'],
  ['30K long run w/ 8K MP', 'long'], ['Zone2', 'easy'], ['Warm up', 'easy'], ['Light run', 'recovery'], ['Recovery', 'recovery'],
  ['City half marathon', 'race'], ['Park parkrun', 'race'], ['מרתון הדגמה', 'race'],
  ['Running', null], ['Marathon prep', null], ['Town Running', null], ['Daylight tour', null], ['Eyal interchange', null], ['', null],
])('reads the type in %s', (name, type) => { expect(typeInName(name)).toBe(type); });

describe('by its numbers', () => {
  it.each([
    ['as usual', run('x', 59, 10, 360, 140, 155), 'easy'],
    ['slow and easy', run('x', 59, 7, 400, 126, 140), 'recovery'],
    ['much longer than usual', run('x', 59, 25, 365, 150, 170), 'long'],
    ['fast and even', run('x', 59, 12, 320, 165, 180), 'tempo'],
    ['fast with breaks', run('x', 59, 12, 335, 150, 188), 'intervals'],
    ['fast without effort, as downhill', run('x', 59, 10, 340, 138, 150), 'easy'],
    ['fast, from a device without the highest heart rate', run('x', 59, 12, 320, 165, null), 'tempo'],
    ['no heart rate', run('x', 59, 7, 400, null, null), 'easy'],
    ['no distance', run('x', 59, 0, 0, 140, 155, { seconds: 3000 }), 'easy'],
  ])('%s', (_what, r, type) => { expect(typeOf(r)).toEqual({ type, from: 'numbers' }); });
  it('tells recovery only when it knows the heart rate range', () => {
    expect(typeOf(run('x', 59, 7, 400, 126, 140), {}, {})).toMatchObject({ type: 'easy' });
  });
  it('compares the first runs with those that follow, and copes with a single one', () => {
    expect(runTypes(placeRuns(usual, 'UTC'), { races: [], workouts: [], settings }, 360).get('usual-0')).toMatchObject({ type: 'easy' });
    expect(runTypes(placeRuns([usual[0]!], 'UTC'), { races: [], workouts: [], settings }, 360).get('usual-0')).toMatchObject({ type: 'easy' });
    expect(runTypes([], { races: [], workouts: [], settings }, 360).size).toBe(0);
  });
});

describe('by what is known about it', () => {
  const easyRun = run('x', 59, 10, 360, 140, 155);
  it('uses its name before its numbers', () => { expect(typeOf({ ...easyRun, name: 'Tempo 4/2/4' })).toEqual({ type: 'tempo', from: 'name' }); });
  it('finds a race by its day and distance', () => {
    expect(typeOf(easyRun, { races: [race(10)] })).toEqual({ type: 'race', from: 'race' });
    expect(typeOf(easyRun, { races: [race(21.1)] })).toMatchObject({ from: 'numbers' });
    const all = types([run('warm', 59, 2, 380, 130, 140), { ...easyRun, start: easyRun.start + 3600 }], { races: [race(null)] });
    expect([all.get('warm')!.from, all.get('x')!.from]).toEqual(['numbers', 'race']);
  });
  it('uses the workout that was planned for the day', () => {
    const repeats = workout('A', [step(2000, { type: 'easy' }, 'WARMUP'), { kind: 'repeat', times: 5, steps: [step(1000, pace(-60)), step(400, { type: 'rest' }, 'RECOVERY')] }]);
    const steady = workout('B', [step(3000, { type: 'easy' }, 'WARMUP'), step(5000, pace(-20)), step(2000, { type: 'easy' }, 'COOLDOWN')]);
    const easy = workout('C', [step(10_000, { type: 'easy' })]);
    expect(typeOf(easyRun, { workouts: [repeats] })).toEqual({ type: 'intervals', from: 'plan' });
    expect(typeOf(easyRun, { workouts: [steady] })).toEqual({ type: 'tempo', from: 'plan' });
    expect(typeOf(run('x', 59, 10, 330, 165, 180), { workouts: [easy] })).toEqual({ type: 'easy', from: 'plan' });
    expect(typeOf(easyRun, { workouts: [{ ...repeats, date: '2026-02-20', movedTo: DATE }] })).toMatchObject({ type: 'intervals' });
    expect(typeOf(easyRun, { workouts: [{ ...repeats, movedTo: '2026-02-20' }] })).toMatchObject({ from: 'numbers' });
    // Much shorter than planned, so it was something else.
    expect(typeOf(run('x', 59, 3, 360, 140, 155), { workouts: [repeats] })).toMatchObject({ from: 'numbers' });
  });
});

it('finds the choice for a run that was first imported', () => {
  const [r] = placeRuns([run('x', 59, 10, 360, 140, 155)], 'UTC');
  expect(chosenType(r!, { x: 'long' })).toBe('long');
  expect(chosenType({ ...r!, copy: { id: 'file-1', name: '' } }, { 'file-1': 'tempo' })).toBe('tempo');
  expect(chosenType(r!, {})).toBeUndefined();
});
