import { describe, expect, it } from 'vitest';
import { addDays, weekStart, workoutDate } from '../src/shared/dates.ts';
import type { Step } from '../src/shared/plan.ts';
import { normalizeWorkouts } from '../src/worker/subx/normalize.ts';
import { envelope, rawRepeat, rawStep, rawWorkout } from './fixtures.ts';

const one = (over: Record<string, unknown>) =>
  normalizeWorkouts(envelope([rawWorkout('a', '2026-12-20T22:00:00.000Z', over)]))[0]!;
const step = (over: Record<string, unknown>) => one({ steps: [rawStep(over)] }).steps[0] as Step;

describe('dates', () => {
  it('uses the coach’s calendar date, in winter and summer time', () => {
    const dates = ['2026-12-20T22:00:00.000Z', '2026-07-05T21:00:00.000Z', '2026-03-26T22:00:00.000Z', '2026-03-27T21:00:00.000Z'];
    expect(normalizeWorkouts(envelope(dates.map((d, i) => rawWorkout(String(i), d)))).map((w) => w.date))
      .toEqual(['2026-12-21', '2026-07-06', '2026-03-27', '2026-03-28']);
  });
  it('reads local midnight anywhere from the Americas to Asia', () => {
    const midnights = ['2026-12-21T08:00:00.000Z', '2026-12-21T05:00:00.000Z', '2026-12-21T00:00:00.000Z', '2026-12-20T23:00:00.000Z', '2026-12-20T15:00:00.000Z'];
    expect(new Set(midnights.map(workoutDate))).toEqual(new Set(['2026-12-21']));
  });
  it('finds the start of the week', () => {
    expect(weekStart('2026-12-26', 0)).toBe('2026-12-20');
    expect(weekStart('2026-12-20', 0)).toBe('2026-12-20');
    expect(weekStart('2026-12-20', 1)).toBe('2026-12-14');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('normalizeWorkouts', () => {
  it('trims names and keeps Hebrew notes as written', () => {
    const w = one({ workoutName: ' קל ', workoutNotes: 'שורה 1\nקצב 4:35' });
    expect(w).toMatchObject({ id: 'a', name: 'קל', notes: 'שורה 1\nקצב 4:35' });
  });
  it.each([
    [{ durationValue: '1.5', durationValueType: 'KILOMETER' }, { type: 'distance', meters: 1500 }],
    [{ durationValue: '600', durationValueType: 'METER' }, { type: 'distance', meters: 600 }],
    [{ durationType: 'TIME', durationValue: '20', durationValueType: 'MINUTE' }, { type: 'time', seconds: 1200 }],
    [{ durationType: 'OPEN', durationValue: null, durationValueType: null }, { type: 'open' }],
    [{ durationValue: '3', durationValueType: 'MILE' }, { type: 'unknown', raw: '3 MILE' }],
    [{ durationValue: 'x' }, { type: 'unknown', raw: 'x KILOMETER' }],
  ])('duration %o', (over, expected) => expect(step(over).duration).toEqual(expected));
  it.each([
    [{ targetValue: 'EASY', runnerPace: 400 }, { type: 'easy' }],
    [{ targetValue: 'REST', runnerPace: 'REST' }, { type: 'rest' }],
    [{ targetValue: 40, runnerPace: 400 }, { type: 'pace', secPerKm: 400, offset: 40 }],
    [{ targetValue: '-30', runnerPace: '330' }, { type: 'pace', secPerKm: 330, offset: -30 }],
    [{ targetValue: 0, runnerPace: 360 }, { type: 'pace', secPerKm: 360, offset: 0 }],
    [{ targetValue: 40, runnerPace: undefined }, { type: 'unknown', raw: '40' }],
    [{ targetType: 'HEART_RATE', targetValue: '4', runnerPace: 'Zone 4 (Threshold)' }, { type: 'zone', zone: 4 }],
    [{ targetType: 'OPEN', targetValue: null }, { type: 'none' }],
    [{ targetType: null, targetValue: null, runnerPace: null }, { type: 'none' }],
    [{ targetType: 'POWER', targetValue: 250 }, { type: 'unknown', raw: 'POWER 250' }],
  ])('target %o', (over, expected) => expect(step(over).target).toEqual(expected));
  it('keeps several repeat blocks in order', () => {
    const steps = one({ steps: [rawRepeat(2, [rawStep(), rawStep({ intensity: 'RECOVERY' })]), rawRepeat('3', [rawStep()])] }).steps;
    expect(steps.map((s) => s.kind === 'repeat' && [s.times, s.steps.length])).toEqual([[2, 2], [3, 1]]);
  });
  it.each([
    ['not an object', 'x'],
    ['unsuccessful', { ...envelope([]), success: false }],
    ['no list', envelope(null)],
    ['bad date', envelope([rawWorkout('a', 'nope')])],
    ['no workout', envelope([{ _id: 'a', dateObject: '2026-12-20T22:00:00.000Z' }])],
    ['no steps', envelope([rawWorkout('a', '2026-12-20T22:00:00.000Z', { steps: null })])],
  ])('rejects a malformed response: %s', (_name, body) => {
    expect(() => normalizeWorkouts(body)).toThrow(expect.objectContaining({ kind: 'malformed' }));
  });
});
