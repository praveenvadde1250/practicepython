// Adapter tests: Kendo DropDownList against samples/dropdownlist.html (Kendo UI Core, Apache-2.0).
import { test, expect } from '@playwright/test';
import { dropDownList } from '../../runtime/kendo.ts';
import { StepError } from '../../runtime/step.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('/samples/dropdownlist.html');
});

test('selects an option by its text, located by role and name', async ({ page }) => {
  const state = page.getByRole('combobox', { name: 'State', exact: true });
  await dropDownList.select(state, 'Texas', 'State');
  expect(await dropDownList.value(state)).toBe('Texas');
  expect(await page.evaluate(() => (window as any).$('#State').data('kendoDropDownList').value())).toBe('Texas');
});

test('selects an option when located by data-controlname on the hidden input', async ({ page }) => {
  const state = page.locator('.k-dropdownlist').filter({ has: page.getByTestId('State') });
  await expect(state).toHaveCount(1);
  await dropDownList.select(state, 'New York', 'State');
  expect(await dropDownList.value(state)).toBe('New York');
});

test('changing the selection twice keeps the last value', async ({ page }) => {
  const state = page.getByRole('combobox', { name: 'State', exact: true });
  await dropDownList.select(state, 'Ohio', 'State');
  await dropDownList.select(state, 'Utah', 'State');
  expect(await dropDownList.value(state)).toBe('Utah');
});

test('a missing option fails with a plain-English message listing the options', async ({ page }) => {
  const state = page.getByRole('combobox', { name: 'State', exact: true });
  const err = await dropDownList.select(state, 'Atlantis', 'State').catch((e) => e);
  expect(err).toBeInstanceOf(StepError);
  expect(err.message).toContain('The State dropdown opened but has no option "Atlantis"');
  expect(err.message).toContain('Texas');
});
