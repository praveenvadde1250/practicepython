// Minimal static server for the Kendo sample pages. Binds to 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 4510);

// URL prefix -> folder on disk. Nothing outside these folders is served.
const mounts = [
  ['/samples/', path.join(root, 'samples')],
  ['/vendor/jquery/', path.join(root, 'node_modules/jquery/dist')],
  ['/vendor/kendo-core/', path.join(root, 'node_modules/kendo-ui-core/umd')],
  ['/vendor/kendo-theme/', path.join(root, 'node_modules/@progress/kendo-theme-default/dist')],
  ['/vendor/kendo-eval/', path.join(root, 'vendor/kendo-eval')],
];

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.map': 'application/json' };

http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  for (const [prefix, dir] of mounts) {
    if (!url.startsWith(prefix)) continue;
    const file = path.resolve(dir, '.' + url.slice(prefix.length - 1));
    if (!file.startsWith(dir + path.sep)) break;
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end('Not found'); return; }
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
    return;
  }
  res.writeHead(404); res.end('Not found');
}).listen(port, '127.0.0.1', () => console.log(`Sample server on http://127.0.0.1:${port}/samples/`));
