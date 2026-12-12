// Usage: node codegen/cli.ts [definitionsDir] [outDir]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAll } from './generate.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defDir = path.resolve(process.argv[2] ?? path.join(root, 'definitions'));
const outDir = path.resolve(process.argv[3] ?? path.join(root, 'generated'));
for (const f of generateAll(defDir, outDir, path.join(root, 'runtime'))) console.log('generated', path.relative(root, f));
