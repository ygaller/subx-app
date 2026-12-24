import { expect, type Page, test } from '@playwright/test';
import type { Plan } from '../src/shared/api.ts';
import { plan } from './plan.ts';

let problems: string[];

async function show(page: Page, { data = plan, theme = 'dark', path = '/' }: { data?: Plan; theme?: string; path?: string } = {}) {
  problems = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  await page.addInitScript((t) => localStorage.setItem('theme', t), theme);
  // Signed in already. What Google and the server answer is invented.
  await page.route('https://securetoken.googleapis.com/**', (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { id_token: 'x', refresh_token: 'y', expires_in: '3600' } }));
  await page.goto('/manifest.webmanifest');
  await page.evaluate(() => new Promise<void>((done) => {
    const open = indexedDB.open('session', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('session').put({ key: 'k', refresh: 'r', account: 'a' }, 'current');
    open.onsuccess = () => { open.result.close(); done(); };
  }));
  await page.route('**/api/plan', (r) => r.fulfill({ json: data }));
  await page.route(/\/api\/(state|seen|settings)$/, (r) => r.fulfill({ json: { ok: true } }));
  await page.route('**/api/refresh', (r) => r.fulfill({ json: { result: 'synced' } }));
  await page.goto(path);
  await page.locator('.panes, .settings, .month').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}
const picture = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/pictures/${test.info().project.name}-${name}.png`, fullPage: test.info().project.name === 'phone' });

test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'sideways scrolling').toBeLessThanOrEqual(0);
  expect(problems).toEqual([]);
});

for (const theme of ['dark', 'light']) {
  test(`week, ${theme}`, async ({ page }) => {
    await show(page, { theme });
    await expect(page.locator('.left')).toHaveText('4 of 5 left');
    await expect(page.getByText('2 × 2 km at 5:25, 3 × 1 km at 5:10').first()).toBeVisible();
    expect(await page.evaluate(() => document.fonts.check('16px "Rubik Variable"', 'קל'))).toBe(true);
    await picture(page, `week-${theme}`);
  });
  test(`changed workout, ${theme}`, async ({ page }) => {
    await show(page, { theme, path: '/#workout%2Fthreshold' });
    const change = page.locator('.change');
    await expect(change).toContainText('4 × 1 km at 4:40');
    await expect(change).toContainText('5 × 1 km at 4:35');
    await expect(change).toContainText('Shown below');
    const note = page.locator('.detail > .coach');
    await expect(note.locator('p').first()).toHaveCSS('direction', 'rtl');
    await expect(note.locator('p').last()).toHaveCSS('direction', 'ltr');
    await expect(note.locator('bdi', { hasText: '4×1 km' })).toHaveCSS('direction', 'ltr');
    await picture(page, `changed-${theme}`);
  });
}

test('workout with two blocks and no note', async ({ page }) => {
  await show(page, { path: '/#workout%2Fblocks' });
  await expect(page.locator('.set')).toHaveCount(2);
  await expect(page.locator('.pane-detail .coach')).toHaveCount(0);
  await expect(page.locator('.pane-detail')).toContainText('About 13 km in total');
  await picture(page, 'blocks');
});

test('open, tick, move and go back', async ({ page, isMobile }) => {
  await show(page);
  await page.locator('.row', { hasText: 'Zones' }).locator('.open').click();
  const detail = page.locator('.pane-detail');
  await expect(detail.getByRole('heading', { name: 'Zones' })).toBeVisible();
  await detail.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(detail.getByRole('button', { name: 'Mark as not done' })).toBeVisible();
  await detail.getByRole('button', { name: 'Move day' }).click();
  await picture(page, 'move');
  await page.getByRole('dialog').getByRole('button', { name: /^Friday/ }).click();
  await expect(detail).toContainText('Coach planned Thursday');
  await picture(page, 'moved');
  await detail.getByRole('button', { name: 'Restore coach’s day' }).click();
  await expect(detail).not.toContainText('Coach planned');
  await expect(detail.locator('.bar')).toContainText('Thursday');
  await expect(page.getByRole('status')).toHaveText('Back on Thursday, the coach’s day');
  await detail.getByRole('button', { name: 'Move day' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Friday/ }).click();
  if (isMobile) {
    await page.goBack();
    await expect(page.locator('.week')).toBeVisible();
  }
  await expect(page.locator('.left')).toHaveText('3 of 5 left');
  await expect(page.locator('.row', { hasText: 'Zones' })).toContainText('Coach planned Thursday');
});

test('settings', async ({ page }) => {
  await show(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Appearance').selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByLabel('Appearance').selectOption('dark');
  const zone = page.getByLabel('Time zone');
  await expect(zone).toHaveValue('Asia/Jerusalem');
  const saved = page.waitForRequest((r) => r.method() === 'PUT');
  await zone.selectOption('America/New_York');
  expect((await saved).postDataJSON()).toEqual({ timeZone: 'America/New_York' });
  await expect(page.getByRole('status')).toHaveText('Time zone saved');
  await picture(page, 'settings');
  await page.getByRole('button', { name: 'Back to week' }).click();
  await expect(page.locator('.week')).toBeVisible();
});

const GROUNDS = {
  earth: { dark: ['#1A1C21', 'rgb(26, 28, 33)'], light: ['#F2E9D8', 'rgb(242, 233, 216)'] },
  blue: { dark: ['#1D1D1F', 'rgb(29, 29, 31)'], light: ['#F5F5F7', 'rgb(245, 245, 247)'] },
} as const;
for (const palette of ['earth', 'blue'] as const) {
  for (const theme of ['dark', 'light'] as const) {
    test(`${palette} colors, ${theme}`, async ({ page }) => {
      const [hex, rgb] = GROUNDS[palette][theme];
      await show(page, { theme });
      await expect(page.locator('html')).toHaveAttribute('data-palette', 'obsidian');
      await page.getByRole('button', { name: 'Settings' }).click();
      await page.getByLabel('Colors').selectOption(palette);
      await page.reload();
      await expect(page.getByLabel('Colors')).toHaveValue(palette);
      await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', hex);
      await expect(page.locator('body')).toHaveCSS('background-color', rgb);
      await picture(page, `${palette}-settings-${theme}`);
      await page.getByRole('button', { name: 'Back to week' }).click();
      await picture(page, `${palette}-week-${theme}`);
      await page.locator('.row', { hasText: 'Threshold' }).locator('.open').click();
      await expect(page.locator('.change')).toBeVisible();
      await picture(page, `${palette}-changed-${theme}`);
    });
  }
}

test('a notification opens its week or workout', async ({ page }) => {
  await show(page, { path: `/#week%2F${plan.workouts[0]!.date}` });
  await expect(page.locator('.week')).toContainText('Autumn');
  await page.evaluate(() => { location.hash = '#workout%2Fzone'; });
  await expect(page.locator('.pane-detail').getByRole('heading', { name: 'Zones' })).toBeVisible();
});

