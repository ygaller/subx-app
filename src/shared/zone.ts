const MINUTE = 60_000;
const STEP = 14 * 86_400_000;
const STEPS = 26;

/** A time zone's offset from UTC, valid from the time it was looked up until just before `until`. */
export interface ZoneClock { zone: string; offset: number; from: number; until: number }

/**
 * Loads the time zone rules, which alone takes longer than the 10 ms Cloudflare's free plan allows for a check.
 * Save the result, and call this again only when it no longer covers the time needed.
 */
export function lookUpZone(zone: string, now: number): ZoneClock {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  });
  const offsetAt = (t: number) => {
    const p = Object.fromEntries(format.formatToParts(t).map((x) => [x.type, Number(x.value)])) as Record<string, number>;
    return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute) - t;
  };
  const from = Math.floor(now / MINUTE) * MINUTE;
  const offset = offsetAt(from);
  let same = from;
  for (let i = 0; i < STEPS; i++) {
    let changed = same + STEP;
    if (offsetAt(changed) !== offset) {
      while (changed - same > MINUTE) {
        const middle = Math.floor((same + changed) / 2 / MINUTE) * MINUTE;
        if (offsetAt(middle) === offset) same = middle;
        else changed = middle;
      }
      return { zone, offset, from, until: changed };
    }
    same = changed;
  }
  return { zone, offset, from, until: same };
}
