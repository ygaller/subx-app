import { expect, type Page, test } from '@playwright/test';
import type { Plan } from '../src/shared/api.ts';
import { addDays, localDate } from '../src/shared/dates.ts';
import { plan, primaryDate, raced, raceList, sunday, TIME_ZONE } from './plan.ts';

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
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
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

test('threshold pace and load', async ({ page }) => {
  let current: Plan = plan;
  await show(page);
  await page.route('**/api/plan', (r) => r.fulfill({ json: current }));
  await page.route('**/api/settings', (r) => { current = { ...current, settings: { ...current.settings, ...r.request().postDataJSON() } }; return r.fulfill({ json: { ok: true } }); });
  const totals = page.locator('.totals');
  const row = page.locator('.row', { hasText: 'Zones' });
  await expect(totals).toHaveText(/^Load \d\d\.\d · About \d+ km$/);
  // 40 minutes in zone 3.
  await expect(row.locator('.load')).toHaveText('Load 5.0');
  const before = await totals.textContent();
  await row.locator('.tick').click();
  await expect(totals).toHaveText(before!);
  await row.locator('.open').click();
  await expect(page.locator('.pane-detail')).toContainText('Load 5.0');
  await page.goto('/#settings');

  const field = page.getByLabel('Threshold pace');
  await expect(field).toHaveValue('4:30');
  await field.fill('4:75');
  await field.press('Enter');
  await expect(page.locator('.field .error')).toContainText('such as 4:30');
  expect(current.settings.thresholdPace).toBe(270);
  await picture(page, 'threshold-problem');
  await field.fill('5:00');
  await field.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Threshold pace saved');
  expect(current.settings.thresholdPace).toBe(300);
  await expect(field).toHaveValue('5:00');
  await field.fill('');
  await field.blur();
  await expect(page.getByRole('status')).toHaveText('Threshold pace removed');
  expect(current.settings.thresholdPace).toBeNull();
  await page.goto('/#');
  await expect(totals).toHaveText(/^About \d+ km$/);
  const ask = 'Set threshold pace in Settings to see load';
  await expect(row.locator('.load')).toHaveText(ask);
  await picture(page, 'threshold-missing');
  await row.locator('.open').click();
  await expect(page.locator('.pane-detail')).toContainText(ask);
  await picture(page, 'threshold-missing-workout');
  await page.goto('/#month');
  await expect(page.locator('.side')).toContainText(ask);

  await page.goto('/#settings');
  const off = page.getByRole('checkbox', { name: 'Disable load' });
  await field.fill('4:75');
  await off.click();
  await expect(page.getByRole('status')).toHaveText('Load is off');
  expect(current.settings).toMatchObject({ thresholdPace: null, loadOff: true });
  await expect(off).toBeChecked();
  await expect(field).toBeDisabled();
  await expect(page.locator('.field .error')).toBeEmpty();
  await picture(page, 'load-off');
  await page.goto('/#');
  await expect(totals).toHaveText(/^About \d+ km$/);
  await expect(page.locator('.load')).toHaveCount(0);
  await expect(page.getByText(ask)).toHaveCount(0);
  await page.goto('/#settings');
  await off.click();
  await expect(page.getByRole('status')).toHaveText('Load is on');
  await expect(field).toBeEnabled();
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
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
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

/** Moves one finger from the middle of the screen, at the height of an element. `hold` runs before it is lifted. */
async function drag(page: Page, on: string, dx: number, dy = 0, { from, hold }: { from?: number; hold?: () => Promise<void> } = {}) {
  const box = (await page.locator(on).first().boundingBox())!;
  const [x, y] = [from ?? page.viewportSize()!.width / 2, box.y + box.height / 2];
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await touch('touchStart', [{ x, y }]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }]);
  await hold?.();
  await touch('touchEnd', []);
  await cdp.detach();
}

