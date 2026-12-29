import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { mint } from './keys.ts';

const row = (page: Page, name: string) => page.locator('.row', { has: page.locator('.name', { hasText: name }) });
const tick = (page: Page, name: string) => row(page, name).locator('.tick');
const saved = (page: Page) => page.waitForFunction(() => (localStorage.getItem('queue-v1') ?? '[]') === '[]');
const PASSWORD = 'invented-PASSWORD-1';
let count = 0;
const newName = () => `browser-${test.info().workerIndex}-${Date.now()}-${count++}`;

const allowPush = (context: BrowserContext) => context.addInitScript(() => {
  let on: object | null = null;
  const endpoint = 'https://fcm.googleapis.com/fcm/send/browser';
  if (!('PushManager' in window)) return;
  PushManager.prototype.getSubscription = async () => on as PushSubscription | null;
  PushManager.prototype.subscribe = async () => (on = { endpoint, unsubscribe: async () => { on = null; return true; } }) as PushSubscription;
  Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
  Notification.requestPermission = async () => 'granted';
});

/** A device with a stand-in for Google. Every request to our own server is recorded. */
async function device(browser: Browser) {
  const context = await browser.newContext();
  await allowPush(context);
  const page = await context.newPage();
  const google = { ended: false, renewals: 0 };
  const own: string[] = [];
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => /Content Security Policy/.test(m.text()) && problems.push(m.text()));
  context.on('request', async (r) => {
    if (r.url().startsWith('http://localhost')) own.push(`${r.method()} ${r.url()} ${JSON.stringify(await r.allHeaders().catch(() => ({})))} ${r.postData() ?? ''}`);
  });
  const headers = { 'access-control-allow-origin': '*' };
  const refuse = (message: string) => ({ status: 400, headers, json: { error: { message } } });
  await context.route('https://identitytoolkit.googleapis.com/**', async (r) => {
    const { email, password } = r.request().postDataJSON() as { email: string; password: string };
    const name = email.split('@')[0]!;
    await r.fulfill(password === PASSWORD ? { headers, json: { idToken: await mint(name), refreshToken: `RENEWAL-${name}`, localId: name, expiresIn: '3600' } } : refuse('INVALID_LOGIN_CREDENTIALS'));
  });
  await context.route('https://securetoken.googleapis.com/**', async (r) => {
    google.renewals++;
    const refresh = new URLSearchParams(r.request().postData()!).get('refresh_token')!;
    await r.fulfill(google.ended ? refuse('TOKEN_EXPIRED') : { headers, json: { id_token: await mint(refresh.slice(8)), refresh_token: refresh, expires_in: '3600' } });
  });
  await page.goto('/');
  const signIn = async (name: string, password = PASSWORD) => {
    const choice = page.getByRole('button', { name: /^Sign in with sub-x/ });
    await choice.or(page.getByLabel('Email')).first().waitFor();
    if (await choice.isVisible()) await choice.click();
    await page.getByLabel('Email').fill(`${name}@example.com`);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  };
  return { context, page, google, own, problems, signIn };
}
async function signedIn(browser: Browser, name = newName()) {
  const d = await device(browser);
  await d.signIn(name);
  await row(d.page, 'Zones').waitFor();
  return { ...d, name };
}

test('sign in, tick, work offline and share with a second device', async ({ browser }) => {
  const { page, context, own, problems, name } = await signedIn(browser);
  const other = await signedIn(browser, name);
  await tick(page, 'Zones').click();
  await expect(tick(page, 'Zones')).toHaveAttribute('aria-pressed', 'true');
  await saved(page);
  await page.reload();
  await expect(tick(page, 'Zones')).toHaveAttribute('aria-pressed', 'true');

  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('You’re offline');
  await tick(page, 'Threshold').click();
  await page.reload();
  await expect(tick(page, 'Threshold')).toHaveAttribute('aria-pressed', 'true');
  await context.setOffline(false);
  await saved(page);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await other.page.reload();
  await expect(tick(other.page, 'Threshold')).toHaveAttribute('aria-pressed', 'true');
  await expect(tick(other.page, 'Zones')).toHaveAttribute('aria-pressed', 'true');

  const all = [...own, ...other.own].join('\n');
  expect(all).toContain('Bearer ');
  for (const secret of [PASSWORD, 'RENEWAL-', `${name}@example.com`]) expect(all).not.toContain(secret);
  expect([...problems, ...other.problems]).toEqual([]);
});

