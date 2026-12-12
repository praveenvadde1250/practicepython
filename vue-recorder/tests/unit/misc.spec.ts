import { test, expect } from '@playwright/test';
import { parseCsv, csvToRecords, toCsv } from '../../src/runtime/data.ts';
import { redact } from '../../src/runtime/secrets.ts';
import { explain, StepError } from '../../src/runtime/step.ts';
import { looksGenerated, parseAriaHead } from '../../src/recorder/locators.ts';
import { camel, pageNameFromUrl } from '../../src/recorder/recorder.ts';
import { makeWorkspace } from './fixtures.ts';

test('CSV: quotes, commas, newlines, escaped quotes, BOM, blank lines', () => {
  const text = '﻿name,note\r\n"Smith, Ann","said ""hi""\nthen left"\r\n\r\nBob,plain\n';
  expect(parseCsv(text)).toEqual([['name', 'note'], ['Smith, Ann', 'said "hi"\nthen left'], ['Bob', 'plain']]);
  const recs = csvToRecords(text);
  expect(recs[0].name).toBe('Smith, Ann');
  expect(csvToRecords(toCsv(recs, ['name', 'note']))).toEqual(recs);
  expect(() => parseCsv('a\n"unclosed')).toThrow('unclosed quote');
});

test('secrets are replaced in any text', () => {
  expect(redact('login with Demo#2026 failed for Demo#2026', ['Demo#2026'])).toBe('login with •••• failed for ••••');
});

test('failure explanations name the step, the control and a likely cause', () => {
  const info = { no: 7, title: 'Click Save', control: 'Save (button) on AddressPage' };
  expect(explain(info, new Error("locator.click: Timeout 30000ms exceeded.\nwaiting for getByRole('button')"))).toBe('Step 7 "Click Save" failed. Control: Save (button) on AddressPage. The control did not appear or was not ready in time. Likely cause: the page did not finish loading, a previous step did not complete, or the control was renamed.');
  expect(explain(info, new Error('strict mode violation: getByRole(...) resolved to 2 elements'))).toContain('2 controls matched');
  expect(explain(info, new StepError('The State list opened but has no option "X".'))).toContain('has no option "X"');
  expect(explain(info, new Error('expect(locator).toHaveText(expected) failed\n\nExpected: "A"\nReceived: "B"'))).toContain('Expected: "A". Actual: "B".');
});

test('locator helpers: generated-looking names, ARIA snapshot head', () => {
  expect(looksGenerated('a3f1c2d4-1111-2222-3333-444455556666')).toBe(true);
  expect(looksGenerated('ctl00_123456')).toBe(true);
  expect(looksGenerated('FirstName')).toBe(false);
  expect(parseAriaHead('- combobox "State":\n  - button "select"')).toEqual({ role: 'combobox', name: 'State' });
  expect(parseAriaHead('- generic')).toBeNull();
});

test('page and element names', () => {
  expect(pageNameFromUrl('https://qa.example.com/onboarding/applicant-details?id=4')).toBe('ApplicantDetailsPage');
  expect(pageNameFromUrl('https://qa.example.com/')).toBe('HomePage');
  expect(pageNameFromUrl('http://x/samples/demo-app/login.html')).toBe('LoginPage');
  expect(camel('Resident state')).toBe('residentState');
  expect(camel('2nd address')).toBe('el2ndAddress');
});

test('workspace: secrets file, test ids, invalid names refused', () => {
  const ws = makeWorkspace();
  ws.setSecret('VTS_QA_PASSWORD', 'p@ss "x"');
  ws.setSecret('VTS_QA_PASSWORD', 'second');
  expect(ws.readEnvLocal().VTS_QA_PASSWORD).toBe('second');
  expect(ws.uniqueTestId('Address')).toBe('address-2');
  expect(() => ws.loadTest('../etc/passwd')).toThrow('Invalid test id');
  expect(() => ws.readData('../x.csv')).toThrow('Invalid data file name');
  expect(() => ws.scaffoldCustom('rules', 'x')).toThrow('already exists');
  expect(ws.validateAll()).toEqual([]);
});
