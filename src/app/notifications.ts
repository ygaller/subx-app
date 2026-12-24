import type { Plan } from '../shared/api.ts';
import { localDate } from '../shared/dates.ts';
import type { Memory } from './check.ts';
import { getMemory, saveMemory } from './session.ts';
import { request } from './store.ts';

export type Alerts = 'unsupported' | 'blocked' | 'off' | 'on';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function current(): Promise<PushSubscription | null> {
  const registration = supported() ? await navigator.serviceWorker.getRegistration() : undefined;
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function alertsOnThisDevice(): Promise<Alerts> {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return (await current()) && (await getMemory()) ? 'on' : 'off';
}

/** Returns what went wrong, or an empty string. */
export async function turnOn({ settings }: Plan): Promise<string> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'Notifications are blocked for this app' : 'Notifications weren’t allowed';
  const res = await request('GET', 'push');
  if (!res) return 'You’re offline. Try again when you’re connected.';
  if (!res.ok) return 'That didn’t work. Try again.';
  const { publicKey } = (await res.json()) as { publicKey: string };
  let subscription: PushSubscription | null = null;
  try {
    const registration = await navigator.serviceWorker.ready;
    // One made with another key would never be reached.
    await (await current())?.unsubscribe();
    subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
    const timeZone = settings.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    // Changes from before this moment are not news.
    await saveMemory({ announced: Date.now(), day: localDate(new Date(), timeZone), checks: settings.checks, timeZone } satisfies Memory);
    if ((await request('POST', 'push', { endpoint: subscription.endpoint }))?.ok) return '';
  } catch { /* the browser couldn't reach its notification service */ }
  await subscription?.unsubscribe();
  return 'Notifications couldn’t be turned on. Try again.';
}

/** Stops this device from being woken. Without a connection the server notices at its next try. */
export async function silence(): Promise<void> {
  if (!supported()) return;
  await (await current())?.unsubscribe();
  const registration = await navigator.serviceWorker.getRegistration();
  for (const open of (await registration?.getNotifications?.()) ?? []) open.close();
}

export async function turnOff(): Promise<void> {
  const subscription = await current();
  if (subscription) await request('DELETE', 'push', { endpoint: subscription.endpoint });
  await silence();
}

export async function sendTest(): Promise<string> {
  const [subscription, memory] = [await current(), await getMemory<Memory>()];
  if (!subscription || !memory) return 'Turn notifications off and on, then try again.';
  await saveMemory({ ...memory, test: Date.now() } satisfies Memory);
  const res = await request('POST', 'push/test', { endpoint: subscription.endpoint });
  if (!res) return 'You’re offline. Try again when you’re connected.';
  const sent = res.ok && ((await res.json()) as { sent: boolean }).sent;
  return sent ? 'Test sent. It can take a minute to arrive.' : 'The test couldn’t be sent. Turn notifications off and on, then try again.';
}