test('a wrong password is explained and cleared', async ({ browser }) => {
  const { page, signIn } = await device(browser);
  await page.getByRole('button', { name: /^Sign in with sub-x/ }).click();
  await expect(page.getByText('Your password goes directly to sub-x’s sign-in service, run by Google. This app never stores it.')).toBeVisible();
  await page.screenshot({ path: 'test-results/pictures/sign-in.png' });
  await signIn(newName(), 'wrong');
  await expect(page.getByRole('alert')).toContainText('sub-x rejected that email or password');
  await expect(page.getByLabel('Password')).toHaveValue('');
  await page.screenshot({ path: 'test-results/pictures/sign-in-wrong.png' });
  await page.getByRole('link', { name: 'What this app stores' }).click();
  await expect(page.getByRole('heading', { name: 'Never stored' })).toBeVisible();
  await page.screenshot({ path: 'test-results/pictures/privacy.png', fullPage: true });
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('button', { name: /^Sign in with sub-x/ })).toBeVisible();
});

test('refresh, then sign out', async ({ browser }) => {
  const { page, problems } = await signedIn(browser);
  await row(page, 'Threshold').locator('.open').click();
  await expect(page.locator('.pane-detail')).toContainText('4 km');
  await page.goBack();
  await page.getByRole('button', { name: 'Check for updates' }).click();
  await expect(page.getByRole('status')).toContainText('Already checked in the last minute');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: /^Sign in with sub-x/ })).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem('plan-v1'), localStorage.getItem('account-v1')])).toEqual([null, null]);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Sign in with sub-x/ })).toBeVisible();
  expect(problems).toEqual([]);
});

test('when the session ends, waiting ticks survive for the same person only', async ({ browser }) => {
  const { page, context, google, own, signIn, name } = await signedIn(browser);
  await page.route('**/api/state', (r) => r.abort());
  await tick(page, 'Zones').click();
  await expect(tick(page, 'Zones')).toHaveAttribute('aria-pressed', 'true');
  google.ended = true;
  await page.reload();
  await expect(page.getByRole('status')).toContainText('Your session ended');
  await page.screenshot({ path: 'test-results/pictures/session-ended.png' });
  expect(await page.evaluate(() => localStorage.getItem('plan-v1'))).toBeNull();
  google.ended = false;
  await page.unroute('**/api/state');
  await signIn(name);
  await expect(tick(page, 'Zones')).toHaveAttribute('aria-pressed', 'true');
  await saved(page);

  // Again, but someone else signs in on this device.
  await page.route('**/api/state', (r) => r.abort());
  await tick(page, 'Threshold').click();
  google.ended = true;
  await page.reload();
  await expect(page.getByRole('status')).toContainText('Your session ended');
  google.ended = false;
  await page.unroute('**/api/state');
  own.length = 0;
  const second = newName();
  await signIn(second);
  await expect(tick(page, 'Threshold')).toHaveAttribute('aria-pressed', 'false');
  await expect(tick(page, 'Zones')).toHaveAttribute('aria-pressed', 'false');
  expect(own.join('\n')).not.toContain(name);
  await context.close();
});

