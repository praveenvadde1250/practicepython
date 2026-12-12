// Kendo Window and Dialog. The located element is the div.k-window[role=dialog], named by its title.
import { expect, type Locator } from '@playwright/test';
import { StepError } from '../step.ts';

export const dialog = {
  async clickButton(dlg: Locator, button: string, controlName: string): Promise<void> {
    await expect(dlg, `The "${controlName}" window is not open`).toBeVisible();
    const btn = dlg.getByRole('button', { name: button, exact: true });
    const n = await btn.count();
    if (n !== 1) {
      const names = (await dlg.getByRole('button').evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') || e.textContent || '').trim()))).filter(Boolean);
      throw new StepError(n === 0
        ? `The "${controlName}" window has no "${button}" button. Buttons: ${names.join(', ')}.`
        : `The "${controlName}" window has ${n} "${button}" buttons.`);
    }
    await btn.click();
  },

  async expectOpen(dlg: Locator): Promise<void> {
    await expect(dlg).toBeVisible();
  },

  async expectClosed(dlg: Locator): Promise<void> {
    await expect(dlg).toBeHidden();
  },
};
