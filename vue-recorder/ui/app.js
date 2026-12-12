// VUE Test Studio UI. Plain JavaScript modules, no build step.
// All user data is inserted with textContent (never innerHTML).

// ---------------------------------------------------------------- helpers
const $ = (sel, root = document) => root.querySelector(sel);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

async function api(method, path, body) {
  // Every change request is JSON, even with no body: the server rejects other content types (CSRF guard).
  const send = method !== 'GET';
  const res = await fetch(`/api${path}`, {
    method,
    headers: send ? { 'Content-Type': 'application/json' } : {},
    body: send && method !== 'DELETE' ? JSON.stringify(body ?? {}) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.problems = data.problems;
    throw err;
  }
  return data;
}

let toastTimer;
function toast(message, isError = false) {
  const t = $('#toast');
  t.textContent = message;
  t.className = isError ? 'toast error' : 'toast';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 12000 : 4000);
}

function showError(e) {
  const lines = [e.message];
  if (e.problems) for (const p of e.problems) lines.push(`- ${p.file}: ${p.message}`);
  toast(lines.join('\n'), true);
}

async function act(fn) {
  try { return await fn(); } catch (e) { showError(e); return undefined; }
}

const clone = (x) => JSON.parse(JSON.stringify(x));
const isGroup = (s) => s && s.group !== undefined;
const flat = (steps) => steps.flatMap((s) => (isGroup(s) ? s.steps : [s]));

const KIND_LABEL = {
  element: 'control', input: 'text field', button: 'button', checkbox: 'check box',
  'kendo.dropdownlist': 'Kendo dropdown', 'kendo.combobox': 'Kendo combo box', 'kendo.multiselect': 'Kendo multi-select',
  'kendo.datepicker': 'Kendo date picker', 'kendo.grid': 'Kendo grid', 'kendo.window': 'Kendo window', 'kendo.dialog': 'Kendo dialog',
};

const ACTIONS = [
  ['goto', 'Go to a page'], ['click', 'Click'], ['fill', 'Type text'], ['press', 'Press a key'],
  ['check', 'Tick a check box'], ['uncheck', 'Untick a check box'], ['selectOption', 'Choose in a plain list'],
  ['kendo.select', 'Select in a Kendo dropdown or combo box'], ['kendo.multiSelect', 'Set a Kendo multi-select'],
  ['kendo.setDate', 'Set a Kendo date'], ['kendo.gridAction', 'Act on a Kendo grid row'], ['kendo.dialog', 'Click a button in a Kendo window'],
  ['assert', 'Check (assertion)'], ['custom', 'Custom step'],
];

const CHECKS = [
  ['visible', 'is visible'], ['hidden', 'is not visible'], ['text', 'shows exactly'], ['containsText', 'contains text'],
  ['value', 'has value'], ['enabled', 'is enabled'], ['disabled', 'is disabled'], ['checked', 'is ticked'], ['unchecked', 'is not ticked'],
  ['url', 'page address contains'], ['gridCell', 'grid cell is'], ['gridRowExists', 'grid has row'], ['gridRowCount', 'grid row count is'],
];
const CHECKS_WITH_EXPECTED = new Set(['text', 'containsText', 'value', 'url', 'gridCell', 'gridRowCount']);
const NEEDS_ELEMENT = new Set(['click', 'fill', 'check', 'uncheck', 'selectOption', 'kendo.select', 'kendo.multiSelect', 'kendo.setDate', 'kendo.gridAction', 'kendo.dialog']);

function strengthOf(loc) {
  if (!loc) return 'weak';
  if (loc.strategy === 'role' || loc.strategy === 'testId') return 'strong';
  if (loc.strategy === 'label' || loc.strategy === 'placeholder') return 'ok';
  return 'weak';
}
function describeLocator(l) {
  switch (l.strategy) {
    case 'role': return `Role: ${l.role} "${l.name}"`;
    case 'label': return `Label: "${l.text}"`;
    case 'testId': return `Test ID: "${l.value}"${l.kendoWrapper ? ' (Kendo control)' : ''}`;
    case 'placeholder': return `Placeholder: "${l.text}"`;
    case 'text': return `Text: "${l.text}"`;
    case 'css': return `CSS: ${l.css}`;
    default: return JSON.stringify(l);
  }
}

function mount(...nodes) {
  $('#view').replaceChildren(...nodes.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
}

// ---------------------------------------------------------------- app state
const S = {
  state: null,
  env: localStorage.getItem('vts.env') || '',
  run: { tests: new Map(), order: [], log: [], running: false, error: '' },
  rec: null,
  editor: null,
};

async function refresh() {
  S.state = await api('GET', '/state');
  const envs = Object.keys(S.state.project.environments);
  if (!envs.includes(S.env)) S.env = S.state.project.defaultEnvironment;
  const sel = $('#envSelect');
  sel.replaceChildren(...envs.map((e) => h('option', { value: e }, e)));
  sel.value = S.env;
  S.rec = S.state.recording;
  S.run.running = S.state.running;
  $('#busy').hidden = !S.state.busy;
  $('#busy').textContent = S.state.busy;
}

$('#envSelect').addEventListener('change', (e) => { S.env = e.target.value; localStorage.setItem('vts.env', S.env); });

// ---------------------------------------------------------------- live events
function connectEvents() {
  const es = new EventSource('/api/events');
  es.onmessage = (m) => {
    const e = JSON.parse(m.data);
    if (e.type === 'busy') { $('#busy').hidden = !e.message; $('#busy').textContent = e.message; return; }
    if (e.type.startsWith('rec.')) return onRecEvent(e);
    if (e.type.startsWith('run.')) return onRunEvent(e);
  };
  es.onerror = () => { /* the browser reconnects automatically */ };
}

function onRecEvent(e) {
  if (e.type === 'rec.started') { S.rec = { name: e.name, testId: e.testId, steps: [], paused: false, checkMode: false }; if (route().view !== 'record') location.hash = '#/record'; else render(); return; }
  if (!S.rec && e.type !== 'rec.stopped') return;
  switch (e.type) {
    case 'rec.step': S.rec.steps.push(e.step); break;
    case 'rec.stepUpdated': S.rec.steps[S.rec.steps.length - 1] = e.step; break;
    case 'rec.state': S.rec.paused = e.paused; S.rec.checkMode = e.checkMode; break;
    case 'rec.warning': toast(e.message, true); break;
    case 'rec.error': toast(e.message, true); break;
    case 'rec.stopped':
      S.rec = null;
      if (e.saved && e.testId) { toast('Recording saved.'); location.hash = `#/test/${e.testId}`; return; }
      location.hash = '#/tests';
      return;
  }
  if (route().view !== 'record') return;
  // New steps only refresh the list, so the toolbar buttons are not replaced under the tester's mouse.
  if ((e.type === 'rec.step' || e.type === 'rec.stepUpdated') && $('#recSteps')) $('#recSteps').replaceChildren(recStepList());
  else renderRecording();
}

function runKey(e) { return `${e.testId}#${e.repeat ?? 0}`; }

function onRunEvent(e) {
  const R = S.run;
  switch (e.type) {
    case 'run.runStart': R.tests = new Map(); R.order = []; R.log = []; R.running = true; R.error = ''; R.summary = null; break;
    case 'run.error': R.error = e.message; break;
    case 'run.testBegin': {
      const k = runKey(e);
      R.tests.set(k, { title: e.title, project: e.project, status: 'running', steps: [], error: '', attachments: [], repeat: e.repeat });
      R.order.push(k);
      break;
    }
    case 'run.stepBegin': { const t = R.tests.get(runKey(e)) || last(R); if (t) t.steps.push({ title: e.title, depth: e.depth, status: 'running' }); break; }
    case 'run.stepEnd': {
      const t = R.tests.get(runKey(e)) || last(R);
      if (t) {
        const s = [...t.steps].reverse().find((x) => x.title === e.title && x.status === 'running');
        if (s) { s.status = e.ok ? 'ok' : 'fail'; s.error = e.error; }
      }
      break;
    }
    case 'run.testEnd': {
      const t = R.tests.get(runKey(e)) || last(R);
      if (t) { t.status = e.status; t.error = e.error || ''; t.attachments = e.attachments || []; t.durationMs = e.durationMs; }
      break;
    }
    case 'run.log': R.log.push(e.line); if (R.log.length > 2000) R.log.shift(); break;
    case 'run.runEnd': R.running = false; R.summary = e.summary; refresh().catch(() => {}); break;
  }
  if (route().view === 'run') scheduleRunRender();
}
function last(R) { return R.tests.get(R.order[R.order.length - 1]); }
let runRenderPending = false;
function scheduleRunRender() {
  if (runRenderPending) return;
  runRenderPending = true;
  requestAnimationFrame(() => { runRenderPending = false; renderRun(); });
}

// ---------------------------------------------------------------- routing
function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  return { view: parts[0] || 'tests', id: parts[1] ? decodeURIComponent(parts[1]) : null };
}