const RUN = { id: 'mine', name: 'Morning', start: 1_790_000_000, offset: 0, meters: 5000, seconds: 1500, heartRate: 150, maxHeartRate: 170 };
const putRuns = (page: Page) => page.evaluate((r) => {
  localStorage.setItem('runs-v1', JSON.stringify({ runs: [], imported: [r], loadedFrom: null, checkedTo: null, checkedAt: 0, complete: false }));
  localStorage.setItem('types-v1', '{"mine":"long"}');
}, RUN);
const ids = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('runs-v1') ?? '{"imported":[]}') as { imported: { id: string }[] }).imported.map((r) => r.id));

for (const how of ['the session ends', 'the runner signs out and keeps them']) {
  test(`runs stay when ${how}, for the same person only`, async ({ browser }) => {
    const { page, google, signIn, name, problems } = await signedIn(browser);
    await putRuns(page);
    if (how === 'the session ends') {
      google.ended = true;
      await page.reload();
      await expect(page.getByRole('status').first()).toContainText('Your session ended');
      google.ended = false;
    } else {
      await page.reload();
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('button', { name: 'Sign out' }).first().click();
      await page.getByRole('button', { name: 'Sign out and keep them' }).click();
    }
    const kept = page.getByRole('region', { name: 'Runs on this device' });
    await expect(kept).toBeVisible();
    // Also after opening the app again.
    await page.reload();
    await expect(kept).toBeVisible();
    await signIn(newName());
    await expect(page.locator('#error')).toContainText('runs from another account');
    expect(await ids(page)).toEqual(['mine']);

    await signIn(name);
    await row(page, 'Zones').waitFor();
    expect(await ids(page)).toEqual(['mine']);
    expect(await page.evaluate(() => [localStorage.getItem('types-v1'), localStorage.getItem('kept-v1')])).toEqual(['{"mine":"long"}', null]);
    expect(problems).toEqual([]);
  });
}

test('deleting data removes the runs here, and leaves those on other devices', async ({ browser }) => {
  const { page, name } = await signedIn(browser);
  const other = await signedIn(browser, name);
  for (const p of [page, other.page]) { await putRuns(p); await p.reload(); await row(p, 'Zones').waitFor(); }
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Delete my data' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete my data' }).click();
  await expect(page.getByRole('status').first()).toContainText('Your data was deleted');
  expect(await ids(page)).toEqual([]);
  await other.page.reload();
  await expect(other.page.getByRole('status').first()).toContainText('Your data was deleted');
  expect(await ids(other.page)).toEqual(['mine']);
});

test('deleting data signs out every device', async ({ browser }) => {
  const { page, name, problems } = await signedIn(browser);
  const other = await signedIn(browser, name);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Delete my data' }).click();
  await expect(page.getByRole('button', { name: 'Keep my data' })).toBeFocused();
  await page.screenshot({ path: 'test-results/pictures/delete.png' });
  await page.getByRole('button', { name: 'Keep my data' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Delete my data' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete my data' }).click();
  await expect(page.getByRole('status')).toContainText('Your data was deleted');
  await other.page.reload();
  await expect(other.page.getByRole('status')).toContainText('Your data was deleted');
  expect([...problems, ...other.problems]).toEqual([]);
});

