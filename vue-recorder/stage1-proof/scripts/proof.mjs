// Stage 1 proof runner: adapters -> record -> generate -> replay 10 times.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const run = (label, cmd, args) => {
  console.log(`\n=== ${label} ===`);
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) { console.error(`\n${label} FAILED`); process.exit(r.status ?? 1); }
};

run('1. Adapter tests', npx, ['playwright', 'test', '--project=adapters']);
run('2. Record', npx, ['playwright', 'test', '--project=record']);
run('3. Generate', process.execPath, ['codegen/cli.ts']);
run('4. Replay 10 consecutive times', npx, ['playwright', 'test', '--project=replay', '--repeat-each=10', '--workers=1']);
console.log('\nStage 1 proof passed. HTML report: npx playwright show-report');
