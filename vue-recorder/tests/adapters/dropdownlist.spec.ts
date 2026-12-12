// Kendo DropDownList adapter against samples/dropdownlist.html (Kendo UI Core).
import { test, expect } from '@playwright/test';
import { dropDownList } from '../../src/runtime/kendo/index.ts';
import { StepError } from '../../src/runtime/step.ts';

test.beforeEach(async ({ page }) => { await page.goto('/samples/dropdownlist.html'); });

test('selects by text when located by role and name', async ({ page }) => {
  const state = page.getByRole('combobox', { name: 'State', exact: true });
  await dropDownList.select(state, 'Texas', 'State');
  expect(await dropDownList.value(state)).toBe('Texas');
  expect(await page.evaluate(() => (window as any).$('#State').data('kendoDropDownList').value())).toBe('Texas');
});

test('selects when located by data-controlname on the hidden input', async ({ page }) => {
  const state = page.locator('.k-dropdownlist').filter({ has: page.getByTestId('State') });
  await dropDownList.select(state, 'New York', 'State');
  await dropDownList.expectValue(state, 'New York');
});

test('changing the selection twice keeps the last value', async ({ page }) => {
  const state = page.getByRole('combobox', { name: 'State', exact: true });
  await dropDownList.select(state, 'Ohio', 'State');
  await dropDownList.select(state, 'Utah', 'State');
  expect(await dropDownList.value(state)).toBe('Utah');
});

test('cascading dropdown waits for data that depends on an earlier field', async ({ page }) => {
  await dropDownList.select(page.getByRole('combobox', { name: 'State', exact: true }), 'Texas', 'State');
  await dropDownList.select(page.getByRole('combobox', { name: 'County', exact: true }), 'Harris', 'County');
  await dropDownList.expectValue(page.getByRole('combobox', { name: 'County', exact: true }), 'Harris');
});

test('a missing option fails with a plain-English message listing the options', async ({ page }) => {
  const err = await dropDownList.select(page.getByRole('combobox', { name: 'State', exact: true }), 'Atlantis', 'State').catch((e) => e);
  expect(err).toBeInstanceOf(StepError);
  expect(err.message).toContain('The State list opened but has no option "Atlantis". Options shown: ');
  expect(err.message).toContain('Texas');
});
