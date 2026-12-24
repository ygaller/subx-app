import type { Snapshot } from './api.ts';
import { dayNumber, describeChange, summarize, weekday } from './format.ts';

export interface Alert {
  title: string;
  body: string;
  url: string;
}

/** What happened to one workout since the last alert. Null means it didn't exist, or no longer does. */
export interface News {
  key: string;
  before: Snapshot | null;
  now: Snapshot | null;
  movedTo: string | null;
}

const MAX_LINES = 6;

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
