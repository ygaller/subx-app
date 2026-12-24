import { type News, composeAlert } from '../shared/alert.ts';
import type { Plan, PlanWorkout } from '../shared/api.ts';
import { localDate } from '../shared/dates.ts';
import { summarize } from '../shared/format.ts';
import { type Checks, nextSlot } from '../shared/schedule.ts';

/** What this device remembers between checks. */
export interface Memory {
  /** The newest change already announced here. */
  announced: number;
  /** The day of the last check, to recognise the first one of a day. */
  day: string;
  checks: Checks;
  timeZone: string;
  /** Set by "Send a test notification". */
  test?: number;
}

/** News that is on screen and hasn't been opened. Everything after `since` belongs to it. */
export interface Shown { title: string; body: string; url: string; since: number }

export interface Notice {
  title: string;
  body: string;
  url: string;
  sound: boolean;
  /** Kept with a notification about changes, so the next check doesn't replace it. */
  since?: number;
}

const clock = (now: number, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);

function newsAfter(plan: Plan, since: number): { news: News[]; latest: number } {
  const changed = plan.workouts.filter((w) => w.change && w.change.at > since);
  const removed = plan.removed.filter((r) => r.at > since);
  return {
    news: [
      ...changed.map((w): News => ({ key: w.key, before: w.change!.before, now: snapshot(w), movedTo: w.movedTo })),
      ...removed.map((r): News => ({ key: r.key, before: { date: r.date, name: r.name, notes: '', steps: [] }, now: null, movedTo: null })),
    ],
    latest: Math.max(since, ...changed.map((w) => w.change!.at), ...removed.map((r) => r.at)),
  };
}
const snapshot = ({ date, name, notes, steps }: PlanWorkout) => ({ date, name, notes, steps });

function today(plan: Plan, day: string): string {
  const planned = plan.workouts.filter((w) => (w.movedTo ?? w.date) === day);
  const left = planned.filter((w) => !w.done).map((w) => summarize(w.steps) || `\u2068${w.name || 'Workout'}\u2069`);
  if (left.length) return `Today: ${left.join(', then ')}`;
  return planned.length ? 'Today’s workout is done' : 'Nothing planned today';
}

/** Decides what the one notification says after a check. */
export function afterCheck(plan: Plan, memory: Memory, shown: Shown | null, now: number): { notice: Notice; memory: Memory } {
  const timeZone = plan.settings.timeZone ?? memory.timeZone;
  const day = localDate(new Date(now), timeZone);
  const morning = day !== memory.day;
  const fresh = newsAfter(plan, memory.announced);
  const next: Memory = { announced: fresh.latest, day, checks: plan.settings.checks, timeZone };

  // Changes that were announced but never opened are announced again together with new ones.
  const since = shown ? Math.min(shown.since, memory.announced) : memory.announced;
  const alert = composeAlert(newsAfter(plan, since).news);
  if (alert) {
    const body = morning ? `${alert.body}\n${today(plan, day)}` : alert.body;
    return { notice: { ...alert, body, sound: composeAlert(fresh.news) !== null, since }, memory: next };
  }
  const notice = morning
    ? { title: today(plan, day), body: 'Plan checked, no changes' }
    : { title: `Plan checked ${clock(now, timeZone)}`, body: 'No changes' };
  return { notice: { ...notice, url: '/', sound: false }, memory: next };
}

export function afterFailure(memory: Memory, shown: Shown | null, now: number, botCheck: boolean): Notice {
  // Unopened news matters more than a failed check.
  if (shown) return { ...shown, sound: false };
  const time = clock(now, memory.timeZone);
  return {
    title: `Couldn’t check your plan at ${time}`,
    body: `${botCheck ? 'Sub-x is blocking automatic checks for now' : 'Sub-x didn’t answer'}. Next check at ${nextSlot(time, memory.checks)}.`,
    url: '/', sound: false,
  };
}

export const TEST_NOTICE: Notice = { title: 'Notifications work', body: 'Your phone just checked sub-x by itself. You’ll hear a sound like this when your coach changes the plan.', url: '/', sound: true };
export const SIGNED_OUT: Notice = { title: 'Sign in to keep checking your plan', body: 'Your session ended, so this phone can’t check sub-x any more.', url: '/', sound: true };
