// Studio server: local HTTP API + Server-Sent Events + static UI. Binds to 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SCHEMA_VERSION, flatSteps, type PagesFile, type ProjectFile, type Step, type TestDef } from '../schema/types.ts';
import { ValidationError, passwordVar, type Workspace } from '../workspace/workspace.ts';
import { Recorder } from '../recorder/recorder.ts';
import { Run, lastRun } from '../runner/runner.ts';
import { RUNTIME_DIR, stepTitle } from '../codegen/generate.ts';

const toolRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const uiDir = path.join(toolRoot, 'ui');
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.zip': 'application/zip', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.webm': 'video/webm' };

export interface StudioOptions { ws: Workspace; port: number; open?: boolean }

class HttpError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.status = status;
    this.body = body ?? { error: message };
  }
}

export async function startStudio(opts: StudioOptions): Promise<http.Server> {
  const { ws } = opts;
  const clients = new Set<http.ServerResponse>();
  let recorder: { rec: Recorder; testId: string | null; name: string; append: boolean; role: 'test' | 'login'; env: string } | null = null;
  let run: Run | null = null;
  let runLog: string[] = [];
  let runEvents: Array<Record<string, unknown>> = [];
  let busy = '';

  const broadcast = (event: Record<string, unknown>) => {
    const data = `data: ${JSON.stringify(event)}\n\n`;
    for (const c of clients) c.write(data);
  };

  const allowedHosts = new Set([`127.0.0.1:${opts.port}`, `localhost:${opts.port}`]);

  function testSummary(t: TestDef, pages: Map<string, PagesFile>) {
    const steps = flatSteps(t.steps);
    const weak = new Set<string>();
    for (const s of steps) {
      if (!s.element) continue;
      const [p, n] = s.element.split('.');
      const el = pages.get(p)?.elements[n];
      if (el && el.strength === 'weak') weak.add(s.element);
    }
    return { id: t.id, name: t.name, role: t.role ?? 'test', steps: steps.length, weak: weak.size, data: t.data?.file ?? null };
  }

  function state() {
    const project = ws.loadProject();
    const local = ws.readEnvLocal();
    const pages = ws.listPages();
    const pagesMap = new Map(pages.map((p) => [p.page, p]));
    let tests: ReturnType<typeof testSummary>[] = [];
    const problems: Array<{ file: string; message: string }> = [];
    for (const f of fs.existsSync(ws.p('tests')) ? fs.readdirSync(ws.p('tests')).filter((x) => x.endsWith('.test.json')).sort() : []) {
      try { tests.push(testSummary(ws.loadTest(f.replace(/\.test\.json$/, '')), pagesMap)); } catch (e) { problems.push(...((e as ValidationError).problems ?? [{ file: f, message: String(e) }])); }
    }
    tests = tests.sort((a, b) => (a.role === 'login' ? -1 : b.role === 'login' ? 1 : a.name.localeCompare(b.name)));
    return {
      project,
      passwords: Object.fromEntries(Object.keys(project.environments).map((e) => [e, !!local[passwordVar(e)]])),
      tests, pages, problems,
      data: ws.listData(),
      custom: ws.listCustom(),
      recording: recorder ? { ...recorder.rec.state(), testId: recorder.testId, name: recorder.name, steps: recorder.rec.steps } : null,
      running: !!run,
      busy,
      lastRun: lastRun(ws),
      workspace: ws.dir,
    };
  }

  function titlesFor(t: TestDef): Record<string, string> {
    const pages = new Map(ws.listPages().map((p) => [p.page, p]));
    const secret = new Set(['password', ...Object.entries(t.variables ?? {}).filter(([, v]) => v.secret).map(([k]) => k)]);
    const out: Record<string, string> = {};
    for (const s of flatSteps(t.steps)) {
      const [p, n] = (s.element ?? '.').split('.');
      out[s.id] = stepTitle(s, pages.get(p)?.elements[n], secret);
    }
    return out;
  }

  async function readJson(req: http.IncomingMessage): Promise<any> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > 5_000_000) throw new HttpError(413, 'Request too large');
      chunks.push(c as Buffer);
    }
    if (!chunks.length) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON'); }
  }

  function guard<T>(fn: () => T): T {
    try { return fn(); } catch (e) {
      if (e instanceof ValidationError) throw new HttpError(400, 'Validation failed', { error: 'Please fix these problems', problems: e.problems });
      throw e;
    }
  }

  async function ensureLogin(env: string): Promise<void> {
    const project = ws.loadProject();
    if (!project.loginTest) return;
    busy = 'Signing in with the login test...';
    broadcast({ type: 'busy', message: busy });
    const r = new Run(ws, { env, testIds: [project.loginTest], onOutput: () => {} });
    const s = await r.done;
    busy = '';
    broadcast({ type: 'busy', message: '' });
    if (s.status !== 'passed') {
      const why = s.tests.find((t) => t.status !== 'passed')?.error ?? s.errorMessage ?? 'unknown reason';
      throw new HttpError(400, `The login test failed, so recording cannot start signed in. ${why}`);
    }
  }

  async function startRecording(body: any): Promise<unknown> {
    if (recorder) throw new HttpError(409, 'A recording is already running.');
    if (run) throw new HttpError(409, 'Wait for the current run to finish.');
    const project = ws.loadProject();
    const env = String(body.env ?? project.defaultEnvironment);
    const envCfg = project.environments[env];
    if (!envCfg) throw new HttpError(400, `Environment "${env}" is not set up.`);
    const role: 'test' | 'login' = body.role === 'login' ? 'login' : 'test';
    let existing: TestDef | null = null;
    if (body.testId) existing = ws.loadTest(String(body.testId));
    const append = !!existing;
    if (role !== 'login' && existing?.role !== 'login') await ensureLogin(env);
    const baseUrl = envCfg.baseUrl.replace(/\/$/, '');
    const startPath = String(body.startPath ?? project.homePath ?? '/');
    const url = /^https?:\/\//.test(startPath) ? startPath : baseUrl + (startPath.startsWith('/') ? startPath : '/' + startPath);
    const rec = new Recorder({
      testIdAttribute: project.testIdAttribute,
      baseUrl,
      pages: ws.listPages(),
      storageState: role === 'login' || existing?.role === 'login' ? undefined : ws.p('.auth', `${env}.json`),
      headless: process.env.VTS_RECORDER_HEADLESS === '1',
      executablePath: process.env.PW_CHROMIUM_PATH || undefined,
      cdpPort: process.env.VTS_RECORDER_CDP_PORT ? Number(process.env.VTS_RECORDER_CDP_PORT) : undefined,
      existingStepIds: existing ? flatSteps(existing.steps).map((s) => s.id).concat(existing.steps.map((s) => s.id)) : [],
    });
    recorder = { rec, testId: existing?.id ?? null, name: String(body.name ?? existing?.name ?? 'New test'), append, role: existing?.role === 'login' ? 'login' : role, env };
    rec.on('step', (step: Step) => broadcast({ type: 'rec.step', step }));
    rec.on('stepUpdated', (step: Step) => broadcast({ type: 'rec.stepUpdated', step }));
    rec.on('element', (e) => broadcast({ type: 'rec.element', ...e }));
    rec.on('state', (s) => broadcast({ type: 'rec.state', ...s }));
    rec.on('checkMode', (on) => broadcast({ type: 'rec.state', ...rec.state(), checkMode: on }));
    rec.on('warning', (w) => broadcast({ type: 'rec.warning', message: w }));
    rec.on('closed', () => { void stopRecording(true).catch((e) => broadcast({ type: 'rec.error', message: String(e?.message ?? e) })); });
    try {
      await rec.start(url);
    } catch (e) {
      recorder = null;
      await rec.stop().catch(() => {});
      throw new HttpError(500, `Could not open the recording browser: ${(e as Error).message}`);
    }
    broadcast({ type: 'rec.started', name: recorder.name, testId: recorder.testId });
    return { ok: true };
  }

  async function stopRecording(save: boolean): Promise<unknown> {
    if (!recorder) throw new HttpError(409, 'No recording is running.');
    const r = recorder;
    recorder = null;
    const { steps, pages } = await r.rec.stop({ finalUrlCheck: save && r.role === 'login' && !r.append });
    if (!save) { broadcast({ type: 'rec.stopped', saved: false }); return { saved: false }; }
    for (const p of pages) guard(() => ws.savePages(p));
    let test: TestDef;
    if (r.append && r.testId) {
      const existing = ws.loadTest(r.testId);
      test = { ...existing, steps: [...existing.steps, ...steps] };
    } else {
      test = { schemaVersion: SCHEMA_VERSION, id: ws.uniqueTestId(r.name), name: r.name, ...(r.role === 'login' ? { role: 'login' as const } : {}), steps };
    }
    guard(() => ws.saveTest(test));
    if (test.role === 'login') {
      const project = ws.loadProject();
      if (!project.loginTest) ws.saveProject({ ...project, loginTest: test.id });
    }
    broadcast({ type: 'rec.stopped', saved: true, testId: test.id });
    return { saved: true, testId: test.id };
  }

  function startRun(body: any): unknown {
    if (run) throw new HttpError(409, 'A run is already in progress.');
    if (recorder) throw new HttpError(409, 'Stop the recording before running tests.');
    runLog = [];
    runEvents = [];
    const r = new Run(ws, {
      env: body.env ? String(body.env) : undefined,
      testIds: Array.isArray(body.testIds) && body.testIds.length ? body.testIds.map(String) : undefined,
      rerunFailed: !!body.rerunFailed,
      repeat: body.repeat ? Math.max(1, Math.min(50, Number(body.repeat))) : undefined,
      headed: !!body.headed,
      onEvent: (e) => { runEvents.push(e); broadcast({ ...e, type: `run.${e.type}` }); },
      onOutput: (l) => { runLog.push(l); if (runLog.length > 5000) runLog.shift(); broadcast({ type: 'run.log', line: l }); },
    });
    run = r;
    r.done.finally(() => { run = null; });
    return { runId: r.id };
  }

  function serveFile(res: http.ServerResponse, root: string, rel: string): void {
    const file = path.resolve(root, '.' + path.posix.normalize('/' + rel));
    if (!file.startsWith(root + path.sep) && file !== root) throw new HttpError(403, 'Forbidden');
    let target = file;
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
    if (!fs.existsSync(target)) throw new HttpError(404, 'Not found');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(target)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(target).pipe(res);
  }

  async function route(req: http.IncomingMessage, res: http.ServerResponse): Promise<unknown> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const p = decodeURIComponent(url.pathname);
    const m = req.method ?? 'GET';
    const seg = p.split('/').filter(Boolean);

    if (m === 'GET' && p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(': connected\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return undefined;
    }
    if (m === 'GET' && (p === '/' || p === '/index.html')) { serveFile(res, uiDir, 'index.html'); return undefined; }
    if (m === 'GET' && seg[0] === 'ui') { serveFile(res, uiDir, seg.slice(1).join('/')); return undefined; }
    if (m === 'GET' && seg[0] === 'report') { serveFile(res, ws.p('results', 'report'), seg.slice(1).join('/') || 'index.html'); return undefined; }
    if (m === 'GET' && seg[0] === 'results') { serveFile(res, ws.p('results'), seg.slice(1).join('/')); return undefined; }
    if (m === 'GET' && seg[0] === 'docs') { serveFile(res, path.join(toolRoot, 'docs'), seg.slice(1).join('/')); return undefined; }
    if (seg[0] !== 'api') throw new HttpError(404, 'Not found');

    const body = m === 'GET' || m === 'DELETE' ? {} : await readJson(req);
    const api = seg.slice(1);
    const key = `${m} /${api[0] ?? ''}${api[1] && !['tests', 'pages', 'data'].includes(api[0]) ? '/' + api[1] : ''}`;

    switch (key) {
      case 'GET /state': return state();
      case 'GET /tests': {
        const t = ws.loadTest(api[1]);
        return { test: t, titles: titlesFor(t) };
      }
      case 'POST /titles': return { titles: titlesFor(body.test as TestDef) };
      case 'PUT /tests': {
        const t = body.test as TestDef;
        if (!t || t.id !== api[1]) throw new HttpError(400, 'Test id mismatch');
        if (body.pages) for (const pg of body.pages as PagesFile[]) guard(() => ws.savePages(pg));
        guard(() => ws.saveTest(t));
        return { test: t, titles: titlesFor(t) };
      }
      case 'POST /tests': {
        if (api[1] && api[2] === 'duplicate') {
          const t = ws.loadTest(api[1]);
          const copy: TestDef = { ...structuredClone(t), id: ws.uniqueTestId(`${t.id}-copy`), name: `${t.name} (copy)`, role: 'test' };
          guard(() => ws.saveTest(copy));
          return { id: copy.id };
        }
        const name = String(body.name ?? '').trim() || 'New test';
        const t: TestDef = { schemaVersion: SCHEMA_VERSION, id: ws.uniqueTestId(name), name, steps: [{ id: 's1', action: 'goto', url: String(body.startPath ?? '/') }] };
        guard(() => ws.saveTest(t));
        return { id: t.id };
      }
      case 'DELETE /tests': {
        ws.deleteTest(api[1]);
        const project = ws.loadProject();
        if (project.loginTest === api[1]) { const { loginTest: _drop, ...rest } = project; ws.saveProject(rest as ProjectFile); }
        return { ok: true };
      }
      case 'PUT /pages': {
        const pg = body.page as PagesFile;
        if (!pg || pg.page !== api[1]) throw new HttpError(400, 'Page name mismatch');
        guard(() => ws.savePages(pg));
        return { ok: true };
      }
      case 'PUT /project': {
        guard(() => ws.saveProject(body.project as ProjectFile));
        return state();
      }
      case 'PUT /secret': {
        const env = String(body.env ?? '');
        if (!ws.loadProject().environments[env]) throw new HttpError(400, 'Unknown environment');
        ws.setSecret(passwordVar(env), String(body.password ?? ''));
        return { ok: true };
      }
      case 'PUT /env-secret': {
        const name = String(body.name ?? '');
        if (!/^[A-Z_][A-Z0-9_]*$/.test(name)) throw new HttpError(400, 'Use capital letters, digits and _ for the variable name.');
        ws.setSecret(name, String(body.value ?? ''));
        return { ok: true };
      }
      case 'GET /data': {
        const text = ws.readData(api[1]);
        if (text === null) throw new HttpError(404, 'Data file not found');
        return { text };
      }
      case 'PUT /data': {
        try { ws.writeData(api[1], String(body.text ?? '')); } catch (e) { throw new HttpError(400, (e as Error).message); }
        return { ok: true };
      }
      case 'POST /custom': {
        try {
          const rel = path.relative(ws.p('custom'), path.join(RUNTIME_DIR, 'index.ts')).split(path.sep).join('/');
          const file = ws.scaffoldCustom(String(body.name ?? ''), rel);
          return { file: path.relative(ws.dir, file) };
        } catch (e) { throw new HttpError(400, (e as Error).message); }
      }
      case 'POST /record/start': return startRecording(body);
      case 'POST /record/pause': if (!recorder) throw new HttpError(409, 'No recording'); await recorder.rec.pause(); return recorder.rec.state();
      case 'POST /record/resume': if (!recorder) throw new HttpError(409, 'No recording'); await recorder.rec.resume(); return recorder.rec.state();
      case 'POST /record/check': if (!recorder) throw new HttpError(409, 'No recording'); await recorder.rec.setCheckMode(body.on !== false); return recorder.rec.state();
      case 'POST /record/stop': return stopRecording(true);
      case 'POST /record/cancel': return stopRecording(false);
      case 'POST /run': return startRun(body);
      case 'POST /run/stop': run?.stop(); return { ok: true };
      case 'GET /run/current': return { running: !!run, events: runEvents, log: runLog.slice(-500), last: lastRun(ws) };
      case 'POST /validate': return { problems: ws.validateAll() };
      default: throw new HttpError(404, `Unknown API ${m} ${p}`);
    }
  }

  const server = http.createServer((req, res) => {
    // Only this computer's browser may talk to the Studio (blocks DNS-rebinding and cross-site requests).
    if (!allowedHosts.has(String(req.headers.host))) { res.writeHead(403); res.end('Forbidden host'); return; }
    const origin = req.headers.origin;
    if (req.method !== 'GET' && origin && !allowedHosts.has(origin.replace(/^https?:\/\//, ''))) { res.writeHead(403); res.end('Forbidden origin'); return; }
    if (req.method !== 'GET' && req.method !== 'DELETE' && !String(req.headers['content-type'] ?? '').startsWith('application/json')) { res.writeHead(415); res.end('JSON only'); return; }
    route(req, res).then((result) => {
      if (result === undefined || res.headersSent) return;
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(result));
    }).catch((e: unknown) => {
      const err = e instanceof HttpError ? e : new HttpError(500, (e as Error)?.message ?? String(e));
      if (!res.headersSent) {
        res.writeHead(err.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(err.body));
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port, '127.0.0.1', () => resolve());
  });
  const address = `http://127.0.0.1:${opts.port}/`;
  console.log(`VUE Test Studio is running at ${address}`);
  console.log(`Workspace: ${ws.dir}`);
  console.log('Keep this window open while you use the Studio. Press Ctrl+C to stop.');
  if (opts.open) openBrowser(address);
  const shutdown = async () => {
    if (recorder) await recorder.rec.stop().catch(() => {});
    run?.stop();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return server;
}

function openBrowser(url: string): void {
  const cmd = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try { spawn(cmd, args, { stdio: 'ignore', detached: true }).unref(); } catch { /* user opens it by hand */ }
}
