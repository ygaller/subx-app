import { type Page, test } from '@playwright/test';
import type { Plan } from '../src/shared/api.ts';
import { NOW, plan } from './plan.ts';

let found: string[] = [];
/** What the page reported as an error since it was opened. */
export const problems = () => found;

export async function show(page: Page, { data = plan, theme = 'dark', path = '/' }: { data?: Plan; theme?: string; path?: string } = {}) {
  found = [];
  await page.clock.setFixedTime(NOW);
  page.on('console', (m) => m.type() === 'error' && found.push(m.text()));
  page.on('pageerror', (e) => found.push(e.message));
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
export const picture = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/pictures/${test.info().project.name}-${name}.png`, fullPage: test.info().project.name === 'phone' });

/** Fingers in each step, from touching to the last movement. Then all are lifted. */
export async function touch(page: Page, steps: { x: number; y: number }[][]) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
  for (const [i, points] of steps.entries()) await send(i ? 'touchMove' : 'touchStart', points);
  await send('touchEnd', []);
  await cdp.detach();
}
