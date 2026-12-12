// End-to-end test of the whole tool, driven the way a tester uses it: through the Studio UI.
// The recording browser runs headless and this test drives it over CDP (VTS_RECORDER_CDP_PORT),
// standing in for the tester's mouse and keyboard. Target: the synthetic demo app in samples/demo-app.
//
// Covers the acceptance criteria that can be automated:
//  - set up base URL and credentials, record a login test, record a 15-step Kendo workflow with checks
//  - edit in the step editor, save, replay 10 consecutive times with 0 failures
//  - re-recording and regeneration leave custom files unchanged
//  - a failure names the step, the control and the likely cause in plain English
import { test, expect, chromium, type Browser, type Page } from '@playwright/test';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { comboBox, datePicker, dropDownList, multiSelect } from '../../src/runtime/kendo/index.ts';

const toolRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const wsDir = path.join(toolRoot, 'tests', '.tmp', 'e2e-ws');
const PORT = 4399;
const CDP = 9333;
const STUDIO = `http://127.0.0.1:${PORT}`;
const SAMPLES = 'http://127.0.0.1:4510';

test.describe.configure({ mode: 'serial' });

let studio: ChildProcess;
let studioLog = '';
let page: Page;

test.beforeAll(async ({ browser }) => {
  fs.rmSync(wsDir, { recursive: true, force: true });
  studio = spawn(process.execPath, ['src/cli.ts', 'start', '--workspace', wsDir, '--port', String(PORT), '--no-open'], {
    cwd: toolRoot,
    env: { ...process.env, VTS_RECORDER_HEADLESS: '1', VTS_RECORDER_CDP_PORT: String(CDP) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  studio.stdout!.on('data', (d) => (studioLog += d));
  studio.stderr!.on('data', (d) => (studioLog += d));
  await expect.poll(() => studioLog, { timeout: 30_000 }).toContain(STUDIO);
  page = await browser.newPage();
  await page.goto(STUDIO);
});

test.afterAll(async () => {
  studio?.kill();
  await page?.close();
});

/** Connects to the headless recording browser, as if the tester were looking at it. */
async function recordingPage(): Promise<{ b: Browser; p: Page }> {
  let b: Browser | undefined;
  await expect(async () => { b = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); }).toPass({ timeout: 30_000 });
  let p: Page | undefined;
  await expect.poll(() => (p = b!.contexts().flatMap((c) => c.pages()).find((x) => x.url().startsWith(SAMPLES))) !== undefined, { timeout: 30_000 }).toBe(true);
  await p!.waitForLoadState();
  return { b: b!, p: p! };
}

const recordedSteps = () => page.locator('ol.steps > li.step');
const hash = (dir: string) => fs.readdirSync(dir).sort().map((f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex') + ' ' + f).join('\n');

async function runAndWait(): Promise<string> {
  const summary = page.locator('span.ok, span.bad').filter({ hasText: /^(PASSED|FAILED|INTERRUPTED|TIMEDOUT):/ });
  await expect(summary).toBeVisible({ timeout: 600_000 });
  return summary.innerText();
}

test('1. settings: base URL, user name, password and start page', async () => {
  await page.getByRole('link', { name: 'Settings' }).first().click();
  await page.getByLabel('Base URL for qa').fill(SAMPLES);
  await page.getByLabel('User name for qa').fill('demo.tester');
  await page.getByLabel('Start page for new recordings').fill('/samples/demo-app/onboarding.html');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  await page.getByLabel('Password for qa').fill('Demo#2026');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByText('Password for qa saved on this computer only.')).toBeVisible();
  // The password is kept only in the ignored local file, never in project files.
  expect(fs.readFileSync(path.join(wsDir, 'vue.project.json'), 'utf8')).not.toContain('Demo#2026');
});

test('2. record the login test and use {{username}}', async () => {
  await page.goto(`${STUDIO}/#/tests`);
  await page.locator('#recStart').fill('/samples/demo-app/login.html');
  await page.getByRole('button', { name: 'Record login test' }).click();
  await expect(page.getByRole('heading', { name: 'Recording: Sign in' })).toBeVisible({ timeout: 30_000 });

  const { b, p } = await recordingPage();
  await p.getByLabel('User name').fill('demo.tester');
  await p.getByLabel('Password').fill('Demo#2026');
  await p.getByRole('button', { name: 'Sign in' }).click();
  await p.waitForURL(/onboarding\.html/);
  await expect(recordedSteps()).toHaveCount(4); // goto, user name, password, sign in
  await expect(page.locator('ol.steps')).not.toContainText('Demo#2026');
  await page.getByRole('button', { name: '■ Stop and save' }).click();
  await expect(page).toHaveURL(/#\/test\/sign-in$/);
  await b.close().catch(() => {});
  await expect(page.getByRole('textbox', { name: 'Test name' })).toHaveValue('Sign in');
  await page.locator('ol.steps .title').filter({ hasText: 'demo.tester' }).click();
  await page.getByLabel('Value').fill('{{username}}');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  const login = JSON.parse(fs.readFileSync(path.join(wsDir, 'tests', 'sign-in.test.json'), 'utf8'));
  const values = JSON.stringify(login.steps);
  expect(values).toContain('{{username}}');
  expect(values).toContain('{{password}}');
  expect(values).not.toContain('Demo#2026');
  expect(JSON.parse(fs.readFileSync(path.join(wsDir, 'vue.project.json'), 'utf8')).loginTest).toBe('sign-in');
});

test('3. record a 15-step onboarding workflow with Kendo controls and checks', async () => {
  await page.goto(`${STUDIO}/#/tests`);
  await page.locator('#recName').fill('Onboard producer');
  await page.getByRole('button', { name: '● Record new test' }).click();
  // The Studio runs the login test first, then opens the recording browser signed in.
  await expect(page.getByRole('heading', { name: 'Recording: Onboard producer' })).toBeVisible({ timeout: 120_000 });

  const { b, p } = await recordingPage();
  await expect(p.getByTestId('CurrentUser')).toHaveText('demo.tester');
  await p.getByLabel('First name').fill('Jordan');
  await p.getByLabel('Last name').fill('Avery');
  await p.getByLabel('Email').fill('jordan.avery@example.test');
  await dropDownList.select(p.getByRole('combobox', { name: 'Resident state' }), 'Texas', 'Resident state');
  await comboBox.select(p.getByRole('combobox', { name: 'Carrier' }), 'Acme Life', 'Carrier');
  await multiSelect.set(p.getByRole('combobox', { name: 'Lines of business' }), ['Home', 'Life'], 'Lines of business');
  await datePicker.set(p.getByRole('combobox', { name: 'Effective date' }), '01/15/2027', 'Effective date');
  await p.getByLabel('I confirm the details are correct').check();
  await p.getByRole('button', { name: 'Show help' }).click();
  await p.getByRole('dialog', { name: 'Help' }).getByRole('button', { name: 'Got it' }).click();
  await p.getByRole('button', { name: 'Review and submit' }).click();
  await p.getByRole('dialog', { name: 'Confirm submission' }).getByRole('button', { name: 'Submit' }).click();
  await expect(p.getByRole('status')).toHaveText('Producer submitted');
  await expect(recordedSteps()).toHaveCount(13);

  // Check 1: the "Add check" button in the Studio, then click the element in the recording browser.
  await page.getByRole('button', { name: '✓ Add check' }).click();
  await expect(page.getByText('Click the element to check in the recording browser')).toBeVisible();
  await p.getByRole('status').click();
  await expect(recordedSteps()).toHaveCount(14);
  // Check 2: Alt+click, the shortcut.
  await p.getByRole('list', { name: 'Submitted producers' }).getByRole('listitem').click({ modifiers: ['Alt'] });
  await expect(recordedSteps()).toHaveCount(15);

  await page.getByRole('button', { name: '■ Stop and save' }).click();
  await expect(page).toHaveURL(/#\/test\/onboard-producer$/);
  await b.close().catch(() => {});

  const t = JSON.parse(fs.readFileSync(path.join(wsDir, 'tests', 'onboard-producer.test.json'), 'utf8'));
  const actions = t.steps.map((s: { action: string }) => s.action);
  expect(actions).toEqual([
    'goto', 'fill', 'fill', 'fill', 'kendo.select', 'kendo.select', 'kendo.multiSelect', 'kendo.setDate', 'check',
    'click', 'kendo.dialog', 'click', 'kendo.dialog', 'assert', 'assert',
  ]);
  expect(t.steps[6].values).toEqual(['Home', 'Life']);
  expect(t.steps[7].value).toBe('01/15/2027');
  expect(t.steps[13].assert).toEqual({ kind: 'text', expected: 'Producer submitted' });
  // Alt+click on the list item anchors on the labelled list; its whole text equals the item, so "text".
  expect(t.steps[14]).toMatchObject({ element: 'OnboardingPage.submittedProducers', assert: { kind: 'text', expected: 'Jordan Avery | Texas | Acme Life | Home, Life | 2027-01-15' } });
  // No weak locators on this page: every control has data-controlname or a role and name.
  const pages = fs.readdirSync(path.join(wsDir, 'pages')).map((f) => JSON.parse(fs.readFileSync(path.join(wsDir, 'pages', f), 'utf8')));
  for (const pg of pages) for (const [name, el] of Object.entries<{ strength: string }>(pg.elements)) expect(`${pg.page}.${name} ${el.strength}`).not.toMatch(/ weak$/);
});

test('4. add a check in the editor, save, then pass 10 consecutive runs', async () => {
  await page.goto(`${STUDIO}/#/test/onboard-producer`);
  await page.locator('ol.steps .title').last().click();
  await page.getByRole('button', { name: '+ Add check' }).click();
  await page.getByLabel('Check that it').selectOption('url');
  await page.getByLabel('Expected').fill('onboarding.html');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.locator('ol.steps > li.step')).toHaveCount(16);

  await page.goto(`${STUDIO}/#/tests`);
  await page.getByLabel('Select Onboard producer').check();
  await page.locator('#repeat').fill('10');
  await page.getByRole('button', { name: '▶ Run selected' }).click();
  await expect(page).toHaveURL(/#\/run/);
  const summary = await runAndWait();
  expect(summary, studioLog.slice(-3000)).toMatch(/^PASSED: \d+ passed, 0 failed/);
  const last = JSON.parse(fs.readFileSync(path.join(wsDir, 'results', 'last-run.json'), 'utf8'));
  const onboard = last.tests.filter((t: { title: string }) => t.title.startsWith('Onboard producer'));
  expect(onboard).toHaveLength(10);
  expect(onboard.every((t: { status: string }) => t.status === 'passed')).toBe(true);
  // The password never reaches results or generated code.
  const grep = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) return grep(f);
    if (/\.(png|zip|webm)$/.test(e.name)) return [];
    return fs.readFileSync(f, 'utf8').includes('Demo#2026') ? [f] : [];
  });
  expect(grep(path.join(wsDir, 'results'))).toEqual([]);
  expect(grep(path.join(wsDir, 'generated'))).toEqual([]);
});

test('5. re-recording and regeneration leave custom files unchanged', async () => {
  await page.goto(`${STUDIO}/#/settings`);
  await page.getByLabel('New custom step file name').fill('premiumRules');
  await page.getByRole('button', { name: '+ New custom step file' }).click();
  await expect(page.getByText(/Created custom\/premiumRules\.ts/)).toBeVisible();
  const customDir = path.join(wsDir, 'custom');
  fs.appendFileSync(path.join(customDir, 'premiumRules.ts'), '\n// Developer edit that must survive regeneration.\n');
  const before = hash(customDir);

  // Re-record: append steps to the existing test.
  await page.goto(`${STUDIO}/#/test/onboard-producer`);
  await page.getByRole('button', { name: '● Record more steps' }).click();
  await expect(page.getByRole('heading', { name: /Recording:/ })).toBeVisible({ timeout: 120_000 });
  const { b, p } = await recordingPage();
  await p.getByRole('button', { name: 'Show help' }).click();
  await p.getByRole('dialog', { name: 'Help' }).getByRole('button', { name: 'Got it' }).click();
  await expect(page.locator('#recSteps')).toContainText('Got it');
  await page.getByRole('button', { name: '■ Stop and save' }).click();
  await expect(page).toHaveURL(/#\/test\/onboard-producer$/);
  await b.close().catch(() => {});
  await expect.poll(() => JSON.parse(fs.readFileSync(path.join(wsDir, 'tests', 'onboard-producer.test.json'), 'utf8')).steps.length).toBeGreaterThan(16);

  // Regenerate twice from the command line.
  for (let i = 0; i < 2; i++) execFileSync(process.execPath, ['src/cli.ts', 'generate', '--workspace', wsDir], { cwd: toolRoot });
  expect(hash(customDir)).toBe(before);
});

test('6. a failure names the step, the control and the likely cause', async () => {
  const file = path.join(wsDir, 'tests', 'onboard-producer.test.json');
  await page.goto(`${STUDIO}/#/test/onboard-producer`);
  await page.locator('ol.steps .title').filter({ hasText: 'Producer submitted' }).click();
  await page.getByLabel('Expected').fill('Producer rejected');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  expect(fs.readFileSync(file, 'utf8')).toContain('Producer rejected');

  await page.getByRole('button', { name: '▶ Run' }).click();
  const summary = await runAndWait();
  expect(summary).toMatch(/^FAILED: \d+ passed, 1 failed/);
  const failure = page.locator('.failure').first();
  await expect(failure).toContainText(/Step 14 "Check .*Status.*Producer rejected/);
  await expect(failure).toContainText('Expected');
  await expect(failure).toContainText('Producer submitted');
  await expect(page.getByAltText('Screenshot of the failure').first()).toBeVisible();
});