async function render() {
  const r = route();
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === r.view || (r.view === 'test' && a.dataset.nav === 'tests')));
  try {
    await refresh();
    if (S.rec && r.view !== 'record') { location.hash = '#/record'; return; }
    if (r.view === 'tests') return renderTests();
    if (r.view === 'test') return renderEditor(r.id);
    if (r.view === 'record') return renderRecording();
    if (r.view === 'run') return renderRun();
    if (r.view === 'settings') return renderSettings();
    location.hash = '#/tests';
  } catch (e) {
    showError(e);
  }
}

window.addEventListener('hashchange', () => {
  if (S.editor?.dirty && route().view !== 'test' && !confirmLeave()) return;
  render();
});
function confirmLeave() {
  // Unsaved edits: keep them in memory and warn with a toast instead of a blocking dialog.
  toast('You left the test editor with unsaved changes. Open the test again to see them, then Save.', true);
  return true;
}

// ---------------------------------------------------------------- Tests view
function renderTests() {
  S.editor = null;
  const st = S.state;
  const lastStatus = new Map();
  for (const t of st.lastRun?.tests ?? []) lastStatus.set(t.title.replace(/ \[.*\]$/, ''), t.status === 'passed' && lastStatus.get(t.title.replace(/ \[.*\]$/, '')) !== 'failed' ? 'passed' : t.status);
  const selected = new Set();

  const recName = h('input', { id: 'recName', placeholder: 'e.g. Add producer with Texas license', value: '' });
  const recStart = h('input', { id: 'recStart', value: st.project.homePath || '/', placeholder: '/path/to/start' });
  const repeat = h('input', { id: 'repeat', type: 'number', min: 1, max: 50, value: 1, style: 'width:4.5rem' });
  const headed = h('input', { id: 'headed', type: 'checkbox' });

  const startRec = (role) => act(async () => {
    const name = recName.value.trim() || (role === 'login' ? 'Sign in' : '');
    if (!name) { toast('Give the test a name first.', true); recName.focus(); return; }
    toast('Opening the recording browser...');
    await api('POST', '/record/start', { name, startPath: recStart.value.trim() || '/', env: S.env, role });
  });

  const runTests = (opts) => act(async () => {
    await api('POST', '/run', { env: S.env, repeat: Number(repeat.value) || 1, headed: headed.checked, ...opts });
    location.hash = '#/run';
  });

  const rows = st.tests.map((t) => {
    const cb = h('input', { type: 'checkbox', 'aria-label': `Select ${t.name}`, onchange: (e) => (e.target.checked ? selected.add(t.id) : selected.delete(t.id)) });
    const status = lastStatus.get(t.name);
    return h('tr', { class: 'clickable', onclick: (e) => { if (e.target !== cb) location.hash = `#/test/${t.id}`; } },
      h('td', {}, cb),
      h('td', {}, h('a', { href: `#/test/${t.id}` }, t.name), ' ', t.role === 'login' ? h('span', { class: 'pill login', title: 'Runs before every other test' }, 'login test') : null),
      h('td', {}, String(t.steps)),
      h('td', {}, t.data ? t.data : h('span', { class: 'muted' }, '-')),
      h('td', {}, t.weak ? h('span', { class: 'flag', title: 'Controls with weak locators' }, `⚠ ${t.weak} weak`) : h('span', { class: 'muted' }, '-')),
      h('td', {}, status ? h('span', { class: `pill ${status === 'passed' ? 'ok' : 'bad'}` }, status) : h('span', { class: 'muted' }, 'not run')),
    );
  });

  mount(
    h('h1', {}, 'Tests'),
    st.problems.length ? h('div', { class: 'panel problems' }, 'Some files have problems:\n', st.problems.map((p) => `- ${p.file}: ${p.message}\n`)) : null,
    !st.project.loginTest ? h('div', { class: 'panel' }, h('strong', {}, 'No login test yet. '), 'Set the base URL, user name and password in ', h('a', { href: '#/settings' }, 'Settings'), ', then record a login test. It will run before every other test.') : null,
    h('div', { class: 'panel' },
      h('h2', { style: 'margin-top:0' }, 'Record a new test'),
      h('div', { class: 'grid2' },
        h('label', { class: 'field' }, h('span', {}, 'Test name'), recName),
        h('label', { class: 'field' }, h('span', {}, `Start page (after ${st.project.environments[S.env]?.baseUrl ?? ''})`), recStart)),
      h('div', { class: 'toolbar' },
        h('button', { class: 'rec', onclick: () => startRec('test') }, '● Record new test'),
        h('button', { onclick: () => startRec('login') }, 'Record login test'),
        h('span', { class: 'hint' }, 'A browser window opens. Use the application as normal. Come back here to pause, add checks or stop.'))),
    h('div', { class: 'panel' },
      h('div', { class: 'toolbar' },
        h('button', { class: 'primary', onclick: () => runTests({ testIds: [...selected] }), disabled: !st.tests.length }, '▶ Run selected'),
        h('button', { onclick: () => runTests({}) , disabled: !st.tests.length }, 'Run all'),
        h('button', { onclick: () => runTests({ rerunFailed: true }), disabled: !st.lastRun }, 'Rerun failed'),
        h('label', {}, 'Repeat ', repeat, ' times'),
        h('label', {}, headed, ' Show the browser'),
        h('span', { class: 'spacer' }),
        h('button', { onclick: () => act(async () => { const name = recName.value.trim() || 'New test'; const r = await api('POST', '/tests', { name, startPath: recStart.value.trim() || '/' }); location.hash = `#/test/${r.id}`; }) }, '+ Empty test')),
      st.tests.length
        ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Name'), h('th', {}, 'Steps'), h('th', {}, 'Data'), h('th', {}, 'Locators'), h('th', {}, 'Last run'))), h('tbody', {}, rows))
        : h('p', { class: 'muted' }, 'No tests yet. Record one above.')),
  );
}

