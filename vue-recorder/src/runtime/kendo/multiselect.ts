// Kendo MultiSelect. The located element is the visible input[role=combobox].
// Selected values are chips: [role=option] inside the wrapper's .k-chip-list.
import { expect, type Locator } from '@playwright/test';
import { StepError } from '../step.ts';
import { clickOption, isOpen, listboxOf, loaded, notBusy, openList, wrapperOf } from './common.ts';

function chips(input: Locator): Locator {
  return wrapperOf(input, 'k-multiselect').locator('.k-chip-list .k-chip');
}

async function current(input: Locator): Promise<string[]> {
  return (await chips(input).locator('.k-chip-label').allInnerTexts()).map((t) => t.trim());
}

export const multiSelect = {
  /** Makes the selection exactly `values` (removes others, adds missing), in that order. */
  async set(input: Locator, values: string[], controlName: string): Promise<void> {
    await expect(input, `${controlName} multi-select is not visible`).toBeVisible();
    await notBusy(input);
    const listbox = await listboxOf(input, controlName);
    await loaded(input, listbox);
    for (const v of await current(input)) {
      if (values.includes(v)) continue;
      const chip = chips(input).filter({ has: input.page().locator('.k-chip-label', { hasText: new RegExp(`^\\s*${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }) });
      await chip.locator('.k-chip-remove-action').click();
      await expect(chip).toHaveCount(0);
    }
    for (const v of values) {
      if ((await current(input)).includes(v)) continue;
      if (!(await isOpen(input, listbox))) await openList(input, input, listbox);
      await clickOption(input, listbox, v, controlName);
      await expect.poll(() => current(input), { message: `${controlName} should include "${v}"` }).toContain(v);
      // autoClose (the default) starts a close animation; a list that is still fading out looks open,
      // so let it finish before the next value. Lists with autoClose: false stay open, which is fine.
      await expect(listbox).toBeHidden({ timeout: 1_500 }).catch(() => undefined);
    }
    // Escape on a focused MultiSelect clears its values (verified), so close the list by blurring.
    if (await isOpen(input, listbox)) {
      await input.evaluate((el) => (el as HTMLElement).blur());
      await expect(listbox).toBeHidden();
    }
    const now = await current(input);
    if (now.length !== values.length || values.some((v) => !now.includes(v))) {
      throw new StepError(`The ${controlName} selection is ${now.join(', ') || '(empty)'} but should be ${values.join(', ')}.`);
    }
  },

  async expectValues(input: Locator, expected: string[]): Promise<void> {
    await expect.poll(() => current(input).then((v) => [...v].sort())).toEqual([...expected].sort());
  },

  values: current,
};
