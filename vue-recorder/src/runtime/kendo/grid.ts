// Kendo Grid. The located element is the div.k-grid (no role="grid" in Kendo 2026.4).
// Headers: .k-grid-header [role=columnheader]; rows: .k-grid-content [role=row]; cells: td[role=gridcell].
// Rows are found by column header text and a value, never by stored position.
import { expect, type Locator } from '@playwright/test';
import { StepError } from '../step.ts';
import { exactText } from './common.ts';

export interface RowKey { column: string; equals: string }

async function columnIndex(grid: Locator, column: string, controlName: string): Promise<number> {
  const headers = grid.locator('.k-grid-header [role="columnheader"]');
  await expect(headers.first(), `${controlName} grid headers`).toBeVisible();
  const titles = (await headers.allInnerTexts()).map((t) => t.trim());
  const idx = titles.indexOf(column);
  if (idx < 0) throw new StepError(`The ${controlName} grid has no column "${column}". Columns: ${titles.filter(Boolean).join(', ')}.`);
  return idx;
}

function dataRows(grid: Locator): Locator {
  return grid.locator('.k-grid-content [role="row"]');
}

function cellIn(row: Locator, idx: number): Locator {
  return row.locator(`td[role="gridcell"]:nth-child(${idx + 1})`);
}

async function waitLoaded(grid: Locator, controlName: string): Promise<void> {
  await expect(grid, `${controlName} grid is not visible`).toBeVisible();
  await expect(grid.locator('.k-loading-mask')).toHaveCount(0, { timeout: 30_000 });
}

async function findRow(grid: Locator, key: RowKey, controlName: string): Promise<Locator> {
  await waitLoaded(grid, controlName);
  const idx = await columnIndex(grid, key.column, controlName);
  const page = grid.page();
  const row = dataRows(grid).filter({ has: page.locator(`td[role="gridcell"]:nth-child(${idx + 1})`, { hasText: exactText(key.equals) }) });
  try {
    await expect(row).toHaveCount(1, { timeout: 10_000 });
  } catch {
    const n = await row.count();
    if (n > 1) throw new StepError(`${n} rows in the ${controlName} grid have ${key.column} = "${key.equals}". Use a column whose values are unique.`);
    const visible = (await cellIn(dataRows(grid), idx).allInnerTexts()).map((v) => v.trim());
    throw new StepError(
      `No row in the ${controlName} grid has ${key.column} = "${key.equals}". ` +
      (visible.length ? `${key.column} values on this page: ${visible.slice(0, 10).join(', ')}${visible.length > 10 ? ', ...' : ''}. ` : 'The grid shows no rows. ') +
      'Likely cause: the data was not created, or the row is on another page of the grid.',
    );
  }
  return row;
}

export const grid = {
  async rowAction(gridLoc: Locator, key: RowKey, action: { cellAction: 'click' | 'clickButton'; column?: string | null; button?: string | null }, controlName: string): Promise<void> {
    const row = await findRow(gridLoc, key, controlName);
    if (action.cellAction === 'clickButton') {
      const scope = action.column ? cellIn(row, await columnIndex(gridLoc, action.column, controlName)) : row;
      const btn = scope.getByRole('button', { name: action.button ?? '', exact: true });
      if ((await btn.count()) !== 1) throw new StepError(`The row where ${key.column} = "${key.equals}" has no single "${action.button}" button.`);
      await btn.click();
    } else {
      await cellIn(row, await columnIndex(gridLoc, action.column ?? key.column, controlName)).click();
    }
  },

  async expectRow(gridLoc: Locator, key: RowKey, controlName: string): Promise<void> {
    await findRow(gridLoc, key, controlName);
  },

  async expectCell(gridLoc: Locator, key: RowKey, column: string, expected: string, controlName: string): Promise<void> {
    const row = await findRow(gridLoc, key, controlName);
    const cell = cellIn(row, await columnIndex(gridLoc, column, controlName));
    try {
      await expect(cell).toHaveText(exactText(expected), { timeout: 10_000 });
    } catch {
      throw new StepError(`In the ${controlName} grid row where ${key.column} = "${key.equals}", ${column} is "${(await cell.innerText()).trim()}" but should be "${expected}".`);
    }
  },

  async expectRowCount(gridLoc: Locator, expected: number, controlName: string): Promise<void> {
    await waitLoaded(gridLoc, controlName);
    try {
      await expect(dataRows(gridLoc)).toHaveCount(expected, { timeout: 10_000 });
    } catch {
      throw new StepError(`The ${controlName} grid shows ${await dataRows(gridLoc).count()} rows on this page but should show ${expected}.`);
    }
  },
};
