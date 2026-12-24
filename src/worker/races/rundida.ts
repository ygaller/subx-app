import type { FoundRace } from '../../shared/api.ts';
import { isDate } from '../../shared/dates.ts';

export const RUNDIDA = 'https://rundida.com/api/marathons.json';

interface Event { name?: { en?: unknown }; date?: unknown; city?: unknown; country?: unknown; url?: unknown }
const string = (v: unknown) => (typeof v === 'string' ? v : '');

export function parseRundida(body: unknown): FoundRace[] {
  const active = (body as { active?: unknown } | null)?.active;
  if (!Array.isArray(active)) return [];
  return (active as (Event | null)[]).flatMap((e): FoundRace[] => {
    // "2027 Leeds Marathon - May 9", "2026 X Marathon - Postponed to Nov 21, 2027"
    const name = string(e?.name?.en).replace(/^\d{4}\s+/, '').replace(/\s+-\s+(Postponed\b.*|[A-Z][a-z]{2} \d{1,2})$/, '').trim().slice(0, 200);
    // Written in the race's own time zone, so the first part is the date there.
    const date = string(e?.date).slice(0, 10);
    if (!name || !isDate(date)) return [];
    const url = string(e!.url);
    return [{ name, date, distances: [42.2], url: url.startsWith('https://') ? url : null, city: string(e!.city), country: string(e!.country), source: 'rundida' }];
  });
}
