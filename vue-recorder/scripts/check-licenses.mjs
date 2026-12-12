// Licence check: every installed package must use a permissive licence, because the tool may be
// reused or sold. Exits 1 and lists the offenders otherwise.
// Usage: npm run licenses            (all installed packages)
//        npm run licenses -- --prod  (only what ships: "dependencies" and their dependencies)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED = new Set(['MIT', 'MIT-0', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'BlueOak-1.0.0', 'Unlicense', 'CC0-1.0']);
// Non-SPDX spellings seen in real package.json files, mapped to their SPDX id.
const ALIASES = { 'Apache 2.0': 'Apache-2.0', 'Apache License 2.0': 'Apache-2.0', 'Apache License, Version 2.0': 'Apache-2.0', BSD: 'BSD-3-Clause' };
const prodOnly = process.argv.includes('--prod');

function licenceOf(pkg) {
  let l = pkg.license ?? pkg.licenses;
  if (Array.isArray(l)) l = l.map((x) => (typeof x === 'string' ? x : x.type)).join(' OR ');
  if (l && typeof l === 'object') l = l.type;
  return typeof l === 'string' ? l.trim() : '';
}
function ok(expr) {
  if (!expr) return false;
  const clean = expr.replace(/[()]/g, ' ').trim();
  if (/\bOR\b/.test(clean)) return clean.split(/\bOR\b/).some((p) => ok(p.trim()));
  if (/\bAND\b/.test(clean)) return clean.split(/\bAND\b/).every((p) => ok(p.trim()));
  return ALLOWED.has(ALIASES[clean] ?? clean);
}

const nm = path.join(root, 'node_modules');
if (!fs.existsSync(nm)) { console.error('node_modules is missing. Run the install script first.'); process.exit(2); }
const all = new Map(); // name -> {version, licence, deps}
function scan(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const d = path.join(dir, e.name);
    if (e.name.startsWith('@')) { scan(d); continue; }
    const pj = path.join(d, 'package.json');
    if (!fs.existsSync(pj)) continue;
    const pkg = JSON.parse(fs.readFileSync(pj, 'utf8'));
    if (pkg.name) all.set(pkg.name, { version: pkg.version, licence: licenceOf(pkg), deps: Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies }) });
    if (fs.existsSync(path.join(d, 'node_modules'))) scan(path.join(d, 'node_modules'));
  }
}
scan(nm);

let names = [...all.keys()];
if (prodOnly) {
  const me = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const seen = new Set();
  const walk = (n) => { if (seen.has(n) || !all.has(n)) return; seen.add(n); all.get(n).deps.forEach(walk); };
  Object.keys(me.dependencies ?? {}).forEach(walk);
  names = [...seen];
}
const bad = names.filter((n) => !ok(all.get(n).licence)).sort();
const counts = {};
for (const n of names) counts[all.get(n).licence || '(none)'] = (counts[all.get(n).licence || '(none)'] ?? 0) + 1;
console.log(`${names.length} package(s)${prodOnly ? ' shipped' : ' installed'}. Licences: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}`);
if (bad.length) {
  console.log('\nNot on the allow-list:');
  for (const n of bad) console.log(`  ${n}@${all.get(n).version}: ${all.get(n).licence || '(no licence field)'}`);
  process.exit(1);
}
console.log('All licences are on the allow-list.');
