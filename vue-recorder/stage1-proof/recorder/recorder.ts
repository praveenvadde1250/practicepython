// Recorder controller (Node side). Launches Chromium, injects recorder/injected.js,
// turns raw intent events into validated steps and an element repository.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, selectors, type Browser, type BrowserContext, type Page } from '@playwright/test';
import type { ElementDef, PagesFile, Step, TestDef } from '../schema/types.ts';
import { rankLocators, type ElementFacts } from './locators.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

interface RawEvent {
  action: 'click' | 'fill' | 'kendo.select' | 'kendo.gridAction';
  target: ElementFacts;
  url: string;
  value?: string;
  secret?: boolean;
  row?: { column: string; equals: string };
  column?: string | null;
  cellAction?: 'click' | 'clickButton';
  button?: string | null;
}

export interface RecorderOptions {
  pageName: string;         // Page Object name for the elements recorded
  testIdAttribute?: string; // default data-controlname
  baseUrl?: string;         // URLs under it are stored as paths, so tests run on any environment
  headless?: boolean;
  executablePath?: string;
}

function camel(s: string): string {
  const words = s.replace(/[^A-Za-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'element';
  const out = words.map((w, i) => (i === 0 ? w[0].toLowerCase() + w.slice(1) : w[0].toUpperCase() + w.slice(1))).join('');
  return /^[A-Za-z]/.test(out) ? out : 'el' + out;
}

export class Recorder {
  private browser?: Browser;
  private context?: BrowserContext;
  page?: Page;
  private steps: Step[] = [];
  private elements: Record<string, ElementDef> = {};
  private queue: Promise<void> = Promise.resolve();
  private stepNo = 0;
  private paused = false;
  readonly opts: Required<Omit<RecorderOptions, 'executablePath' | 'baseUrl'>> & { executablePath?: string; baseUrl?: string };

  constructor(opts: RecorderOptions) {
    this.opts = { testIdAttribute: 'data-controlname', headless: false, ...opts };
  }

  async start(url: string): Promise<Page> {
    selectors.setTestIdAttribute(this.opts.testIdAttribute);
    this.browser = await chromium.launch({ headless: this.opts.headless, executablePath: this.opts.executablePath });
    this.context = await this.browser.newContext();
    await this.context.exposeBinding('__vtsRecord', (_source, ev: RawEvent) => {
      // Serialise processing so steps keep the order the tester performed them.
      this.queue = this.queue.then(() => this.handle(ev)).catch((e) => console.error('[recorder]', e));
    });
    await this.context.addInitScript({ path: path.join(here, 'injected.js') });
    this.page = await this.context.newPage();
    this.addStep({ action: 'goto', url });
    await this.page.goto(url);
    return this.page;
  }

  async pause(): Promise<void> {
    this.paused = true;
    await this.page?.evaluate(() => { (window as any).__vtsPaused = true; });
  }

  async resume(): Promise<void> {
    this.paused = false;
    await this.page?.evaluate(() => { (window as any).__vtsPaused = false; });
  }

  /** Navigate inside the recording without leaving the session (used to record a second page). */
  async goto(url: string): Promise<void> {
    if (!this.paused) this.addStep({ action: 'goto', url });
    await this.page!.goto(url);
  }

  async stop(): Promise<{ steps: Step[]; elements: Record<string, ElementDef> }> {
    // Flush a field the tester typed into but never left.
    await this.page?.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()).catch(() => {});
    await this.queue;
    await this.browser?.close();
    return { steps: this.steps, elements: this.elements };
  }

  private relative(url: string): string {
    const b = this.opts.baseUrl?.replace(/\/$/, '');
    return b && url.startsWith(b + '/') ? url.slice(b.length) : url;
  }

  private addStep(s: Omit<Step, 'id'>): void {
    const at = s.url ?? this.page?.url() ?? '';
    if (s.url) s = { ...s, url: this.relative(s.url) };
    this.steps.push({ id: `s${++this.stepNo}`, ...s, recorded: { at: new Date().toISOString(), url: at } });
  }

  private async register(facts: ElementFacts): Promise<string> {
    const ranked = await rankLocators(this.page!, facts);
    const key = JSON.stringify(ranked.locators[0] ?? facts);
    // No duplicate locators: reuse an element whose primary locator is identical.
    for (const [name, el] of Object.entries(this.elements)) {
      if (JSON.stringify(el.locators[0] ?? null) === key) return `${this.opts.pageName}.${name}`;
    }
    let name = camel(ranked.description);
    for (let i = 2; this.elements[name]; i++) name = `${camel(ranked.description)}${i}`;
    this.elements[name] = { kind: facts.kind, description: ranked.description, locators: ranked.locators, strength: ranked.strength, warnings: ranked.warnings };
    return `${this.opts.pageName}.${name}`;
  }

  private async handle(ev: RawEvent): Promise<void> {
    if (this.paused) return;
    const element = await this.register(ev.target);
    switch (ev.action) {
      case 'fill':
        this.addStep({ action: 'fill', element, value: ev.secret ? '{{password}}' : ev.value ?? '' });
        break;
      case 'click':
        this.addStep({ action: 'click', element });
        break;
      case 'kendo.select':
        this.addStep({ action: 'kendo.select', element, value: ev.value ?? '' });
        break;
      case 'kendo.gridAction':
        this.addStep({ action: 'kendo.gridAction', element, row: ev.row!, column: ev.column ?? null, cellAction: ev.cellAction!, button: ev.button ?? null });
        break;
    }
  }
}

export function saveDefinition(dir: string, test: TestDef, pages: PagesFile): void {
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pages'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'tests', `${test.id}.test.json`), JSON.stringify(test, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'pages', `${pages.page}.pages.json`), JSON.stringify(pages, null, 2) + '\n');
}
