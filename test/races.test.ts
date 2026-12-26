import { describe, expect, it } from 'vitest';
import type { FoundRace, Race } from '../src/shared/api.ts';
import { countdown, searchRaces, weeksText } from '../src/shared/races.ts';

const race = (over: Partial<Race> = {}): Race => ({ id: 'r', name: 'Big one', date: '2027-02-26', distance: 42.2, url: null, primary: true, ...over });
const weeks = (first: string, startDay: number, today: string, over: Partial<Race> = {}) => countdown([race({ id: 'x', primary: false, date: '2027-01-01' }), race(over)], first, startDay, today)?.weeks ?? null;

describe('countdown', () => {
  it('counts calendar weeks from the week shown, across a year end', () => {
    expect(weeks('2026-12-20', 0, '2026-12-24')).toBe(9);
    expect(weeks('2026-12-27', 0, '2026-12-24')).toBe(8);
    expect(weeks('2027-02-21', 0, '2026-12-24')).toBe(0);
  });
  it('follows the first day of the week', () => {
    // A Sunday race belongs to the week it starts, or to the end of a Monday week.
    expect(weeks('2026-12-20', 0, '2026-12-24', { date: '2027-01-03' })).toBe(2);
    expect(weeks('2026-12-21', 1, '2026-12-24', { date: '2027-01-03' })).toBe(1);
  });
  it('counts each week to the primary race that comes next from there', () => {
    const races = [race({ id: 'later', date: '2027-02-26' }), race({ id: 'old', date: '2026-11-20' }), race({ id: 'minor', date: '2026-12-01', primary: false })];
    const at = (first: string, today = '2026-12-24') => { const next = countdown(races, first, 0, today); return next && [next.race.id, next.weeks]; };
    expect(at('2026-11-01')).toEqual(['old', 2]);
    expect(at('2026-11-15')).toEqual(['old', 0]);
    expect(at('2026-11-22')).toEqual(['later', 13]);
    expect(at('2026-12-20')).toEqual(['later', 9]);
    expect(at('2027-02-28')).toBeNull();
    // Later in the same week, the race just run is no longer next.
    expect(at('2026-11-15', '2026-11-20')).toEqual(['old', 0]);
    expect(at('2026-11-15', '2026-11-21')).toEqual(['later', 14]);
  });
  it('is absent after the last primary race, and without one', () => {
    expect(weeks('2027-02-28', 0, '2026-12-24')).toBeNull();
    expect(weeks('2027-02-21', 0, '2027-02-26')).toBe(0);
    expect(weeks('2027-02-21', 0, '2027-02-27')).toBeNull();
    expect(weeks('2026-12-20', 0, '2026-12-24', { primary: false })).toBeNull();
  });
  it('reads naturally', () => {
    expect([0, 1, 9].map(weeksText)).toEqual(['Race week', '1 week', '9 weeks']);
  });
});

describe('search', () => {
  const found = (name: string, date: string, over: Partial<FoundRace> = {}): FoundRace => ({ name, date, distances: [], url: null, city: '', country: 'IL', source: 'runpanel', ...over });
  const list = [
    found('Amsterdam Marathon', '2027-10-31', { city: 'Amsterdam', country: 'NL', source: 'rundida' }),
    found('מרתון טבריה', '2027-01-08'), found('מרוץ הבוז׳ולה', '2027-09-24'), found('Málaga Marathon', '2027-12-12'), found('מרתון ישן', '2026-12-01'),
  ];
  const names = (text: string) => searchRaces(list, text, '2026-12-24').map((r) => r.name);
  it('finds parts of names in either language, in any order', () => {
    expect(names('amster')).toEqual(['Amsterdam Marathon']);
    expect(names('marathon NETHER')).toEqual(['Amsterdam Marathon']);
    expect(names('טבריה')).toEqual(['מרתון טבריה']);
    expect(names("הבוז'ולה")).toEqual(['מרוץ הבוז׳ולה']);
    expect(names('malaga')).toEqual(['Málaga Marathon']);
  });
  it('leaves out past races, sorts by date and waits for two letters', () => {
    expect(names('מרתון')).toEqual(['מרתון טבריה']);
    expect(names('marathon')).toEqual(['Amsterdam Marathon', 'Málaga Marathon']);
    expect(names('a ')).toEqual([]);
  });
});