test('swipe between weeks', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'needs a touch screen');
  await show(page);
  const title = page.locator('.top h1');
  const now = (await title.textContent())!;
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

  // The finger starts on a workout, which must not open.
  await drag(page, '.row .open', -150, 10, { hold: async () => {
    expect((await page.locator('.week').boundingBox())!.x).toBeLessThan(-80);
    expect(await sideways()).toBeLessThanOrEqual(0);
    await picture(page, 'swiping');
  } });
  await expect(page.getByText('Your coach hasn’t published this week')).toBeVisible();
  await expect(title).not.toHaveText(now);
  expect(page.url()).not.toContain('workout');

  // There is no later week. Empty space below the text can be swiped too.
  const next = (await title.textContent())!;
  await drag(page, '.pane-list', -150);
  await page.waitForTimeout(300);
  await expect(title).toHaveText(next);
  await drag(page, '.pane-list', 150);
  await expect(title).toHaveText(now);
  await expect.poll(async () => (await page.locator('.week').boundingBox())!.x).toBe(0);

  // Not swipes: too short, scrolling, and the edge of the screen, which belongs to the phone's back gesture.
  await drag(page, '.row .open', -30, 0, { hold: () => page.waitForTimeout(200) });
  await drag(page, '.row .open', -70, -150);
  await drag(page, '.pane-list', 150, 0, { from: 8 });
  await page.waitForTimeout(300);
  await expect(title).toHaveText(now);

  // A tap still opens a workout, and going back returns to the same week.
  await page.locator('.row .open').first().tap();
  await expect(page.locator('.pane-detail')).toBeVisible();
});

test('a swipe far down the week brings its dates back into view', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'needs a touch screen');
  await page.setViewportSize({ width: 412, height: 480 });
  await show(page);
  await page.evaluate(() => scrollTo(0, 400));
  await drag(page, '.row:nth-of-type(4) .open', 150);
  await expect(page.locator('.top h1')).toBeInViewport();
});

test('swipe between months', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'needs a touch screen');
  await show(page, { path: '/#month' });
  const title = page.locator('.top h1');
  const now = (await title.textContent())!;
  await drag(page, '.grid', -150);
  await expect(page.locator('.side')).toContainText('Your coach hasn’t published');
  await drag(page, '.grid', 150);
  await expect(title).toHaveText(now);
  await drag(page, '.grid', 150);
  await expect(title).not.toHaveText(now);
  await expect(page.getByRole('button', { name: 'This month' })).toBeVisible();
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

/** A stand-in that keeps races, like the server. */
async function keepRaces(page: Page, start: Plan) {
  let races = start.races;
  const today = localDate(new Date(), TIME_ZONE);
  await page.route('**/api/plan', (r) => r.fulfill({ json: { ...start, races } }));
  await page.route('**/api/race-search', (r) => r.fulfill({ json: raceList }));
  await page.route('**/api/races/*', (r) => {
    const id = r.request().url().split('/').at(-1)!;
    const race = r.request().method() === 'PUT' ? { id, ...(r.request().postDataJSON() as Omit<Plan['races'][number], 'id'>) } : null;
    races = [...races.filter((x) => x.id !== id).map((x) => (race?.primary && race.date >= today && x.date >= today ? { ...x, primary: false } : x)), ...(race ? [race] : [])].sort((a, b) => a.date.localeCompare(b.date));
    return r.fulfill({ json: { ok: true } });
  });
  return () => races;
}

