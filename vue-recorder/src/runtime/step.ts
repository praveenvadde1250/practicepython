// Runs one definition step as a Playwright test.step and turns failures into plain English.
import { test } from '@playwright/test';
import { redact } from './secrets.ts';

/** An error whose message is already written for a tester. */
export class StepError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StepError';
  }
}

export interface StepInfo {
  no: number;        // 1-based position shown to the tester
  title: string;     // plain-English step name
  control?: string;  // e.g. "State (Kendo dropdown) on AddressPage"
}

const stripAnsi = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, '');

export function explain(info: StepInfo, err: unknown): string {
  const e = err as Error;
  const full = stripAnsi(e?.message ?? String(err));
  const first = full.split('\n')[0];
  let cause: string;
  if (e instanceof StepError || e?.name === 'StepError') cause = e.message;
  else if (/strict mode violation/i.test(full)) {
    const n = /resolved to (\d+) elements/.exec(full)?.[1];
    cause = `${n ?? 'Several'} controls matched, so the test could not tell which one to use. Likely cause: the page now has a second control with the same name. Pick a stronger locator in the editor.`;
  } else if (/expect\(.*\)\.(toHave|toBe|toContain)/.test(full) || /Expected/.test(full)) {
    const expected = /Expected[^:\n]*:\s*(.*)/.exec(full)?.[1]?.trim();
    const received = /Received[^:\n]*:\s*(.*)/.exec(full)?.[1]?.trim();
    if (/element\(s\) not found|waiting for/.test(full) && !received) cause = 'The control was not found on the page, so the check could not run. Likely cause: the page did not load, or the control was renamed.';
    else cause = `The check did not match.${expected ? ` Expected: ${expected}.` : ''}${received ? ` Actual: ${received}.` : ''}`;
  } else if (/Timeout|timed out|waiting for/i.test(full)) {
    cause = 'The control did not appear or was not ready in time. Likely cause: the page did not finish loading, a previous step did not complete, or the control was renamed.';
  } else if (/net::|ERR_/.test(full)) {
    cause = `The page could not be opened (${first}). Likely cause: wrong base URL or the environment is down.`;
  } else cause = first;
  const where = info.control ? ` Control: ${info.control}.` : '';
  return redact(`Step ${info.no} "${info.title}" failed.${where} ${cause}`);
}

export async function step(info: StepInfo, body: () => Promise<void>): Promise<void> {
  await test.step(redact(`${info.no}. ${info.title}`), async () => {
    try {
      await body();
    } catch (err) {
      const plain = new StepError(explain(info, err));
      (plain as Error & { cause?: unknown }).cause = err;
      throw plain;
    }
  });
}

export async function group(title: string, body: () => Promise<void>): Promise<void> {
  await test.step(redact(title), body);
}
