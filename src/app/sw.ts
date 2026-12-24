import type { Plan } from '../shared/api.ts';
import { afterCheck, afterFailure, type Memory, type Notice, type Shown, SIGNED_OUT, TEST_NOTICE } from './check.ts';
import { signedRequest } from './request.ts';
import { getMemory, saveMemory, SessionError } from './session.ts';

// Filled in by the build.
declare const __CACHE__: string;
declare const __FILES__: string[];

/** The parts of a service worker that the browser types for pages leave out. */
interface Waiting extends Event { waitUntil(work: Promise<unknown>): void }
interface Worker {
  registration: ServiceWorkerRegistration;
  clients: { claim(): Promise<void>; matchAll(o: object): Promise<{ focus(): Promise<unknown>; navigate(url: string): Promise<unknown> }[]>; openWindow(url: string): Promise<unknown> };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate' | 'push', act: (e: Waiting) => void): void;
  addEventListener(type: 'fetch', act: (e: Waiting & { request: Request; respondWith(r: Promise<Response>): void }) => void): void;
  addEventListener(type: 'notificationclick', act: (e: Waiting & { notification: Notification }) => void): void;
  addEventListener(type: 'pushsubscriptionchange', act: (e: Waiting & { oldSubscription?: PushSubscription }) => void): void;
}
const worker = self as unknown as Worker;

worker.addEventListener('install', (e) => e.waitUntil(caches.open(__CACHE__).then((c) => c.addAll(__FILES__)).then(() => worker.skipWaiting())));
worker.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((keys) => Promise.all(keys.filter((k) => k !== __CACHE__).map((k) => caches.delete(k))))
  .then(() => worker.clients.claim())));
worker.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') {
    // Fresh page when the network answers quickly, otherwise the saved one.
    e.respondWith(fetch(e.request, { signal: AbortSignal.timeout(3000) }).catch(async () => (await caches.match('/'))!));
  } else {
    e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request)));
  }
});

const TAG = 'plan';
const CHECK_LIMIT = 100_000;

const show = ({ title, body, url, sound, since }: Notice) => worker.registration.showNotification(title, {
  body, tag: TAG, dir: 'auto', silent: !sound, renotify: sound, icon: '/icon-192.png', badge: '/badge-96.png', data: { url, since },
} as NotificationOptions);

/** News that is still on screen, unopened. */
async function unopened(): Promise<Shown | null> {
  const [open] = await worker.registration.getNotifications({ tag: TAG });
  const data = open?.data as { url: string; since?: number } | undefined;
  return open && data?.since !== undefined ? { title: open.title, body: open.body, url: data.url, since: data.since } : null;
}

/** Takes the notification off the screen. */
async function clear() {
  for (const open of await worker.registration.getNotifications({ tag: TAG })) open.close();
}

async function stopChecking() {
  await (await worker.registration.pushManager.getSubscription())?.unsubscribe();
}

/**
 * Runs each time the server wakes this device. Only news stays on screen. Browsers want every wake-up to show a
 * notification: some want one to be shown, so there is a quiet one during the check. Chrome looks at what is left
 * at the end, and may now and then show a general one of its own when that is nothing.
 */
async function check() {
  const now = Date.now();
  const shown = await unopened();
  const memory = await getMemory<Memory>();
  // Something is on screen even if the phone stops this partway.
  if (!shown) await show({ title: 'Checking your plan', body: 'This takes a moment', url: '/', sound: false });
  if (!memory) {
    await stopChecking();
    return show(SIGNED_OUT);
  }
  const testing = memory.test !== undefined && now - memory.test < 5 * 60_000;
  const signal = AbortSignal.timeout(CHECK_LIMIT);
  let botCheck = false;
  try {
    const refreshed = await signedRequest('POST', 'refresh', undefined, signal);
    const result = refreshed.ok ? ((await refreshed.json()) as { result: string }).result : '';
    botCheck = result === 'bot-check';
    if (result !== 'synced' && result !== 'skipped') throw new Error('not checked');
    const answer = await signedRequest('GET', 'plan', undefined, signal);
    if (!answer.ok) throw new Error('no plan');
    const done = afterCheck((await answer.json()) as Plan, memory, shown, now);
    await saveMemory(done.memory);
    // A test must be noticed, but never hide real news.
    const notice = done.notice ?? (testing ? TEST_NOTICE : null);
    await (notice ? show(notice) : clear());
  } catch (e) {
    if (!(e instanceof SessionError && e.problem === 'ended')) {
      if (shown) return; // Unopened news stays.
      return testing ? show(afterFailure(memory, now, botCheck)) : clear();
    }
    await stopChecking();
    await show(SIGNED_OUT);
  }
}

worker.addEventListener('push', (e) => e.waitUntil(check()));
worker.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data as { url: string }).url, location.origin).href;
  e.waitUntil(worker.clients.matchAll({ type: 'window' }).then(async ([open]) => {
    if (!open) return worker.clients.openWindow(url);
    await open.focus();
    return open.navigate(url);
  }));
});
worker.addEventListener('pushsubscriptionchange', (e) => {
  if (!e.oldSubscription) return;
  e.waitUntil(worker.registration.pushManager.subscribe(e.oldSubscription.options)
    .then((s) => signedRequest('POST', 'push', { endpoint: s.endpoint })));
});