// ---------------------------------------------------------------- Recording view
function renderRecording() {
  const R = S.rec;
  if (!R) { location.hash = '#/tests'; return; }
  mount(
    h('h1', {}, `Recording: ${R.name}`),
    h('div', { class: 'rec-banner' },
      h('span', { class: `rec-dot ${R.paused ? 'paused' : ''}` }),
      h('strong', {}, R.paused ? 'Paused' : R.checkMode ? 'Click the element to check in the recording browser' : 'Recording'),
      h('span', { class: 'spacer', style: 'flex:1' }),
      R.paused
        ? h('button', { onclick: () => act(() => api('POST', '/record/resume')) }, '▶ Resume')
        : h('button', { onclick: () => act(() => api('POST', '/record/pause')) }, '❚❚ Pause'),
      h('button', { class: R.checkMode ? 'primary' : '', onclick: () => act(() => api('POST', '/record/check', { on: !R.checkMode })), disabled: R.paused }, R.checkMode ? 'Cancel check' : '✓ Add check'),
      h('button', { class: 'primary', onclick: () => act(() => api('POST', '/record/stop')) }, '■ Stop and save'),
      h('button', { class: 'danger', onclick: () => act(() => api('POST', '/record/cancel')) }, 'Discard')),
    h('p', { class: 'hint' }, 'Tip: click "Add check", then click any text, field, check box or grid cell in the recording browser to check it. You can also hold Alt and click.'),
    h('div', { class: 'panel', id: 'recSteps' }, recStepList()),
  );
}

function recStepList() {
  const R = S.rec;
  if (!R.steps.length) return h('p', { class: 'muted' }, 'Steps appear here as you work in the recording browser.');
  return h('ol', { class: 'steps' }, R.steps.map((s, i) => h('li', { class: 'step' }, h('span', { class: 'no' }, String(i + 1)), h('span', { class: 'title' }, quickTitle(s)))));
}

function quickTitle(s) {
  const el = s.element ? s.element.split('.')[1] : '';
  switch (s.action) {
    case 'goto': return `Go to ${s.url}`;
    case 'fill': return `Type "${s.value}" in ${el}`;
    case 'kendo.select': return `Select "${s.value}" in ${el}`;
    case 'kendo.multiSelect': return `Set ${el} to ${(s.values || []).join(', ')}`;
    case 'kendo.setDate': return `Set ${el} to ${s.value}`;
    case 'kendo.dialog': return `Click "${s.button}" in ${el} window`;
    case 'kendo.gridAction': return `${s.cellAction === 'clickButton' ? `Click "${s.button}"` : 'Click cell'} in ${el} row where ${s.row?.column} = "${s.row?.equals}"`;
    case 'assert': return `Check ${el} ${s.assert?.kind}${s.assert?.expected !== undefined ? ` "${s.assert.expected}"` : ''}`;
    case 'press': return `Press ${s.key}`;
    case 'check': return `Tick ${el}`;
    case 'uncheck': return `Untick ${el}`;
    case 'selectOption': return `Choose "${s.value}" in ${el}`;
    default: return `${s.action} ${el}`;
  }
}

// ---------------------------------------------------------------- Editor view
async function renderEditor(id) {
  if (!S.editor || S.editor.test.id !== id) {
    const { test, titles } = await api('GET', `/tests/${encodeURIComponent(id)}`);
    const pages = {};
    for (const p of S.state.pages) pages[p.page] = clone(p);
    S.editor = { test: clone(test), titles, pages, changedPages: new Set(), selectedId: null, marked: new Set(), dirty: false, tab: 'steps' };
  }
  drawEditor();
}

function markDirty() {
  S.editor.dirty = true;
  scheduleTitles();
}
let titleTimer;
function scheduleTitles() {
  clearTimeout(titleTimer);
  titleTimer = setTimeout(async () => {
    try { const r = await api('POST', '/titles', { test: S.editor.test }); S.editor.titles = r.titles; drawEditor(); } catch { /* keep old titles */ }
  }, 250);
}

function locate(steps, id) {
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].id === id) return { arr: steps, index: i };
    if (isGroup(steps[i])) {
      const j = steps[i].steps.findIndex((s) => s.id === id);
      if (j >= 0) return { arr: steps[i].steps, index: j, group: steps[i] };
    }
  }
  return null;
}

