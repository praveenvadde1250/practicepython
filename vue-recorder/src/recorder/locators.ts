// Builds ranked locator candidates for a recorded element and validates each one against the
// live page with real Playwright locators. A candidate is kept only if it resolves to exactly one
// element, and to the SAME element the tester touched. If the page changed before validation
// (for example a click that navigates), the in-page guesses are kept and flagged as unverified.
import type { Locator, Page } from '@playwright/test';
import type { ElementKind, LocatorSpec, Strength } from '../schema/types.ts';

export interface ElementFacts {
  ref: string;
  tag: string;
  kind: ElementKind;
  testId: string | null;
  innerTestId: string | null;
  wrapperClass: string | null;
  part: 'combobox' | null;
  label: string | null;
  placeholder: string | null;
  text: string | null;
  id: string | null;
  roleGuess: string | null;
  nameGuess: string | null;
}

/** Names or ids that look machine-generated: GUIDs, long digit runs, framework prefixes. */
export function looksGenerated(value: string): boolean {
  return /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(value)
    || /\d{5,}/.test(value)
    || /^(ext-|ember|ng-|react-|k-|_|mui-|ui-id-)/i.test(value);
}

export function toLocator(page: Page, spec: LocatorSpec): Locator {
  switch (spec.strategy) {
    case 'role': return page.getByRole(spec.role as Parameters<Page['getByRole']>[0], { name: spec.name, exact: true });
    case 'label': return page.getByLabel(spec.text, { exact: true });
    case 'testId': {
      if (!spec.kendoWrapper) return page.getByTestId(spec.value);
      const w = page.locator(`.${spec.kendoWrapper}`).filter({ has: page.getByTestId(spec.value) });
      return spec.part === 'combobox' ? w.getByRole('combobox') : w;
    }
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
  verified: boolean;
}

function candidates(facts: ElementFacts, head: { role: string; name: string } | null): LocatorSpec[] {
  const list: LocatorSpec[] = [];
  // Priority (design rule 4): role, label, test ID, placeholder, text, scoped CSS.
  if (head) list.push({ strategy: 'role', role: head.role, name: head.name, exact: true });
  if (facts.label) list.push({ strategy: 'label', text: facts.label, exact: true });
  if (facts.testId) list.push({ strategy: 'testId', value: facts.testId });
  if (facts.innerTestId && facts.wrapperClass) {
    list.push(facts.part
      ? { strategy: 'testId', value: facts.innerTestId, kendoWrapper: facts.wrapperClass, part: facts.part }
      : { strategy: 'testId', value: facts.innerTestId, kendoWrapper: facts.wrapperClass });
  }
  if (facts.placeholder) list.push({ strategy: 'placeholder', text: facts.placeholder, exact: true });
  if (facts.text && facts.text.length <= 80) list.push({ strategy: 'text', text: facts.text, exact: true });
  if (facts.id && !looksGenerated(facts.id) && /^[A-Za-z][\w-]*$/.test(facts.id)) list.push({ strategy: 'css', css: `#${facts.id}` });
  return list;
}

function nameOf(spec: LocatorSpec): string {
  return 'name' in spec ? spec.name : 'text' in spec ? spec.text : 'value' in spec ? spec.value : '';
}

function finish(facts: ElementFacts, locators: LocatorSpec[], verified: boolean): RankedLocators {
  const warnings: string[] = [];
  let strength: Strength = locators.length ? strengthOf(locators[0]) : 'weak';
  const primaryName = locators[0] ? nameOf(locators[0]) : '';
  if (primaryName && looksGenerated(primaryName)) {
    strength = 'weak';
    warnings.push(`The name "${primaryName}" looks auto-generated and may change between builds.`);
  }
  if (!locators.length) warnings.push('No unique, stable locator was found. Ask the developers to add a data-controlname attribute to this control.');
  else if (strength === 'weak') warnings.push('Only a weak locator (text or CSS) identifies this control. Check it before relying on it.');
  if (!verified) {
    if (strength === 'strong') strength = 'ok';
    warnings.push('The page changed before this locator could be checked. Run the test once to confirm it.');
  }
  const description = facts.label || facts.nameGuess || (locators[0] && 'name' in locators[0] ? locators[0].name : null)
    || facts.testId || facts.innerTestId || facts.text || facts.placeholder || facts.tag;
  return { locators, strength, warnings, description: description.slice(0, 80), verified };
}

export async function rankLocators(page: Page, facts: ElementFacts): Promise<RankedLocators> {
  const target = page.locator(`[data-vts-ref="${facts.ref}"]`);
  const attached = await target.count().catch(() => 0);
  if (attached !== 1) {
    const guess = facts.roleGuess && facts.nameGuess ? { role: facts.roleGuess, name: facts.nameGuess } : null;
    return finish(facts, candidates(facts, guess), false);
  }
  let head: { role: string; name: string } | null = null;
  try {
    head = parseAriaHead(await target.ariaSnapshot({ timeout: 2_000 }));
  } catch { /* not in the accessibility tree */ }
  const valid: LocatorSpec[] = [];
  for (const spec of candidates(facts, head)) {
    try {
      const loc = toLocator(page, spec);
      if ((await loc.count()) !== 1) continue;
      const same = await loc.evaluate((el, r) => el.getAttribute('data-vts-ref') === r, facts.ref);
      if (same) valid.push(spec);
    } catch {
      return finish(facts, valid.length ? valid : candidates(facts, head), false);
    }
  }
  return finish(facts, valid, true);
}
