import { describe, expect, it } from 'vitest';
import { formatLoad, isThresholdPace, parsePace, SET_THRESHOLD, weekLoadText, workoutLoad, workoutLoadText } from '../src/shared/load.ts';
import type { Duration, Repeat, Step, Target } from '../src/shared/plan.ts';

const THRESHOLD = 270;
const km = (n: number): Duration => ({ type: 'distance', meters: n * 1000 });
const min = (n: number): Duration => ({ type: 'time', seconds: n * 60 });
const pace = (secPerKm: number): Target => ({ type: 'pace', secPerKm, offset: null });
const zone = (n: number): Target => ({ type: 'zone', zone: n });
const easy: Target = { type: 'easy' };
const st = (duration: Duration, target: Target = easy): Step => ({ kind: 'step', intensity: 'INTERVAL', duration, target, note: '' });
const rep = (times: number, ...steps: Step[]): Repeat => ({ kind: 'repeat', times, steps });
const load = (...steps: (Step | Repeat)[]) => workoutLoad(steps, THRESHOLD);

describe('load', () => {
  // Expected values are in hours at threshold. Each is worth 10.
  it.each([
    ['an hour at threshold', [st(min(60), pace(270))], 1],
    ['the same hour as a distance', [st(km(3600 / 270), pace(270))], 1],
    ['an hour at half of threshold speed', [st(min(60), pace(540))], 0.25],
    ['an easy hour', [st(min(60))], 0.49],
    ['an easy distance, at 70% of threshold speed', [st(km(10))], (2700 / 0.7 / 3600) * 0.49],
    ['every repeat', [rep(5, st(min(12), pace(270)))], 1],
    ['zone 4 is threshold', [st(min(60), zone(4))], 1],
    ['zones outside 1 to 5', [st(min(60), zone(0)), st(min(60), zone(9))], 0.49 + 1.08 ** 2],
    ['no target or an unknown one is easy', [st(min(30), { type: 'none' }), st(min(30), { type: 'unknown', raw: 'POWER 250' })], 0.49],
    ['standing rest', [st(min(60), { type: 'rest' })], 0],
    ['an unknown length', [st({ type: 'unknown', raw: '3 MILE' }, pace(270))], 0],
    ['a pace of zero', [st(min(60), pace(0))], 0],
    ['until lap press is one kilometer', [st({ type: 'open' }, pace(270))], 270 / 3600],
    ['nothing', [], 0],
  ] as [string, (Step | Repeat)[], number][])('%s', (_name, steps, expected) => expect(load(...steps)).toBeCloseTo(expected * 10, 10));
  it('adds up a whole workout', () => {
    expect(formatLoad(load(st(min(15)), rep(5, st(km(1), pace(270)), st(min(2))), st({ type: 'open' })))).toBe('6.3');
  });
  it('rises as the pace gets faster', () => {
    const loads = [400, 330, 270, 240].map((p) => load(st(min(30), pace(p))));
    expect(loads).toEqual([...loads].sort((a, b) => a - b));
  });
});

describe('what is shown', () => {
  const run = { steps: [st(min(60), pace(270))] };
  const settings = (thresholdPace: number | null, loadOff = false) => ({ thresholdPace, loadOff });
  it('shows the load once there is a threshold pace', () => {
    expect(workoutLoadText(run, settings(270))).toBe('Load 10.0');
    expect(weekLoadText([run, run], settings(270))).toBe('Load 20.0');
  });
  it('asks for the threshold pace in each workout, but not in the week’s total', () => {
    expect(workoutLoadText(run, settings(null))).toBe(SET_THRESHOLD);
    expect(weekLoadText([run], settings(null))).toBe('');
  });
  it('shows nothing when load is turned off, with or without a threshold pace', () => {
    for (const pace of [null, 270]) expect([workoutLoadText(run, settings(pace, true)), weekLoadText([run], settings(pace, true))]).toEqual(['', '']);
  });
  it('doesn’t ask when the workout would have no load anyway', () => {
    expect(workoutLoadText({ steps: [] }, settings(null))).toBe('');
  });
});

it('reads a typed pace', () => {
  expect(['4:30', ' 04:05 ', '15:00', '2:00'].map(parsePace)).toEqual([270, 245, 900, 120]);
  expect(['', '4', '4:3', '4:60', '430', '1:59', '15:01', '-4:30', 'x'].map(parsePace)).toEqual(Array(9).fill(null));
});
it('accepts only whole seconds in range', () => {
  expect([120, 270, 900].every(isThresholdPace)).toBe(true);
  expect([119, 901, 270.5, '270', null, undefined, NaN].some(isThresholdPace)).toBe(false);
});
