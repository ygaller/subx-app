import { describe, expect, it } from 'vitest';
import { areHeartRates, performance, performanceText, SET_HEART_RATES } from '../src/shared/performance.ts';

const rates = { restingHeartRate: 50, maxHeartRate: 185 };
const run = (heartRate: number | null, seconds = 3030, meters = 10_000) => ({ meters, seconds, heartRate });

describe('performance', () => {
  it('matches the worked examples', () => {
    expect(performance(run(152), rates)).toBeCloseTo(45.94, 2);
    expect(performance(run(146), rates)).toBeCloseTo(48.6, 2);
    expect(performanceText(run(152), rates)).toBe('Performance 46');
  });
  it.each([
    ['no heart rate', run(null)],
    ['under 15 minutes', run(150, 899, 3000)],
    ['effort below half', run(117)],
    ['above the maximum entered', run(186)],
    ['no distance', run(150, 3000, 0)],
    ['walking speed or a stopped watch', run(150, 36_000, 1000)],
  ])('has no score: %s', (_why, r) => {
    expect(performance(r, rates)).toBeNull();
    expect(performanceText(r, rates)).toBe('');
  });
  it('asks for the heart rates only when they would help', () => {
    for (const none of [{}, { restingHeartRate: null, maxHeartRate: null }]) {
      expect(performanceText(run(152), none)).toBe(SET_HEART_RATES);
      expect(performanceText(run(null), none)).toBe('');
      expect(performanceText(run(150, 899), none)).toBe('');
    }
  });
});

it('accepts both heart rates or neither, within limits', () => {
  for (const ok of [[50, 185], [25, 120], [110, 230], [null, null]]) expect(areHeartRates(ok[0], ok[1])).toBe(true);
  for (const bad of [[50, null], [null, 185], [24, 185], [111, 185], [50, 119], [50, 231], [50.5, 185], ['50', 185], [undefined, undefined]]) expect(areHeartRates(bad[0], bad[1])).toBe(false);
});
