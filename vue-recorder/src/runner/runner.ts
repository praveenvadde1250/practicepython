// Runs generated tests with Playwright's own runner and streams live step events.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAll } from '../codegen/generate.ts';
import { passwordVar, writeAtomic, type Workspace } from '../workspace/workspace.ts';

const toolRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PLAYWRIGHT_CLI = path.join(toolRoot, 'node_modules', '@playwright', 'test', 'cli.js');

export interface RunOptions {
  env?: string;              // environment key; default from project
  testIds?: string[];        // run only these tests (login test is added automatically)
  rerunFailed?: boolean;     // Playwright --last-failed
  repeat?: number;           // --repeat-each
  headed?: boolean;
  onEvent?: (e: RunEvent) => void;
  onOutput?: (line: string) => void;
}

export type RunEvent = Record<string, unknown> & { type: string };

export interface RunSummary {
  runId: string;
  env: string;
  startedAt: string;
  finishedAt: string;
  status: 'passed' | 'failed' | 'interrupted' | 'error';
  passed: number;
  failed: number;
  tests: Array<{ title: string; status: string; error?: string; durationMs?: number; steps: Array<{ title: string; ok: boolean; error?: string }>; attachments: Array<{ name: string; path: string }> }>;
  exitCode: number | null;
  errorMessage?: string;
}

export class Run {
  readonly id: string;
  readonly done: Promise<RunSummary>;
  private child?: ChildProcess;

  constructor(ws: Workspace, opts: RunOptions = {}) {
    this.id = new Date().toISOString().replace(/[:.]/g, '-');
    this.done = this.start(ws, opts);
  }

  stop(): void {
    this.child?.kill();
  }

  private async start(ws: Workspace, opts: RunOptions): Promise<RunSummary> {
    const startedAt = new Date().toISOString();
    const project = ws.loadProject();
    const env = opts.env ?? project.defaultEnvironment;
    const envCfg = project.environments[env];
    const summary: RunSummary = { runId: this.id, env, startedAt, finishedAt: startedAt, status: 'error', passed: 0, failed: 0, tests: [], exitCode: null };
    const emit = (e: RunEvent) => opts.onEvent?.(e);
    if (!envCfg) {
      summary.errorMessage = `Environment "${env}" is not set up. Add it in Settings.`;
      emit({ type: 'error', message: summary.errorMessage });
      return summary;
    }
    const problems = ws.validateAll();
    if (problems.length) {
      summary.errorMessage = `Fix these problems first:\n${problems.map((p) => `- ${p.file}: ${p.message}`).join('\n')}`;
      emit({ type: 'error', message: summary.errorMessage });
      return summary;
    }
    try {
      generateAll(ws);
    } catch (e) {
      summary.errorMessage = `Could not generate tests: ${(e as Error).message}`;
      emit({ type: 'error', message: summary.errorMessage });
      return summary;
    }

    const local = ws.readEnvLocal();
    const secretEnvNames = new Set<string>(['VTS_PASSWORD']);
    for (const t of ws.listTests()) for (const v of Object.values(t.variables ?? {})) if (v.secret && v.fromEnv) secretEnvNames.add(v.fromEnv);
    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      ...local,
      VTS_WORKSPACE: ws.dir,
      VTS_ENV: env,
      VTS_BASE_URL: envCfg.baseUrl.replace(/\/$/, ''),
      VTS_USERNAME: envCfg.username ?? '',
      VTS_PASSWORD: local[passwordVar(env)] ?? process.env[passwordVar(env)] ?? '',
      VTS_STORAGE_STATE: ws.p('.auth', `${env}.json`),
      VTS_SECRET_VARS: [...secretEnvNames].join(','),
      VTS_HEADED: opts.headed ? '1' : '0',
      FORCE_COLOR: '0',
    };

    const args = [PLAYWRIGHT_CLI, 'test', '-c', ws.p('generated', 'playwright.config.ts')];
    if (opts.rerunFailed) args.push('--last-failed');
    if (opts.repeat && opts.repeat > 1) args.push(`--repeat-each=${opts.repeat}`);
    if (opts.testIds?.length) {
      const ids = new Set(opts.testIds);
      if (project.loginTest) ids.add(project.loginTest);
      for (const id of ids) args.push(`tests/${id}\\.spec\\.ts$`);
    }

    emit({ type: 'runStart', runId: this.id, env });
    const tests = new Map<string, RunSummary['tests'][number]>();
    const exitCode = await new Promise<number | null>((resolve) => {
      const child = spawn(process.execPath, args, { cwd: ws.p('generated'), env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
      this.child = child;
      let buf = '';
      const onData = (chunk: Buffer) => {
        buf += chunk.toString('utf8');
        let i: number;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).replace(/\r$/, '');
          buf = buf.slice(i + 1);
          if (line.startsWith('@@VTS ')) {
            let ev: RunEvent;
            try { ev = JSON.parse(line.slice(6)); } catch { continue; }
            track(tests, ev);
            emit(ev);
          } else if (line.trim()) opts.onOutput?.(line);
        }
      };
      child.stdout!.on('data', onData);
      child.stderr!.on('data', (c: Buffer) => c.toString('utf8').split(/\r?\n/).filter(Boolean).forEach((l) => opts.onOutput?.(l)));
      child.on('error', (e) => { summary.errorMessage = e.message; resolve(null); });
      child.on('close', (code) => resolve(code));
    });

    summary.exitCode = exitCode;
    summary.finishedAt = new Date().toISOString();
    summary.tests = [...tests.values()];
    summary.passed = summary.tests.filter((t) => t.status === 'passed').length;
    summary.failed = summary.tests.filter((t) => t.status !== 'passed' && t.status !== 'skipped').length;
    summary.status = exitCode === 0 ? 'passed' : summary.tests.length ? 'failed' : 'error';
    if (summary.status === 'error' && !summary.errorMessage) summary.errorMessage = 'The test runner stopped before any test ran. See the log.';
    writeAtomic(ws.p('results', 'last-run.json'), JSON.stringify(summary, null, 2));
    emit({ type: 'runEnd', summary });
    return summary;
  }
}

function track(tests: Map<string, RunSummary['tests'][number]>, ev: RunEvent): void {
  const key = `${ev.testId}#${ev.repeat ?? 0}`;
  if (ev.type === 'testBegin') tests.set(key, { title: String(ev.title), status: 'running', steps: [], attachments: [] });
  const t = tests.get(key) ?? [...tests.values()].reverse().find((x) => x.status === 'running');
  if (!t) return;
  if (ev.type === 'stepEnd' && ev.depth === 0) t.steps.push({ title: String(ev.title), ok: !!ev.ok, error: ev.error as string | undefined });
  if (ev.type === 'stepEnd' && ev.depth === 1) t.steps.push({ title: String(ev.title), ok: !!ev.ok, error: ev.error as string | undefined });
  if (ev.type === 'testEnd') {
    t.status = String(ev.status);
    t.error = ev.error as string | undefined;
    t.durationMs = ev.durationMs as number;
    t.attachments = ((ev.attachments as Array<{ name: string; path: string }>) ?? []).map((a) => ({ name: a.name, path: a.path }));
  }
}

export function lastRun(ws: Workspace): RunSummary | null {
  const f = ws.p('results', 'last-run.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}
