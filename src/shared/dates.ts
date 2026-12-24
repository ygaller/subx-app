/** Calendar date (YYYY-MM-DD) of an instant in a time zone. */
export function localDate(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Unlike `localDate`, this doesn't load the time zone rules, so the server can use it in every check. */
export const utcDate = (time: number) => new Date(time).toISOString().slice(0, 10);

/**
 * sub-x stores a workout as midnight in the coach's time zone, written in UTC. The nearest UTC midnight
 * gives its date without knowing that zone, so the user's own time zone can change freely.
 */
export function workoutDate(dateObject: string): string {
  return new Date(Date.parse(dateObject) + 12 * 3_600_000).toISOString().slice(0, 10);
}

/** A real calendar date of this century, written YYYY-MM-DD. */
export function isDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const monthStart = (date: string) => `${date.slice(0, 7)}-01`;

/** First day of the month that is `months` away. */
export function addMonths(date: string, months: number): string {
  const d = new Date(`${monthStart(date)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/** Every day of the whole weeks that cover a month. */
export function monthDays(month: string, startDay: number): string[] {
  const days: string[] = [];
  const end = addMonths(month, 1);
  for (let day = weekStart(monthStart(month), startDay); day < end || days.length % 7; day = addDays(day, 1)) days.push(day);
  return days;
}

/** First day of the week containing `date`. startDay: 0 is Sunday. */
export function weekStart(date: string, startDay: number): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((day - startDay + 7) % 7));
}
