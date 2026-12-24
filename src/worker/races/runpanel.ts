import type { FoundRace } from '../../shared/api.ts';
import { isDate } from '../../shared/dates.ts';

/** The race page, through the public JSON of its WordPress site. */
export const RUNPANEL = 'https://runpanel.co.il/wp-json/wp/v2/posts?slug=run-races-list&_fields=content';

const NAMED: Record<string, string> = { quot: '"', amp: '&', nbsp: ' ', gt: '>', lt: '<', apos: "'", ndash: '–', hellip: '…' };
const decode = (s: string) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
  return code ? (code <= 0x10ffff ? String.fromCodePoint(code) : '') : (NAMED[name] ?? all);
});
const text = (html: string) => decode(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();

const LINK = /<a\s[^>]*?href="([^"]*)"[^>]*>(.*?)<\/a>/is;
/** ">> 08/01/27 –" */
const START = /^[^\p{L}\d]*(\d\d)\/(\d\d)\/(\d\d)\s*[–-]?\s*/u;
/** Where the distances begin: "– 5", ", 5". A hyphen inside a word, as in "ה-2", doesn't count. */
const DISTANCES = /(?:\s[–-]\s*|–\s*|,\s*)(?=\d)/;
const KM = 'ק"מ';

function distancesIn(rest: string): number[] {
  // What follows the last "km" is discount codes and advice. Notes in brackets aren't race distances.
  const plain = rest.replace(/\([^)]*\)/g, ' ');
  const end = plain.lastIndexOf(KM);
  const found = end < 0 ? [] : plain.slice(0, end).split(KM).flatMap((part) => {
    // Other units, such as "100 miles/", stand between two mentions of km.
    const own = part.slice(part.lastIndexOf('/') + 1);
    return own.match(/\d+(?:\.\d+)?/g) ?? [];
  });
  return [...new Set(found.map(Number))].filter((n) => n > 0 && n <= 1000).sort((a, b) => a - b);
}

function parseLine(html: string): FoundRace | null {
  const line = text(html);
  const start = START.exec(line);
  if (!start) return null;
  const [all, day, month, year] = start;
  const date = `20${year}-${month}-${day}`;
  const after = line.slice(all.length);
  if (!isDate(date) || /בוטל/.test(after)) return null;
  // The race's own link comes right after the date. Later links are advertisements.
  const link = LINK.exec(html);
  const label = link && text(link[2]!);
  const linked = label && after.startsWith(label);
  const cut = after.search(DISTANCES);
  const name = (linked ? label : cut < 0 ? after : after.slice(0, cut)).replace(/[\s.–-]+$/, '').slice(0, 200);
  if (!name) return null;
  const url = linked ? decode(link[1]!) : '';
  return {
    name, date, distances: distancesIn(after.slice(name.length)),
    url: url.startsWith('https://') && URL.canParse(url) ? url : null, city: '', country: 'IL', source: 'runpanel',
  };
}

export function parseRunpanel(body: unknown): FoundRace[] {
  const html = Array.isArray(body) ? (body[0] as { content?: { rendered?: unknown } } | undefined)?.content?.rendered : null;
  if (typeof html !== 'string') return [];
  const races = new Map<string, FoundRace>();
  for (const line of html.split(/<\/?(?:p|div|h\d|ul|li|br)\b[^>]*>/i)) {
    const race = parseLine(line);
    // Recommended races are listed twice.
    if (race && !races.has(`${race.date} ${race.name}`)) races.set(`${race.date} ${race.name}`, race);
  }
  return [...races.values()];
}
