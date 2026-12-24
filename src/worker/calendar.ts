import type { Snapshot } from '../shared/api.ts';
import { addDays } from '../shared/dates.ts';
import { stepLines, summarize } from '../shared/format.ts';

export type CalendarWorkout = Snapshot & { key: string; movedTo: string | null };

const escape = (s: string) => s.replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
const day = (date: string) => date.replaceAll('-', '');
const bytes = (s: string) => new TextEncoder().encode(s).length;

/** Lines may be at most 75 bytes. Longer ones continue after a line break and a space. */
function fold(line: string): string {
  if (bytes(line) <= 75) return line;
  const parts = [''];
  let size = 0;
  for (const char of line) {
    const n = bytes(char);
    if (size + n > 74) {
      parts.push('');
      size = 0;
    }
    parts[parts.length - 1] += char;
    size += n;
  }
  return parts.join('\r\n ');
}

export function buildCalendar(workouts: CalendarWorkout[], updated: number): string {
  const stamp = new Date(updated).toISOString().replace(/[-:]|\.\d+/g, '');
  const events = workouts.flatMap((w) => {
    const date = w.movedTo ?? w.date;
    return [
      'BEGIN:VEVENT',
      `UID:${escape(w.key)}@subx-app`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day(date)}`,
      `DTEND;VALUE=DATE:${day(addDays(date, 1))}`,
      // Isolated, so a Hebrew name doesn't reorder the paces after it.
      `SUMMARY:${escape(`\u2068${w.name || 'Workout'}\u2069: ${summarize(w.steps)}`)}`,
      `DESCRIPTION:${escape([...stepLines(w.steps), ...(w.notes ? ['', w.notes] : [])].join('\n'))}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    ];
  });
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//subx-app//Training//EN', 'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Training', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
    ...events, 'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}

const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

/** The secret part of the calendar address, and the one it replaces. */
export async function calendarToken(DB: D1Database, replace: boolean): Promise<{ token: string; previous: string | null }> {
  const { calendar_token: previous } = (await DB.prepare('SELECT calendar_token FROM settings').first<{ calendar_token: string | null }>())!;
  if (previous && !replace) return { token: previous, previous };
  const token = newToken();
  await DB.prepare('UPDATE settings SET calendar_token = ?').bind(token).run();
  return { token, previous };
}

export async function isCalendarToken(DB: D1Database, token: string): Promise<boolean> {
  return token.length === 43 && Boolean(await DB.prepare('SELECT 1 FROM settings WHERE calendar_token = ?').bind(token).first());
}
