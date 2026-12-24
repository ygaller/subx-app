import { type Browser, expect, type Page, test } from '@playwright/test';
import { mint } from './keys.ts';

const row = (page: Page, name: string) => page.locator('.row', { hasText: name });
const tick = (page: Page, name: string) => row(page, name).locator('.tick');
const saved = (page: Page) => page.waitForFunction(() => (localStorage.getItem('queue-v1') ?? '[]') === '[]');
const PASSWORD = 'invented-PASSWORD-1';
let count = 0;
const newName = () => `browser-${test.info().workerIndex}-${Date.now()}-${count++}`;

/** A device with a stand-in for Google. Every request to our own server is recorded. */
async function device(browser: Browser) {
  const context = await browser.newContext();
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
    await page.getByLabel('Email').fill(`${name}@example.com`);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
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
  await expect(page.getByLabel('Password')).toBeVisible();
});

test('refresh, then sign out', async ({ browser }) => {
  const { page, problems } = await signedIn(browser);
  await row(page, 'Threshold').locator('.open').click();
  await expect(page.locator('.pane-detail')).toContainText('4 km');
  await page.goBack();
  await page.getByRole('button', { name: 'Check for updates' }).click();
  await expect(page.getByRole('status')).toContainText('Already checked in the last minute');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem('plan-v1'), localStorage.getItem('account-v1')])).toEqual([null, null]);
  await page.reload();
  await expect(page.getByLabel('Password')).toBeVisible();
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

test('deleting data signs out every device', async ({ browser }) => {
  const { page, name, problems } = await signedIn(browser);
  const other = await signedIn(browser, name);
  await page.getByRole('button', { name: 'Settings' }).click();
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
