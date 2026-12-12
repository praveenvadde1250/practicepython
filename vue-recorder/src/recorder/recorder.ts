// Recorder controller (Node side). Launches Chromium, injects injected.js, turns raw intent
// events into validated steps, and adds new elements to the element repository (no duplicates).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { chromium, selectors, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { SCHEMA_VERSION, type ElementDef, type PagesFile, type Step } from '../schema/types.ts';
import { rankLocators, type ElementFacts } from './locators.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
let testIdAttrSet: string | null = null;

interface RawEvent {
  action: 'click' | 'fill' | 'press' | 'check' | 'uncheck' | 'selectOption' | 'kendo.select' | 'kendo.multiSelect' | 'kendo.setDate' | 'kendo.gridAction' | 'kendo.dialog' | 'assert';
  target: ElementFacts;
  url: string;
  title: string;
  value?: string;
  values?: string[];
  key?: string;
  secret?: boolean;
  row?: { column: string; equals: string };
  column?: string | null;
  cellAction?: 'click' | 'clickButton';
  button?: string | null;
  assert?: { kind: string; expected?: string };
}

export interface RecorderOptions {
  testIdAttribute: string;
  baseUrl?: string;                       // URLs under it are stored as paths, so tests run on any environment
  pages: PagesFile[];                     // existing element repository; new elements are added to it
  storageState?: string;                  // start already signed in
  headless?: boolean;
  executablePath?: string;
  cdpPort?: number;                       // lets automated tests drive the recording browser
  stepIdPrefix?: string;
  existingStepIds?: string[];
}

export function pageNameFromUrl(url: string): string {
  let p = '';
  try { p = new URL(url).pathname; } catch { p = url; }
  const seg = p.split('/').filter(Boolean).pop() ?? '';
  const base = seg.replace(/\.[a-z0-9]+$/i, '').replace(/[^A-Za-z0-9]+/g, ' ').trim();
  if (!base || /^\d+$/.test(base)) return 'HomePage';
  const pascal = base.split(/\s+/).map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  return /^[A-Z]/.test(pascal) ? (pascal.endsWith('Page') ? pascal : `${pascal}Page`) : `P${pascal}Page`;
}

