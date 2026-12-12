import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const toolRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const hasKendoEval = fs.existsSync(path.join(toolRoot, 'vendor/kendo-eval/kendo.all.min.js'));
