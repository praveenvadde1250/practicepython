// Kendo DatePicker. The located element is the visible input (role=combobox).
// Dates are typed in the project's date format; the calendar popup is not needed.
import { expect, type Locator } from '@playwright/test';
import { StepError } from '../step.ts';

export const datePicker = {
  async set(input: Locator, text: string, controlName: string): Promise<void> {
    await expect(input, `${controlName} date field is not visible`).toBeVisible();
    await input.fill(text);
    await input.press('Tab');
    // Read-only use of the Kendo widget API (jQuery variant): Kendo keeps rejected text in the box,
    // so ask the widget whether it parsed a date. Returns null when the API is not available.
    const accepted = await input.evaluate((el) => {
      const w = window as unknown as { kendo?: { widgetInstance?: (e: unknown) => { value?: () => unknown } | undefined }; jQuery?: (e: Element) => unknown };
      if (!w.kendo?.widgetInstance || !w.jQuery) return null;
      const widget = w.kendo.widgetInstance(w.jQuery(el));
      return widget && typeof widget.value === 'function' ? widget.value() !== null : null;
    });
    if (accepted === false) {
      throw new StepError(`The ${controlName} date field did not accept "${text}". Likely cause: the date is not in the format this field expects (check the date format in Settings) or it is not a real date.`);
    }
    try {
      await expect(input).toHaveValue(text, { timeout: 5_000 });
    } catch {
      const shown = await input.inputValue();
      throw new StepError(`The ${controlName} date field shows "${shown}" after typing "${text}". Likely cause: the date is not in the format this field expects (check the date format in Settings).`);
    }
  },

  async expectValue(input: Locator, expected: string): Promise<void> {
    await expect(input).toHaveValue(expected);
  },
};
