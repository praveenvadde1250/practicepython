import { defineConfig, devices } from '@playwright/test';

// PW_CHROMIUM_PATH lets a locked-down machine (or this cloud sandbox) use an existing Chromium.
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: 'http://127.0.0.1:4510',
    testIdAttribute: 'data-controlname',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath },
  },
  webServer: {
    command: 'node scripts/serve.mjs',
    url: 'http://127.0.0.1:4510/samples/dropdownlist.html',
    reuseExistingServer: true,
  },
  projects: [
    { name: 'adapters', testDir: 'tests/adapters', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } } },
    { name: 'record', testDir: 'tests/proof', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } } },
    { name: 'replay', testDir: 'generated/tests', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } } },
  ],
});