test('send a workout to Garmin', async ({ page }) => {
  await show(page, { path: '/#workout%2Fzone' });
  let sent = 0;
  const garmin = { result: 'sent' as const, at: Date.now(), changed: false };
  await page.route('**/api/garmin', async (r) => {
    expect(r.request().postDataJSON()).toEqual({ key: 'zone' });
    sent++;
    await page.unroute('**/api/plan');
    await page.route('**/api/plan', (p) => p.fulfill({ json: { ...plan, workouts: plan.workouts.map((w) => (w.key === 'zone' ? { ...w, garmin } : w)) } }));
    await new Promise((done) => setTimeout(done, 300));
    await r.fulfill({ json: { result: 'sent' } });
  });
  const detail = page.locator('.pane-detail');
  await detail.getByRole('button', { name: 'Send to Garmin' }).click();
  await expect(detail.getByRole('button', { name: 'Sending…' })).toBeDisabled();
  await expect(detail).toContainText('Sent to Garmin today');
  await expect(detail.getByRole('button', { name: 'Send again' })).toBeEnabled();
  await expect(page.getByRole('status')).toContainText('It reaches your watch at its next sync');
  await picture(page, 'garmin-sent');
  expect(sent).toBe(1);
});

test('a workout changed after it was sent asks to be sent again', async ({ page }) => {
  const garmin = { result: 'sent' as const, at: Date.now() - 86_400_000, changed: true };
  await show(page, { data: { ...plan, workouts: plan.workouts.map((w) => ({ ...w, garmin })) }, path: '/#workout%2Fthreshold' });
  await expect(page.locator('.pane-detail')).toContainText('Your coach changed this after you sent it');
  await picture(page, 'garmin-changed');
});

test('copy and replace the calendar link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await show(page, { path: '/#settings' });
  await page.route('**/api/calendar', (r) => r.fulfill({ json: { path: r.request().postDataJSON().replace ? '/calendar/new.ics' : '/calendar/old.ics' } }));
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('status')).toHaveText('Link copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('http://localhost:8798/calendar/old.ics');
  await page.getByRole('button', { name: 'Replace link' }).click();
  await page.getByRole('button', { name: 'Replace and stop the old link' }).click();
  await expect(page.getByRole('status')).toContainText('The old one no longer works');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('http://localhost:8798/calendar/new.ics');
  await picture(page, 'calendar');
});

test('weeks without a plan', async ({ page }) => {
  await show(page);
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByText('Your coach hasn’t published this week')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next week' })).toBeDisabled();
  await picture(page, 'empty');
  await page.getByRole('button', { name: 'This week' }).click();
  await expect(page.locator('.week')).toBeVisible();
});

