import { test, expect } from '@playwright/test';
import { validatePages, validateTest, validateProject, crossCheck } from '../../src/schema/validate.ts';
import { pages, test1 } from './fixtures.ts';

test('a valid test and page file pass', () => {
  expect(validateTest(test1)).toEqual([]);
  expect(validatePages(pages)).toEqual([]);
});

test('an unknown action is rejected with a readable message', () => {
  const bad = { ...test1, steps: [{ id: 'x', action: 'teleport' }] };
  const problems = validateTest(bad);
  expect(problems.map((p) => p.message).join(' ')).toContain('must be equal to one of the allowed values');
});

test('a click without a control is rejected', () => {
  expect(validateTest({ ...test1, steps: [{ id: 'x', action: 'click' }] }).length).toBeGreaterThan(0);
});

test('positional CSS and XPath locators are rejected', () => {
  for (const css of ['div > li:nth-child(3)', '/html/body/div[2]', 'tr:nth-of-type(2)']) {
    const p = structuredClone(pages);
    p.elements.city.locators = [{ strategy: 'css', css }];
    expect(validatePages(p).length, css).toBeGreaterThan(0);
  }
});

test('project needs at least one environment with an http(s) base URL', () => {
  expect(validateProject({ schemaVersion: '1.0', name: 'x', testIdAttribute: 'data-controlname', dateFormat: 'MM/dd/yyyy', defaultEnvironment: 'qa', environments: {} }).length).toBeGreaterThan(0);
  expect(validateProject({ schemaVersion: '1.0', name: 'x', testIdAttribute: 'data-controlname', dateFormat: 'MM/dd/yyyy', defaultEnvironment: 'qa', environments: { qa: { baseUrl: 'ftp://x' } } }).length).toBeGreaterThan(0);
});

test('cross-file checks: missing control, unknown variable, duplicate locator, typed secret', () => {
  const p = structuredClone(pages);
  p.elements.city2 = structuredClone(p.elements.city);
  const t = structuredClone(test1);
  t.steps.push({ id: 's9', action: 'click', element: 'AddressPage.nothing' }, { id: 's10', action: 'fill', element: 'AddressPage.city', value: '{{missing}}' });
  t.variables!.typed = { value: 'x', secret: true };
  const msgs = crossCheck([{ file: 't', test: t }], [p], () => ['city', 'state']).map((x) => x.message).join('\n');
  expect(msgs).toContain('use the same locator');
  expect(msgs).toContain('AddressPage.nothing, which does not exist');
  expect(msgs).toContain('{{missing}}, which is not a variable');
  expect(msgs).toContain('must come from an environment variable');
});
