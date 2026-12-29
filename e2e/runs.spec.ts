import { expect, type Page, test } from '@playwright/test';
import type { Plan, Run } from '../src/shared/api.ts';
import { addDays, weekStart } from '../src/shared/dates.ts';
import { NOW, plan, raced, run, runs, sunday } from './plan.ts';
import { picture, problems, show, touch } from './show.ts';

const dateOf = (r: Run) => new Date((r.start + (r.offset ?? 0)) * 1000).toISOString().slice(0, 10);

/** Answers like the server. `fail` says how a request ends instead. */
async function serveRuns(page: Page, all = runs, fail: (n: number) => string | null = () => null) {
  const asked: string[] = [];
  await page.route(/\/api\/runs\?/, (r) => {
    const q = new URL(r.request().url()).searchParams;
    const [from, to] = [q.get('from')!, q.get('to')!];
    const problem = fail(asked.push(`${from} ${to}`));
    if (problem === 'offline') return r.abort('internetdisconnected');
    return r.fulfill({ json: problem ? { result: problem, runs: [] } : { result: 'ok', runs: all.filter((x) => dateOf(x) >= from && dateOf(x) < to) } });
  });
  return asked;
}
/** As if they had been loaded before. */
const savedRuns = (page: Page, all = runs, over: object = {}) => page.addInitScript((s) => { if (!localStorage.getItem('runs-v1')) localStorage.setItem('runs-v1', s); },
  JSON.stringify({ runs: all, imported: [], loadedFrom: addDays(sunday, -1200), checkedTo: addDays(sunday, 6), checkedAt: NOW, complete: true, ...over }));
const choose = (page: Page, name: string) => page.getByRole('group', { name: 'Show' }).getByRole('button', { name }).click();

test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'sideways scrolling').toBeLessThanOrEqual(0);
  expect(problems()).toEqual([]);
});

test('load all runs, and choose what the week shows', async ({ page }) => {
  await show(page);
  const asked = await serveRuns(page);
  await expect(page.getByRole('button', { name: 'Load all my runs' })).toHaveCount(0);
  await choose(page, 'Both');
  expect(asked).toEqual([]);
  await picture(page, 'runs-before');
  await page.getByRole('button', { name: 'Load all my runs' }).click();
  await expect(page.getByRole('status').last()).toHaveText('173 runs loaded');
  // Newest first, without gaps, and no further than a year without runs.
  expect(asked[0]!.split(' ')[1]! > asked[1]!.split(' ')[1]!).toBe(true);
  for (let i = 1; i < asked.length; i++) expect(asked[i]!.split(' ')[1]).toBe(asked[i - 1]!.split(' ')[0]);
  expect(asked.length).toBeLessThanOrEqual(7);

  await expect(page.locator('.left')).toHaveText('4 of 5 left · 3 runs');
  await expect(page.locator('.totals')).toHaveText(/^Load .* · About \d+ km planned · 23.4 km run$/);
  const row = page.locator('.row.ran', { hasText: 'Morning run' });
  await expect(row).toContainText('12.31 km · 1:02:10 · 5:03 per km · 152 bpm');
  await expect(row).toContainText('Performance 46');
  await expect(page.locator('.row.ran', { hasText: 'Run rest-two' })).not.toContainText('Performance');
  await expect(page.locator('.week')).not.toContainText('Rest');
  await picture(page, 'runs-both');

  await choose(page, 'Garmin');
  await expect(page.locator('.left')).toHaveText('3 runs');
  await expect(page.locator('.totals')).toHaveText('23.4 km run');
  await expect(page.locator('.row')).toHaveCount(3);
  await expect(page.locator('.gone, .load', { hasText: /removed|Load/ })).toHaveCount(0);
  await expect(page.locator('.pane-detail')).toBeHidden();
  await picture(page, 'runs-garmin');

  // Remembered, and kept without a connection.
  await page.unroute('**/api/plan');
  await page.route('**/api/**', (r) => r.abort('internetdisconnected'));
  await page.reload();
  await expect(page.locator('.row.ran')).toHaveCount(3);
  await expect(page.getByRole('alert')).toContainText('You’re offline');
  problems().length = 0;
  await choose(page, 'Coach');
  await expect(page.locator('.row.ran')).toHaveCount(0);
  await expect(page.locator('.left')).toHaveText('4 of 5 left');
});

