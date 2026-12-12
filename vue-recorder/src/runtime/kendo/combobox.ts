// Kendo ComboBox. The located element is the visible input[role=combobox].
import { expect, type Locator } from '@playwright/test';
import { clickOption, listboxOf, notBusy, openList, wrapperOf } from './common.ts';

export const comboBox = {
  async select(input: Locator, value: string, controlName: string): Promise<void> {
    await expect(input, `${controlName} combo box is not visible`).toBeVisible();
    await notBusy(input);
    const listbox = await listboxOf(input, controlName);
    // Type to filter (works for long and virtualised lists), then pick the exact option.
    await input.fill(value);
    const toggle = wrapperOf(input, 'k-combobox').locator('button.k-input-button');
    await openList(input, toggle);
    await clickOption(input, listbox, value, controlName);
    await expect(listbox).toBeHidden();
    await expect(input, `${controlName} should show "${value}"`).toHaveValue(value);
  },

  async expectValue(input: Locator, expected: string): Promise<void> {
    await expect(input).toHaveValue(expected);
  },
};
