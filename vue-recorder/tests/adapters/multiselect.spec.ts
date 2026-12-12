// Kendo MultiSelect adapter against samples/multiselect.html (Kendo UI Core). Starts with "Auto" selected.
import { test, expect } from '@playwright/test';
import { multiSelect } from '../../src/runtime/kendo/index.ts';

test.beforeEach(async ({ page }) => { await page.goto('/samples/multiselect.html'); });

const lines = (page: import('@playwright/test').Page) => page.getByRole('combobox', { name: 'Lines of business', exact: true });

test('sets exactly the given values: removes others, adds missing', async ({ page }) => {
  await multiSelect.set(lines(page), ['Home', 'Life'], 'Lines of business');
  await multiSelect.expectValues(lines(page), ['Home', 'Life']);
  await page.getByRole('button', { name: 'Apply lines' }).click();
  await expect(page.getByTestId('LinesResult')).toHaveText('Lines: Home, Life');
});

test('keeps an existing value and adds one', async ({ page }) => {
  await multiSelect.set(lines(page), ['Auto', 'Health'], 'Lines of business');
  expect((await multiSelect.values(lines(page))).sort()).toEqual(['Auto', 'Health']);
});

test('can clear the selection', async ({ page }) => {
  await multiSelect.set(lines(page), [], 'Lines of business');
  await multiSelect.expectValues(lines(page), []);
});

test('works when located by data-controlname inside the Kendo wrapper', async ({ page }) => {
  const byId = page.locator('.k-multiselect').filter({ has: page.getByTestId('Lines') }).getByRole('combobox');
  await multiSelect.set(byId, ['Commercial'], 'Lines of business');
  await multiSelect.expectValues(byId, ['Commercial']);
});
