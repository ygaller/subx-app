import type { Plan, Race, RaceList, Run, StateChange } from '../shared/api.ts';
import { type Backup, joinRuns, MAX_RACES, putRaces, readBackup, writeBackup } from '../shared/backup.ts';
import { addDays, localDate } from '../shared/dates.ts';
import { type FileProblem, readGarminFile } from '../shared/garminFile.ts';
import { mergeRuns, type PlacedRun, runCount } from '../shared/runs.ts';
import type { Choices, RunType } from '../shared/runType.ts';
import { applyQueue } from './queue.ts';
import type { Outcome } from './GarminFile.tsx';
import { silence, turnOff } from './notifications.ts';
import { send, signedRequest } from './request.ts';
import { endSession, isSignedIn, SessionError, signIn } from './session.ts';

export type Phase = 'loading' | 'signed-out' | 'ready';

/** Which workouts to show: the coach's plan, the runs from Garmin, or both. */
export type Show = 'plan' | 'garmin' | 'both';

/** Runs live on this device only. */
export interface SavedRuns {
  /** From sub-x. */
  runs: Run[];
  /** From a file the runner exported from Garmin. */
  imported: Run[];
  /** First day asked for so far, or null before the first load. */
  loadedFrom: string | null;
  /** Last day asked for. */
  checkedTo: string | null;
  checkedAt: number;
  /** Everything sub-x has was loaded. */
  complete: boolean;
}

