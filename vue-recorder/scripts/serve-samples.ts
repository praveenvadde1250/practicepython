// Static server for the Kendo sample pages and the synthetic demo app.
// Binds to 127.0.0.1 only. Usage: node scripts/serve-samples.ts [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const coreDir = path.join(root, 'node_modules/kendo-ui-core/umd');

// Kendo UI Core (Apache-2.0) widgets used by the adapters, loaded module by module.
// kendo.ui.core.min.js needs @progress/kendo-drawing (not Apache-2.0), so the all-in-one file is not used.
const KENDO_ROOTS = ['kendo.licensing', 'kendo.dropdownlist', 'kendo.combobox', 'kendo.multiselect', 'kendo.datepicker', 'kendo.window', 'kendo.dialog'];

let bundle: string | null = null;
function kendoCoreBundle(): string {
  if (bundle) return bundle;
  const order: string[] = [];
  const seen = new Set<string>();
  const visit = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    const head = fs.readFileSync(path.join(coreDir, `${name}.min.js`), 'utf8').slice(0, 4000);
    for (const m of head.matchAll(/require\("\.\/(kendo\.[a-z.]+)\.js"\)/g)) visit(m[1]);
    order.push(name);
  };
  KENDO_ROOTS.forEach(visit);
  // Verified packaging issue in kendo-ui-core 2026.4.1111: the UMD builds of kendo.dateinput and
  // kendo.datepicker reference a global `exports` in browser mode. An empty object satisfies them.
  bundle = 'window.exports = window.exports || {};\n' + order.map((n) => fs.readFileSync(path.join(coreDir, `${n}.min.js`), 'utf8')).join('\n;\n');
  return bundle;
}

const mounts: Array<[string, string]> = [
  ['/samples/', path.join(root, 'samples')],
  ['/vendor/jquery/', path.join(root, 'node_modules/jquery/dist')],
  ['/vendor/kendo-theme/', path.join(root, 'node_modules/@progress/kendo-theme-default/dist')],
  ['/vendor/kendo-eval/', path.join(root, 'vendor/kendo-eval')],
];
const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2' };

export function startSampleServer(port = 4510): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (url === '/' ) { res.writeHead(302, { Location: '/samples/index.html' }); res.end(); return; }
    if (url === '/vendor/kendo-core.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      res.end(kendoCoreBundle());
      return;
    }
    for (const [prefix, dir] of mounts) {
      if (!url.startsWith(prefix)) continue;
      const file = path.resolve(dir, '.' + url.slice(prefix.length - 1));
      if (!file.startsWith(dir + path.sep)) break;
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end('Not found'); return; }
        res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(data);
      });
      return;
    }
    res.writeHead(404); res.end('Not found');
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? process.env.PORT ?? 4510);
  startSampleServer(port).then(() => console.log(`Samples on http://127.0.0.1:${port}/samples/index.html`));
}
