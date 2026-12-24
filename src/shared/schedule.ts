/** How often a phone checks for changes: once a day, every three hours, or every hour. Never at night. */
export type Checks = '1' | '3' | 'h';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const SLOTS: Record<Checks, number[]> = {
  1: [7],
  3: [7, 10, 13, 16, 19],
  h: Array.from({ length: 15 }, (_, i) => 7 + i),
};
export const isChecks = (v: unknown): v is Checks => typeof v === 'string' && Object.hasOwn(SLOTS, v);

/** When to wake the phone next. `offsetAt` is the runner's distance from UTC, `delay` spreads runners out. */
export function nextWake(now: number, checks: Checks, delay: number, offsetAt: (time: number) => number): number {
  const today = Math.floor((now + offsetAt(now)) / DAY) * DAY;
  for (let day = today; ; day += DAY) {
    for (const hour of SLOTS[checks]) {
      const local = day + hour * HOUR;
      // The clocks may change between now and then.
      const time = local - offsetAt(local - offsetAt(now)) + delay;
      if (time > now) return time;
    }
  }
}

/** The next check after a local time like "13:05", for the text of a notification. */
export function nextSlot(time: string, checks: Checks): string {
  const hour = SLOTS[checks].find((h) => h > Number(time.slice(0, 2))) ?? SLOTS[checks][0]!;
  return `${String(hour).padStart(2, '0')}:00`;
}