test('an interrupted load continues where it stopped', async ({ page }) => {
  await show(page);
  const asked = await serveRuns(page, runs, (n) => (n === 2 ? 'bot-check' : null));
  await choose(page, 'Garmin');
  await page.getByRole('button', { name: 'Load all my runs' }).click();
  await expect(page.getByRole('status').last()).toContainText('Continue in about an hour');
  await expect(page.locator('.loader')).toContainText('Loaded back to');
  await expect(page.locator('.row.ran')).toHaveCount(3);
  await picture(page, 'runs-interrupted');
  await page.getByRole('button', { name: 'Continue loading' }).click();
  await expect(page.getByRole('status').last()).toHaveText('173 runs loaded');
  expect(asked.filter((a) => a === asked[0])).toHaveLength(1);
  expect(asked).toContain(asked[1]);
});

test('a coach’s account is told that runs can’t be shown', async ({ page }) => {
  await show(page);
  await serveRuns(page, runs, () => 'several-runners');
  await choose(page, 'Garmin');
  await page.getByRole('button', { name: 'Load all my runs' }).click();
  await expect(page.getByRole('status').last()).toContainText('several runners');
});

test('new, changed and deleted runs are noticed', async ({ page }) => {
  await savedRuns(page, runs, { checkedAt: 0 });
  await page.addInitScript(() => localStorage.setItem('show-v1', '"garmin"'));
  const now = [run('new', 3, 5000, 330, 150), run('sunday', 0, 8120, 340, 141, { name: 'Renamed' })];
  const asked = await serveRuns(page, now);
  await show(page);
  await expect(page.locator('.row.ran')).toHaveCount(2);
  await expect(page.locator('.week')).toContainText('Renamed');
  await expect(page.locator('.week')).toContainText('Run new');
  expect(asked).toHaveLength(1);
  expect(asked[0]!.split(' ')[0]).toBe(addDays(sunday, 6 - 14));
});

test('nothing is asked for while only the coach’s plan shows', async ({ page }) => {
  await savedRuns(page, runs, { checkedAt: 0 });
  const asked = await serveRuns(page);
  await show(page);
  await page.getByRole('button', { name: 'Check for updates' }).click();
  await expect(page.getByRole('status')).toHaveText('No changes');
  expect(asked).toEqual([]);
});

test('import older runs', async ({ page }) => {
  await savedRuns(page);
  await show(page);
  await choose(page, 'Garmin');
  const earlier = page.getByRole('button', { name: 'Previous week' });
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  const back = page.getByRole('button', { name: 'Previous month' });
  while (await back.isEnabled()) await back.click();
  await picture(page, 'runs-earliest');
  await page.getByRole('button', { name: 'Add older runs' }).click();
  await expect(page.getByRole('heading', { name: 'Garmin runs' })).toBeInViewport();

  const sent: string[] = [];
  page.on('request', (r) => sent.push(r.url()));
  const pick = async (text: string) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Choose file' }).click();
    await (await chooser).setFiles({ name: 'Activities.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
  };
  await pick('not,a,garmin,file');
  await expect(page.locator('.field .error', { hasText: 'activity list' })).toBeVisible();
  await picture(page, 'import-problem');
  const old = addDays(sunday, -2000);
  // The last one is also in sub-x, a few seconds and meters apart.
  const csv = `Activity Type,Date,Title,Distance,Time,Avg HR\nRunning,${old} 07:00:00,"First, long ago",10.00,00:50:00,150\nWalking,${old} 09:00:00,Walk,2.00,00:30:00,90\nRunning,${addDays(sunday, 2)} 06:30:20,Copy,12.30,01:02:10,152\n`;
  await pick(csv);
  await expect(page.locator('.result').first()).toHaveText('2 runs added, 1 other activity skipped');
  await picture(page, 'import-done');
  await pick(csv);
  await expect(page.locator('.result').first()).toHaveText('0 runs added, 2 already here, 1 other activity skipped');
  expect(sent).toEqual([]);

  await page.getByRole('button', { name: 'Back to week' }).click();
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page.locator('.row.ran')).toHaveCount(3);
  await expect(page.locator('.week')).not.toContainText('Copy');
  await expect(earlier).toBeEnabled();
  await page.goto(`/#week%2F${old}`);
  await expect(page.locator('.week')).toContainText('First, long ago');
  await expect(earlier).toBeDisabled();
  await expect(page.locator('.week')).not.toContainText('Rest');
});

