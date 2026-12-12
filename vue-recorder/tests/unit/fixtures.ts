// Builds a small, valid workspace in a temp folder for unit tests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Workspace } from '../../src/workspace/workspace.ts';
import type { PagesFile, TestDef } from '../../src/schema/types.ts';

export const pages: PagesFile = {
  schemaVersion: '1.0', page: 'AddressPage', elements: {
    city: { kind: 'input', description: 'City', locators: [{ strategy: 'role', role: 'textbox', name: 'City', exact: true }], strength: 'strong', warnings: [] },
    state: { kind: 'kendo.dropdownlist', description: 'State', locators: [{ strategy: 'role', role: 'combobox', name: 'State', exact: true }, { strategy: 'testId', value: 'State', kendoWrapper: 'k-dropdownlist' }], strength: 'strong', warnings: [] },
    result: { kind: 'element', description: 'Result', locators: [{ strategy: 'testId', value: 'Result' }], strength: 'strong', warnings: [] },
  },
};

export const test1: TestDef = {
  schemaVersion: '1.0', id: 'address', name: 'Address',
  variables: { city: { fromData: 'city' }, secretNote: { fromEnv: 'NOTE_SECRET', secret: true } },
  data: { file: 'data/cities.csv', rowName: 'city' },
  steps: [
    { id: 's1', action: 'goto', url: '/samples/dropdownlist.html' },
    { id: 'g1', group: 'Address', steps: [
      { id: 's2', action: 'fill', element: 'AddressPage.city', value: '{{city}}' },
      { id: 's3', action: 'kendo.select', element: 'AddressPage.state', value: 'Texas' },
    ] },
    { id: 's4', action: 'assert', element: 'AddressPage.result', assert: { kind: 'containsText', expected: '{{city}}' } },
    { id: 's5', action: 'custom', custom: { module: 'custom/rules.ts', export: 'checkRule', args: { fee: 50 } } },
    { id: 's6', action: 'fill', element: 'AddressPage.city', value: '{{secretNote}}', disabled: true },
  ],
};

export function makeWorkspace(): Workspace {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vts-unit-'));
  const ws = Workspace.init(dir, { baseUrl: 'http://127.0.0.1:4510' });
  ws.savePages(pages);
  ws.writeData('cities.csv', 'city,state\nAustin,Texas\n');
  fs.writeFileSync(ws.p('custom', 'rules.ts'), 'export async function checkRule(ctx: any, args: any) { ctx.log(String(args.fee)); }\n');
  ws.saveTest(test1);
  return ws;
}
