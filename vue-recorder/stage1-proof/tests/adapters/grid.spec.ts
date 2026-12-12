// Adapter tests: Kendo Grid against samples/grid.html.
// Grid is commercial-only; the page loads a local, git-ignored evaluation copy (npm run fetch-kendo-eval).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { grid } from '../../runtime/kendo.ts';
import { StepError } from '../../runtime/step.ts';

const evalCopy = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../vendor/kendo-eval/kendo.all.min.js');
test.skip(!fs.existsSync(evalCopy), 'Kendo Grid needs vendor/kendo-eval/kendo.all.min.js. Run: npm run fetch-kendo-eval');

test.beforeEach(async ({ page }) => {
  await page.goto('/samples/grid.html');
});

test('clicks a button in the row found by column header and value', async ({ page }) => {
  const g = page.getByTestId('LicensesGrid');
  await grid.rowAction(g, { column: 'License No', equals: 'L-1003' }, { cellAction: 'clickButton', column: 'Actions', button: 'View' }, 'Licenses');
  await expect(page.getByTestId('LicenseDetail')).toHaveText('Viewing L-1003 (Active)');
});

test('finds a row by a non-first column', async ({ page }) => {
  const g = page.getByTestId('LicensesGrid');
  await grid.expectRow(g, { column: 'Producer', equals: 'Dan Fake' }, 'Licenses');
});

test('a missing row fails with the values that are on the page', async ({ page }) => {
  const g = page.getByTestId('LicensesGrid');
  const err = await grid.expectRow(g, { column: 'License No', equals: 'L-9999' }, 'Licenses').catch((e) => e);
  expect(err).toBeInstanceOf(StepError);
  expect(err.message).toContain('No row in the Licenses grid has License No = "L-9999"');
  expect(err.message).toContain('L-1001');
});

test('a non-unique key fails and says how many rows matched', async ({ page }) => {
  const g = page.getByTestId('LicensesGrid');
  const err = await grid.expectRow(g, { column: 'State', equals: 'Texas' }, 'Licenses').catch((e) => e);
  expect(err.message).toContain('2 rows in the Licenses grid have State = "Texas"');
});

test('an unknown column fails and lists the columns', async ({ page }) => {
  const g = page.getByTestId('LicensesGrid');
  const err = await grid.expectRow(g, { column: 'Policy', equals: 'x' }, 'Licenses').catch((e) => e);
  expect(err.message).toContain('has no column "Policy". Columns: License No, Producer, State, Status, Actions');
});