for (const theme of ['dark', 'light']) {
  test(`runs in the month, ${theme}`, async ({ page }) => {
    await savedRuns(page);
    await show(page, { theme });
    await choose(page, 'Both');
    await page.getByRole('button', { name: 'Month', exact: true }).click();
    await expect(page.locator('.left')).toContainText(/ done · \d+ runs/);
    const cell = page.locator('.cell[aria-label*="ran 15.3 km"]');
    await cell.click();
    await expect(page.locator('.side .pick.ran')).toHaveCount(2);
    await expect(page.locator('.side')).toContainText('Performance 46');
    await picture(page, `runs-month-${theme}`);
    await choose(page, 'Garmin');
    await expect(page.locator('.cell .profile')).toHaveCount(0);
    await picture(page, `runs-month-garmin-${theme}`);
  });
}

test('a notification about the plan shows the plan', async ({ page }) => {
  await savedRuns(page);
  await page.addInitScript(() => { if (!localStorage.getItem('show-v1')) localStorage.setItem('show-v1', '"garmin"'); });
  await show(page, { path: '/#workout%2Fzone' });
  await expect(page.locator('.pane-detail').getByRole('heading', { name: 'Zones' })).toBeVisible();
  await page.evaluate(() => { location.hash = ''; });
  await choose(page, 'Garmin');
  await page.goto(`/#week%2F${sunday}`);
  await expect(page.locator('.week')).toContainText('Zones');
  await expect(page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Both' })).toHaveAttribute('aria-pressed', 'true');
});

test('signing out asks whether the runs stay', async ({ page }) => {
  await savedRuns(page);
  await show(page, { path: '/#settings' });
  const dialog = page.getByRole('dialog', { name: 'Keep your runs on this device?' });
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await expect(dialog.getByRole('button', { name: 'Sign out and keep them' })).toBeFocused();
  await picture(page, 'sign-out');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.settings')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await dialog.getByRole('button', { name: 'Sign out and remove them' }).click();
  await expect(page.getByRole('button', { name: /^Sign in with sub-x/ })).toBeVisible();
  expect(await page.evaluate(() => ['runs-v1', 'types-v1', 'kept-v1', 'plan-v1'].map((k) => localStorage.getItem(k)))).toEqual([null, null, null, null]);
});

test('enter and remove the heart rates', async ({ page }) => {
  let current: Plan = { ...plan, settings: { ...plan.settings, restingHeartRate: null, maxHeartRate: null } };
  await savedRuns(page);
  await show(page, { data: current });
  await page.route('**/api/plan', (r) => r.fulfill({ json: current }));
  await page.route('**/api/settings', (r) => { current = { ...current, settings: { ...current.settings, ...r.request().postDataJSON() } }; return r.fulfill({ json: { ok: true } }); });
  await choose(page, 'Garmin');
  const row = page.locator('.row.ran', { hasText: 'Morning run' });
  await expect(row).toContainText('Set your heart rates in Settings to see performance');
  await page.getByRole('button', { name: 'Performance' }).click();
  await page.getByRole('button', { name: 'Set heart rates' }).click();
  await page.getByLabel('Resting', { exact: true }).fill('50');
  await page.getByRole('button', { name: 'Save heart rates' }).click();
  await expect(page.locator('#heart-problem')).toContainText('Enter both');
  await picture(page, 'heart-problem');
  await page.getByLabel('Maximum', { exact: true }).fill('185');
  await page.getByRole('button', { name: 'Save heart rates' }).click();
  await expect(page.getByRole('status')).toHaveText('Heart rates saved');
  expect(current.settings).toMatchObject({ restingHeartRate: 50, maxHeartRate: 185 });
  await page.goto('/#');
  await expect(row).toContainText('Performance 46');
  await page.goto('/#settings');
  await page.getByLabel('Resting', { exact: true }).fill('');
  await page.getByLabel('Maximum', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Save heart rates' }).click();
  await expect(page.getByRole('status')).toHaveText('Heart rates removed');
  expect(current.settings).toMatchObject({ restingHeartRate: null, maxHeartRate: null });
});

const summary = (page: Page) => page.locator('.performance > .sum');
const count = async (page: Page) => Number(/(\d+) runs?/.exec((await summary(page).textContent())!)?.[1] ?? 0);
const labels = (page: Page) => page.locator('.graph text').allTextContents();

for (const theme of ['dark', 'light']) {
  test(`performance graph, ${theme}`, async ({ page }) => {
    await savedRuns(page);
    await show(page, { data: raced, theme });
    await page.getByRole('button', { name: 'Performance' }).click();
    await expect(page.getByRole('button', { name: '1 year' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.race-line')).toHaveCount(4);
    await expect(page.locator('.race-line.primary')).toHaveCount(2);
    await expect(page.locator('.trend')).not.toHaveCount(0);
    await picture(page, `performance-year-${theme}`);
    const year = await count(page);
    await page.getByRole('button', { name: 'All', exact: true }).click();
    expect(await count(page)).toBe(172);
    await picture(page, `performance-all-${theme}`);
    await page.getByRole('button', { name: '3 months' }).click();
    expect(await count(page)).toBeLessThan(year);
    await picture(page, `performance-months-${theme}`);
  });
}

test('zoom and pan the graph with buttons and keys', async ({ page }) => {
  await savedRuns(page);
  await show(page, { data: raced, path: '/#performance' });
  const text = async () => (await summary(page).textContent())!;
  const start = await text();
  await page.getByRole('button', { name: 'Earlier', exact: true }).click();
  const earlier = await text();
  expect(earlier).not.toBe(start);
  await page.getByRole('button', { name: 'Later', exact: true }).click();
  expect(await text()).toBe(start);
  const zoomIn = page.getByRole('button', { name: 'Zoom in' });
  while (await zoomIn.isEnabled()) await zoomIn.click();
  // Two weeks, with days below the graph.
  expect(await count(page)).toBeLessThanOrEqual(6);
  expect((await labels(page)).some((l) => /^\d+ [A-Z][a-z]+$/.test(l))).toBe(true);
  await picture(page, 'performance-closest');
  const zoomOut = page.getByRole('button', { name: 'Zoom out' });
  while (await zoomOut.isEnabled()) await zoomOut.click();
  expect(await count(page)).toBe(172);
  await expect(summary(page)).toContainText('4 races');
  await expect(page.getByRole('button', { name: 'Earlier', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '1 year' }).click();
  await page.locator('.graph').focus();
  await page.keyboard.press('ArrowLeft');
  const left = await text();
  expect(left).not.toBe(start);
  await page.keyboard.press('ArrowRight');
  expect(await text()).toBe(start);
  const year = await count(page);
  await page.keyboard.press('+');
  expect(await count(page)).toBeLessThan(year);
});

test('the trend can be turned off, and stays off', async ({ page }) => {
  await savedRuns(page);
  await show(page, { path: '/#performance' });
  const box = page.getByRole('checkbox', { name: '6-week trend' });
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(page.locator('.trend')).toHaveCount(0);
  await expect(page.locator('.dots')).toHaveCount(1);
  await page.reload();
  await expect(box).not.toBeChecked();
  await expect(page.locator('.trend')).toHaveCount(0);
  await box.check();
  await expect(page.locator('.trend')).not.toHaveCount(0);
});

test('weekly distance lies over the graph, fits the weeks in view, and can be turned off', async ({ page }) => {
  await savedRuns(page, [run('big', -100, 30_000, 330, 150), run('small-1', 0, 8000, 330, 150), run('small-2', 2, 12_500, 330, 150), run('unscored', 3, 4000, 330, null)]);
  await show(page, { path: '/#performance' });
  const box = page.getByRole('checkbox', { name: /^(Weekly|Monthly) distance$/ });
  const top = page.locator('.km-mark').last();
  await expect(box).toBeChecked();
  await expect(page.locator('.distance-line')).toHaveCount(1);
  await expect(top).toHaveText('30');
  await expect(summary(page)).toContainText('up to 30 km a week');
  await page.getByRole('button', { name: '3 months' }).click();
  await expect(top).toHaveText('24.5');
  await box.uncheck();
  await expect(page.locator('.distance-line, .km-mark')).toHaveCount(0);
  await expect(summary(page)).not.toContainText('km');
  await page.reload();
  await expect(box).not.toBeChecked();
  await expect(page.locator('.dots')).toHaveCount(1);
  await box.check();
  await expect(page.locator('.distance-line')).toHaveCount(1);
});

test('zooming out changes the distance from weeks to months, and back', async ({ page }) => {
  await savedRuns(page);
  await show(page, { path: '/#performance' });
  const box = (name: string) => page.getByRole('checkbox', { name });
  await page.getByRole('button', { name: '3 months' }).click();
  await expect(box('Weekly distance')).toBeChecked();
  await expect(summary(page)).toContainText('km a week');
  const zoomOut = page.getByRole('button', { name: 'Zoom out' });
  while (await zoomOut.isEnabled()) await zoomOut.click();
  await expect(box('Monthly distance')).toBeChecked();
  await expect(summary(page)).toContainText('km a month');
  await box('Monthly distance').uncheck();
  await page.getByRole('button', { name: '3 months' }).click();
  await expect(box('Weekly distance')).not.toBeChecked();
});

test('point at a week or month to see its exact distance', async ({ page, isMobile }) => {
  await savedRuns(page);
  await show(page, { data: raced, path: '/#performance' });
  await page.getByRole('button', { name: '3 months' }).click();
  const graph = page.locator('.graph');
  const [tip, line] = [page.locator('.distance-tip'), page.locator('.distance-line.on')];
  await expect(tip).toHaveCount(0);
  const at = async (share: number) => {
    const { width, height } = (await graph.boundingBox())!;
    const position = { x: 34 + (width - 74) * share, y: height * 0.6 };
    if (isMobile) await graph.tap({ position }); else await graph.hover({ position });
  };
  // The view ends three days after today, a Saturday. This is a day of its week.
  await at(1 - 5 / 91);
  await expect(tip).toContainText('23.43 km');
  await expect(tip).toContainText(/20\s?–\s?26 Dec 2026/);
  await expect(line).toHaveCount(1);
  await picture(page, 'performance-week-pointed');
  for (const share of [0.01, 0.5, 0.99]) {
    await at(share);
    if (share === 0.99) { await expect(tip).toHaveCount(0); continue; }
    const [g, t] = [(await graph.boundingBox())!, (await tip.boundingBox())!];
    expect(t.x).toBeGreaterThanOrEqual(g.x);
    expect(t.x + t.width).toBeLessThanOrEqual(g.x + g.width);
    expect(t.y).toBeGreaterThanOrEqual(g.y);
    expect(t.y + t.height).toBeLessThanOrEqual(g.y + g.height);
  }
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await at(0.5);
  await expect(tip).toHaveText(/^[\d.]+ km [A-Z][a-z]+ \d{4}$/);
  await picture(page, 'performance-month-pointed');
  await page.getByRole('checkbox', { name: 'Monthly distance' }).uncheck();
  await expect(tip).toHaveCount(0);
  if (isMobile) return;
  await page.getByRole('checkbox', { name: 'Monthly distance' }).check();
  await at(0.5);
  await expect(tip).toHaveCount(1);
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);
});

test('the histogram counts the full weeks in view', async ({ page }) => {
  // Weeks of 30, 10 and 25 km, the last without a score. The current week, with 8 km, isn't over.
  await savedRuns(page, [run('a', -98, 30_000, 330, 150), run('b', -14, 10_000, 330, 150), run('c', -7, 13_000, 330, null), run('d', -5, 12_000, 330, null), run('now', 0, 8000, 330, 150)]);
  await show(page, { path: '/#performance' });
  const bars = page.locator('.histogram li');
  const names = () => bars.evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')));
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.locator('.histogram .sum')).toHaveText('14 weeks · this week isn’t counted yet');
  expect(await names()).toEqual(['0 to 10 km: 11 weeks', '10 to 20 km: 1 week', '20 to 30 km: 1 week', '30 to 40 km: 1 week']);
  await page.getByRole('button', { name: '3 months' }).click();
  await expect(bars).toHaveCount(3);
  // It has its own place, whatever lies over the graph.
  await page.getByRole('checkbox', { name: 'Weekly distance' }).uncheck();
  await expect(bars).toHaveCount(3);
});

test('the histogram stays weekly when the graph shows months', async ({ page }) => {
  await savedRuns(page);
  await show(page, { data: raced, path: '/#performance' });
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Monthly distance' })).toBeChecked();
  const counts = (await page.locator('.histogram .column b').allTextContents()).map(Number);
  const total = Number(/^\d+/.exec((await page.locator('.histogram .sum').textContent())!)![0]);
  expect(counts.reduce((a, b) => a + b, 0)).toBe(total);
  expect(total).toBeGreaterThan(80);
  await page.locator('.histogram').scrollIntoViewIfNeeded();
  await picture(page, 'performance-histogram');
});

const typed = [
  ...Array.from({ length: 40 }, (_, i) => run(`easy-${i}`, -4 - i * 2, 10_000, 360, 140, { name: 'Running', maxHeartRate: i === 3 ? 184 : 155 })),
  ...Array.from({ length: 6 }, (_, i) => run(`tempo-${i}`, -5 - i * 7, 12_000, 310, 165, { name: 'Tempo 3/6/3', maxHeartRate: 180 })),
  run('last', -2, 10_000, 360, 140, { name: 'Running', maxHeartRate: 155 }),
];

test('types choose the dots and the trend, but not the distance', async ({ page }) => {
  await savedRuns(page, typed);
  await show(page, { path: '/#performance' });
  const chip = (name: RegExp | string) => page.getByRole('group', { name: 'Types of runs' }).getByRole('button', { name });
  const trend = () => page.locator('path.trend').evaluateAll((all) => all.map((p) => p.getAttribute('d')).join());
  const distance = () => page.locator('.distance-line').first().getAttribute('d');
  await expect(chip('All types')).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(/Tempo 6/)).toBeVisible();
  await expect(chip(/Zone 2 41/)).toBeVisible();
  const before = [await trend(), await distance(), await page.locator('.histogram').textContent()];
  await picture(page, 'performance-types');

  await chip(/Tempo/).click();
  expect(await count(page)).toBe(6);
  await expect(page.locator('.dots path')).toHaveCount(1);
  await expect(page.locator('.dots .tempo')).toHaveCount(1);
  await expect(page.locator('.about')).toContainText('Tempo 3/6/3');
  expect(await trend()).not.toBe(before[0]);
  expect(await distance()).toBe(before[1]);
  expect(await page.locator('.histogram').textContent()).toBe(before[2]);
  await expect(page.getByRole('button', { name: 'Later run' })).toBeDisabled();
  await picture(page, 'performance-types-tempo');

  await chip(/Zone 2/).click();
  expect(await count(page)).toBe(47);
  await chip(/Zone 2/).click();
  await chip(/Tempo/).click();
  await expect(chip('All types')).toHaveAttribute('aria-pressed', 'true');
  await chip(/Race/).click();
  await expect(page.locator('.graph .empty')).toBeVisible();
  await expect(page.locator('.about h2')).toHaveCount(0);
  await chip('All types').click();
  expect(await trend()).toBe(before[0]);
});

test('correct the type of a run', async ({ page }) => {
  await savedRuns(page, typed);
  await show(page, { path: '/#performance' });
  const sent: string[] = [];
  const type = page.getByRole('combobox', { name: 'Type of run' });
  const about = page.locator('.about');
  await expect(type).toHaveValue('easy');
  await expect(about).toContainText('From its distance, pace and heart rate');
  page.on('request', (r) => sent.push(r.url()));
  await type.selectOption('Race');
  await expect(about).toContainText('Chosen by you');
  await expect(page.locator('.dots .race')).toHaveCount(1);
  expect(sent).toEqual([]);
  await page.reload();
  await expect(type).toHaveValue('race');
  // A run stays when its new type isn't shown.
  await page.getByRole('button', { name: /^Race 1/ }).click();
  await type.selectOption('Long run');
  await expect(type).toHaveValue('long');
  await expect(page.locator('.dots path')).toHaveCount(0);
  await type.selectOption('Zone 2');
  await expect(about).toContainText('From its distance, pace and heart rate');
  expect(await page.evaluate(() => localStorage.getItem('types-v1'))).toBe('{}');
});

test('go on without an account after signing out', async ({ page }) => {
  await savedRuns(page);
  await show(page, { path: '/#settings' });
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await page.getByRole('button', { name: 'Sign out and keep them' }).click();
  const sent: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/')) sent.push(r.url()); });
  await page.getByRole('button', { name: 'Use them without an account' }).click();
  await expect(page.locator('.row.ran')).toHaveCount(3);
  await expect(page.locator('.week')).not.toContainText('Zones');
  await page.getByRole('button', { name: 'Races' }).click();
  await expect(page.locator('.races li')).toHaveCount(plan.races.length);
  await page.reload();
  await expect(page.locator('.races li')).toHaveCount(plan.races.length);
  // The heart rates came along too.
  await page.goto('/#performance');
  await expect(page.locator('.dots path').first()).toBeAttached();
  expect(sent).toEqual([]);
});

test('the types you chose go or stay with the runs', async ({ page }) => {
  await savedRuns(page, typed);
  await show(page, { path: '/#performance' });
  await page.getByRole('combobox', { name: 'Type of run' }).selectOption('Tempo');
  const types = () => page.evaluate(() => localStorage.getItem('types-v1'));
  expect(await types()).toBe('{"last":"tempo"}');
  await page.goto('/#settings');
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await page.getByRole('button', { name: 'Sign out and keep them' }).click();
  const kept = page.getByRole('region', { name: 'Runs on this device' });
  await expect(kept).toContainText('Your runs are still on this device');
  expect(await types()).toBe('{"last":"tempo"}');
  await picture(page, 'kept');
  await kept.getByRole('button', { name: 'Remove them' }).click();
  await kept.getByRole('button', { name: 'Yes, remove them' }).click();
  await expect(kept).toHaveCount(0);
  expect(await types()).toBeNull();
});

test('mouse: wheel, drag and hover', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a mouse');
  await savedRuns(page);
  await show(page, { data: raced, path: '/#performance' });
  const graph = (await page.locator('.graph').boundingBox())!;
  const [x, y] = [graph.x + graph.width * 0.6, graph.y + graph.height / 2];
  const year = await count(page);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -400);
  await expect.poll(() => count(page)).toBeLessThan(year);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  const near = await summary(page).textContent();
  await page.mouse.down();
  await page.mouse.move(x + 200, y, { steps: 5 });
  await page.mouse.up();
  await expect(summary(page)).not.toHaveText(near!);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 3000);
  await expect.poll(() => count(page)).toBe(172);
});

