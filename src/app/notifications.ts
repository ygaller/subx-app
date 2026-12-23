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
  return (await current()) ? 'on' : 'off';
}

/** Returns what went wrong, or an empty string. */
export async function turnOn(): Promise<string> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'Notifications are blocked for this app' : 'Notifications weren’t allowed';
  const res = await request('GET', 'push');
  if (!res) return 'You’re offline. Try again when you’re connected.';
  if (!res.ok) return 'That didn’t work. Try again.';
  const { publicKey } = (await res.json()) as { publicKey: string };
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
    if ((await request('POST', 'push', subscription.toJSON()))?.ok) return '';
    await subscription.unsubscribe();
  } catch { /* the browser couldn't reach its notification service */ }
  return 'Notifications couldn’t be turned on. Try again.';
}

export async function turnOff(): Promise<void> {
  const subscription = await current();
  if (!subscription) return;
  // Without a connection the server learns about this at its next send.
  await request('DELETE', 'push', { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}

export async function sendTest(): Promise<string> {
  const subscription = await current();
  const res = subscription && (await request('POST', 'push/test', { endpoint: subscription.endpoint }));
  if (!res) return 'You’re offline. Try again when you’re connected.';
  const sent = res.ok && ((await res.json()) as { sent: boolean }).sent;
  return sent ? 'Test notification sent' : 'The test couldn’t be sent. Turn notifications off and on, then try again.';
}
