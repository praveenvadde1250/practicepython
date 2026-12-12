// Shared helpers for Kendo UI for jQuery adapters.
// Facts verified against Kendo UI for jQuery 2026.4.1111 (see docs/KENDO-NOTES.md).
import { expect, type Locator } from '@playwright/test';
import { StepError } from '../step.ts';

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const exactText = (s: string) => new RegExp(`^\\s*${escapeRegex(s)}\\s*$`);

/** The popup list that a combobox-role element controls (aria-controls). */
export async function listboxOf(combo: Locator, controlName: string): Promise<Locator> {
  const id = await combo.getAttribute('aria-controls');
  if (!id) throw new StepError(`"${controlName}" does not look like a Kendo list control (no aria-controls). The control may have changed type.`);
  return combo.page().locator(`[id="${id}"]`);
}

/** Waits while Kendo marks the control busy (loading data). Auto-wait, no sleeps. */
export async function notBusy(combo: Locator): Promise<void> {
  await expect(combo).not.toHaveAttribute('aria-busy', 'true');
}

/**
 * Waits for a Kendo list control's first data load. Verified: aria-busy is absent for ~100 ms after
 * page load, then "true" while a remote source loads, then "false". Pre-set values (chips, shown text)
 * appear only after that. Loaded = aria-busy="false" or the listbox has options. A control that never
 * loads on its own (autoBind: false) has neither, so after `grace` ms the wait gives up quietly.
 */
export async function loaded(combo: Locator, listbox: Locator, grace = 3_000): Promise<void> {
  const done = async () =>
    (await combo.getAttribute('aria-busy')) === 'false' || (await listbox.getByRole('option', { includeHidden: true }).count()) > 0;
  await expect.poll(done, { timeout: grace }).toBe(true).catch(() => undefined);
  await notBusy(combo);
}

/** True when the popup is open. Verified: on MultiSelect, aria-expanded can stay "false" while the list shows. */
export async function isOpen(combo: Locator, listbox?: Locator): Promise<boolean> {
  if ((await combo.getAttribute('aria-expanded')) === 'true') return true;
  return listbox ? await listbox.isVisible() : false;
}

/**
 * Opens a Kendo popup list. A click during Kendo's close animation can be swallowed, and a click on
 * an already-focused input may not open it, so attempts rotate: click, Alt+ArrowDown, ArrowDown.
 * "Open" means aria-expanded="true" or the listbox (aria-controls) is visible.
 */
export async function openList(combo: Locator, clickTarget: Locator = combo, listbox?: Locator): Promise<void> {
  const list = listbox ?? (await combo.getAttribute('aria-controls').then((id) => (id ? combo.page().locator(`[id="${id}"]`) : undefined)));
  let attempt = 0;
  await expect(async () => {
    await notBusy(combo);
    if (!(await isOpen(combo, list))) {
      const n = attempt++ % 3;
      if (n === 0) await clickTarget.click();
      else if (n === 1) await combo.press('Alt+ArrowDown');
      else await combo.press('ArrowDown');
    }
    await expect.poll(() => isOpen(combo, list), { timeout: 1_000 }).toBe(true);
  }).toPass({ timeout: 15_000 });
}

/**
 * Clicks the option with this exact text in a Kendo listbox.
 * Verified quirk: after a re-bind while open, Kendo can leave aria-hidden="true" on a visible list,
 * so options are matched with includeHidden and then checked for real visibility.
 */
export async function clickOption(combo: Locator, listbox: Locator, value: string, controlName: string): Promise<void> {
  await notBusy(combo);
  const option = listbox.getByRole('option', { name: value, exact: true, includeHidden: true });
  try {
    await expect(option).toBeVisible({ timeout: 10_000 });
  } catch {
    const shown = (await listbox.getByRole('option', { includeHidden: true }).allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    await combo.page().keyboard.press('Escape');
    throw new StepError(
      shown.length
        ? `The ${controlName} list opened but has no option "${value}". Options shown: ${shown.slice(0, 15).join(', ')}${shown.length > 15 ? ', ...' : ''}. Likely cause: the test data does not match this environment.`
        : `The ${controlName} list opened but is empty. Likely cause: the list did not load, or it depends on an earlier field.`,
    );
  }
  await option.click();
}

/** The nearest Kendo wrapper (span.k-<widget>) around an inner element. */
export function wrapperOf(inner: Locator, cssClass: string): Locator {
  return inner.locator(`xpath=ancestor-or-self::*[contains(concat(" ", normalize-space(@class), " "), " ${cssClass} ")][1]`);
}