test('fingers: drag, pinch and scroll', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'needs a touch screen');
  await savedRuns(page);
  await show(page, { data: raced, path: '/#performance' });
  await page.setViewportSize({ width: 412, height: 600 });
  const box = (await page.locator('.graph').boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const start = await summary(page).textContent();
  await touch(page, [[{ x, y }], [{ x: x + 60, y }], [{ x: x + 140, y }]]);
  await expect(summary(page)).not.toHaveText(start!);
  const before = await count(page);
  await touch(page, [[{ x: x - 30, y }, { x: x + 30, y }], [{ x: x - 60, y }, { x: x + 60, y }], [{ x: x - 120, y }, { x: x + 120, y }]]);
  await expect.poll(() => count(page)).toBeLessThan(before / 2);
  expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
  // Up and down belongs to the page.
  const zoomed = await summary(page).textContent();
  await touch(page, [[{ x, y }], [{ x, y: y - 40 }], [{ x, y: y - 100 }], [{ x, y: y - 160 }]]);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(20);
  await expect(summary(page)).toHaveText(zoomed!);
});

test('tap a run or a race, and open its week', async ({ page, isMobile }) => {
  await savedRuns(page);
  await show(page, { data: raced, path: '/#performance' });
  const about = page.locator('.about');
  await expect(about).toContainText('Morning run');
  await expect(page.getByRole('button', { name: 'Later run' })).toBeDisabled();
  await page.getByRole('button', { name: 'Earlier run' }).click();
  await expect(about).toContainText('ריצת בוקר');
  await page.getByRole('button', { name: '3 months' }).click();
  // The race line of thirty days ago, away from the dots.
  const graph = page.locator('.graph');
  const box = (await graph.boundingBox())!;
  const line = await page.locator('.race-line').first().evaluate((l) => l.getBoundingClientRect().x);
  const at = { x: line - box.x, y: 30 };
  if (isMobile) await graph.tap({ position: at }); else await graph.click({ position: at });
  await expect(about).toContainText('Old race');
  await expect(about).toContainText('10 km');
  await picture(page, 'performance-race');
  await page.getByRole('button', { name: 'Open week' }).click();
  await expect(page.locator('.race')).toContainText('Old race');
  await expect(page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Both' })).toHaveAttribute('aria-pressed', 'true');
  const first = weekStart(addDays(sunday, -30), 0);
  await expect(page.locator('.top h1')).toContainText(String(Number(first.slice(8))));
});

test('long race names stay inside the graph', async ({ page }) => {
  await savedRuns(page);
  const races = [-300, -200, -199, -100, 3].map((d, i) => ({ id: `r${i}`, name: `${'מרתון ארוך מאוד '.repeat(4)}${i}`, date: addDays(sunday, d), distance: null, url: null, primary: i === 2 }));
  await show(page, { data: { ...plan, races }, path: '/#performance' });
  const graph = (await page.locator('.graph').boundingBox())!;
  const names = await Promise.all((await page.locator('.race-name').all()).map((n) => n.boundingBox()));
  expect(names.length).toBeGreaterThan(0);
  await expect(page.locator('.race-name.primary')).toHaveCount(1);
  names.sort((a, b) => a!.x - b!.x).forEach((n, i) => {
    expect(n!.x).toBeGreaterThanOrEqual(graph.x);
    expect(n!.x + n!.width).toBeLessThanOrEqual(graph.x + graph.width);
    if (i) expect(n!.x).toBeGreaterThanOrEqual(names[i - 1]!.x + names[i - 1]!.width);
  });
  await picture(page, 'performance-names');
});

test('empty graphs explain themselves', async ({ page }) => {
  await savedRuns(page, []);
  await show(page, { path: '/#performance' });
  await expect(page.getByRole('heading', { name: 'No scored runs yet' })).toBeVisible();
});

test('stays quick with 5,000 runs', async ({ page }) => {
  await savedRuns(page, Array.from({ length: 5000 }, (_, i) => run(`many-${i}`, -i, 8000 + (i % 9) * 1000, 300 + ((i * 53) % 60), 140 + ((i * 29) % 25))));
  await show(page, { data: raced, path: '/#performance' });
  await page.getByRole('button', { name: 'All', exact: true }).click();
  expect(await count(page)).toBe(5000);
  await picture(page, 'performance-many');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  // The app's own work. Time on the clock also has the painting, which depends on the graphics card and on what else the computer does.
  const worked = async () => (await cdp.send('Performance.getMetrics')).metrics
    .filter((m) => ['ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration'].includes(m.name)).reduce((sum, m) => sum + m.value * 1000, 0);
  const before = await worked();
  const clock = await page.evaluate(async () => {
    const graph = document.querySelector<HTMLElement>('.graph')!;
    const r = graph.getBoundingClientRect();
    let total = 0;
    for (let i = 0; i < 20; i++) {
      const start = performance.now();
      graph.dispatchEvent(new WheelEvent('wheel', { deltaY: i % 2 ? -60 : 60, clientX: r.x + r.width / 2, clientY: r.y + 50, cancelable: true, bubbles: true }));
      await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
      total += performance.now() - start;
    }
    return total / 20;
  });
  const average = (await worked() - before) / 20;
  console.log(`${test.info().project.name}: ${average.toFixed(1)} ms of work per step with 5,000 runs, ${clock.toFixed(1)} ms on the clock`);
  expect(average).toBeGreaterThan(0);
  // GitHub's computers need about 35.
  expect(average).toBeLessThan(70);
});

for (const palette of ['earth', 'blue']) for (const theme of ['dark', 'light']) {
  test(`runs in ${palette}, ${theme}`, async ({ page }) => {
    await page.addInitScript((p) => { localStorage.setItem('palette', p); localStorage.setItem('show-v1', '"both"'); }, palette);
    await savedRuns(page);
    await show(page, { data: raced, theme });
    await expect(page.locator('html')).toHaveAttribute('data-palette', palette);
    await picture(page, `runs-${palette}-${theme}`);
    await page.getByRole('button', { name: 'Performance' }).click();
    await expect(page.locator('.dots')).toHaveCount(1);
    await picture(page, `performance-${palette}-${theme}`);
  });
}