for (const theme of ['dark', 'light']) {
  test(`month, ${theme}`, async ({ page, isMobile }) => {
    await show(page, { theme });
    await page.getByRole('button', { name: 'Month', exact: true }).click();
    const side = page.locator('.side');
    const zones = page.locator('.cell[aria-label*="Zones"]');
    await page.locator('.cell[aria-label*="Threshold"]').click();
    await expect(side).toContainText('5 × 1 km at 4:35');
    await expect(side.locator('.tag')).toHaveText('Changed');
    await picture(page, `month-${theme}`);
    await zones.click();
    await side.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(zones).toHaveAttribute('aria-label', /, done$/);
    await side.getByRole('button', { name: 'Open workout' }).click();
    await expect(page.locator('.pane-detail').getByRole('heading', { name: 'Zones' })).toBeVisible();
    if (isMobile) await page.getByRole('button', { name: 'Back to month' }).click();
    else await page.goBack();
    await expect(zones).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Week', exact: true }).click();
    await expect(page.locator('.week')).toBeVisible();
  });
}

test('earlier and later months', async ({ page }) => {
  await show(page, { path: '/#month' });
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.locator('.side')).toContainText('Your coach hasn’t published');
  await picture(page, 'month-empty');
  await page.getByRole('button', { name: 'This month' }).click();
  const back = page.getByRole('button', { name: 'Previous month' });
  while (await back.isEnabled()) await back.click();
  await expect(page.locator('.left')).toHaveText('1 workout');
  await expect(page.locator('.side')).toContainText('Autumn');
});

test('rejected login', async ({ page }) => {
  await show(page, { data: { ...plan, sync: { ...plan.sync, error: 'login', errorSince: Date.now() } } });
  await expect(page.getByRole('alert')).toContainText('Sub-x didn’t accept your sign-in');
  await picture(page, 'login-problem');
});

test('an old note in two languages keeps each line’s direction', async ({ page }) => {
  const threshold = plan.workouts.find((w) => w.key === 'threshold')!;
  const before = { ...threshold.change!.before!, notes: 'לשמור על 4:40\nEasy shoes' };
  await show(page, { data: { ...plan, workouts: [{ ...threshold, notes: '', change: { at: threshold.change!.at, before } }] }, path: '/#workout%2Fthreshold' });
  const lines = page.locator('.change dl', { hasText: 'Note' }).locator('dd').first().locator('p');
  await expect(lines.first()).toHaveCSS('direction', 'rtl');
  await expect(lines.last()).toHaveCSS('direction', 'ltr');
});

test('long names and notes wrap', async ({ page }) => {
  const long = 'אבגדהו'.repeat(30);
  await show(page, { data: { ...plan, workouts: plan.workouts.map((w) => ({ ...w, name: long, notes: `${long} ${'x'.repeat(200)}` })) }, path: '/#workout%2Fzone' });
  await expect(page.locator('.pane-detail').getByRole('button', { name: 'Done', exact: true })).toBeVisible();
});

test('notification settings', async ({ page }) => {
  await page.addInitScript(() => {
    let on: object | null = null;
    const subscription = { endpoint: 'https://fcm.googleapis.com/1', unsubscribe: async () => { on = null; return true; } };
    const registration = { getNotifications: async () => [], pushManager: { getSubscription: async () => on, subscribe: async () => (on = subscription) } };
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve(registration), getRegistration: async () => registration, register: async () => registration } });
    Object.defineProperty(window, 'Notification', { value: { permission: 'default', requestPermission: async () => 'granted' } });
    Object.defineProperty(window, 'PushManager', { value: class {} });
  });
  const calls: string[] = [];
  await page.route(/\/api\/push/, (r) => { calls.push(`${r.request().method()} ${new URL(r.request().url()).pathname}`); return r.fulfill({ json: { publicKey: 'x', sent: true } }); });
  await show(page, { path: '/#settings' });
  const toggle = page.getByLabel('Plan change notifications');
  await expect(toggle).not.toBeChecked();
  await expect(page.getByLabel('Check for changes')).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(page.getByText('At 07:00, 10:00, 13:00, 16:00 and 19:00. Never at night.')).toBeVisible();
  await page.getByRole('button', { name: 'Send a test notification' }).click();
  await expect(page.getByRole('status')).toContainText('Test sent');
  await picture(page, 'alerts');
  const saved = page.waitForRequest((r) => r.method() === 'PUT');
  await page.getByLabel('Check for changes').selectOption('h');
  expect((await saved).postDataJSON()).toEqual({ checks: 'h' });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  expect(calls).toEqual(['GET /api/push', 'POST /api/push', 'POST /api/push/test', 'DELETE /api/push']);
});
