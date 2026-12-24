import type { Snapshot } from '../shared/api.ts';
import { dayNumber, describeChange, summarize, weekday } from '../shared/format.ts';
import type { WorkoutContent } from '../shared/plan.ts';
import { lookUpZone, type ZoneClock } from '../shared/zone.ts';
import { type Alert, deliver } from './push.ts';

/** What happened to one workout since the last alert. Null means it didn't exist, or no longer does. */
export interface News {
  key: string;
  before: Snapshot | null;
  now: Snapshot | null;
  movedTo: string | null;
}

const MAX_LINES = 6;
const DAY = 86_400_000;

const short = (text: string, max: number) => ([...text].length > max ? `${[...text].slice(0, max - 1).join('')}…` : text);
/** Keeps Hebrew names from reordering the English around them. */
const isolate = (text: string) => `\u2068${text}\u2069`;
const nameOf = (w: Snapshot) => isolate(short(w.name || 'Workout', 60));
const dayOf = (date: string, style: 'long' | 'short' = 'long') => `${weekday(date, style)} ${dayNumber(date)}`;
const link = (route: string) => `/#${encodeURIComponent(route)}`;
const same = (a: Snapshot, b: Snapshot) => JSON.stringify([a.date, a.name, a.notes, a.steps]) === JSON.stringify([b.date, b.name, b.notes, b.steps]);

export function composeAlert(all: News[]): Alert | null {
  const date = (n: News) => (n.now ?? n.before)!.date;
  const news = all
    .filter((n) => (n.before || n.now) && !(n.before && n.now && same(n.before, n.now)))
    .sort((a, b) => date(a).localeCompare(date(b)));
  const first = news[0];
  if (!first) return null;
  const week = link(`week/${date(first)}`);

  if (news.length > 1) {
    const added = news.every((n) => !n.before);
    const lines = news.slice(0, MAX_LINES).map((n) =>
      `${dayOf(date(n), 'short')}: ${nameOf((n.now ?? n.before)!)}${n.before ? (n.now ? ' changed' : ' removed') : added ? '' : ' added'}`);
    if (news.length > MAX_LINES) lines.push(`and ${news.length - MAX_LINES} more`);
    return { title: added ? `${news.length} new workouts` : `${news.length} changes to your plan`, body: lines.join('\n'), url: week };
  }

  const { key, before, now, movedTo } = first;
  if (!now) return { title: `Workout removed from ${dayOf(before!.date)}`, body: nameOf(before!), url: week };
  const url = link(`workout/${key}`);
  if (!before) return { title: `New workout on ${dayOf(now.date)}`, body: `${nameOf(now)}\n${short(summarize(now.steps), 200)}`, url };
  const lines = describeChange(before, now).map((l) => {
    const text = (s: string) => isolate(short(s.replace(/\s+/g, ' ').trim(), 150));
    return l.label === 'Note' ? `Note: ${text(l.after)}` : `${l.label}: ${text(l.before)} → ${text(l.after)}`;
  });
  if (movedTo && before.date !== now.date) lines.push(`You moved this to ${weekday(movedTo)}. Your day is kept.`);
  return { title: `Your coach changed ${dayOf(before.date)}`, body: [nameOf(now), ...lines].join('\n'), url };
}

/** `offset` is the user's distance from UTC in milliseconds. */
export function isQuiet(now: number, offset: number, from: string, to: string): boolean {
  const time = new Date(now + offset).toISOString().slice(11, 16);
  return from <= to ? time >= from && time < to : time >= from || time < to;
}

interface Settings {
  time_zone: string | null;
  zone_clock: string | null;
  quiet_from: string;
  quiet_to: string;
  error: string | null;
  error_since: number | null;
  alerted_error_since: number | null;
  devices: number;
}
interface Row { id: number; key: string; before: string | null; date: string | null; content: string | null; removed: number | null; moved_to: string | null }

/** Sends at most one alert about the plan and one about a problem. Called after each hourly check. */
export async function sendAlerts(
  { DB }: { DB: D1Database },
  { now = Date.now(), fetcher = ((input, init) => fetch(input, init)) as typeof fetch } = {},
): Promise<void> {
  const s = (await DB.prepare(
    `SELECT time_zone, zone_clock, quiet_from, quiet_to, error, error_since, alerted_error_since,
       (SELECT COUNT(*) FROM push_subscriptions) AS devices FROM settings JOIN sync_state USING (id)`,
  ).first<Settings>())!;
  if (!s.devices || !s.time_zone) return;

  const { results } = await DB.prepare(
    `SELECT c.id, c.key, c.before, w.date, w.content, w.removed, u.moved_to FROM changes c
     LEFT JOIN workouts w USING (key) LEFT JOIN user_state u USING (key)
     WHERE c.notified_at IS NULL AND c.seen_at IS NULL ORDER BY c.id`,
  ).all<Row>();
  const { error, error_since: since } = s;
  const problem = error && since && since !== s.alerted_error_since && (error === 'login' || now - since >= DAY);
  if (!results.length && !problem) return;
  if (isQuiet(now, await zoneOffset(DB, s.time_zone, s.zone_clock, now), s.quiet_from, s.quiet_to)) return;

  if (results.length) {
    const news = new Map<string, News>();
    for (const r of results) {
      if (news.has(r.key)) continue;
      news.set(r.key, {
        key: r.key,
        before: r.before ? (JSON.parse(r.before) as Snapshot) : null,
        now: r.content && !r.removed ? { date: r.date!, ...(JSON.parse(r.content) as WorkoutContent) } : null,
        movedTo: r.moved_to,
      });
    }
    const alert = composeAlert([...news.values()]);
    if (!alert || (await reached(DB, alert, fetcher))) {
      await DB.prepare('UPDATE changes SET notified_at = ? WHERE notified_at IS NULL AND id <= ?').bind(now, results.at(-1)!.id).run();
    }
  }

  if (problem) {
    const alert: Alert = error === 'login'
      ? { title: 'Sub-x didn’t accept the login', body: 'Your saved plan still works. Update the password in your Cloudflare settings.', url: '/' }
      : { title: 'Sub-x hasn’t answered for a day', body: 'Your saved plan still works. The app keeps trying every hour.', url: '/' };
    if (await reached(DB, alert, fetcher)) await DB.prepare('UPDATE sync_state SET alerted_error_since = ?').bind(since).run();
  }
}

async function zoneOffset(DB: D1Database, zone: string, saved: string | null, now: number): Promise<number> {
  const known = saved ? (JSON.parse(saved) as ZoneClock) : null;
  if (known?.zone === zone && now >= known.from && now < known.until) return known.offset;
  const clock = lookUpZone(zone, now);
  await DB.prepare('UPDATE settings SET zone_clock = ?').bind(JSON.stringify(clock)).run();
  return clock.offset;
}

/** False only when no device took it and one might later, so the next check tries again. */
async function reached(DB: D1Database, alert: Alert, fetcher: typeof fetch): Promise<boolean> {
  const { accepted, later } = await deliver(DB, alert, { fetcher });
  return accepted > 0 || later === 0;
}
