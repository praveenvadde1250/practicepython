#!/usr/bin/env node
// VUE Test Studio command line.
//   node src/cli.ts start    [--workspace DIR] [--port N] [--no-open]
//   node src/cli.ts init     [--workspace DIR] [--base-url URL]
//   node src/cli.ts generate [--workspace DIR]
//   node src/cli.ts validate [--workspace DIR]
//   node src/cli.ts run      [--workspace DIR] [--env qa] [--test ID ...] [--rerun-failed] [--repeat N] [--headed]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Workspace } from './workspace/workspace.ts';
import { generateAll } from './codegen/generate.ts';
import { Run } from './runner/runner.ts';

const toolRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parse(argv: string[]): { cmd: string; flags: Record<string, string[]> } {
  const [cmd = 'start', ...rest] = argv;
  const flags: Record<string, string[]> = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith('--')) { (flags[key] ??= []).push(next); i++; } else (flags[key] ??= []).push('true');
  }
  return { cmd, flags };
}

const { cmd, flags } = parse(process.argv.slice(2));
const wsDir = path.resolve(flags.workspace?.[0] ?? process.env.VTS_WORKSPACE_DIR ?? path.join(toolRoot, 'workspace'));

async function main(): Promise<number> {
  switch (cmd) {
    case 'init': {
      const ws = Workspace.init(wsDir, { baseUrl: flags['base-url']?.[0] });
      console.log(`Workspace ready at ${ws.dir}`);
      return 0;
    }
    case 'generate': {
      const ws = new Workspace(wsDir);
      for (const f of generateAll(ws)) console.log('generated', path.relative(ws.dir, f));
      return 0;
    }
    case 'validate': {
      const problems = new Workspace(wsDir).validateAll();
      problems.forEach((p) => console.log(`${p.file}: ${p.message}`));
      console.log(problems.length ? `${problems.length} problem(s)` : 'No problems found');
      return problems.length ? 1 : 0;
    }
    case 'run': {
      const ws = new Workspace(wsDir);
      const run = new Run(ws, {
        env: flags.env?.[0], testIds: flags.test, rerunFailed: !!flags['rerun-failed'],
        repeat: flags.repeat ? Number(flags.repeat[0]) : undefined, headed: !!flags.headed,
        onEvent: (e) => { if (e.type === 'error') console.error(String(e.message)); },
        onOutput: (l) => console.log(l),
      });
      const s = await run.done;
      console.log(`\n${s.status.toUpperCase()}: ${s.passed} passed, ${s.failed} failed. Report: ${path.join(ws.dir, 'results', 'report', 'index.html')}`);
      return s.status === 'passed' ? 0 : 1;
    }
    case 'start': {
      const { startStudio } = await import('./server/server.ts');
      const ws = Workspace.init(wsDir);
      const port = Number(flags.port?.[0] ?? process.env.VTS_PORT ?? 4321);
      await startStudio({ ws, port, open: !flags['no-open'] });
      return -1; // keep running
    }
    default:
      console.log('Commands: start, init, generate, validate, run');
      return 1;
  }
}

main().then((code) => { if (code >= 0) process.exit(code); }).catch((e) => { console.error(e?.message ?? e); process.exit(1); });
