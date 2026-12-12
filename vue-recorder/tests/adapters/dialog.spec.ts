// Kendo Window and Dialog adapter against samples/dialogs.html (Kendo UI Core).
import { test, expect } from '@playwright/test';
import { dialog } from '../../src/runtime/kendo/index.ts';
import { StepError } from '../../src/runtime/step.ts';

test.beforeEach(async ({ page }) => { await page.goto('/samples/dialogs.html'); });

test('clicks a button inside a Kendo Window found by its title', async ({ page }) => {
  await page.getByRole('button', { name: 'Show help' }).click();
  const win = page.getByRole('dialog', { name: 'Help' });
  await dialog.clickButton(win, 'Got it', 'Help');
  await dialog.expectClosed(win);
  await expect(page.getByTestId('SubmitResult')).toHaveText('Help closed');
});

test('closes a Kendo Window with its title-bar Close button', async ({ page }) => {
  await page.getByRole('button', { name: 'Show help' }).click();
  const win = page.getByRole('dialog', { name: 'Help' });
  await dialog.clickButton(win, 'Close', 'Help');
  await dialog.expectClosed(win);
});

test('clicks an action button of a Kendo Dialog', async ({ page }) => {
  await page.getByRole('button', { name: 'Submit application' }).click();
  const dlg = page.getByRole('dialog', { name: 'Confirm submission' });
  await dialog.expectOpen(dlg);
  await dialog.clickButton(dlg, 'Submit', 'Confirm submission');
  await expect(page.getByTestId('SubmitResult')).toHaveText('Application submitted');
});

test('works when located by data-controlname inside the window', async ({ page }) => {
  await page.getByRole('button', { name: 'Submit application' }).click();
  const dlg = page.locator('.k-window').filter({ has: page.getByTestId('ConfirmDialog') });
  await dialog.clickButton(dlg, 'Cancel', 'Confirm submission');
  await expect(page.getByTestId('SubmitResult')).toHaveText('Cancelled');
});

test('a missing button fails and lists the buttons', async ({ page }) => {
  await page.getByRole('button', { name: 'Submit application' }).click();
  const err = await dialog.clickButton(page.getByRole('dialog', { name: 'Confirm submission' }), 'Approve', 'Confirm submission').catch((e) => e);
  expect(err).toBeInstanceOf(StepError);
  expect(err.message).toContain('has no "Approve" button. Buttons: ');
  expect(err.message).toContain('Submit');
});
