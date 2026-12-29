import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import { NOW } from './plan.ts';
import { picture } from './show.ts';

const day = (back: number) => new Date(NOW - back * 86_400_000).toISOString().slice(0, 10);
const csv = (backs: number[]) => ['Activity Type,Date,Title,Distance,Time,Avg HR,Max HR',
  ...backs.map((b) => `Running,${day(b)} 07:00:00,Town Running,10.00,01:00:00,140,${b % 20 ? 155 : 184}`)].join('\n');
const every = Array.from({ length: 40 }, (_, i) => i * 2 + 1);
const file = (text: string, name = 'Activities.csv') => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

let asked: string[] = [];
let problems: string[] = [];
async function open(page: Page) {
  asked = [];
  problems = [];
  await page.clock.setFixedTime(NOW);
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('request', (r) => { if (/\/api\/|googleapis/.test(r.url())) asked.push(r.url()); });
  await page.goto('/');
}
async function start(page: Page) {
  await open(page);
  await page.getByRole('button', { name: /^Use my Garmin file/ }).click();
  await page.getByLabel('Garmin file').setInputFiles(file(csv(every)));
  await page.locator('.week').waitFor();
}
const settings = (page: Page) => page.getByRole('button', { name: 'Settings', exact: true }).click();
async function rates(page: Page) {
  await page.getByLabel('Resting').fill('50');
  await page.getByLabel('Maximum').fill('190');
  await page.getByRole('button', { name: 'Save heart rates' }).click();
  await expect(page.getByRole('status').last()).toHaveText('Heart rates saved');
}

test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'sideways scrolling').toBeLessThanOrEqual(0);
  // Nothing may leave the device.
  expect(asked).toEqual([]);
  expect(problems).toEqual([]);
});

test('start with a Garmin file, without an account', async ({ page }) => {
  await open(page);
  await picture(page, 'first-screen');
  await page.getByRole('button', { name: /^Sign in with sub-x/ }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
  await page.getByRole('button', { name: 'Other ways to start' }).click();
  await page.getByRole('button', { name: /^Use my Garmin file/ }).click();
  await picture(page, 'first-file');
  await page.getByLabel('Garmin file').setInputFiles(file('something else'));
  await expect(page.getByRole('alert').first()).toContainText('isn’t an activity list');
  expect(await page.evaluate(() => localStorage.getItem('local-v1'))).toBeNull();
  await page.getByLabel('Garmin file').setInputFiles(file(csv(every)));

  await expect(page.locator('.row.ran').first()).toContainText('10 km · 1:00:00 · 6:00 per km · 140 bpm');
  await expect(page.getByRole('group', { name: 'Show' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Check for updates' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Load all my runs' })).toHaveCount(0);
  await picture(page, 'local-week');
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page.locator('.km.ran').first()).toBeVisible();
  await picture(page, 'local-month');

  await page.getByRole('button', { name: 'Performance' }).click();
  await page.getByRole('button', { name: 'Set heart rates' }).or(page.locator('.performance .none .btn')).first().click();
  await rates(page);
  await picture(page, 'local-settings');
  for (const gone of ['Threshold pace', 'Calendar link', 'Sign out', 'Notifications']) await expect(page.getByText(gone, { exact: true })).toHaveCount(0);
  await page.goto('/#performance');
  await expect(page.locator('.dots path').first()).toBeAttached();
  await page.getByRole('combobox', { name: 'Type of run' }).selectOption('Tempo');
  await picture(page, 'local-performance');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Type of run' })).toHaveValue('tempo');
});

test('races without an account', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Races' }).click();
  for (const [name, back] of [['First', -20], ['Second', -40]] as const) {
    await page.getByRole('button', { name: 'Add race' }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel('Name').fill(name);
    await form.getByLabel('Date').fill(day(back));
    await form.getByLabel('Primary race').check();
    await form.getByRole('button', { name: 'Add race' }).click();
    await expect(page.locator('.races li', { hasText: name })).toContainText('Primary');
  }
  // One to count down to at most.
  await expect(page.locator('.races .tag')).toHaveCount(1);
  await page.reload();
  await page.getByRole('button', { name: 'Edit First' }).click();
  await page.getByRole('button', { name: 'Delete race' }).click();
  await page.getByRole('button', { name: 'Yes, delete this race' }).click();
  await expect(page.locator('.races li')).toHaveCount(1);
});

test('import again, back up, delete and restore', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Import runs' }).click();
  await page.getByLabel('Garmin file').setInputFiles(file(csv([0, ...every])));
  await expect(page.getByText('1 run added, 40 already here')).toBeVisible();
  await rates(page);
  await page.goto('/#performance');
  await page.getByRole('combobox', { name: 'Type of run' }).selectOption('Race');
  await page.goto('/#settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save a backup' }).click();
  const got = await download;
  expect(got.suggestedFilename()).toMatch(/^running-backup-\d{4}-\d\d-\d\d\.json$/);
  const text = await readFile((await got.path())!, 'utf8');
  const all = () => page.evaluate(() => ['runs-v1', 'types-v1', 'local-v1'].map((k) => localStorage.getItem(k)));
  const before = await all();

  await page.getByRole('button', { name: 'Delete my data' }).click();
  await expect(page.getByRole('button', { name: 'Keep my data' })).toBeFocused();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete my data' }).click();
  await page.getByRole('button', { name: /^Use my Garmin file/ }).or(page.getByRole('button', { name: 'Other ways to start' })).first().click();
  expect(await all()).toEqual([null, null, null]);
  await page.getByRole('button', { name: /^Use my Garmin file/ }).click();
  await page.getByLabel('Backup file').setInputFiles(file(text.slice(0, -9), 'b.json'));
  await expect(page.getByText('This isn’t a backup from this app')).toBeVisible();
  await page.getByLabel('Backup file').setInputFiles(file(text, 'b.json'));
  await page.locator('.week').waitFor();
  expect((await all()).map((v) => JSON.parse(v!))).toEqual(before.map((v) => JSON.parse(v!)));
});
