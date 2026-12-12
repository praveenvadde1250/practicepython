// Tool self-tests: unit, Kendo adapter and end-to-end Studio tests.
import { defineConfig, devices } from '@playwright/test';

const executablePath = process.env.PW_CHROMIUM_PATH || undefined;
const chromium = { ...devices['Desktop Chrome'], testIdAttribute: 'data-controlname', launchOptions: { executablePath } };

export default defineConfig({
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: '../playwright-report' }]],
  outputDir: '../test-results',
  use: { baseURL: 'http://127.0.0.1:4510', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: {
    command: 'node scripts/serve-samples.ts 4510',
    cwd: '..',
    url: 'http://127.0.0.1:4510/samples/index.html',
    reuseExistingServer: true,
  },
  projects: [
    { name: 'unit', testDir: './unit' },
    { name: 'adapters', testDir: './adapters', use: chromium },
    { name: 'e2e', testDir: './e2e', use: { ...chromium, actionTimeout: 20_000 }, timeout: 900_000 },
  ],
});
