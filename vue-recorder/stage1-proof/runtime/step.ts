// Runs one definition step as a Playwright test.step and turns failures into plain English.
import { test } from '@playwright/test';

/** An error whose message is already written for a tester. */
export class StepError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StepError';
  }
}

export interface StepInfo {
  no: number;          // 1-based position shown to the tester
  title: string;       // plain-English step name, e.g. Select "Texas" in State
  control?: string;    // e.g. State (Kendo dropdown) on AddressPage
}

export function explain(info: StepInfo, err: unknown): string {
  const e = err as Error;
  const raw = (e?.message ?? String(err)).split('\n')[0];
  let cause: string;
  if (e instanceof StepError) cause = e.message;
  else if (/strict mode violation/i.test(raw)) cause = `More than one control matched, so the test could not tell which one to use. ${raw}`;
  else if (/Timeout|timed out|waiting for/i.test(raw)) cause = 'The control did not appear in time. Likely cause: the page did not finish loading, a previous step did not complete, or the control was renamed.';
  else if (/expect\(/.test(raw) || /Expected/.test(e?.message ?? '')) cause = `The check did not match. ${(e?.message ?? '').replace(/\u001b\[[0-9;]*m/g, '').split('\n').filter(Boolean).slice(0, 4).join(' ')}`;
  else if (/net::|ERR_/.test(raw)) cause = `The page could not be opened (${raw}). Likely cause: wrong base URL or the environment is down.`;
  else cause = raw;
  const where = info.control ? ` Control: ${info.control}.` : '';
  return `Step ${info.no} "${info.title}" failed.${where} ${cause}`;
}

export async function step(info: StepInfo, body: () => Promise<void>): Promise<void> {
  await test.step(`${info.no}. ${info.title}`, async () => {
    try {
      await body();
    } catch (err) {
      const plain = new Error(explain(info, err));
      (plain as any).cause = err;
      throw plain;
    }
  });
}