function newId(prefix = 's') {
  const used = new Set();
  for (const s of S.editor.test.steps) { used.add(s.id); if (isGroup(s)) s.steps.forEach((x) => used.add(x.id)); }
  let n = used.size + 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

function elementInfo(ref) {
  if (!ref) return null;
  const [p, n] = ref.split('.');
  const el = S.editor.pages[p]?.elements[n];
  return el ? { page: p, name: n, el } : null;
}

function drawEditor() {
  const E = S.editor;
  const t = E.test;
  let no = 0;
  const rows = [];
  const stepRow = (s, inGroup) => {
    no++;
    const info = elementInfo(s.element);
    const weak = info && info.el.strength === 'weak';
    const li = h('li', {
      class: `step ${inGroup ? 'in-group' : ''} ${E.selectedId === s.id ? 'selected' : ''} ${s.disabled ? 'disabled' : ''}`,
      draggable: 'true', dataset: { id: s.id },
    },
      h('input', { type: 'checkbox', title: 'Mark for grouping', 'aria-label': `Mark step ${no}`, checked: E.marked.has(s.id), disabled: inGroup, onchange: (e) => { e.target.checked ? E.marked.add(s.id) : E.marked.delete(s.id); } }),
      h('span', { class: 'handle', title: 'Drag to move' }, '⠿'),
      h('span', { class: 'no' }, String(no)),
      h('span', { class: 'title', onclick: () => { E.selectedId = s.id; drawEditor(); } }, E.titles[s.id] || quickTitle(s)),
      weak ? h('span', { class: 'flag', title: 'Weak locator: this control may be hard to find in future builds' }, '⚠') : null,
      h('span', { class: 'actions' },
        h('button', { class: 'small', title: 'Move up', 'aria-label': 'Move up', onclick: () => moveStep(s.id, -1) }, '↑'),
        h('button', { class: 'small', title: 'Move down', 'aria-label': 'Move down', onclick: () => moveStep(s.id, 1) }, '↓'),
        h('button', { class: 'small', title: 'Duplicate', 'aria-label': 'Duplicate', onclick: () => duplicateStep(s.id) }, '⧉'),
        h('button', { class: 'small danger', title: 'Delete', 'aria-label': 'Delete', onclick: () => deleteStep(s.id) }, '✕')));
    addDnD(li, s.id);
    rows.push(li);
  };
  for (const item of t.steps) {
    if (isGroup(item)) {
      const head = h('li', { class: 'group-head', dataset: { id: item.id }, draggable: 'true' },
        h('span', { class: 'handle' }, '⠿'),
        h('input', { value: item.group, 'aria-label': 'Group name', onchange: (e) => { item.group = e.target.value; markDirty(); } }),
        h('span', { class: 'spacer', style: 'flex:1' }),
        h('button', { class: 'small', onclick: () => ungroup(item.id) }, 'Ungroup'));
      addDnD(head, item.id);
      rows.push(head);
      item.steps.forEach((s) => stepRow(s, true));
    } else stepRow(item, false);
  }

  const tabs = [['steps', 'Steps'], ['variables', 'Variables'], ['data', 'Test data'], ['elements', 'Controls']];
  mount(
    h('div', { class: 'toolbar' },
      h('a', { href: '#/tests' }, '← Tests'),
      h('input', { value: t.name, 'aria-label': 'Test name', style: 'font-size:1.15rem;font-weight:600;min-width:22rem', onchange: (e) => { t.name = e.target.value; markDirty(); } }),
      t.role === 'login' ? h('span', { class: 'pill login' }, 'login test') : null,
      h('span', { class: 'spacer' }),
      E.dirty ? h('span', { class: 'warn' }, 'Unsaved changes') : null,
      h('button', { class: 'primary', onclick: saveTest }, 'Save'),
      h('button', { onclick: () => act(async () => { if (E.dirty) await saveTest(); await api('POST', '/run', { env: S.env, testIds: [t.id] }); location.hash = '#/run'; }) }, '▶ Run'),
      h('button', { onclick: () => act(async () => { if (E.dirty) await saveTest(); await api('POST', '/record/start', { testId: t.id, env: S.env, startPath: lastUrlOf(t) }); }) }, '● Record more steps'),
      h('button', { onclick: () => act(async () => { const r = await api('POST', `/tests/${t.id}/duplicate`); location.hash = `#/test/${r.id}`; }) }, 'Duplicate test'),
      h('button', { class: 'danger', onclick: () => deleteTest(t) }, 'Delete test')),
    h('div', { class: 'toolbar' }, tabs.map(([k, label]) => h('button', { class: E.tab === k ? 'primary' : '', onclick: () => { E.tab = k; drawEditor(); } }, label))),
    E.tab === 'steps' ? h('div', { class: 'editor' },
      h('div', { class: 'panel' },
        h('div', { class: 'toolbar' },
          addStepMenu(),
          h('button', { onclick: () => addStep('assert') }, '+ Add check'),
          h('button', { onclick: groupMarked }, 'Group marked steps')),
        h('ol', { class: 'steps' }, rows)),
      h('div', { class: 'panel' }, stepDetail())) : null,
    E.tab === 'variables' ? variablesPanel() : null,
    E.tab === 'data' ? dataPanel() : null,
    E.tab === 'elements' ? elementsPanel() : null,
  );
}

function lastUrlOf(t) {
  const steps = flat(t.steps).filter((s) => s.recorded?.url || s.url);
  const lastStep = steps[steps.length - 1];
  const base = S.state.project.environments[S.env]?.baseUrl?.replace(/\/$/, '') ?? '';
  const u = lastStep?.recorded?.url || lastStep?.url || '/';
  return u.startsWith(base) ? u.slice(base.length) || '/' : u;
}

function addStepMenu() {
  const sel = h('select', { 'aria-label': 'Add step' }, h('option', { value: '' }, '+ Add step...'), ACTIONS.map(([v, l]) => h('option', { value: v }, l)));
  sel.addEventListener('change', () => { if (sel.value) addStep(sel.value); });
  return sel;
}

function defaultsFor(action) {
  const firstEl = Object.entries(S.editor.pages).flatMap(([p, f]) => Object.keys(f.elements).map((n) => `${p}.${n}`))[0];
  const s = { id: newId(), action };
  if (action === 'goto') s.url = '/';
  if (NEEDS_ELEMENT.has(action) || action === 'assert') s.element = firstEl;
  if (['fill', 'kendo.select', 'kendo.setDate', 'selectOption'].includes(action)) s.value = '';
  if (action === 'kendo.multiSelect') s.values = [];
  if (action === 'press') s.key = 'Enter';
  if (action === 'kendo.gridAction') { s.row = { column: '', equals: '' }; s.cellAction = 'clickButton'; s.button = ''; s.column = null; }
  if (action === 'kendo.dialog') s.button = 'OK';
  if (action === 'assert') s.assert = { kind: 'visible' };
  if (action === 'custom') { const c = S.state.custom[0]; s.custom = { module: c?.module ?? 'custom/steps.ts', export: c?.exports[0] ?? 'myStep', args: {} }; delete s.element; }
  if (!s.element) delete s.element;
  return s;
}

function addStep(action) {
  const E = S.editor;
  const s = defaultsFor(action);
  const loc = E.selectedId ? locate(E.test.steps, E.selectedId) : null;
  if (loc) loc.arr.splice(loc.index + 1, 0, s); else E.test.steps.push(s);
  E.selectedId = s.id;
  markDirty();
  drawEditor();
}

function moveStep(id, delta) {
  const loc = locate(S.editor.test.steps, id);
  if (!loc) return;
  const j = loc.index + delta;
  if (j < 0 || j >= loc.arr.length) return;
  const [s] = loc.arr.splice(loc.index, 1);
  loc.arr.splice(j, 0, s);
  markDirty();
  drawEditor();
}

function duplicateStep(id) {
  const loc = locate(S.editor.test.steps, id);
  const copy = clone(loc.arr[loc.index]);
  copy.id = newId();
  delete copy.recorded;
  loc.arr.splice(loc.index + 1, 0, copy);
  S.editor.selectedId = copy.id;
  markDirty();
  drawEditor();
}

function deleteStep(id) {
  const loc = locate(S.editor.test.steps, id);
  loc.arr.splice(loc.index, 1);
  if (loc.group && loc.group.steps.length === 0) {
    const gi = S.editor.test.steps.indexOf(loc.group);
    S.editor.test.steps.splice(gi, 1);
  }
  if (S.editor.selectedId === id) S.editor.selectedId = null;
  markDirty();
  drawEditor();
}

function groupMarked() {
  const E = S.editor;
  const ids = E.test.steps.filter((s) => !isGroup(s) && E.marked.has(s.id)).map((s) => s.id);
  if (!ids.length) { toast('Tick the box next to the steps you want to group first.', true); return; }
  const first = E.test.steps.findIndex((s) => s.id === ids[0]);
  const steps = E.test.steps.filter((s) => ids.includes(s.id));
  E.test.steps = E.test.steps.filter((s) => !ids.includes(s.id));
  E.test.steps.splice(first, 0, { id: newId('g'), group: 'New group', steps });
  E.marked.clear();
  markDirty();
  drawEditor();
}

function ungroup(groupId) {
  const E = S.editor;
  const i = E.test.steps.findIndex((s) => s.id === groupId);
  const g = E.test.steps[i];
  E.test.steps.splice(i, 1, ...g.steps);
  markDirty();
  drawEditor();
}

let dragId = null;
function addDnD(li, id) {
  li.addEventListener('dragstart', (e) => { dragId = id; e.dataTransfer.effectAllowed = 'move'; });
  li.addEventListener('dragover', (e) => { if (dragId && dragId !== id) { e.preventDefault(); li.classList.add('dragover'); } });
  li.addEventListener('dragleave', () => li.classList.remove('dragover'));
  li.addEventListener('drop', (e) => {
    e.preventDefault();
    li.classList.remove('dragover');
    if (!dragId || dragId === id) return;
    const steps = S.editor.test.steps;
    const from = locate(steps, dragId);
    const moving = from.arr[from.index];
    if (isGroup(moving) && locate(steps, id)?.group) { toast('A group cannot be put inside another group.', true); return; }
    from.arr.splice(from.index, 1);
    if (from.group && from.group.steps.length === 0) steps.splice(steps.indexOf(from.group), 1);
    const to = locate(steps, id);
    to.arr.splice(to.index, 0, moving);
    dragId = null;
    markDirty();
    drawEditor();
  });
  li.addEventListener('dragend', () => { dragId = null; });
}

// ---- step detail form
function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', {}, label), input, hint ? h('div', { class: 'hint' }, hint) : null);
}
function textInput(value, onInput, attrs = {}) {
  return h('input', { value: value ?? '', oninput: (e) => onInput(e.target.value), ...attrs });
}

