// Kendo DropDownList. The located element is the visible wrapper span[role=combobox].
import { expect, type Locator } from '@playwright/test';
import { clickOption, exactText, listboxOf, loaded, notBusy, openList } from './common.ts';

export const dropDownList = {
  async select(widget: Locator, value: string, controlName: string): Promise<void> {
    await expect(widget, `${controlName} dropdown is not visible`).toBeVisible();
    await notBusy(widget);
    const listbox = await listboxOf(widget, controlName);
    await loaded(widget, listbox);
    await openList(widget, widget, listbox);
    await clickOption(widget, listbox, value, controlName);
    await expect(widget).toHaveAttribute('aria-expanded', 'false');
    await expect(listbox).toBeHidden();
    await expect(widget.locator('.k-input-value-text'), `${controlName} should show "${value}"`).toHaveText(exactText(value));
  },

  async value(widget: Locator): Promise<string> {
    return (await widget.locator('.k-input-value-text').innerText()).trim();
  },

  async expectValue(widget: Locator, expected: string): Promise<void> {
    await expect(widget.locator('.k-input-value-text')).toHaveText(exactText(expected));
  },
};
