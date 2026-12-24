import type { Plan, Race, RaceList, StateChange } from '../shared/api.ts';
import { applyQueue } from './queue.ts';
import { silence, turnOff } from './notifications.ts';
import { send, signedRequest } from './request.ts';
import { endSession, isSignedIn, SessionError, signIn } from './session.ts';

export type Phase = 'loading' | 'signed-out' | 'ready';

export interface AppState {
  phase: Phase;
  plan: Plan | null;
  offline: boolean;
  refreshing: boolean;
  /** Key of the workout being sent to Garmin. */
  sending: string | null;
  /** Why the sign-in screen is showing, when the user didn't ask for it. */
  told: string;
  notice: string;
}

const PLAN = 'plan-v1';
const QUEUE = 'queue-v1';
/** Whose plan and waiting changes are saved here. */
const ACCOUNT = 'account-v1';
const STALE = 10 * 60_000;

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key)!) as T) ?? fallback;
  } catch {
    return fallback;
  }
}
const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

/** Who this tab was opened for. */
let mine = localStorage.getItem(ACCOUNT);
/** Another tab signed out or signed someone else in, so nothing this tab holds may be used any more. */
function replaced(): boolean {
  if (localStorage.getItem(ACCOUNT) === mine) return false;
  location.reload();
  return true;
}
function setAccount(account: string | null) {
  mine = account;
  if (account) localStorage.setItem(ACCOUNT, account);
  else localStorage.removeItem(ACCOUNT);
}

let saved = read<Plan | null>(PLAN, null);
// Saved by a version without races.
if (saved) saved.races ??= [];
let queue = read<StateChange[]>(QUEUE, []);
let state: AppState = {
  phase: saved ? 'ready' : 'loading',
  plan: saved && applyQueue(saved, queue),
  offline: false, refreshing: false, sending: null, told: '', notice: '',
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

const ENDED = 'Your session ended, which happens when your sub-x password changes. Sign in again to update your plan. Your ticks are safe.';
const DELETED = 'Your data was deleted from this app.';

/** Null means there was no connection, or nobody is signed in any more. */
async function api(method: string, path: string, body?: unknown): Promise<Response | null> {
  if (replaced()) return null;
  try {
    const res = await signedRequest(method, path, body);
    if (replaced()) return null;
    if (state.offline) update({ offline: false });
    if (res.status === 401) await leave(ENDED);
    // Deleted here or on another device.
    if (res.status === 410) {
      dropQueue();
      await leave(DELETED);
    }
    return res;
  } catch (e) {
    if (replaced()) return null;
    if (e instanceof SessionError && e.problem === 'ended') await leave(ENDED);
    else update({ offline: true, phase: saved ? 'ready' : state.phase });
    return null;
  }
}

export { api as request };

function dropQueue() {
  queue = [];
  localStorage.removeItem(QUEUE);
}

/** Shows the sign-in screen and removes the saved plan. Changes still waiting are kept for the same account. */
async function leave(told: string) {
  // A signed-out device must not keep showing the plan in notifications.
  await silence().catch(() => {});
  await endSession();
  saved = null;
  localStorage.removeItem(PLAN);
  if (location.hash && location.hash !== '#privacy') location.hash = '';
  update({ phase: 'signed-out', plan: null, told });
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
  if (!(await isSignedIn())) return leave('');
  if (!(await loadPlan())) return;
  if (Date.now() - (saved?.sync.lastSuccess ?? 0) > STALE) await refresh(false);
}

const RESULTS: Record<string, string> = {
  skipped: 'Already checked in the last minute',
  login: 'Sub-x didn’t accept your sign-in',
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
  update({ refreshing: false });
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

/** Returns whether the change was saved. */
export async function saveSettings(change: Partial<Plan['settings']>, done: string): Promise<boolean> {
  const res = await api('PUT', 'settings', change);
  if (!res?.ok) {
    notify(res ? 'That couldn’t be saved. Try again.' : 'You’re offline. Try again when you’re connected.');
    return false;
  }
  await loadPlan();
  notify(done);
  return true;
}

async function changeRace(method: 'PUT' | 'DELETE', id: string, body?: Omit<Race, 'id'>): Promise<string> {
  const res = await api(method, `races/${id}`, body);
  if (!res) return 'You’re offline. Try again when you’re connected.';
  if (!res.ok) {
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    return error === 'too-many' ? 'You have 100 races. Delete one you don’t need first.' : 'That couldn’t be saved. Check the details and try again.';
  }
  await loadPlan();
  return '';
}

/** Both return what went wrong, or an empty string. */
export async function saveRace({ id, ...race }: Race): Promise<string> {
  const problem = await changeRace('PUT', id, race);
  if (!problem) notify('Race saved');
  return problem;
}
export async function deleteRace(id: string): Promise<string> {
  const problem = await changeRace('DELETE', id);
  if (!problem) notify('Race deleted');
  return problem;
}

/** Races to add from, or null if they couldn't be loaded. */
export async function loadRaceList(): Promise<RaceList | null> {
  const res = await api('GET', 'race-search');
  return res?.ok ? ((await res.json().catch(() => null)) as RaceList | null) : null;
}

const PROBLEMS: Record<string, string> = {
  offline: 'You’re offline. Connect to the internet and try again.',
  rejected: 'sub-x rejected that email or password. Use the same login as on sub-x’s own site.',
  'too-many': 'Too many attempts. Wait a few minutes and try again.',
};

/** Signs in. Returns what went wrong, or an empty string. */
export async function enter(email: string, password: string): Promise<string> {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  try {
    await signIn(email, password, async (token, account) => {
      const res = await send(token, 'POST', 'start', { timeZone }).catch(() => { throw new SessionError('offline'); });
      if (!res.ok) throw new SessionError('failed');
      // Someone else's changes must never be sent to this account.
      const previous = localStorage.getItem(ACCOUNT);
      if (previous !== account) {
        saved = null;
        localStorage.removeItem(PLAN);
        dropQueue();
      }
      setAccount(account);
    });
  } catch (e) {
    return PROBLEMS[e instanceof SessionError ? e.problem : ''] ?? 'Something went wrong. Try again in a minute.';
  }
  update({ phase: 'loading', told: '' });
  void open();
  return '';
}

export async function signOut() {
  await inOrder(sendQueue);
  if (state.phase === 'signed-out') return;
  if (queue.length) return notify('You have changes that aren’t saved yet. Connect to the internet, then sign out.');
  await turnOff().catch(() => {});
  setAccount(null);
  await leave('');
}

export async function deleteData() {
  const res = await inOrder(() => api('DELETE', 'data'));
  if (!res) return notify('You need a connection to delete your data');
  if (!res.ok) return res.status === 410 ? undefined : notify('That didn’t work. Your data is still there. Try again.');
  dropQueue();
  setAccount(null);
  await leave(DELETED);
}

export function start() {
  void open();
  addEventListener('storage', replaced);
  addEventListener('online', () => void open());
  addEventListener('offline', () => update({ offline: true }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.phase === 'ready') void open();
  });
}
