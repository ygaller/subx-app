import type { FoundRace, Race } from './api.ts';
import { addDays, weekStart } from './dates.ts';

/** The first primary race on or after a date. */
export const primaryRace = (races: Race[], from: string) =>
  races.filter((r) => r.primary && r.date >= from).sort((a, b) => a.date.localeCompare(b.date))[0];

/** Weeks from the shown week to the week of the primary race that comes next from there. Null when there is none. */
export function countdown(races: Race[], first: string, startDay: number, today: string): { race: Race; weeks: number } | null {
  // This week, a race that is over is no longer next.
  const race = primaryRace(races, first <= today && today <= addDays(first, 6) ? today : first);
  if (!race) return null;
  const weeks = Math.round((Date.parse(weekStart(race.date, startDay)) - Date.parse(first)) / (7 * 86_400_000));
  return { race, weeks };
}

export const weeksText = (weeks: number) => (weeks === 0 ? 'Race week' : `${weeks} week${weeks === 1 ? '' : 's'}`);

const countries = new Intl.DisplayNames('en', { type: 'region' });
export function placeText({ city, country }: Pick<FoundRace, 'city' | 'country'>): string {
  const name = /^[A-Z]{2}$/.test(country) ? countries.of(country) : '';
  return [city, name].filter(Boolean).join(', ');
}

/** Without accents, capitals and the different marks used for a Hebrew geresh. */
const simple = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f"'׳״’]/g, '').toLowerCase();

/** Upcoming races whose name or place contains every word. */
export function searchRaces(races: FoundRace[], text: string, today: string): FoundRace[] {
  const words = simple(text).split(/\s+/).filter(Boolean);
  if (words.join('').length < 2) return [];
  return races
    .filter((r) => r.date >= today)
    .filter((r) => { const all = simple(`${r.name} ${placeText(r)}`); return words.every((w) => all.includes(w)); })
    .sort((a, b) => a.date.localeCompare(b.date));
}
