// Kendo ComboBox adapter against samples/combobox.html (Kendo UI Core).
import { test, expect } from '@playwright/test';
import { comboBox } from '../../src/runtime/kendo/index.ts';
import { StepError } from '../../src/runtime/step.ts';

test.beforeEach(async ({ page }) => { await page.goto('/samples/combobox.html'); });

test('types to filter and picks the exact option', async ({ page }) => {
  const carrier = page.getByRole('combobox', { name: 'Carrier', exact: true });
  await comboBox.select(carrier, 'Acme Life', 'Carrier');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByTestId('CarrierResult')).toHaveText('Carrier: Acme Life');
});

test('works when located by data-controlname inside the Kendo wrapper', async ({ page }) => {
  const carrier = page.locator('.k-combobox').filter({ has: page.getByTestId('Carrier') }).getByRole('combobox');
  await comboBox.select(carrier, 'Gamma Life', 'Carrier');
  await comboBox.expectValue(carrier, 'Gamma Life');
});

test('an unknown carrier fails and lists what the filter showed', async ({ page }) => {
  const carrier = page.getByRole('combobox', { name: 'Carrier', exact: true });
  const err = await comboBox.select(carrier, 'Acme Nothing', 'Carrier').catch((e) => e);
  expect(err).toBeInstanceOf(StepError);
  expect(err.message).toMatch(/The Carrier list opened but (has no option "Acme Nothing"|is empty)/);
});
