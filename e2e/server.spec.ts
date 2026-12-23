import { type Browser, expect, type Page, test } from '@playwright/test';
import { APP_KEY } from './plan.ts';

const row = (page: Page, name: string) => page.locator('.row', { hasText: name });
const tick = (page: Page, name: string) => row(page, name).locator('.tick');

async function unlocked(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => /Content Security Policy/.test(m.text()) && problems.push(m.text()));
  await page.goto('/');
  await page.getByLabel('App key').fill(APP_KEY);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.locator('.week').waitFor();
  return { page, problems };
}

test('unlock, tick, work offline and share with a second device', async ({ browser }) => {
  const { page, problems } = await unlocked(browser);
  const other = await unlocked(browser);

  await tick(page, 'Zones').click();
  await expect(tick(page, 'Zones')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForFunction(() => localStorage.getItem('queue-v1') === '[]');
  await page.reload();
  await expect(tick(page, 'Zones')).toHaveAttribute('aria-pressed', 'true');

  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('You’re offline');
  await tick(page, 'Threshold').click();
  await page.reload();
  await expect(tick(page, 'Threshold')).toHaveAttribute('aria-pressed', 'true');
  await page.context().setOffline(false);
  await page.waitForFunction(() => localStorage.getItem('queue-v1') === '[]');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await other.page.reload();
  await expect(tick(other.page, 'Threshold')).toHaveAttribute('aria-pressed', 'true');
  await expect(tick(other.page, 'Zones')).toHaveAttribute('aria-pressed', 'true');
  expect([...problems, ...other.problems]).toEqual([]);
});

test('acknowledge a change, refresh, and lock', async ({ browser }) => {
  const { page, problems } = await unlocked(browser);
  await row(page, 'Threshold').locator('.open').click();
  await page.locator('.pane-detail').getByRole('button', { name: 'Got it' }).click();
  await expect(page.locator('.change')).toHaveCount(0);
  await page.goBack();
  await page.getByRole('button', { name: 'Check for updates' }).click();
  await expect(page.getByRole('alert')).toContainText('The sub-x login isn’t set up yet');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Lock app' }).click();
  await expect(page.getByLabel('App key')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('plan-v1'))).toBeNull();
  await page.reload();
  await expect(page.getByLabel('App key')).toBeVisible();
  expect(problems).toEqual([]);
});

test('a push message becomes a notification', async ({ browser }) => {
  const { page, problems } = await unlocked(browser);
  const context = page.context();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  // The test browser can't show notifications, so record what would be shown.
  const worker = context.serviceWorkers()[0]!;
  await worker.evaluate(() => {
    const scope = self as unknown as { shown: unknown[]; registration: { showNotification: unknown } };
    scope.shown = [];
    scope.registration.showNotification = async (title: string, o: { body: string; data: { url: string } }) => { scope.shown.push([title, o.body, o.data.url]); };
  });
  const cdp = await context.newCDPSession(page);
  const registrationId = new Promise<string>((resolve) => cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId)));
  await cdp.send('ServiceWorker.enable');
  const data = JSON.stringify({ title: 'Your coach changed Wednesday 23', body: 'קל', url: '/#workout%2Fzone' });
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(page.url()).origin, registrationId: await registrationId, data });
  const shown = () => worker.evaluate(() => (self as unknown as { shown: unknown[] }).shown);
  await expect.poll(shown).toEqual([['Your coach changed Wednesday 23', 'קל', '/#workout%2Fzone']]);
  expect(problems).toEqual([]);
});

test('a wrong key is explained', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('App key').fill('wrong');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('alert')).toContainText('That key isn’t right');
  await page.screenshot({ path: 'test-results/pictures/unlock.png' });
});
