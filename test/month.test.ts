import { expect, it } from 'vitest';
import { addMonths, monthDays } from '../src/shared/dates.ts';
import { monthLabel } from '../src/shared/format.ts';

it('covers a month in whole weeks', () => {
  const december = monthDays('2026-12-01', 0);
  expect([december.length, december[0], december.at(-1)]).toEqual([35, '2026-11-29', '2027-01-02']);
  expect(monthDays('2027-01-01', 0)).toHaveLength(42);
  expect(monthDays('2026-02-01', 0)).toHaveLength(28);
  expect(monthDays('2026-12-01', 1)[0]).toBe('2026-11-30');
});
it('steps between months and years', () => {
  expect(addMonths('2026-12-23', 1)).toBe('2027-01-01');
  expect(addMonths('2026-12-31', -3)).toBe('2026-09-01');
  expect(addMonths('2027-01-15', -1)).toBe('2026-12-01');
});
it('names the year only when it is not this year', () => {
  expect(monthLabel('2026-12-01', '2026-12-23')).toBe('December');
  expect(monthLabel('2027-01-01', '2026-12-23')).toBe('January 2027');
});