function elementSelect(s, filterKinds) {
  const E = S.editor;
  const opts = [];
  for (const [p, f] of Object.entries(E.pages)) {
    const items = Object.entries(f.elements).filter(([, el]) => !filterKinds || filterKinds.includes(el.kind));
    if (!items.length) continue;
    opts.push(h('optgroup', { label: p }, items.map(([n, el]) => h('option', { value: `${p}.${n}` }, `${el.description} (${KIND_LABEL[el.kind] ?? el.kind})${el.strength === 'weak' ? ' ⚠' : ''}`))));
  }
  const sel = h('select', { onchange: (e) => { s.element = e.target.value; markDirty(); drawEditor(); } }, h('option', { value: '' }, '(none)'), opts);
  sel.value = s.element ?? '';
  return sel;
}

function stepDetail() {
  const E = S.editor;
  if (!E.selectedId) return h('p', { class: 'muted' }, 'Select a step to edit it.');
  const loc = locate(E.test.steps, E.selectedId);
  if (!loc) return h('p', { class: 'muted' }, 'Select a step to edit it.');
  const s = loc.arr[loc.index];
  const set = (k, v) => { s[k] = v; markDirty(); };
  const parts = [h('h2', { style: 'margin-top:0' }, E.titles[s.id] || quickTitle(s))];

  const actionSel = h('select', { onchange: (e) => { const d = defaultsFor(e.target.value); const keep = { id: s.id, element: s.element, label: s.label, disabled: s.disabled }; Object.keys(s).forEach((k) => delete s[k]); Object.assign(s, d, Object.fromEntries(Object.entries(keep).filter(([, v]) => v !== undefined))); if (!NEEDS_ELEMENT.has(s.action) && s.action !== 'assert' && s.action !== 'press') delete s.element; markDirty(); drawEditor(); } }, ACTIONS.map(([v, l]) => h('option', { value: v }, l)));
  actionSel.value = s.action;
  parts.push(field('What to do', actionSel));

  if (NEEDS_ELEMENT.has(s.action) || s.action === 'press' || (s.action === 'assert' && s.assert?.kind !== 'url')) {
    const kinds = s.action === 'kendo.select' ? ['kendo.dropdownlist', 'kendo.combobox'] : s.action === 'kendo.multiSelect' ? ['kendo.multiselect'] : s.action === 'kendo.setDate' ? ['kendo.datepicker'] : s.action === 'kendo.gridAction' || ['gridCell', 'gridRowExists', 'gridRowCount'].includes(s.assert?.kind) ? ['kendo.grid'] : s.action === 'kendo.dialog' ? ['kendo.window', 'kendo.dialog'] : null;
    parts.push(field('Control', elementSelect(s, kinds), s.action === 'press' ? 'Leave empty to press the key on the page.' : null));
  }
  const varHint = 'Use {{name}} to insert a variable, for example {{firstName}}.';
  switch (s.action) {
    case 'goto': parts.push(field('Page address', textInput(s.url, (v) => set('url', v)), 'A path such as /onboarding is added to the environment base URL.')); break;
    case 'fill': case 'kendo.select': case 'kendo.setDate': case 'selectOption':
      parts.push(field(s.action === 'kendo.setDate' ? `Date (${S.state.project.dateFormat})` : 'Value', textInput(s.value, (v) => set('value', v)), varHint)); break;
    case 'kendo.multiSelect': parts.push(field('Values (comma separated)', textInput((s.values || []).join(', '), (v) => set('values', v.split(',').map((x) => x.trim()).filter(Boolean))), varHint)); break;
    case 'press': parts.push(field('Key', textInput(s.key, (v) => set('key', v)), 'For example Enter, Tab, Escape, ArrowDown.')); break;
    case 'kendo.dialog': parts.push(field('Button name', textInput(s.button, (v) => set('button', v)))); break;
    case 'kendo.gridAction': {
      s.row = s.row || { column: '', equals: '' };
      parts.push(h('div', { class: 'grid2' },
        field('Find the row where column', textInput(s.row.column, (v) => { s.row.column = v; markDirty(); })),
        field('equals', textInput(s.row.equals, (v) => { s.row.equals = v; markDirty(); }))));
      const ca = h('select', { onchange: (e) => { set('cellAction', e.target.value); drawEditor(); } }, h('option', { value: 'clickButton' }, 'Click a button in the row'), h('option', { value: 'click' }, 'Click a cell'));
      ca.value = s.cellAction || 'clickButton';
      parts.push(field('Then', ca));
      parts.push(h('div', { class: 'grid2' },
        field('In column (optional)', textInput(s.column ?? '', (v) => set('column', v || null))),
        s.cellAction === 'clickButton' ? field('Button name', textInput(s.button ?? '', (v) => set('button', v))) : h('span')));
      break;
    }
    case 'assert': {
      s.assert = s.assert || { kind: 'visible' };
      const k = h('select', { onchange: (e) => { s.assert.kind = e.target.value; if (!CHECKS_WITH_EXPECTED.has(s.assert.kind)) delete s.assert.expected; else s.assert.expected = s.assert.expected ?? ''; if (['gridCell', 'gridRowExists'].includes(s.assert.kind)) s.row = s.row || { column: '', equals: '' }; else { delete s.row; delete s.column; } if (s.assert.kind === 'url') delete s.element; markDirty(); drawEditor(); } }, CHECKS.map(([v, l]) => h('option', { value: v }, l)));
      k.value = s.assert.kind;
      parts.push(field('Check that it', k));
      if (['gridCell', 'gridRowExists'].includes(s.assert.kind)) {
        s.row = s.row || { column: '', equals: '' };
        parts.push(h('div', { class: 'grid2' },
          field('Row where column', textInput(s.row.column, (v) => { s.row.column = v; markDirty(); })),
          field('equals', textInput(s.row.equals, (v) => { s.row.equals = v; markDirty(); }))));
        if (s.assert.kind === 'gridCell') parts.push(field('Column to check', textInput(s.column ?? '', (v) => set('column', v))));
      }
      if (CHECKS_WITH_EXPECTED.has(s.assert.kind)) parts.push(field('Expected', textInput(s.assert.expected, (v) => { s.assert.expected = v; markDirty(); }), varHint));
      parts.push(field('Wait up to (seconds, optional)', textInput(s.assert.timeoutMs ? String(s.assert.timeoutMs / 1000) : '', (v) => { const n = Number(v); if (v && n >= 1) s.assert.timeoutMs = Math.round(n * 1000); else delete s.assert.timeoutMs; markDirty(); }, { type: 'number', min: 1, max: 120 })));
      break;
    }
    case 'custom': {
      s.custom = s.custom || { module: '', export: '', args: {} };
      const mod = h('select', { onchange: (e) => { s.custom.module = e.target.value; s.custom.export = (S.state.custom.find((c) => c.module === e.target.value)?.exports ?? [''])[0]; markDirty(); drawEditor(); } }, S.state.custom.map((c) => h('option', { value: c.module }, c.module)));
      mod.value = s.custom.module;
      const fn = h('select', { onchange: (e) => { s.custom.export = e.target.value; markDirty(); } }, (S.state.custom.find((c) => c.module === s.custom.module)?.exports ?? []).map((x) => h('option', { value: x }, x)));
      fn.value = s.custom.export;
      const args = h('textarea', { rows: 4 }, JSON.stringify(s.custom.args ?? {}, null, 2));
      args.addEventListener('change', () => { try { s.custom.args = JSON.parse(args.value || '{}'); markDirty(); } catch { toast('Arguments must be valid JSON, for example {"fee": 50}', true); } });
      parts.push(S.state.custom.length ? field('File', mod) : h('p', { class: 'warn' }, 'No custom step files yet. A developer can create one in Settings.'));
      parts.push(field('Function', fn), field('Arguments (JSON)', args, 'Custom code lives in the custom folder and is never changed by the Studio.'));
      break;
    }
  }
  parts.push(field('Step name (optional)', textInput(s.label, (v) => { if (v) s.label = v; else delete s.label; markDirty(); }), 'Leave empty to use the automatic name.'));
  parts.push(h('label', {}, h('input', { type: 'checkbox', checked: !!s.disabled, onchange: (e) => { if (e.target.checked) s.disabled = true; else delete s.disabled; markDirty(); drawEditor(); } }), ' Skip this step when running'));

  const info = elementInfo(s.element);
  if (info) parts.push(elementCard(info.page, info.name));
  return parts;
}

