// Kendo Grid adapter against samples/grid.html. Grid is commercial-only: the page loads a local,
// git-ignored evaluation copy (npm run fetch-kendo-eval). Without it these tests are skipped.
import { test, expect } from '@playwright/test';
import { grid } from '../../src/runtime/kendo/index.ts';
import { StepError } from '../../src/runtime/step.ts';
import { hasKendoEval } from './helpers.ts';

test.skip(!hasKendoEval, 'Kendo Grid needs vendor/kendo-eval/kendo.all.min.js. Run: npm run fetch-kendo-eval');
test.beforeEach(async ({ page }) => { await page.goto('/samples/grid.html'); });

test('clicks a button in the row found by column header and value', async ({ page }) => {
  await grid.rowAction(page.getByTestId('LicensesGrid'), { column: 'License No', equals: 'L-1003' }, { cellAction: 'clickButton', column: 'Actions', button: 'View' }, 'Licenses');
  await expect(page.getByTestId('LicenseDetail')).toHaveText('Viewing L-1003 (Active)');
});

test('checks a cell in a row', async ({ page }) => {
  await grid.expectCell(page.getByTestId('LicensesGrid'), { column: 'License No', equals: 'L-1002' }, 'Status', 'Pending', 'Licenses');
});

test('checks the row count', async ({ page }) => {
  await grid.expectRowCount(page.getByTestId('LicensesGrid'), 4, 'Licenses');
});

test('a wrong cell value fails with the actual value', async ({ page }) => {
  const err = await grid.expectCell(page.getByTestId('LicensesGrid'), { column: 'License No', equals: 'L-1002' }, 'Status', 'Active', 'Licenses').catch((e) => e);
  expect(err).toBeInstanceOf(StepError);
  expect(err.message).toContain('Status is "Pending" but should be "Active"');
});

test('a missing row fails with the values that are on the page', async ({ page }) => {
  const err = await grid.expectRow(page.getByTestId('LicensesGrid'), { column: 'License No', equals: 'L-9999' }, 'Licenses').catch((e) => e);
  expect(err.message).toContain('No row in the Licenses grid has License No = "L-9999"');
  expect(err.message).toContain('L-1001');
});

test('a non-unique key fails and says how many rows matched', async ({ page }) => {
  const err = await grid.expectRow(page.getByTestId('LicensesGrid'), { column: 'State', equals: 'Texas' }, 'Licenses').catch((e) => e);
  expect(err.message).toContain('2 rows in the Licenses grid have State = "Texas"');
});

test('an unknown column fails and lists the columns', async ({ page }) => {
  const err = await grid.expectRow(page.getByTestId('LicensesGrid'), { column: 'Policy', equals: 'x' }, 'Licenses').catch((e) => e);
  expect(err.message).toContain('has no column "Policy". Columns: License No, Producer, State, Status, Actions');
});