for (const theme of ['dark', 'light']) {
  test(`countdown and race days, ${theme}`, async ({ page, isMobile }) => {
    await show(page, { data: raced, theme });
    const countdown = page.locator('.countdown');
    await expect(countdown).toContainText('9 weeks to מרתון הדגמה');
    await expect(countdown).toContainText('42.2 km');
    await expect(page.locator('.race')).toContainText('City run');
    await expect(page.locator('.week > li')).toHaveCount(7);
    await picture(page, `race-week-list-${theme}`);
    const next = page.getByRole('button', { name: 'Next week' });
    await next.click();
    await expect(countdown).toContainText('8 weeks to');
    await expect(page.locator('.race')).toContainText('חצי מרתון הדגמה');
    await expect(page.getByText('Your coach hasn’t published this week')).toBeVisible();
    await picture(page, `race-next-week-${theme}`);
    while (await next.isEnabled()) await next.click();
    await expect(countdown).toContainText('Race week: מרתון הדגמה');
    await expect(page.locator('.race')).toContainText('מרתון הדגמה');
    await page.getByRole('button', { name: 'Month', exact: true }).click();
    const first = page.locator('.cell .weeks').first();
    await expect(first.locator(isMobile ? '.tiny' : '.full')).toBeVisible();
    await page.locator(`.cell[aria-label*="City run"]`).click();
    await expect(page.locator('.side')).toContainText('City run');
    await expect(page.locator('.cell[aria-label*="9 weeks to your primary race"]')).toHaveCount(1);
    await picture(page, `race-month-${theme}`);
    await page.locator('.side').getByRole('button', { name: 'Open races' }).click();
    await expect(page.locator('.races').first().locator('li').first()).toContainText('Primary');
    await expect(page.getByRole('heading', { name: 'Past races' })).toBeVisible();
    await expect(page.locator('.races').last().locator('li', { hasText: 'Old race' })).toContainText('Primary');
    await picture(page, `races-${theme}`);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.locator('.month')).toBeVisible();
  });
  test(`find and add a race, ${theme}`, async ({ page }) => {
    await show(page, { theme });
    const races = await keepRaces(page, plan);
    await page.getByRole('button', { name: 'Races' }).click();
    await expect(page.getByText('No upcoming races')).toBeVisible();
    await page.getByRole('button', { name: 'Add race' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Search by name').fill('marathon');
    await expect(dialog).toContainText('Showing 30 of 41');
    await picture(page, `race-search-${theme}`);
    await dialog.getByLabel('Search by name').fill('מרתון');
    await expect(dialog.locator('.found li')).toHaveCount(1);
    await dialog.getByRole('button', { name: /מרתון החוף/ }).click();
    await expect(dialog.getByLabel('Name')).toHaveValue('מרתון החוף');
    await expect(dialog.getByLabel('Primary race')).toBeChecked();
    await dialog.getByRole('button', { name: '21.1' }).click();
    await expect(dialog.getByLabel('Distance in km')).toHaveValue('21.1');
    await dialog.getByLabel('Name').fill('Coast half');
    await picture(page, `race-form-${theme}`);
    await dialog.getByRole('button', { name: 'Add race' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.races')).toContainText('Coast half');
    expect(races()).toMatchObject([{ name: 'Coast half', date: raceList.races[0]!.date, distance: 21.1, url: 'https://coast.example.com/', primary: true }]);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.locator('.countdown')).toContainText('Coast half');
  });
}

test('enter a race by hand after an empty search, edit it, and delete it', async ({ page }) => {
  await show(page, { data: raced, path: '/#races' });
  const races = await keepRaces(page, raced);
  await page.getByRole('button', { name: 'Add race' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Search by name').fill('Village 10k');
  await expect(dialog).toContainText('No upcoming race found');
  await dialog.getByRole('button', { name: 'Enter it myself' }).click();
  await expect(dialog.getByLabel('Name')).toHaveValue('Village 10k');
  await expect(dialog.getByLabel('Primary race')).not.toBeChecked();
  await dialog.getByLabel('Date').fill(primaryDate);
  await dialog.getByLabel('Link').fill('http://village.example.com');
  await dialog.getByLabel('Primary race').check();
  await expect(dialog).toContainText('Replaces מרתון הדגמה');
  await dialog.getByRole('button', { name: 'Add race' }).click();
  await expect(dialog.getByRole('alert')).toContainText('starts with https://');
  await picture(page, 'race-form-problem');
  await dialog.getByLabel('Link').fill('village.example.com');
  await dialog.getByRole('button', { name: 'Add race' }).click();
  await expect(dialog).toHaveCount(0);
  expect(races().filter((r) => r.primary)).toMatchObject([{ name: 'Old race' }, { name: 'Village 10k', distance: null, url: 'https://village.example.com' }]);

  await page.getByRole('button', { name: 'Edit Village 10k' }).click();
  await dialog.getByLabel('Distance in km').fill('10');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.races').first()).toContainText('10 km');
  await page.getByRole('button', { name: 'Edit Village 10k' }).click();
  await dialog.getByRole('button', { name: 'Delete race' }).click();
  await dialog.getByRole('button', { name: 'Yes, delete this race' }).click();
  await expect(dialog).toHaveCount(0);
  expect(races().map((r) => r.name)).not.toContain('Village 10k');
});

test('past races can be primary beside the upcoming one', async ({ page }) => {
  await show(page, { data: raced, path: '/#races' });
  const races = await keepRaces(page, raced);
  const primaries = () => races().filter((r) => r.primary).map((r) => r.name);
  await page.getByRole('button', { name: 'Add race' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Enter past races yourself');
  await dialog.getByRole('button', { name: 'Enter it myself' }).click();
  await dialog.getByLabel('Name').fill('First marathon');
  await dialog.getByLabel('Date').fill(addDays(sunday, -400));
  const box = dialog.getByLabel('Primary race');
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(dialog).toContainText('Past races can be primary too');
  await expect(dialog).not.toContainText('Replaces');
  await picture(page, 'race-form-past');
  await dialog.getByRole('button', { name: 'Add race' }).click();
  await expect(page.locator('.races').last().locator('li', { hasText: 'First marathon' })).toContainText('Primary');
  expect(primaries()).toEqual(['First marathon', 'Old race', 'מרתון הדגמה']);

  await page.getByRole('button', { name: 'Edit Old race' }).click();
  await dialog.getByLabel('Date').fill(addDays(sunday, 60));
  await expect(dialog).toContainText('Replaces מרתון הדגמה');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  expect(primaries()).toEqual(['First marathon', 'Old race']);
});

test('the month view shows that a past race was primary', async ({ page }) => {
  await show(page, { data: raced });
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  const cell = page.locator('.cell:not(.out)[aria-label*="Old race"]');
  await expect(async () => {
    if (!(await cell.count())) await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(cell).toHaveCount(1, { timeout: 500 });
  }).toPass();
  await cell.click();
  await expect(page.locator('.side')).toContainText('Primary race');
  await expect(page.locator('.cell .weeks', { hasText: 'Race week' })).toHaveCount(1);
  await picture(page, 'race-month-past');
});

test('a past week counts down to the primary race that came next', async ({ page }) => {
  const races = raced.races.map((r) => (r.id === 'race-past' ? { ...r, date: addDays(sunday, -5) } : r));
  await show(page, { data: { ...raced, races } });
  await expect(page.locator('.countdown')).toContainText('9 weeks to מרתון הדגמה');
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page.locator('.countdown')).toContainText('Race week: Old race');
});

test('a new race starts as primary only when it is upcoming', async ({ page }) => {
  await show(page, { path: '/#races' });
  await keepRaces(page, plan);
  await page.getByRole('button', { name: 'Add race' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Enter it myself' }).click();
  const box = dialog.getByLabel('Primary race');
  await expect(box).toBeChecked();
  await dialog.getByLabel('Date').fill(addDays(sunday, -30));
  await expect(box).not.toBeChecked();
  await dialog.getByLabel('Date').fill(primaryDate);
  await expect(box).toBeChecked();
  await box.uncheck();
  await dialog.getByLabel('Date').fill(addDays(sunday, 40));
  await expect(box).not.toBeChecked();
});

test('a race can be entered when the lists can’t be loaded', async ({ page }) => {
  await show(page, { path: '/#races' });
  const races = await keepRaces(page, plan);
  await page.route('**/api/race-search', (r) => r.fulfill({ json: { races: [], updated: { runpanel: null, rundida: null } } }));
  await page.getByRole('button', { name: 'Add race' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('couldn’t be loaded');
  await dialog.getByRole('button', { name: 'Enter it myself' }).click();
  await dialog.getByLabel('Name').fill('My race');
  await dialog.getByLabel('Date').fill(primaryDate);
  await dialog.getByRole('button', { name: 'Add race' }).click();
  await expect(page.locator('.races')).toContainText('My race');
  expect(races()).toHaveLength(1);
});

test('a plan saved before races existed still opens', async ({ page }) => {
  await show(page);
  await page.route('**/api/**', (r) => r.abort());
  await page.evaluate(() => {
    const { races: _, ...old } = JSON.parse(localStorage.getItem('plan-v1')!) as Record<string, unknown>;
    localStorage.setItem('plan-v1', JSON.stringify(old));
  });
  await page.reload();
  await expect(page.locator('.week')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('You’re offline');
  // Being offline is the point here. Anything else is still a problem.
  problems = problems.filter((p) => !p.includes('net::ERR_FAILED'));
});

test('long race names wrap', async ({ page }) => {
  const name = 'אבגדהו'.repeat(30);
  await show(page, { data: { ...raced, races: raced.races.map((r) => ({ ...r, name })) } });
  await expect(page.locator('.countdown')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Races' }).click();
  await expect(page.locator('.races').first()).toBeVisible();
});