export interface AppState {
  phase: Phase;
  /** Used without an account. The plan then holds only races and settings, and nothing is sent anywhere. */
  local: boolean;
  plan: Plan | null;
  offline: boolean;
  refreshing: boolean;
  show: Show;
  runs: SavedRuns;
  /** Types the runner chose, on this device only. */
  types: Choices;
  /** Runs are being loaded, back to this day so far. */
  loadingRuns: string | null;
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
const RUNS = 'runs-v1';
const SHOW = 'show-v1';
const TYPES = 'types-v1';
/** Races and settings of someone without an account. While it exists, the app is used that way. */
const LOCAL = 'local-v1';
/** Races and settings that stayed with the runs when an account left this device, and whose they are. */
const KEPT = 'kept-v1';
const STALE = 10 * 60_000;
const NO_RUNS: SavedRuns = { runs: [], imported: [], loadedFrom: null, checkedTo: null, checkedAt: 0, complete: false };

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

type Own = Pick<Plan, 'races' | 'settings'>;
type Kept = Own & { account: string | null };
const own = ({ races, settings }: Own): Own => ({ races, settings });
const localPlan = (data: Own): Plan => ({ ...own(data), workouts: [], removed: [], trackedFrom: null, sync: { lastSuccess: null, error: null, errorSince: null } });
const readLocal = () => { const data = read<Own | null>(LOCAL, null); return data && localPlan(data); };

const localAtStart = readLocal();
let saved = localAtStart ?? read<Plan | null>(PLAN, null);
// Saved by a version without races.
if (saved) saved.races ??= [];
let queue = read<StateChange[]>(QUEUE, []);
let state: AppState = {
  phase: saved ? 'ready' : 'loading', local: Boolean(localAtStart),
  plan: saved && applyQueue(saved, queue),
  show: localAtStart ? 'garmin' : read<Show>(SHOW, 'plan'), runs: read(RUNS, NO_RUNS), types: read<Choices>(TYPES, {}), loadingRuns: null,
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
const INTERRUPTED = 'You were signed out while the file was read. Try again.';
const NO_ROOM = 'This device has no room to save that.';

/** Null means there was no connection, or nobody is signed in any more. */
async function api(method: string, path: string, body?: unknown): Promise<Response | null> {
  if (state.local || replaced()) return null;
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

/** Whether this device holds something that can't be shown to whoever comes next. */
export const hasRuns = ({ runs, types }: Pick<AppState, 'runs' | 'types'>) => runs.runs.length > 0 || runs.imported.length > 0 || Object.keys(types).length > 0;

/** Only when the runner asks for it. */
function dropRuns() {
  for (const key of [RUNS, TYPES, KEPT]) localStorage.removeItem(key);
  update({ runs: NO_RUNS, types: {} });
}

/** Shows the first screen and removes the saved plan. The runs stay, and so do changes still waiting for the same account. */
async function leave(told: string, leaving: string | null = null) {
  // A signed-out device must not keep showing the plan in notifications.
  await silence().catch(() => {});
  await endSession();
  const kept = saved && hasRuns(state) ? { ...own(saved), account: mine ?? leaving } satisfies Kept : null;
  saved = null;
  // First, because it makes room.
  localStorage.removeItem(PLAN);
  if (kept) write(KEPT, kept);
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
  if (state.local) return;
  if (!(await isSignedIn())) return leave('');
  if (!(await loadPlan())) return;
  if (Date.now() - (saved?.sync.lastSuccess ?? 0) > STALE) await refresh(false);
  else if (Date.now() - state.runs.checkedAt > STALE) await refreshRuns();
}

const RESULTS: Record<string, string> = {
  skipped: 'Already checked in the last minute',
  login: 'Sub-x didn’t accept your sign-in',
  'bot-check': 'Sub-x is blocking automatic checks for now',
};

export async function refresh(byHand = true) {
  if (state.refreshing || state.local) return;
  update({ refreshing: true });
  const newest = () => Math.max(0, ...(saved?.workouts.map((w) => w.change?.at ?? 0) ?? []), ...(saved?.removed.map((r) => r.at) ?? []));
  const before = newest();
  const res = await api('POST', 'refresh');
  const result = res?.ok ? ((await res.json()) as { result: string }).result : null;
  if (res?.ok) await loadPlan();
  await refreshRuns();
  update({ refreshing: false });
  if (!byHand || state.phase !== 'ready') return;
  if (!res) notify('You’re offline');
  else if (result === 'synced') notify(newest() > before ? 'Your coach changed the plan' : 'No changes');
  else notify(RESULTS[result ?? ''] ?? 'Sub-x didn’t answer. Your saved plan is still here.');
}

const HALF_YEAR = 183;
const YEAR = 365;
/** Never asks for anything older. */
const FIRST_DAY = '2010-01-01';
/** Runs can reach sub-x late, or be renamed or deleted, so the last days are asked for again. */
const AGAIN = 14;

const zoneOf = (plan: Plan) => plan.settings.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Returns whether there was room for them. */
function saveRuns(change: Partial<SavedRuns>): boolean {
  const next = { ...state.runs, ...change };
  try {
    write(RUNS, next);
  } catch {
    notify('This device has no room for more runs');
    return false;
  }
  update({ runs: next });
  return true;
}

/** Asks for the days from `from` until before `to`. Returns what went wrong, or an empty string. */
async function askForRuns(from: string, to: string, change: (merged: Run[]) => Partial<SavedRuns>): Promise<string> {
  const account = mine;
  const res = await api('GET', `runs?from=${from}&to=${to}`);
  // Signed out meanwhile. Nothing may be saved for whoever comes next.
  if (!saved || mine !== account || state.phase !== 'ready') return 'stopped';
  if (!res) return 'offline';
  const { result, runs } = res.ok ? ((await res.json()) as { result: string; runs: Run[] }) : { result: 'failed', runs: [] };
  if (!saved || mine !== account) return 'stopped';
  if (result !== 'ok') return result;
  const merged = mergeRuns(state.runs.runs, runs, from, to, zoneOf(saved));
  return saveRuns({ runs: merged, ...change(merged) }) ? '' : 'stopped';
}

const RUN_PROBLEMS: Record<string, string> = {
  offline: 'You’re offline. Continue when you’re connected.',
  login: RESULTS.login!,
  'bot-check': `${RESULTS['bot-check']}. Continue in about an hour.`,
  malformed: 'Sub-x sent runs in a form this app doesn’t know',
  'several-runners': 'This sub-x account belongs to several runners, so their runs can’t be shown',
};

const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
const tomorrow = () => addDays(localDate(new Date(), zoneOf(saved!)), 1);

/** Looks for new runs, if the runner has loaded theirs and is showing them. */
async function refreshRuns(wanted = state.show !== 'plan') {
  const { checkedTo, loadedFrom } = state.runs;
  if (!saved || state.local || !checkedTo || !loadedFrom || !wanted || state.loadingRuns || state.phase !== 'ready') return;
  const end = tomorrow();
  let from = addDays(checkedTo, -AGAIN);
  if (from < loadedFrom) from = loadedFrom;
  update({ loadingRuns: from });
  // Usually once. More only after months away.
  while (from < end) {
    const next = days(from, end) > HALF_YEAR ? addDays(from, HALF_YEAR) : end;
    if (await askForRuns(from, next, () => ({ checkedTo: addDays(next, -1), checkedAt: Date.now() }))) break;
    from = next;
  }
  update({ loadingRuns: null });
}

/** Loads everything sub-x has, newest first. Continues where an earlier attempt stopped. */
export async function loadAllRuns() {
  if (state.loadingRuns || !saved || state.local) return;
  await refreshRuns(true);
  let problem = '';
  while (!state.runs.complete && !problem && saved) {
    const end = tomorrow();
    const to = state.runs.loadedFrom ?? end;
    const from = [addDays(to, -HALF_YEAR), FIRST_DAY].sort().at(-1)!;
    update({ loadingRuns: from });
    problem = await askForRuns(from, to, (merged) => ({
      loadedFrom: from,
      ...(state.runs.checkedTo ? {} : { checkedTo: addDays(end, -1), checkedAt: Date.now() }),
      // A year without runs means there are no earlier ones.
      complete: from === FIRST_DAY || (days(from, end) >= YEAR && !merged.some((r) => r.start < Date.parse(addDays(from, YEAR)) / 1000)),
    }));
  }
  update({ loadingRuns: null });
  if (problem === 'stopped' || !saved) return;
  if (problem) return notify(RUN_PROBLEMS[problem] ?? 'Sub-x didn’t answer. What was loaded is saved. Try again.');
  notify(state.runs.runs.length ? `${state.runs.runs.length} runs loaded` : 'Sub-x has no runs for you');
}

/** For the performance screen, which shows runs whatever the calendar shows. */
export function checkRuns() {
  if (Date.now() - state.runs.checkedAt > STALE) void refreshRuns(true);
}

/** Null goes back to the type the app found. */
export function chooseType(run: PlacedRun, type: RunType | null) {
  const { [run.id]: _, [run.copy?.id ?? '']: __, ...others } = state.types;
  const types = type ? { ...others, [run.id]: type } : others;
  try {
    write(TYPES, types);
  } catch {
    return notify('This device has no room to save that');
  }
  update({ types });
}

export function setShow(show: Show) {
  // Without a coach there is nothing else to show.
  if (state.local) return;
  write(SHOW, show);
  update({ show });
  if (Date.now() - state.runs.checkedAt > STALE) void refreshRuns();
}

const FILE_PROBLEMS: Record<FileProblem, string> = {
  columns: 'This isn’t an activity list from Garmin Connect in English. Set Garmin Connect’s language to English, export it again, and choose that file.',
  unreadable: 'The dates, distances or times in this file couldn’t be read. Set Garmin Connect’s language to English and export it again.',
  'no-runs': 'There are no runs in this file.',
};

/** Without this, the browser may delete the only copy when it needs room. It can still refuse. */
const protect = () => void navigator.storage?.persist?.().catch(() => {});

/** Reads a file on this device. It is never sent anywhere. */
export async function importRuns(file: File, unit: 'km' | 'mi'): Promise<Outcome> {
  if (file.size > 20_000_000) return { problem: FILE_PROBLEMS.columns };
  const { phase, runs: before } = state;
  const result = readGarminFile(await file.text().catch(() => ''), unit);
  if ('problem' in result) return { problem: FILE_PROBLEMS[result.problem] };
  // Signed in or out meanwhile, so the runs would end up in the wrong place.
  if (state.phase !== phase) return { problem: INTERRUPTED };
  // Someone new starts here, once their file turns out to be good.
  const fresh = !saved;
  const known = new Map(state.runs.imported.map((r) => [r.id, r]));
  const added = result.runs.filter((r) => !known.has(r.id)).length;
  for (const r of result.runs) known.set(r.id, r);
  if (!saveRuns({ imported: [...known.values()].sort((a, b) => a.start - b.start) })) return { problem: NO_ROOM };
  if (fresh && !startLocal(FRESH)) {
    saveRuns(before);
    return { problem: NO_ROOM };
  }
  protect();
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
  return { done: [
    `${count(added, 'run')} added`, result.runs.length > added && `${result.runs.length - added} already here`,
    result.others && `${result.others} other activit${result.others === 1 ? 'y' : 'ies'} skipped`, result.unreadable && `${count(result.unreadable, 'run')} couldn’t be read`,
  ].filter(Boolean).join(', ') };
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

/** Returns whether there was room. */
function saveLocal(data: Own): boolean {
  try {
    write(LOCAL, own(data));
  } catch {
    return false;
  }
  saved = localPlan(data);
  show();
  return true;
}

/** Returns whether the change was saved. */
export async function saveSettings(change: Partial<Plan['settings']>, done: string): Promise<boolean> {
  if (state.local) {
    const ok = saveLocal({ ...saved!, settings: { ...saved!.settings, ...change } });
    notify(ok ? done : NO_ROOM);
    return ok;
  }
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
    return error === 'too-many' ? TOO_MANY : 'That couldn’t be saved. Check the details and try again.';
  }
  await loadPlan();
  return '';
}

const today = () => localDate(new Date(), zoneOf(saved!));
const TOO_MANY = 'You have 100 races. Delete one you don’t need first.';
function changeLocalRaces(change: (races: Race[]) => Race[]): string {
  const races = change(saved!.races);
  if (races.length > MAX_RACES) return TOO_MANY;
  return saveLocal({ ...saved!, races }) ? '' : NO_ROOM;
}

/** Both return what went wrong, or an empty string. */
export async function saveRace({ id, ...race }: Race): Promise<string> {
  const problem = state.local ? changeLocalRaces((races) => putRaces(races, [{ id, ...race }], today())) : await changeRace('PUT', id, race);
  if (!problem) notify('Race saved');
  return problem;
}
export async function deleteRace(id: string): Promise<string> {
  const problem = state.local ? changeLocalRaces((races) => races.filter((r) => r.id !== id)) : await changeRace('DELETE', id);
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
const SOMEONE_ELSE = 'This device still has runs from another account. Remove them below, then sign in.';

/** Signs in. Returns what went wrong, or an empty string. */
export async function enter(email: string, password: string): Promise<string> {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  let mixed = false;
  try {
    await signIn(email, password, async (token, account) => {
      const previous = localStorage.getItem(ACCOUNT);
      // Two people's runs must never be mixed, and only the runner may remove them.
      mixed = hasRuns(state) && (previous ?? read<Kept | null>(KEPT, null)?.account) !== account;
      if (mixed) throw new SessionError('failed');
      const res = await send(token, 'POST', 'start', { timeZone }).catch(() => { throw new SessionError('offline'); });
      if (!res.ok) throw new SessionError('failed');
      // Someone else's changes must never be sent to this account.
      if (previous !== account) {
        saved = null;
        localStorage.removeItem(PLAN);
        dropQueue();
      }
      if (!hasRuns(state)) dropRuns();
      localStorage.removeItem(KEPT);
      setAccount(account);
    });
  } catch (e) {
    if (mixed) return SOMEONE_ELSE;
    return PROBLEMS[e instanceof SessionError ? e.problem : ''] ?? 'Something went wrong. Try again in a minute.';
  }
  update({ phase: 'loading', told: '' });
  void open();
  return '';
}

export async function signOut(keepRuns: boolean) {
  await inOrder(sendQueue);
  if (state.phase === 'signed-out') return;
  if (queue.length) return notify('You have changes that aren’t saved yet. Connect to the internet, then sign out.');
  await turnOff().catch(() => {});
  if (!keepRuns) dropRuns();
  const account = mine;
  setAccount(null);
  await leave('', account);
}

export async function deleteData() {
  const res = await inOrder(() => api('DELETE', 'data'));
  if (!res) return notify('You need a connection to delete your data');
  // Already deleted on another device. What is on this one still has to go.
  if (!res.ok && res.status !== 410) return notify('That didn’t work. Your data is still there. Try again.');
  dropQueue();
  dropRuns();
  setAccount(null);
  await leave(DELETED);
}

const FRESH: Own = { races: [], settings: { timeZone: null, weekStart: 0, checks: '3', thresholdPace: null, loadOff: false, restingHeartRate: null, maxHeartRate: null } };
/** Starts using the app without an account. Returns whether there was room. */
function startLocal(data: Own): boolean {
  if (!saveLocal(data)) return false;
  localStorage.removeItem(KEPT);
  if (location.hash) location.hash = '';
  update({ phase: 'ready', local: true, show: 'garmin', offline: false, told: '' });
  return true;
}

export const startWithFile = importRuns;
export const startWithBackup = restoreBackup;
export function useKept() {
  if (!startLocal(read<Own>(KEPT, FRESH))) notify(NO_ROOM);
  protect();
}
export function removeKept() {
  dropRuns();
  update({ told: '' });
}

export async function deleteLocal() {
  dropRuns();
  dropQueue();
  localStorage.removeItem(LOCAL);
  setAccount(null);
  saved = null;
  location.hash = '';
  update({ phase: 'signed-out', local: false, plan: null, show: read<Show>(SHOW, 'plan'), told: DELETED });
}

export function saveBackup() {
  const { runs, imported } = state.runs;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([writeBackup({ runs, imported, types: state.types, ...own(saved!) })], { type: 'application/json' }));
  link.download = `running-backup-${today()}.json`;
  link.click();
  // Some browsers read it only after a moment.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** Adds what the file has to what is here. With an account, its races and settings are left as they are. */
export async function restoreBackup(file: File): Promise<Outcome> {
  const { phase } = state;
  const backup: Backup | null = file.size > 20_000_000 ? null : readBackup(await file.text().catch(() => ''));
  if (!backup) return { problem: 'This isn’t a backup from this app, or it’s damaged.' };
  if (state.phase !== phase) return { problem: INTERRUPTED };
  const [fresh, before] = [!saved, state.runs];
  const base = saved ?? localPlan(FRESH);
  const races = putRaces(base.races, backup.races, localDate(new Date(), zoneOf(base)));
  if ((fresh || state.local) && races.length > MAX_RACES) return { problem: 'Together with the races here, that’s more than 100. Delete some first.' };
  if (!saveRuns({ runs: joinRuns(before.runs, backup.runs), imported: joinRuns(before.imported, backup.imported) })) return { problem: NO_ROOM };
  const types = { ...state.types, ...backup.types };
  const rates = backup.settings.restingHeartRate ? backup.settings : base.settings;
  const settings = { ...base.settings, ...(fresh ? backup.settings : {}), restingHeartRate: rates.restingHeartRate, maxHeartRate: rates.maxHeartRate };
  try {
    write(TYPES, types);
    if (fresh ? !startLocal({ races, settings }) : state.local && !saveLocal({ races, settings })) throw new Error('full');
  } catch {
    // All or nothing, so that it can be tried again.
    write(TYPES, state.types);
    saveRuns(before);
    return { problem: NO_ROOM };
  }
  update({ types });
  protect();
  const count = state.runs.runs.length + state.runs.imported.length - before.runs.length - before.imported.length;
  return { done: count ? `Restored. ${runCount(count)} added.` : 'Restored. Its runs were already here.' };
}

export function start() {
  void open();
  addEventListener('storage', (e) => {
    // Another tab loaded or imported runs. Without them, this tab would later save over them.
    if (replaced()) return;
    // Another tab started or stopped using the app without an account.
    if (e.key === LOCAL && Boolean(e.newValue) !== state.local) return location.reload();
    if (e.key === LOCAL) { saved = readLocal(); show(); }
    if (e.key === RUNS) update({ runs: read(RUNS, NO_RUNS) });
    if (e.key === TYPES) update({ types: read<Choices>(TYPES, {}) });
  });
  addEventListener('online', () => void open());
  addEventListener('offline', () => update({ offline: true }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.phase === 'ready') void open();
  });
}
