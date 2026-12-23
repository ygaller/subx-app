import type { Plan, StateChange } from '../shared/api.ts';
import { turnOff } from './notifications.ts';
import { applyQueue } from './queue.ts';

export type Phase = 'loading' | 'locked' | 'not-set-up' | 'ready';

export interface AppState {
  phase: Phase;
  plan: Plan | null;
  offline: boolean;
  refreshing: boolean;
  /** Key of the workout being sent to Garmin. */
  sending: string | null;
  /** sub-x login or time zone hasn't been entered on the server. */
  loginMissing: boolean;
  notice: string;
}

const PLAN = 'plan-v1';
const QUEUE = 'queue-v1';
const STALE = 10 * 60_000;

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key)!) as T) ?? fallback;
  } catch {
    return fallback;
  }
}
const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

let saved = read<Plan | null>(PLAN, null);
let queue = read<StateChange[]>(QUEUE, []);
let state: AppState = {
  phase: saved ? 'ready' : 'loading',
  plan: saved && applyQueue(saved, queue),
  offline: false, refreshing: false, sending: null, loginMissing: false, notice: '',
};
const listeners = new Set<() => void>();

export const getState = () => state;
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function update(change: Partial<AppState>) {
  state = { ...state, ...change };
  listeners.forEach((l) => l());
}
const show = () => update({ plan: saved && applyQueue(saved, queue) });

let noticeTimer = 0;
export function notify(notice: string) {
  clearTimeout(noticeTimer);
  update({ notice });
  noticeTimer = window.setTimeout(() => update({ notice: '' }), 4000);
}

/** Null means there was no connection. */
async function api(method: string, path: string, body?: unknown): Promise<Response | null> {
  try {
    const res = await fetch(`/api/${path}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (state.offline) update({ offline: false });
    if (res.status === 401) forget('locked');
    if (res.status === 503) forget('not-set-up');
    return res;
  } catch {
    update({ offline: true, phase: saved ? 'ready' : state.phase });
    return null;
  }
}

export { api as request };

function forget(phase: 'locked' | 'not-set-up') {
  saved = null;
  localStorage.removeItem(PLAN);
  update({ phase, plan: null });
}

// One at a time, so a plan read before a tick was sent can't overwrite it.
let last: Promise<unknown> = Promise.resolve();
function inOrder<T>(task: () => Promise<T>): Promise<T> {
  const run = last.then(task, task);
  last = run.catch(() => {});
  return run;
}

async function sendQueue(): Promise<void> {
  while (queue.length) {
    const next = queue[0]!;
    const res = await api('POST', 'state', next);
    // Keep it for later unless the server took it or can never accept it.
    if (!res || (!res.ok && res.status !== 400)) return;
    if (res.ok && saved) {
      saved = applyQueue(saved, [next]);
      write(PLAN, saved);
    }
    queue = queue.slice(1);
    write(QUEUE, queue);
  }
}

const loadPlan = () => inOrder(async () => {
  await sendQueue();
  const res = await api('GET', 'plan');
  if (!res?.ok) return false;
  saved = (await res.json()) as Plan;
  write(PLAN, saved);
  update({ phase: 'ready', plan: applyQueue(saved, queue) });
  return true;
});

/** Shows the server's copy, then checks sub-x if that copy is old. */
export async function open() {
  if (!(await loadPlan())) return;
  if (Date.now() - (saved?.sync.lastSuccess ?? 0) > STALE) await refresh(false);
}

const RESULTS: Record<string, string> = {
  skipped: 'Already checked in the last minute',
  login: 'Sub-x didn’t accept the login',
  'not-set-up': 'The sub-x login isn’t set up yet',
  'bot-check': 'Sub-x is blocking automatic checks for now',
};

export async function refresh(byHand = true) {
  if (state.refreshing) return;
  update({ refreshing: true });
  const newest = () => Math.max(0, ...(saved?.workouts.map((w) => w.change?.at ?? 0) ?? []), ...(saved?.removed.map((r) => r.at) ?? []));
  const before = newest();
  const res = await api('POST', 'refresh');
  const result = res?.ok ? ((await res.json()) as { result: string }).result : null;
  if (res?.ok) await loadPlan();
  update({ refreshing: false, loginMissing: result === 'not-set-up' });
  if (!byHand || state.phase !== 'ready') return;
  if (!res) notify('You’re offline');
  else if (result === 'synced') notify(newest() > before ? 'Your coach changed the plan' : 'No changes');
  else notify(RESULTS[result ?? ''] ?? 'Sub-x didn’t answer. Your saved plan is still here.');
}

const GARMIN: Record<string, string> = {
  sent: 'Sent to Garmin. It reaches your watch at its next sync.',
  unknown: 'Sub-x didn’t confirm. Check your watch before sending again.',
  failed: 'Sub-x couldn’t send this workout',
  busy: 'This workout is already being sent',
  missing: 'This workout is no longer in the plan',
  'plan-changed': 'Your coach just changed this workout. Check it, then send again.',
  'not-connected': 'Garmin isn’t connected. Connect it on sub-x’s own site first.',
  'not-set-up': RESULTS['not-set-up']!,
  login: RESULTS.login!,
  'bot-check': RESULTS['bot-check']!,
};

export async function sendToGarmin(key: string) {
  if (state.sending) return;
  update({ sending: key });
  const res = await api('POST', 'garmin', { key });
  // An error page or a lost connection says nothing about whether it was sent.
  const result = res?.ok ? ((await res.json()) as { result: string }).result : 'unknown';
  update({ sending: null });
  if (state.phase !== 'ready') return;
  if (result === 'plan-changed') await refresh(false);
  else await loadPlan();
  notify(GARMIN[result] ?? 'Sub-x didn’t answer, so nothing was sent. Try again.');
}

function enqueue(change: StateChange) {
  queue = [...queue, change];
  write(QUEUE, queue);
  show();
  void inOrder(sendQueue);
}
export const setDone = (key: string, done: boolean) => enqueue({ key, at: Date.now(), done });
export const moveTo = (key: string, movedTo: string | null) => enqueue({ key, at: Date.now(), movedTo });

export async function markSeen(key: string, at: number) {
  const res = await api('POST', 'seen', { key, at });
  if (!res) return notify('You’re offline. Try again when you’re connected.');
  await loadPlan();
}

export async function saveSettings(change: Partial<Plan['settings']>, done: string) {
  const res = await api('PUT', 'settings', change);
  if (!res) return notify('You’re offline. Try again when you’re connected.');
  if (!res.ok) return notify('That couldn’t be saved. Try again.');
  await loadPlan();
  notify(done);
}

/** Returns what went wrong, or an empty string. */
export async function unlock(key: string): Promise<string> {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const res = await api('POST', 'unlock', { key, timeZone });
  if (!res) return 'You’re offline. Connect to the internet and try again.';
  if (res.status === 429) return 'Too many wrong keys. Wait 15 minutes and try again.';
  if (res.status === 403) return 'That key isn’t right. Check it in your password manager.';
  if (!res.ok) return 'Something went wrong. Try again.';
  update({ phase: 'loading' });
  void open();
  return '';
}

export async function lock() {
  await inOrder(sendQueue);
  // A locked device must not keep showing the plan in notifications.
  await turnOff().catch(() => {});
  const res = await api('POST', 'lock');
  if (!res) return notify('You need a connection to lock the app');
  queue = [];
  localStorage.removeItem(QUEUE);
  forget('locked');
}

export function start() {
  void open();
  addEventListener('online', () => void open());
  addEventListener('offline', () => update({ offline: true }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.phase === 'ready') void open();
  });
}