function elementCard(page, name) {
  const E = S.editor;
  const el = E.pages[page].elements[name];
  const radios = el.locators.map((l, i) => h('label', {},
    h('input', { type: 'radio', name: `loc-${page}-${name}`, checked: i === 0, onchange: () => {
      const [chosen] = el.locators.splice(i, 1);
      el.locators.unshift(chosen);
      el.strength = strengthOf(chosen);
      el.warnings = el.warnings.filter((w) => !/weak locator|auto-generated/.test(w));
      E.changedPages.add(page);
      markDirty();
      drawEditor();
    } }),
    ' ', describeLocator(l), i === 0 ? h('span', { class: 'muted' }, ' (used)') : null));
  return h('div', { class: 'panel' },
    h('h2', { style: 'margin-top:0' }, `Control: ${el.description}`),
    h('div', {}, h('span', { class: 'pill' }, KIND_LABEL[el.kind] ?? el.kind), ' ', h('span', { class: `pill ${el.strength === 'strong' ? 'ok' : el.strength === 'ok' ? '' : 'warn'}` }, `locator: ${el.strength}`), ' ', h('span', { class: 'muted' }, `${page}.${name}`)),
    el.warnings.map((w) => h('p', { class: 'warn' }, '⚠ ', w)),
    h('div', { class: 'locators' }, h('p', { class: 'hint' }, 'How the test finds this control. The first one is used. The others are never used automatically; pick one here if the first stops working.'), radios),
    field('Name shown in steps', textInput(el.description, (v) => { el.description = v || el.description; E.changedPages.add(page); markDirty(); })));
}

function variablesPanel() {
  const E = S.editor;
  const vars = E.test.variables || (E.test.variables = {});
  const cols = E.dataColumns || [];
  const rows = Object.entries(vars).map(([name, v]) => {
    const source = v.fromData !== undefined ? 'data' : v.fromEnv !== undefined ? 'env' : 'value';
    const srcSel = h('select', { onchange: (e) => { const nv = {}; if (e.target.value === 'data') nv.fromData = cols[0] ?? name; else if (e.target.value === 'env') nv.fromEnv = name.toUpperCase(); else nv.value = ''; if (v.secret && e.target.value === 'env') nv.secret = true; vars[name] = nv; markDirty(); drawEditor(); } },
      h('option', { value: 'value' }, 'Fixed value'), h('option', { value: 'data' }, 'Column in test data'), h('option', { value: 'env' }, 'Environment variable'));
    srcSel.value = source;
    const valInput = source === 'value' ? textInput(v.value, (x) => { v.value = x; markDirty(); })
      : source === 'data' ? textInput(v.fromData, (x) => { v.fromData = x; markDirty(); }, { list: 'dataCols' })
        : textInput(v.fromEnv, (x) => { v.fromEnv = x.toUpperCase(); markDirty(); });
    return h('tr', {},
      h('td', {}, `{{${name}}}`),
      h('td', {}, srcSel),
      h('td', {}, valInput),
      h('td', {}, source === 'env' ? h('label', {}, h('input', { type: 'checkbox', checked: !!v.secret, onchange: (e) => { if (e.target.checked) v.secret = true; else delete v.secret; markDirty(); } }), ' secret') : h('span', { class: 'muted' }, '-')),
      h('td', {}, h('button', { class: 'small danger', onclick: () => { delete vars[name]; markDirty(); drawEditor(); } }, 'Remove')));
  });
  const newName = h('input', { placeholder: 'firstName', 'aria-label': 'New variable name' });
  return h('div', { class: 'panel' },
    h('h2', { style: 'margin-top:0' }, 'Variables'),
    h('p', { class: 'hint' }, 'Use {{name}} in any step value. {{baseUrl}}, {{username}} and {{password}} always exist and come from Settings. Secret values are hidden in step names, logs and reports.'),
    h('datalist', { id: 'dataCols' }, cols.map((c) => h('option', { value: c }))),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'Comes from'), h('th', {}, 'Value / column / variable'), h('th', {}, 'Secret'), h('th', {}, ''))), h('tbody', {}, rows)),
    h('div', { class: 'toolbar', style: 'margin-top:.6rem' }, newName, h('button', { onclick: () => { const n = newName.value.trim(); if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) { toast('Use letters, digits and _ only, starting with a letter.', true); return; } if (vars[n]) { toast('That variable already exists.', true); return; } vars[n] = { value: '' }; markDirty(); drawEditor(); } }, '+ Add variable')),
    h('p', { class: 'hint' }, 'For a secret environment variable, set its value once on this computer in Settings > Secret values.'));
}

