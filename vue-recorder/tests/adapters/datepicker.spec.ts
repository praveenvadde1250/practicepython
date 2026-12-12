// Kendo DatePicker adapter against samples/datepicker.html (Kendo UI Core, format MM/dd/yyyy).
import { test, expect } from '@playwright/test';
import { datePicker } from '../../src/runtime/kendo/index.ts';
import { StepError } from '../../src/runtime/step.ts';

test.beforeEach(async ({ page }) => { await page.goto('/samples/datepicker.html'); });

test('types a date in the configured format and the widget accepts it', async ({ page }) => {
  const d = page.getByRole('combobox', { name: 'Effective date', exact: true });
  await datePicker.set(d, '03/04/2027', 'Effective date');
  await page.getByRole('button', { name: 'Apply date' }).click();
  await expect(page.getByTestId('DateResult')).toHaveText('Effective: 2027-03-04');
});

test('works when located by data-controlname (on the visible input)', async ({ page }) => {
  const d = page.getByTestId('EffectiveDate');
  await datePicker.set(d, '12/31/2026', 'Effective date');
  await datePicker.expectValue(d, '12/31/2026');
});

test('a date in the wrong format fails with a plain-English reason', async ({ page }) => {
  const d = page.getByRole('combobox', { name: 'Effective date', exact: true });
  const err = await datePicker.set(d, '2027-13-45', 'Effective date').catch((e) => e);
  expect(err).toBeInstanceOf(StepError);
  expect(err.message).toContain('not in the format this field expects');
});
