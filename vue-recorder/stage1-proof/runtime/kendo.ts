// Kendo UI for jQuery adapters (Stage 1: DropDownList and Grid).
// DOM and ARIA facts used here were checked against Kendo UI for jQuery 2026.4.1111:
//  - DropDownList wrapper: span.k-dropdownlist[role=combobox][aria-controls=<listbox id>][aria-expanded]
//    with the original <input data-role="dropdownlist"> hidden inside it; shown value in .k-input-value-text
//  - Popup list: ul[role=listbox][id=<listbox id>] > li[role=option]
//  - Grid: div.k-grid; headers th[role=columnheader] inside .k-grid-header; rows [role=row] with
//    td[role=gridcell] inside .k-grid-content. (No role="grid" on the root in this version.)
//  - Quirk: after a rebind while open, the visible listbox can carry aria-hidden="true".
// Not yet verified against VUE's own Kendo version and markup.
import { expect, type Locator } from '@playwright/test';
import { StepError } from './step.ts';

const exactText = (s: string) => new RegExp(`^\\s*${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);

export const dropDownList = {
  async select(widget: Locator, value: string, controlName: string): Promise<void> {
    const page = widget.page();
    await expect(widget, `${controlName} dropdown is not visible`).toBeVisible();
    // Wait while Kendo is loading data for this widget (no fixed sleeps).
    await expect(widget).not.toHaveAttribute('aria-busy', 'true');
    const listboxId = await widget.getAttribute('aria-controls');
    if (!listboxId) throw new StepError(`"${controlName}" does not look like a Kendo dropdown (no aria-controls). The control may have changed type.`);
    const listbox = page.locator(`[id="${listboxId}"]`);
    // Open the list. A click during Kendo's close animation can be swallowed, so retry until open.
    await expect(async () => {
      if ((await widget.getAttribute('aria-expanded')) !== 'true') await widget.click();
      await expect(widget).toHaveAttribute('aria-expanded', 'true', { timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await expect(widget).not.toHaveAttribute('aria-busy', 'true');
    // Verified quirk: when data arrives while the popup is open, Kendo re-renders the list and leaves
    // aria-hidden="true" on the visible listbox. includeHidden + toBeVisible() checks real visibility instead.
    const option = listbox.getByRole('option', { name: value, exact: true, includeHidden: true });
    try {
      await expect(option).toBeVisible({ timeout: 10_000 });
    } catch {
      const shown = (await listbox.getByRole('option', { includeHidden: true }).allInnerTexts()).map((t) => t.trim()).filter(Boolean);
      await page.keyboard.press('Escape');
      throw new StepError(
        shown.length
          ? `The ${controlName} dropdown opened but has no option "${value}". Options shown: ${shown.slice(0, 15).join(', ')}${shown.length > 15 ? ', ...' : ''}. Likely cause: the test data does not match this environment.`
          : `The ${controlName} dropdown opened but its list is empty. Likely cause: the list did not load, or it depends on an earlier field.`,
      );
    }
    await option.click();
    await expect(widget).toHaveAttribute('aria-expanded', 'false');
    await expect(listbox).toBeHidden(); // wait for the close animation to finish
    await expect(widget.locator('.k-input-value-text'), `${controlName} should show "${value}"`).toHaveText(exactText(value));
  },

  async value(widget: Locator): Promise<string> {
    return (await widget.locator('.k-input-value-text').innerText()).trim();
  },
};

export interface RowKey { column: string; equals: string }

async function columnIndex(grid: Locator, column: string, controlName: string): Promise<number> {
  const headers = grid.locator('.k-grid-header [role="columnheader"]');
  await expect(headers.first(), `${controlName} grid headers`).toBeVisible();
  const titles = (await headers.allInnerTexts()).map((t) => t.trim());
  const idx = titles.indexOf(column);
  if (idx < 0) throw new StepError(`The ${controlName} grid has no column "${column}". Columns: ${titles.filter(Boolean).join(', ')}.`);
  return idx;
}

/** Waits until the grid has rendered its data rows (or an empty body), then finds the one row matching the key. */
async function findRow(grid: Locator, key: RowKey, controlName: string): Promise<Locator> {
  const page = grid.page();
  await expect(grid, `${controlName} grid is not visible`).toBeVisible();
  const idx = await columnIndex(grid, key.column, controlName);
  const rows = grid.locator('.k-grid-content [role="row"]');
  // The column index is resolved at run time from the header text, never stored.
  const row = rows.filter({ has: page.locator(`td[role="gridcell"]:nth-child(${idx + 1})`, { hasText: exactText(key.equals) }) });
  try {
    await expect(row).toHaveCount(1, { timeout: 10_000 });
  } catch {
    const n = await row.count();
    if (n > 1) throw new StepError(`${n} rows in the ${controlName} grid have ${key.column} = "${key.equals}". Use a column whose values are unique.`);
    const visible = await rows.locator(`td[role="gridcell"]:nth-child(${idx + 1})`).allInnerTexts();
    throw new StepError(
      `No row in the ${controlName} grid has ${key.column} = "${key.equals}". ` +
      (visible.length ? `${key.column} values on this page: ${visible.slice(0, 10).map((v) => v.trim()).join(', ')}${visible.length > 10 ? ', ...' : ''}. ` : 'The grid shows no rows. ') +
      'Likely cause: the data was not created, or the row is on another page of the grid.',
    );
  }
  return row;
}

export const grid = {
  async rowAction(gridLoc: Locator, key: RowKey, action: { cellAction: 'click' | 'clickButton'; column?: string | null; button?: string | null }, controlName: string): Promise<void> {
    const row = await findRow(gridLoc, key, controlName);
    if (action.cellAction === 'clickButton') {
      const scope = action.column
        ? row.locator(`td[role="gridcell"]:nth-child(${(await columnIndex(gridLoc, action.column, controlName)) + 1})`)
        : row;
      const btn = scope.getByRole('button', { name: action.button ?? '', exact: true });
      if ((await btn.count()) !== 1) throw new StepError(`The row where ${key.column} = "${key.equals}" has no single "${action.button}" button.`);
      await btn.click();
    } else {
      const col = action.column ?? key.column;
      await row.locator(`td[role="gridcell"]:nth-child(${(await columnIndex(gridLoc, col, controlName)) + 1})`).click();
    }
  },

  async expectRow(gridLoc: Locator, key: RowKey, controlName: string): Promise<void> {
    await findRow(gridLoc, key, controlName);
  },
};
