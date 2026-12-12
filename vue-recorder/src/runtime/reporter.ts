// Live reporter: prints one machine-readable line per event (prefix "@@VTS ") for the Studio,
// plus a short human-readable line. Error text is already plain English (see step.ts) and redacted.
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult, TestStep } from '@playwright/test/reporter';
import { redact } from './secrets.ts';

const stripAnsi = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, '');

function emit(event: Record<string, unknown>): void {
  process.stdout.write(`@@VTS ${JSON.stringify(event)}\n`);
}

function ourStep(step: TestStep): boolean {
  return step.category === 'test.step';
}

export default class StudioReporter implements Reporter {
  private failed = 0;
  private passed = 0;

  onBegin(_config: FullConfig, suite: Suite): void {
    emit({ type: 'begin', total: suite.allTests().length });
  }

  onTestBegin(test: TestCase, result: TestResult): void {
    emit({ type: 'testBegin', testId: test.id, title: test.title, project: test.parent.project()?.name, file: test.location.file, retry: result.retry, repeat: result.repeatEachIndex });
  }

  onStepBegin(test: TestCase, _result: TestResult, step: TestStep): void {
    if (ourStep(step)) emit({ type: 'stepBegin', testId: test.id, title: step.title, depth: depth(step) });
  }

  onStepEnd(test: TestCase, _result: TestResult, step: TestStep): void {
    if (!ourStep(step)) return;
    emit({ type: 'stepEnd', testId: test.id, title: step.title, depth: depth(step), ok: !step.error, error: step.error ? firstLine(step.error.message) : undefined, durationMs: step.duration });
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    if (result.status === 'passed') this.passed++; else if (result.status !== 'skipped') this.failed++;
    const err = result.errors[0];
    emit({
      type: 'testEnd', testId: test.id, title: test.title, status: result.status, durationMs: result.duration,
      error: err ? firstLine(err.message ?? err.value ?? '') : undefined,
      attachments: result.attachments.filter((a) => a.path).map((a) => ({ name: a.name, path: a.path, contentType: a.contentType })),
      repeat: result.repeatEachIndex,
    });
    const icon = result.status === 'passed' ? 'PASS' : result.status === 'skipped' ? 'SKIP' : 'FAIL';
    console.log(`${icon}  ${test.title}${err ? `\n      ${firstLine(err.message ?? '')}` : ''}`);
  }

  onEnd(result: FullResult): void {
    emit({ type: 'end', status: result.status, passed: this.passed, failed: this.failed });
  }

  printsToStdio(): boolean {
    return true;
  }
}

function depth(step: TestStep): number {
  let d = 0;
  for (let p = step.parent; p; p = p.parent) if (p.category === 'test.step') d++;
  return d;
}

function firstLine(message: string): string {
  return redact(stripAnsi(message).split('\n').find((l) => l.trim()) ?? '').trim();
}