test('a wake-up checks the plan by itself and leaves a notification only for news', async ({ browser }) => {
  const { page, context, google, own, problems } = await signedIn(browser);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Plan change notifications').click();
  await expect(page.getByRole('status')).toHaveText('Notifications are on');

  // The test browser can't show notifications, so keep them in a list with the same rules.
  const worker = context.serviceWorkers()[0]!;
  await worker.evaluate(() => {
    const scope = self as unknown as { log: unknown[]; open: { title: string; body: string; data: unknown; close(): void }[]; registration: Record<string, unknown> };
    scope.log = [];
    scope.open = [];
    scope.registration.showNotification = async (title: string, o: { body: string; silent: boolean; data: unknown }) => {
      scope.open = [{ title, body: o.body, data: o.data, close: () => { scope.open = []; } }];
      scope.log.push([title, o.body, o.silent ? 'silent' : 'sound']);
    };
    scope.registration.getNotifications = async () => scope.open;
  });
  const cdp = await context.newCDPSession(page);
  const registrationId = new Promise<string>((resolve) => cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId)));
  await cdp.send('ServiceWorker.enable');
  const log = () => worker.evaluate(() => (self as unknown as { log: string[][] }).log);
  const onScreen = () => worker.evaluate(() => (self as unknown as { open: { title: string }[] }).open.map((n) => n.title));
  const push = async () => cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(page.url()).origin, registrationId: await registrationId, data: '' });
  /** A wake-up without news: at most the quiet "Checking" appears, and nothing stays. */
  const quietWake = async () => {
    const before = (await log()).length;
    await push();
    await expect.poll(async () => (await log()).length > before && (await onScreen()).length === 0).toBe(true);
    expect((await log()).slice(before)).toEqual([['Checking your plan', expect.any(String), 'silent']]);
  };
  const wake = async () => {
    const before = (await log()).length;
    await push();
    await expect.poll(async () => { const l = await log(); return l.length > before && l.at(-1)![0] !== 'Checking your plan'; }).toBe(true);
    return (await log()).at(-1)!;
  };

  await quietWake();
  await context.route('**/api/refresh', (r) => r.fulfill({ json: { result: 'failed' } }));
  await quietWake();
  await context.unroute('**/api/refresh');

  await page.getByRole('button', { name: 'Send a test notification' }).click();
  await expect(page.getByRole('status')).toContainText('Test sent');
  expect(await wake()).toEqual(['Notifications work', expect.any(String), 'sound']);

  // The coach changes a workout.
  await page.goto('/');
  const plan = await page.evaluate(() => JSON.parse(localStorage.getItem('plan-v1')!) as { workouts: { name: string; change: unknown; steps: unknown; date: string; notes: string }[] });
  await context.route('**/api/plan', async (r) => {
    const w = plan.workouts.find((x) => x.name === 'Threshold')!;
    w.change = { at: Date.now() + 1000, before: { date: w.date, name: 'Hills', notes: w.notes, steps: w.steps } };
    await r.fulfill({ json: plan });
  });
  // The test flag lasts five minutes, but real news wins.
  const news = await wake();
  expect([news[0], news[2]]).toEqual([expect.stringMatching(/^Your coach changed /), 'sound']);
  // A failed check leaves unopened news alone.
  await context.route('**/api/refresh', (r) => r.fulfill({ json: { result: 'failed' } }));
  const failed = context.waitForEvent('requestfinished', (r) => r.url().endsWith('/api/refresh'));
  await push();
  await failed;
  await page.waitForTimeout(500);
  expect(await onScreen()).toEqual([news[0]]);
  await context.unroute('**/api/refresh');

  google.ended = true;
  await context.route('**/api/refresh', (r) => r.fulfill({ status: 401, json: { error: 'signed-out' } }));
  expect(await wake()).toEqual(['Sign in to keep checking your plan', expect.any(String), 'sound']);
  for (const secret of [PASSWORD, 'RENEWAL-']) expect(own.join('\n')).not.toContain(secret);
  expect(problems).toEqual([]);
});

test('a forgotten tab can’t bring one person’s plan to the next', async ({ browser }) => {
  const { page, context, signIn, name } = await signedIn(browser);
  const forgotten = await context.newPage();
  await forgotten.goto('/');
  await row(forgotten, 'Zones').waitFor();

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: /^Sign in with sub-x/ }).waitFor();
  const next = newName();
  await signIn(next);
  await row(page, 'Zones').waitFor();

  // Someone returns to the old tab, which still held the first person's plan and token.
  await forgotten.bringToFront();
  await forgotten.evaluate(() => dispatchEvent(new Event('online')));
  await forgotten.waitForTimeout(1500);
  const plan = () => page.evaluate(() => localStorage.getItem('plan-v1') ?? '');
  expect(await plan()).toContain(next);
  expect(await plan()).not.toContain(name);
});
