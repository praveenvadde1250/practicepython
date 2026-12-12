// Validates definitions against the JSON Schemas, then checks cross-file rules
// (element references exist, no duplicate locators, no secrets in plain values).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import type { ErrorObject } from 'ajv';
import { flatSteps, type PagesFile, type ProjectFile, type TestDef } from './types.ts';

const schemaDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../schema');
const load = (f: string) => JSON.parse(fs.readFileSync(path.join(schemaDir, f), 'utf8'));

const ajv = new (Ajv2020 as unknown as typeof Ajv2020.default)({ allErrors: true, strict: false });
const vTest = ajv.compile(load('test.schema.json'));
const vPages = ajv.compile(load('pages.schema.json'));
const vProject = ajv.compile(load('project.schema.json'));

export interface Problem { file: string; message: string }

function explainAjv(file: string, errors: ErrorObject[] | null | undefined): Problem[] {
  return (errors ?? [])
    .filter((e) => !['if', 'oneOf', 'anyOf'].includes(e.keyword))
    .map((e) => ({ file, message: `${e.instancePath || '(root)'} ${e.message}${e.params && 'allowedValues' in e.params ? `: ${(e.params as any).allowedValues.join(', ')}` : ''}` }));
}

export function validateTest(t: unknown, file = 'test'): Problem[] {
  return vTest(t) ? [] : explainAjv(file, vTest.errors);
}
export function validatePages(p: unknown, file = 'pages'): Problem[] {
  return vPages(p) ? [] : explainAjv(file, vPages.errors);
}
export function validateProject(p: unknown, file = 'vue.project.json'): Problem[] {
  return vProject(p) ? [] : explainAjv(file, vProject.errors);
}

/** Rules a JSON Schema cannot express. */
export function crossCheck(tests: Array<{ file: string; test: TestDef }>, pages: PagesFile[], dataColumns: (file: string) => string[] | null): Problem[] {
  const problems: Problem[] = [];
  const byPage = new Map(pages.map((p) => [p.page, p]));
  for (const p of pages) {
    const seen = new Map<string, string>();
    for (const [name, el] of Object.entries(p.elements)) {
      if (!el.locators.length) continue;
      const key = JSON.stringify(el.locators[0]);
      if (seen.has(key)) problems.push({ file: `pages/${p.page}.pages.json`, message: `Elements "${seen.get(key)}" and "${name}" use the same locator. Remove one.` });
      seen.set(key, name);
    }
  }
  for (const { file, test } of tests) {
    const vars = test.variables ?? {};
    const cols = test.data ? dataColumns(test.data.file) : null;
    if (test.data && cols === null) problems.push({ file, message: `Data file ${test.data.file} was not found.` });
    for (const [name, v] of Object.entries(vars)) {
      if (v.fromData && !test.data) problems.push({ file, message: `Variable "${name}" reads column "${v.fromData}" but the test has no data file.` });
      if (v.fromData && cols && !cols.includes(v.fromData)) problems.push({ file, message: `Variable "${name}" reads column "${v.fromData}", which is not in ${test.data!.file}. Columns: ${cols.join(', ')}.` });
      if (v.secret && v.value !== undefined) problems.push({ file, message: `Secret variable "${name}" must come from an environment variable, not a typed value.` });
    }
    for (const s of flatSteps(test.steps)) {
      if (s.element) {
        const [pg, el] = s.element.split('.');
        if (!byPage.get(pg)?.elements[el]) problems.push({ file, message: `Step ${s.id} uses ${s.element}, which does not exist.` });
      }
      for (const text of [s.value, s.url, s.row?.equals, s.assert?.expected, ...(s.values ?? [])]) {
        for (const m of (text ?? '').matchAll(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g)) {
          if (!vars[m[1]] && !['baseUrl', 'username', 'password'].includes(m[1])) problems.push({ file, message: `Step ${s.id} uses {{${m[1]}}}, which is not a variable of this test.` });
        }
      }
    }
  }
  return problems;
}