function dataPanel() {
  const E = S.editor;
  const t = E.test;
  const files = S.state.data;
  const sel = h('select', { onchange: async (e) => { if (e.target.value) { t.data = { file: `data/${e.target.value}`, rowName: t.data?.rowName }; if (!t.data.rowName) delete t.data.rowName; } else delete t.data; E.dataText = null; markDirty(); await loadData(); drawEditor(); } }, h('option', { value: '' }, '(no data: run once)'), files.map((f) => h('option', { value: f }, f)));
  sel.value = t.data ? t.data.file.replace(/^data\//, '') : '';
  const area = h('textarea', { rows: 12, 'aria-label': 'CSV data' }, E.dataText ?? '');
  const newFile = h('input', { placeholder: 'producers.csv', 'aria-label': 'New data file name' });
  const rowName = textInput(t.data?.rowName ?? '', (v) => { if (!t.data) return; if (v) t.data.rowName = v; else delete t.data.rowName; markDirty(); }, { list: 'dataCols2' });
  if (t.data && E.dataText === undefined) loadData().then(drawEditor);
  return h('div', { class: 'panel' },
    h('h2', { style: 'margin-top:0' }, 'Test data (data-driven runs)'),
    h('p', { class: 'hint' }, 'The test runs once per row. The first line holds column names. Link columns to variables in the Variables tab. Use made-up (synthetic) data only.'),
    h('div', { class: 'grid2' }, field('Data file', sel), field('Name each run by column', rowName)),
    h('datalist', { id: 'dataCols2' }, (E.dataColumns || []).map((c) => h('option', { value: c }))),
    t.data ? [field(`Contents of ${t.data.file}`, area), h('button', { onclick: () => act(async () => { await api('PUT', `/data/${encodeURIComponent(t.data.file.replace(/^data\//, ''))}`, { text: area.value }); E.dataText = area.value; await loadData(); toast('Data saved.'); drawEditor(); }) }, 'Save data')] : null,
    h('div', { class: 'toolbar', style: 'margin-top:1rem' }, newFile, h('button', { onclick: () => act(async () => {
      let n = newFile.value.trim();
      if (!n) return;
      if (!n.endsWith('.csv')) n += '.csv';
      const cols = Object.entries(t.variables || {}).filter(([, v]) => v.fromData).map(([, v]) => v.fromData);
      await api('PUT', `/data/${encodeURIComponent(n)}`, { text: (cols.length ? cols.join(',') : 'name') + '\n' });
      await refresh();
      t.data = { file: `data/${n}` };
      E.dataText = undefined;
      markDirty();
      drawEditor();
    }) }, '+ New data file')));
}

async function loadData() {
  const E = S.editor;
  if (!E.test.data) { E.dataText = null; E.dataColumns = []; return; }
  try {
    const r = await api('GET', `/data/${encodeURIComponent(E.test.data.file.replace(/^data\//, ''))}`);
    E.dataText = r.text;
    E.dataColumns = (r.text.split(/\r?\n/)[0] || '').split(',').map((c) => c.replace(/^"|"$/g, '').trim()).filter(Boolean);
  } catch { E.dataText = ''; E.dataColumns = []; }
}

function elementsPanel() {
  const E = S.editor;
  const used = new Set(flat(E.test.steps).map((s) => s.element).filter(Boolean));
  const rows = [];
  for (const ref of used) {
    const info = elementInfo(ref);
    if (!info) { rows.push(h('tr', {}, h('td', {}, ref), h('td', { colspan: 3, class: 'bad' }, 'Missing'))); continue; }
    rows.push(h('tr', { class: 'clickable', onclick: () => { const st = flat(E.test.steps).find((s) => s.element === ref); E.selectedId = st?.id; E.tab = 'steps'; drawEditor(); } },
      h('td', {}, info.el.description),
      h('td', {}, KIND_LABEL[info.el.kind] ?? info.el.kind),
      h('td', {}, info.el.locators[0] ? describeLocator(info.el.locators[0]) : h('span', { class: 'bad' }, 'none')),
      h('td', {}, h('span', { class: `pill ${info.el.strength === 'strong' ? 'ok' : info.el.strength === 'weak' ? 'warn' : ''}` }, info.el.strength), info.el.warnings.length ? h('div', { class: 'warn hint' }, info.el.warnings.join(' ')) : null)));
  }
  return h('div', { class: 'panel' }, h('h2', { style: 'margin-top:0' }, 'Controls used by this test'),
    h('p', { class: 'hint' }, 'Controls are shared by all tests (one entry per control, no duplicates). Weak ones are marked; click a row to review it.'),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Control'), h('th', {}, 'Type'), h('th', {}, 'Found by'), h('th', {}, 'Strength'))), h('tbody', {}, rows)));
}

async function saveTest() {
  const E = S.editor;
  if (E.test.variables && !Object.keys(E.test.variables).length) delete E.test.variables;
  const pages = [...E.changedPages].map((p) => E.pages[p]);
  const r = await act(() => api('PUT', `/tests/${encodeURIComponent(E.test.id)}`, { test: E.test, pages }));
  if (!r) return;
  E.test = clone(r.test);
  E.titles = r.titles;
  E.dirty = false;
  E.changedPages.clear();
  toast('Saved.');
  drawEditor();
}

async function deleteTest(t) {
  const btn = document.activeElement;
  if (btn?.dataset?.confirm !== 'yes') {
    if (btn) { btn.dataset.confirm = 'yes'; btn.textContent = 'Click again to delete'; setTimeout(() => { delete btn.dataset.confirm; btn.textContent = 'Delete test'; }, 4000); }
    return;
  }
  await act(async () => { await api('DELETE', `/tests/${encodeURIComponent(t.id)}`); S.editor = null; location.hash = '#/tests'; });
}

// ---------------------------------------------------------------- Run view
async function renderRun() {
  const R = S.run;
  if (!R.order.length && !R.running) {
    // Show the last finished run from disk.
    const cur = await api('GET', '/run/current').catch(() => null);
    if (cur?.running) { for (const e of cur.events) onRunEvent({ ...e, type: `run.${e.type}` }); return; }
    if (cur?.last) {
      R.summary = cur.last;
      for (const [i, t] of cur.last.tests.entries()) {
        const k = `last#${i}`;
        R.tests.set(k, { title: t.title, status: t.status, steps: t.steps.map((s) => ({ title: s.title, status: s.ok ? 'ok' : 'fail', error: s.error })), error: t.error, attachments: t.attachments, durationMs: t.durationMs });
        R.order.push(k);
      }
      R.log = cur.log || [];
    }
  }
  const ws = (S.state?.workspace || '').replace(/\\/g, '/');
  const toUrl = (p) => { const n = p.replace(/\\/g, '/'); const i = n.indexOf('/results/'); return n.startsWith(ws) && i >= 0 ? n.slice(i) : null; };
  const cards = R.order.map((k) => {
    const t = R.tests.get(k);
    const icon = t.status === 'passed' ? h('span', { class: 'ok' }, '✓') : t.status === 'running' ? h('span', {}, '…') : t.status === 'skipped' ? h('span', { class: 'muted' }, '–') : h('span', { class: 'bad' }, '✗');
    const shots = (t.attachments || []).filter((a) => a.contentType === 'image/png' || /\.png$/.test(a.path || '')).map((a) => toUrl(a.path)).filter(Boolean);
    const trace = (t.attachments || []).find((a) => a.name === 'trace');
    return h('div', { class: 'panel' },
      h('div', { class: 'toolbar' }, icon, h('strong', {}, t.title), t.project === 'login' ? h('span', { class: 'pill login' }, 'login') : null, h('span', { class: 'spacer' }), t.durationMs ? h('span', { class: 'muted' }, `${(t.durationMs / 1000).toFixed(1)} s`) : null),
      h('ol', { class: 'steps' }, t.steps.map((s) => h('li', { class: 'step' },
        h('span', { class: 'status-icon' }, s.status === 'ok' ? h('span', { class: 'ok' }, '✓') : s.status === 'fail' ? h('span', { class: 'bad' }, '✗') : '…'),
        h('span', { class: 'title', style: s.depth ? 'margin-left:1.2rem' : '' }, s.title)))),
      t.error ? h('div', { class: 'failure' }, t.error) : null,
      shots.length ? h('div', { class: 'shots' }, h('div', { class: 'hint' }, 'Screenshot at the moment of failure:'), shots.map((u) => h('a', { href: u, target: '_blank' }, h('img', { src: u, alt: 'Screenshot of the failure' })))) : null,
      trace ? h('p', { class: 'hint' }, 'A step-by-step trace was saved. Open the HTML report and click the test to view it.') : null);
  });
  const s = R.summary;
  mount(
    h('h1', {}, R.running ? 'Running...' : 'Run results'),
    h('div', { class: 'toolbar' },
      R.running ? h('button', { class: 'danger', onclick: () => act(() => api('POST', '/run/stop')) }, '■ Stop run') : null,
      !R.running ? h('button', { onclick: () => act(async () => { await api('POST', '/run', { env: S.env, rerunFailed: true }); }) }, 'Rerun failed') : null,
      !R.running ? h('a', { class: 'button', href: '/report/index.html', target: '_blank' }, 'Open HTML report') : null,
      s ? h('span', { class: s.status === 'passed' ? 'ok' : 'bad' }, `${s.status.toUpperCase()}: ${s.passed} passed, ${s.failed} failed (environment ${s.env})`) : null),
    R.error ? h('div', { class: 'failure' }, R.error) : null,
    s?.errorMessage ? h('div', { class: 'failure' }, s.errorMessage) : null,
    cards.length ? cards : h('p', { class: 'muted' }, R.running ? 'Starting...' : 'No runs yet.'),
    h('details', {}, h('summary', {}, 'Technical log'), h('div', { class: 'log' }, R.log.join('\n'))),
  );
}

// ---------------------------------------------------------------- Settings view
function renderSettings() {
  const st = S.state;
  const project = clone(st.project);
  const envRows = Object.entries(project.environments).map(([key, env]) => {
    const pw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: st.passwords[key] ? 'saved (type to replace)' : 'not set', 'aria-label': `Password for ${key}` });
    return h('tr', {},
      h('td', {}, key),
      h('td', {}, textInput(env.baseUrl, (v) => { env.baseUrl = v; }, { 'aria-label': `Base URL for ${key}`, style: 'width:100%' })),
      h('td', {}, textInput(env.username ?? '', (v) => { env.username = v; }, { 'aria-label': `User name for ${key}` })),
      h('td', {}, pw, ' ', h('button', { class: 'small', onclick: () => act(async () => { if (!pw.value) { toast('Type the password first.', true); return; } await api('PUT', '/secret', { env: key, password: pw.value }); pw.value = ''; toast(`Password for ${key} saved on this computer only.`); await refresh(); renderSettings(); }) }, 'Save password'), st.passwords[key] ? h('span', { class: 'ok' }, ' ✓') : null),
      h('td', {}, Object.keys(project.environments).length > 1 ? h('button', { class: 'small danger', onclick: () => { delete project.environments[key]; if (project.defaultEnvironment === key) project.defaultEnvironment = Object.keys(project.environments)[0]; saveProject(project); } }, 'Remove') : null));
  });
  const newEnv = h('input', { placeholder: 'staging', 'aria-label': 'New environment name' });
  const loginSel = h('select', { onchange: (e) => { if (e.target.value) project.loginTest = e.target.value; else delete project.loginTest; } }, h('option', { value: '' }, '(none)'), st.tests.map((t) => h('option', { value: t.id }, t.name)));
  loginSel.value = project.loginTest ?? '';
  const defEnv = h('select', { onchange: (e) => { project.defaultEnvironment = e.target.value; } }, Object.keys(project.environments).map((e) => h('option', { value: e }, e)));
  defEnv.value = project.defaultEnvironment;
  const customName = h('input', { placeholder: 'premiumRules', 'aria-label': 'New custom step file name' });
  const secName = h('input', { placeholder: 'VUE_API_KEY', 'aria-label': 'Secret variable name' });
  const secVal = h('input', { type: 'password', autocomplete: 'new-password', 'aria-label': 'Secret value' });

  mount(
    h('h1', {}, 'Settings'),
    h('div', { class: 'panel' },
      h('h2', { style: 'margin-top:0' }, 'Environments and sign-in'),
      h('p', { class: 'hint' }, 'Passwords are stored only on this computer, in the workspace file .env.local, which is never shared. They are hidden in steps, logs and reports.'),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'Base URL'), h('th', {}, 'User name'), h('th', {}, 'Password'), h('th', {}, ''))), h('tbody', {}, envRows)),
      h('div', { class: 'toolbar', style: 'margin-top:.6rem' }, newEnv, h('button', { onclick: () => { const k = newEnv.value.trim().toLowerCase(); if (!/^[a-z][a-z0-9]*$/.test(k)) { toast('Use lower-case letters and digits, for example staging.', true); return; } project.environments[k] = { baseUrl: 'https://' }; saveProject(project); } }, '+ Add environment')),
      h('div', { class: 'grid2' },
        field('Default environment', defEnv),
        field('Login test (runs before every run)', loginSel, 'Record it with "Record login test" on the Tests page. Use {{username}} and {{password}} in its steps.'))),
    h('div', { class: 'panel' },
      h('h2', { style: 'margin-top:0' }, 'Application'),
      h('div', { class: 'grid2' },
        field('Project name', textInput(project.name, (v) => { project.name = v; })),
        field('Start page for new recordings', textInput(project.homePath ?? '', (v) => { if (v) project.homePath = v; else delete project.homePath; }), 'A path such as /onboarding/home.'),
        field('Test ID attribute', textInput(project.testIdAttribute, (v) => { project.testIdAttribute = v; }), 'For VUE this is data-controlname.'),
        field('Date format', textInput(project.dateFormat, (v) => { project.dateFormat = v; }), 'How dates are typed into date pickers, e.g. MM/dd/yyyy.'))),
    h('div', { class: 'toolbar' }, h('button', { class: 'primary', onclick: () => saveProject(project) }, 'Save settings')),
    h('div', { class: 'panel' },
      h('h2', { style: 'margin-top:0' }, 'Secret values for variables'),
      h('p', { class: 'hint' }, 'For variables that come from an environment variable and are marked secret. Stored only on this computer.'),
      h('div', { class: 'toolbar' }, secName, secVal, h('button', { onclick: () => act(async () => { await api('PUT', '/env-secret', { name: secName.value.trim(), value: secVal.value }); secVal.value = ''; toast('Secret saved on this computer only.'); }) }, 'Save secret'))),
    h('div', { class: 'panel' },
      h('h2', { style: 'margin-top:0' }, 'Custom steps (for developers)'),
      h('p', { class: 'hint' }, `Custom code lives in ${st.workspace}/custom and is never changed by the Studio. Testers add it to a test with "Custom step".`),
      st.custom.length ? h('ul', {}, st.custom.map((c) => h('li', {}, c.module, ': ', c.exports.join(', ') || h('span', { class: 'muted' }, 'no exported async functions')))) : h('p', { class: 'muted' }, 'None yet.'),
      h('div', { class: 'toolbar' }, customName, h('button', { onclick: () => act(async () => { const r = await api('POST', '/custom', { name: customName.value.trim() }); toast(`Created ${r.file}. Ask a developer to fill it in.`); await refresh(); renderSettings(); }) }, '+ New custom step file'))),
    h('p', { class: 'hint' }, `Workspace folder: ${st.workspace}`),
  );
}

async function saveProject(project) {
  const r = await act(() => api('PUT', '/project', { project }));
  if (r) { toast('Settings saved.'); await refresh(); renderSettings(); }
}

// ---------------------------------------------------------------- start
connectEvents();
if (!location.hash) location.hash = '#/tests';
render();
