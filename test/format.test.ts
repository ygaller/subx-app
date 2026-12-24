import { describe, expect, it } from 'vitest';
import { splitNumbers } from '../src/shared/bidi.ts';
import { barHeight, describeChange, effort, estimate, stepText, summarize, weekDistance } from '../src/shared/format.ts';
import type { Duration, Repeat, Step, Target } from '../src/shared/plan.ts';

const km = (n: number): Duration => ({ type: 'distance', meters: n * 1000 });
const min = (n: number): Duration => ({ type: 'time', seconds: n * 60 });
const pace = (secPerKm: number, offset: number | null = secPerKm - 360): Target => ({ type: 'pace', secPerKm, offset });
const easy: Target = { type: 'easy' };
const st = (duration: Duration, target: Target = easy, intensity = 'INTERVAL'): Step => ({ kind: 'step', intensity, duration, target, note: '' });
const rep = (times: number, ...steps: Step[]): Repeat => ({ kind: 'repeat', times, steps });
const warm = st(min(20), easy, 'WARMUP');
const cool = st(km(1), easy, 'COOLDOWN');
const rec = (d: Duration, t: Target = easy) => st(d, t, 'RECOVERY');

describe('summarize', () => {
  it.each([
    ['easy run', [st(km(10))], '10 km easy'],
    ['one repeat block', [warm, rep(5, st({ type: 'distance', meters: 600 }, pace(330)), rec(km(0.4))), cool], '5 × 600 m at 5:30'],
    ['two repeat blocks', [warm, rep(2, st(km(1.5), pace(360)), rec(km(0.5), pace(410))), rep(2, st(km(1), pace(350)), rec(km(0.5)))], '2 × 1.5 km at 6:00, 2 × 1 km at 5:50'],
    ['progression', [st(km(3), pace(400)), st(km(4), pace(385))], '3 km at 6:40, 4 km at 6:25'],
    ['several steps in a repeat', [rep(3, st(km(1), pace(330)), st(km(0.5), pace(300)))], '3 × (1 km at 5:30 + 500 m at 5:00)'],
    ['zone and time', [st(min(30), { type: 'zone', zone: 3 })], '30 min in zone 3'],
    ['open', [st({ type: 'open' })], 'Until lap press, easy'],
    ['no target', [st(km(5), { type: 'none' })], '5 km'],
    ['unknown values stay visible', [st({ type: 'unknown', raw: '3 MILE' }, { type: 'unknown', raw: 'POWER 250' })], '3 MILE, POWER 250'],
    ['only a warm-up', [warm], '20 min easy'],
    ['nothing', [], 'No steps'],
  ])('%s', (_n, steps, text) => expect(summarize(steps)).toBe(text));
});

it('writes durations and targets', () => {
  expect(stepText(st({ type: 'time', seconds: 45 }))).toEqual({ duration: '45 sec', target: 'Easy', unit: '' });
  expect(stepText(st({ type: 'time', seconds: 90 }, pace(275)))).toEqual({ duration: '1:30 min', target: '4:35', unit: 'per km' });
  expect(stepText(rec(km(0.4), { type: 'rest' })).target).toBe('Rest');
  expect(stepText(st(km(1), { type: 'zone', zone: 4 }))).toEqual({ duration: '1 km', target: 'Zone 4', unit: 'heart rate' });
});

it('estimates distance, and says when it is approximate', () => {
  expect(estimate([st(km(10))], 360)).toEqual({ meters: 10_000, exact: true });
  expect(estimate([st(min(20), pace(300)), rep(5, st(km(1)), rec(km(0.2)))], 360)).toEqual({ meters: 10_000, exact: false });
});

it('adds up the distance of several workouts', () => {
  expect(weekDistance([{ steps: [st(km(10))] }, { steps: [st(km(6.5))] }], 360)).toBe('16.5 km');
  expect(weekDistance([{ steps: [st(km(10))] }, { steps: [st(min(20), pace(300))] }], 360)).toBe('About 14 km');
  expect(weekDistance([{ steps: [] }], 360)).toBe('');
});

describe('effort', () => {
  it.each([
    [st(km(1)), 'easy'], [st(km(1), pace(400)), 'easy'], [st(km(1), pace(380)), 'easy'], [st(km(1), pace(379)), 'steady'],
    [st(km(1), pace(350)), 'steady'], [st(km(1), pace(349)), 'hard'], [st(km(1), pace(360, null)), 'steady'],
    [st(km(1), { type: 'zone', zone: 2 }), 'easy'], [st(km(1), { type: 'zone', zone: 3 }), 'steady'], [st(km(1), { type: 'zone', zone: 4 }), 'hard'],
    [rec(km(1), pace(410)), 'rest'], [st(km(1), { type: 'rest' }), 'rest'], [st(km(1), { type: 'none' }), 'easy'],
  ])('%#', (step, expected) => expect(effort(step)).toBe(expected));
  it('raises the bar as the pace gets faster', () => {
    const h = [400, 395, 385, 360, 330].map((p) => barHeight(st(km(1), pace(p))));
    expect(h).toEqual([...h].sort((a, b) => a - b));
    expect(new Set(h).size).toBe(5);
    expect(barHeight(st(km(1), pace(150)))).toBeLessThanOrEqual(100);
  });
});

describe('describeChange', () => {
  const w = (over = {}) => ({ date: '2026-12-23', name: 'Intervals', notes: '', steps: [warm, rep(4, st(km(1), pace(330)))], ...over });
  it('says what changed in the main part', () => {
    expect(describeChange(w(), w({ steps: [warm, rep(5, st(km(1), pace(330)))] }))).toEqual([{ label: 'Workout', before: '4 × 1 km at 5:30', after: '5 × 1 km at 5:30' }]);
  });
  it('says what changed when only the warm-up differs', () => {
    expect(describeChange(w(), w({ steps: [st(min(10), easy, 'WARMUP'), rep(4, st(km(1), pace(330)))] }))).toEqual([{ label: 'Warm-up', before: '20 min easy', after: '10 min easy' }]);
  });
  it('covers recovery, day, name and note', () => {
    const r = (d: number) => [rep(4, st(km(1)), rec(min(d)))];
    expect(describeChange(w({ steps: r(1) }), w({ steps: r(2) }))).toEqual([{ label: 'Steps', before: '4 × (1 km easy + 1 min easy)', after: '4 × (1 km easy + 2 min easy)' }]);
    expect(describeChange(w(), w({ date: '2026-12-24', name: 'קל', notes: 'חדש' }))).toEqual([
      { label: 'Day', before: 'Wednesday', after: 'Thursday' }, { label: 'Name', before: 'Intervals', after: 'קל' }, { label: 'Note', before: 'None', after: 'חדש' },
    ]);
  });
});

it('finds numbers that must keep their order inside Hebrew', () => {
  const nums = (t: string) => splitNumbers(t).filter((p) => p.number).map((p) => p.text);
  expect(nums('קצב 4:35, אחר כך 4×1 km ואז 10 ק״מ')).toEqual(['4:35', '4×1 km', '10']);
  expect(splitNumbers('קצב 4:35 טוב').map((p) => p.text).join('')).toBe('קצב 4:35 טוב');
});
