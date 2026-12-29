import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  workers: 4,
  timeout: 12_000,
  expect: { timeout: 4_000 },
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: 'http://localhost:8798', timezoneId: 'Asia/Jerusalem', trace: 'retain-on-failure' },
  webServer: { command: 'e2e/serve.sh', url: 'http://localhost:8798', timeout: 60_000, reuseExistingServer: false },
  projects: [
    { name: 'phone', testMatch: ['screens.spec.ts', 'runs.spec.ts', 'local.spec.ts'], use: { ...devices['Pixel 7'], serviceWorkers: 'block' } },
    { name: 'computer', testMatch: ['screens.spec.ts', 'runs.spec.ts', 'local.spec.ts'], use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 850 }, serviceWorkers: 'block' } },
    { name: 'server', testMatch: 'server.spec.ts', use: { ...devices['Pixel 7'] } },
    { name: 'separation', testMatch: 'separation.spec.ts' },
  ],
});
