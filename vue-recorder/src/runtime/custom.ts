// Contract for custom steps. A custom step is a function in custom/<name>.ts:
//   export async function myStep(ctx: StepContext, args: Record<string, unknown>): Promise<void>
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { redact } from './secrets.ts';

export interface StepContext {
  page: Page;
  vars: Record<string, string>;
  expect: typeof expect;
  log: (message: string) => void;
}

export function makeContext(page: Page, vars: Record<string, string>): StepContext {
  return { page, vars, expect, log: (m: string) => console.log(`[custom] ${redact(m)}`) };
}
