// Builds ranked locator candidates for a recorded element and validates each one
// against the live page with real Playwright locators. Only candidates that resolve
// to exactly one element, and to the SAME element the tester touched, are kept.
import type { Locator, Page } from '@playwright/test';
import type { LocatorSpec, Strength } from '../schema/types.ts';

export interface ElementFacts {
  ref: string;
  tag: string;
  kind: string;
  testId: string | null;
  innerTestId: string | null;
  label: string | null;
  placeholder: string | null;
  text: string | null;
  id: string | null;
}

const KENDO_WRAPPER_CLASS: Record<string, string> = {
  'kendo.dropdownlist': 'k-dropdownlist',
};

/** Names or ids that look machine-generated: GUIDs, long digit runs, framework prefixes. */
export function looksGenerated(value: string): boolean {
  return /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(value)
    || /\d{5,}/.test(value)
    || /^(ext-|ember|ng-|react-|k-|_)/i.test(value);
}

export function toLocator(page: Page, spec: LocatorSpec): Locator {
  switch (spec.strategy) {
    case 'role': return page.getByRole(spec.role as Parameters<Page['getByRole']>[0], { name: spec.name, exact: true });
    case 'label': return page.getByLabel(spec.text, { exact: true });
    case 'testId':
      return spec.kendoWrapper
        ? page.locator(`.${spec.kendoWrapper}`).filter({ has: page.getByTestId(spec.value) })
        : page.getByTestId(spec.value);
    case 'placeholder': return page.getByPlaceholder(spec.text, { exact: true });
    case 'text': return page.getByText(spec.text, { exact: true });
    case 'css': return page.locator(spec.css);
  }
}

export function strengthOf(spec: LocatorSpec): Strength {
  if (spec.strategy === 'role' || spec.strategy === 'testId') return 'strong';
  if (spec.strategy === 'label' || spec.strategy === 'placeholder') return 'ok';
  return 'weak';
}

/** Parses the first line of an ARIA snapshot, e.g. `- combobox "State":`. */
export function parseAriaHead(snapshot: string): { role: string; name: string } | null {
  const first = snapshot.split('\n')[0] ?? '';
  const m = /^- ([a-z]+)(?: "((?:[^"\\]|\\.)*)")?/.exec(first);
  if (!m || !m[2]) return null;
  return { role: m[1], name: m[2].replace(/\\(.)/g, '$1') };
}

export interface RankedLocators {
  locators: LocatorSpec[];
  strength: Strength;
  warnings: string[];
  description: string;
}

export async function rankLocators(page: Page, facts: ElementFacts): Promise<RankedLocators> {
  const target = page.locator(`[data-vts-ref="${facts.ref}"]`);
  const warnings: string[] = [];
  const candidates: LocatorSpec[] = [];

  // Priority (design rule 4): role, label, test ID, placeholder, text, scoped CSS.
  try {
    const head = parseAriaHead(await target.ariaSnapshot({ timeout: 2000 }));
    if (head) candidates.push({ strategy: 'role', role: head.role, name: head.name, exact: true });
  } catch { /* element not in the accessibility tree */ }
  if (facts.label) candidates.push({ strategy: 'label', text: facts.label, exact: true });
  if (facts.testId) candidates.push({ strategy: 'testId', value: facts.testId });
  if (facts.innerTestId && KENDO_WRAPPER_CLASS[facts.kind]) {
    candidates.push({ strategy: 'testId', value: facts.innerTestId, kendoWrapper: KENDO_WRAPPER_CLASS[facts.kind] });
  }
  if (facts.placeholder) candidates.push({ strategy: 'placeholder', text: facts.placeholder, exact: true });
  if (facts.text) candidates.push({ strategy: 'text', text: facts.text, exact: true });
  if (facts.id && !looksGenerated(facts.id)) candidates.push({ strategy: 'css', css: `#${facts.id}` });

  const valid: LocatorSpec[] = [];
  for (const spec of candidates) {
    const loc = toLocator(page, spec);
    const count = await loc.count();
    if (count !== 1) continue;
    const same = await loc.evaluate((el, r) => el.getAttribute('data-vts-ref') === r, facts.ref).catch(() => false);
    if (!same) continue;
    valid.push(spec);
  }

  if (valid.length === 0) {
    warnings.push('No unique, stable locator found. Ask the developers to add a data-controlname attribute to this control.');
  }
  let strength: Strength = valid.length === 0 ? 'weak' : strengthOf(valid[0]);
  const primaryName = valid[0] ? ('name' in valid[0] ? valid[0].name : 'text' in valid[0] ? valid[0].text : 'value' in valid[0] ? valid[0].value : '') : '';
  if (primaryName && looksGenerated(primaryName)) {
    strength = 'weak';
    warnings.push(`The name "${primaryName}" looks auto-generated and may change between builds.`);
  }
  if (strength === 'weak' && valid.length) warnings.push('This control is identified only by a weak locator. Check it before saving.');
  const description = facts.label || (valid[0] && 'name' in valid[0] ? valid[0].name : null)
    || facts.testId || facts.innerTestId || facts.text || facts.placeholder || facts.tag;
  return { locators: valid, strength, warnings, description };
}