export function camel(s: string): string {
  const words = s.replace(/[^A-Za-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return 'element';
  const out = words.map((w, i) => (i === 0 ? w[0].toLowerCase() + w.slice(1) : w[0].toUpperCase() + w.slice(1).toLowerCase())).join('');
  return /^[a-z]/.test(out) ? out : 'el' + out;
}

export class Recorder extends EventEmitter {
  private browser?: Browser;
  private context?: BrowserContext;
  page?: Page;
  readonly steps: Step[] = [];
  readonly pages: Map<string, PagesFile>;
  readonly touchedPages = new Set<string>();
  private queue: Promise<void> = Promise.resolve();
  private stepNo = 0;
  private usedIds: Set<string>;
  paused = false;
  checkMode = false;
  private stopped = false;

  private readonly opts: RecorderOptions;

  constructor(opts: RecorderOptions) {
    super();
    this.opts = opts;
    this.pages = new Map(opts.pages.map((p) => [p.page, structuredClone(p)]));
    this.usedIds = new Set(opts.existingStepIds ?? []);
  }

  async start(url: string): Promise<Page> {
    if (testIdAttrSet !== this.opts.testIdAttribute) {
      selectors.setTestIdAttribute(this.opts.testIdAttribute);
      testIdAttrSet = this.opts.testIdAttribute;
    }
    const args = this.opts.cdpPort ? [`--remote-debugging-port=${this.opts.cdpPort}`] : [];
    this.browser = await chromium.launch({ headless: this.opts.headless ?? false, executablePath: this.opts.executablePath, args });
    this.context = await this.browser.newContext({
      storageState: this.opts.storageState && fs.existsSync(this.opts.storageState) ? this.opts.storageState : undefined,
      viewport: { width: 1280, height: 860 },
    });
    await this.context.exposeBinding('__vtsRecord', (_src, ev: RawEvent) => {
      this.queue = this.queue.then(() => this.handle(ev)).catch((e) => this.emit('warning', String(e?.message ?? e)));
    });
    await this.context.exposeBinding('__vtsCheckModeChanged', (_src, on: boolean) => {
      this.checkMode = on;
      this.emit('checkMode', on);
    });
    const config = `window.__vtsConfig = ${JSON.stringify({ testIdAttribute: this.opts.testIdAttribute })};\n` +
      `window.__vtsPaused = ${this.paused};\n`;
    await this.context.addInitScript({ content: config + fs.readFileSync(path.join(here, 'injected.js'), 'utf8') });
    this.browser.on('disconnected', () => { if (!this.stopped) this.emit('closed'); });
    this.page = await this.context.newPage();
    this.addStep({ action: 'goto', url: this.relative(url) }, url);
    await this.page.goto(url);
    return this.page;
  }

  private async eachPage(fn: (p: Page) => Promise<unknown>): Promise<void> {
    for (const p of this.context?.pages() ?? []) await fn(p).catch(() => {});
  }

  async pause(): Promise<void> {
    this.paused = true;
    await this.eachPage((p) => p.evaluate(() => { (window as any).__vtsPaused = true; }));
    this.emit('state', this.state());
  }

  async resume(): Promise<void> {
    this.paused = false;
    await this.eachPage((p) => p.evaluate(() => { (window as any).__vtsPaused = false; }));
    this.emit('state', this.state());
  }

  /** The next click in the recording browser adds a check instead of acting. */
  async setCheckMode(on: boolean): Promise<void> {
    this.checkMode = on;
    await this.eachPage((p) => p.evaluate((v) => { (window as any).__vtsCheckMode = v; }, on));
    this.emit('state', this.state());
  }

  state(): { paused: boolean; checkMode: boolean; steps: number } {
    return { paused: this.paused, checkMode: this.checkMode, steps: this.steps.length };
  }

  /**
   * Stops recording and closes the browser. With finalUrlCheck (used for login tests), a check on the
   * final page address is added when it differs from where the last step happened, so a replay waits
   * until sign-in has really finished before the session is saved.
   */
  async stop(stopOpts: { finalUrlCheck?: boolean } = {}): Promise<{ steps: Step[]; pages: PagesFile[] }> {
    if (!this.stopped) {
      await this.eachPage((p) => p.evaluate(() => (window as any).__vtsFlush?.()));
      await new Promise((r) => setTimeout(r, 150)); // let the flushed event reach the binding
      await this.queue;
      if (stopOpts.finalUrlCheck && this.page && !this.page.isClosed() && this.steps.length) {
        const now = this.relative(this.page.url()).split(/[?#]/)[0];
        const lastAt = this.relative(this.steps[this.steps.length - 1].recorded?.url ?? '').split(/[?#]/)[0];
        if (now && now !== lastAt) this.addStep({ action: 'assert', assert: { kind: 'url', expected: now } } as Omit<Step, 'id'>, this.page.url());
      }
      this.stopped = true;
      await this.browser?.close().catch(() => {});
    }
    return { steps: this.steps, pages: [...this.touchedPages].map((n) => this.pages.get(n)!) };
  }

  private relative(url: string): string {
    const b = this.opts.baseUrl?.replace(/\/$/, '');
    return b && (url === b || url.startsWith(b + '/')) ? url.slice(b.length) || '/' : url;
  }

  private nextId(): string {
    let id: string;
    do { id = `${this.opts.stepIdPrefix ?? 's'}${++this.stepNo}`; } while (this.usedIds.has(id));
    this.usedIds.add(id);
    return id;
  }

  private addStep(s: Omit<Step, 'id'>, atUrl: string): Step {
    const step = { id: this.nextId(), ...s, recorded: { at: new Date().toISOString(), url: atUrl } } as Step;
    this.steps.push(step);
    this.emit('step', step);
    return step;
  }

  private replaceLast(step: Step): void {
    this.steps[this.steps.length - 1] = step;
    this.emit('stepUpdated', step);
  }

  private async register(facts: ElementFacts, url: string): Promise<string> {
    const pageName = pageNameFromUrl(url);
    let file = this.pages.get(pageName);
    if (!file) {
      let pattern = '';
      try { pattern = new URL(url).pathname; } catch { /* keep empty */ }
      file = { schemaVersion: SCHEMA_VERSION, page: pageName, urlPattern: pattern, elements: {} };
      this.pages.set(pageName, file);
    }
    const ranked = await rankLocators(this.page!, facts);
    // No duplicate locators: reuse an element of this page whose primary locator is identical.
    if (ranked.locators[0]) {
      const key = JSON.stringify(ranked.locators[0]);
      for (const [name, el] of Object.entries(file.elements)) {
        if (el.locators[0] && JSON.stringify(el.locators[0]) === key) return `${pageName}.${name}`;
      }
    }
    const base = camel(ranked.description);
    let name = base;
    for (let i = 2; file.elements[name]; i++) name = `${base}${i}`;
    const el: ElementDef = { kind: facts.kind, description: ranked.description, locators: ranked.locators, strength: ranked.strength, warnings: ranked.warnings };
    file.elements[name] = el;
    this.touchedPages.add(pageName);
    this.emit('element', { page: pageName, name, element: el });
    return `${pageName}.${name}`;
  }

  private async handle(ev: RawEvent): Promise<void> {
    if (this.paused || this.stopped) return;
    const element = await this.register(ev.target, ev.url);
    this.touchedPages.add(element.split('.')[0]);
    const last = this.steps[this.steps.length - 1];
    switch (ev.action) {
      case 'fill':
        this.addStep({ action: 'fill', element, value: ev.secret ? '{{password}}' : ev.value ?? '' }, ev.url);
        break;
      case 'press':
        this.addStep({ action: 'press', element, key: ev.key ?? 'Enter' }, ev.url);
        break;
      case 'click':
      case 'check':
      case 'uncheck':
        this.addStep({ action: ev.action, element }, ev.url);
        break;
      case 'selectOption':
        this.addStep({ action: 'selectOption', element, value: ev.value ?? '' }, ev.url);
        break;
      case 'kendo.select':
      case 'kendo.setDate':
        // A typed value and the option click can both report the same choice; keep one step.
        if (last && last.action === ev.action && last.element === element) {
          this.replaceLast({ ...last, value: ev.value ?? '' });
        } else this.addStep({ action: ev.action, element, value: ev.value ?? '' }, ev.url);
        break;
      case 'kendo.multiSelect':
        if (last && last.action === 'kendo.multiSelect' && last.element === element) this.replaceLast({ ...last, values: ev.values ?? [] });
        else this.addStep({ action: 'kendo.multiSelect', element, values: ev.values ?? [] }, ev.url);
        break;
      case 'kendo.gridAction':
        this.addStep({ action: 'kendo.gridAction', element, row: ev.row!, column: ev.column ?? null, cellAction: ev.cellAction!, button: ev.button ?? null }, ev.url);
        break;
      case 'kendo.dialog':
        this.addStep({ action: 'kendo.dialog', element, button: ev.button ?? '' }, ev.url);
        break;
      case 'assert': {
        const a = ev.assert as Step['assert'];
        const s: Omit<Step, 'id'> = { action: 'assert', element, assert: a };
        if (ev.row) { s.row = ev.row; s.column = ev.column ?? null; }
        this.addStep(s, ev.url);
        break;
      }
    }
  }
}
