// Everything generated code needs, imported from one place.
// Generated files import this module (never @playwright/test directly), so a workspace
// can live outside the tool folder and still use the tool's single Playwright install.
export { test, expect, defineConfig, devices } from '@playwright/test';
export type { Page, Locator, PlaywrightTestConfig } from '@playwright/test';
export { step, group, StepError, explain } from './step.ts';
export { loadData, parseCsv, csvToRecords } from './data.ts';
export { redact } from './secrets.ts';
export { makeContext, type StepContext } from './custom.ts';
export * as kendo from './kendo/index.ts';
export { escapeRegex } from './kendo/common.ts';
