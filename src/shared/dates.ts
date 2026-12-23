/** Calendar date (YYYY-MM-DD) of an instant in a time zone. */
export function localDate(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * sub-x stores a workout as midnight in the coach's time zone, written in UTC. The nearest UTC midnight
 * gives its date without knowing that zone, so the user's own time zone can change freely.
 */
export function workoutDate(dateObject: string): string {
  return new Date(Date.parse(dateObject) + 12 * 3_600_000).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** First day of the week containing `date`. startDay: 0 is Sunday. */
export function weekStart(date: string, startDay: number): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((day - startDay + 7) % 7));
}
