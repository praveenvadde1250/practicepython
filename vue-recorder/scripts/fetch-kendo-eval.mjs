// Downloads the commercial Kendo UI for jQuery package from npm into vendor/kendo-eval/
// for LOCAL EVALUATION ONLY (Grid is not in the free Kendo UI Core).
// vendor/kendo-eval/ is git-ignored. Never commit or redistribute these files.
// Replace with your organisation's licensed copy when available.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = '2026.4.1111';
const out = path.join(root, 'vendor', 'kendo-eval');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kendo-eval-'));

console.log(`Downloading @progress/kendo-ui@${version} for local evaluation...`);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
execFileSync(npm, ['pack', `@progress/kendo-ui@${version}`, '--silent'], { cwd: tmp, stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' });
const tgz = fs.readdirSync(tmp).find((f) => f.endsWith('.tgz'));
execFileSync('tar', ['-xzf', tgz, 'package/umd/kendo.all.min.js'], { cwd: tmp });
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(tmp, 'package/umd/kendo.all.min.js'), path.join(out, 'kendo.all.min.js'));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`Saved ${path.join(out, 'kendo.all.min.js')} (evaluation only, git-ignored).`);
