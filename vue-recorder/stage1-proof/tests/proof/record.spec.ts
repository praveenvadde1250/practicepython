// Stage 1 proof, part 1: RECORD.
// A Playwright script stands in for the tester: it performs real mouse and keyboard
// actions in the recording browser. The recorder must turn them into intent steps.
// The assertion steps added at the end stand in for the Stage 4 editor.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { Recorder, saveDefinition } from '../../recorder/recorder.ts';
import type { TestDef } from '../../schema/types.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const defDir = path.join(root, 'definitions');
const base = 'http://127.0.0.1:4510';
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;
const headless = process.env.HEADED !== '1';

// Tester stand-in: open a Kendo dropdown and click an option with the mouse.
// includeHidden: Kendo can leave aria-hidden on a visible list (see runtime/kendo.ts).
async function pickWithMouse(page: import('@playwright/test').Page, combo: string, option: string) {
  const widget = page.getByRole('combobox', { name: combo });
  await expect(async () => {
    if ((await widget.getAttribute('aria-expanded')) !== 'true') await widget.click();
    await expect(widget).toHaveAttribute('aria-expanded', 'true', { timeout: 1_000 });
  }).toPass();
  await page.getByRole('option', { name: option, exact: true, includeHidden: true }).click();
  await expect(widget).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('[id="' + (await widget.getAttribute('aria-controls')) + '"]')).toBeHidden();
}

test('record a Kendo DropDownList selection as one intent step', async () => {
  const rec = new Recorder({ pageName: 'AddressPage', baseUrl: base, headless, executablePath });
  const page = await rec.start(`${base}/samples/dropdownlist.html`);

  await page.getByLabel('City').click();
  await page.keyboard.type('Austin');
  // Open the Kendo dropdown and pick an option with the mouse, like a tester would.
  await pickWithMouse(page, 'State', 'Texas');

  // Pause: these selections must NOT be recorded.
  await rec.pause();
  await pickWithMouse(page, 'State', 'Ohio');
  await pickWithMouse(page, 'State', 'Texas');
  await rec.resume();

  await page.getByRole('button', { name: 'Save address' }).click();
  const { steps, elements } = await rec.stop();

  expect(steps.map((s) => s.action)).toEqual(['goto', 'fill', 'kendo.select', 'click']);
  expect(steps[0].url).toBe('/samples/dropdownlist.html'); // stored relative to the environment's base URL
  expect(steps[1]).toMatchObject({ value: 'Austin' });
  expect(steps[2]).toMatchObject({ action: 'kendo.select', value: 'Texas', element: 'AddressPage.state' });
  // Ranked, validated locators: role first, then the data-controlname on Kendo's hidden input.
  expect(elements.state.locators).toEqual([
    { strategy: 'role', role: 'combobox', name: 'State', exact: true },
    { strategy: 'testId', value: 'State', kendoWrapper: 'k-dropdownlist' },
  ]);
  expect(elements.state.strength).toBe('strong');
  // No raw clicks on popup items were stored.
  expect(JSON.stringify(steps)).not.toContain('Ohio');

  // Stand-in for the editor: add a check on the result text.
  elements.result = {
    kind: 'element', description: 'Save result', strength: 'strong', warnings: [],
    locators: [{ strategy: 'testId', value: 'Result' }],
  };
  steps.push({ id: 's5', action: 'assert', element: 'AddressPage.result', assert: { kind: 'text', expected: 'Saved: Austin, Texas' } });

  const def: TestDef = { schemaVersion: '1.0', id: 'address-select-state', name: 'Address: select Texas in State', steps };
  saveDefinition(defDir, def, { schemaVersion: '1.0', page: 'AddressPage', elements });
});

test('record a Kendo Grid row action as one intent step', async () => {
  test.skip(!fs.existsSync(path.join(root, 'vendor/kendo-eval/kendo.all.min.js')), 'Run npm run fetch-kendo-eval first');
  const rec = new Recorder({ pageName: 'LicensesPage', baseUrl: base, headless, executablePath });
  const page = await rec.start(`${base}/samples/grid.html`);

  const row = page.getByRole('row').filter({ has: page.getByRole('gridcell', { name: 'L-1002', exact: true }) });
  await row.getByRole('button', { name: 'View' }).click();
  await expect(page.getByTestId('LicenseDetail')).toHaveText('Viewing L-1002 (Pending)');
  const { steps, elements } = await rec.stop();

  expect(steps.map((s) => s.action)).toEqual(['goto', 'kendo.gridAction']);
  expect(steps[1]).toMatchObject({
    element: 'LicensesPage.licenses',
    row: { column: 'License No', equals: 'L-1002' },
    column: 'Actions', cellAction: 'clickButton', button: 'View',
  });
  // The sample grid has aria-label="Licenses", so label ranks above test ID (design rule 4).
  expect(elements.licenses.locators).toEqual([
    { strategy: 'label', text: 'Licenses', exact: true },
    { strategy: 'testId', value: 'LicensesGrid' },
    { strategy: 'css', css: '#licensesGrid' },
  ]);

  elements.licenseDetail = {
    kind: 'element', description: 'License detail', strength: 'strong', warnings: [],
    locators: [{ strategy: 'testId', value: 'LicenseDetail' }],
  };
  steps.push({ id: 's3', action: 'assert', element: 'LicensesPage.licenseDetail', assert: { kind: 'text', expected: 'Viewing L-1002 (Pending)' } });
  steps.push({ id: 's4', action: 'assert', element: 'LicensesPage.licenses', row: { column: 'Status', equals: 'Expired' }, assert: { kind: 'gridRowExists' } });

  const def: TestDef = { schemaVersion: '1.0', id: 'licenses-view-row', name: 'Licenses: view license L-1002', steps };
  saveDefinition(defDir, def, { schemaVersion: '1.0', page: 'LicensesPage', elements });
});
