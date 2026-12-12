// VUE Test Studio - injected recorder script (runs in every page of the recording browser).
// Reports user INTENT to the Node side through window.__vtsRecord. It never changes the page,
// apart from a temporary data-vts-ref attribute that lets Node find the target element.
// window.__vtsConfig = { testIdAttribute } is set by the recorder before this script runs.
(() => {
  if (window.__vtsInstalled || window !== window.top) return; // iframes are not recorded in the MVP
  window.__vtsInstalled = true;
  if (window.__vtsPaused === undefined) window.__vtsPaused = false;
  window.__vtsCheckMode = false;

  const TEST_ID = (window.__vtsConfig && window.__vtsConfig.testIdAttribute) || 'data-controlname';
  let refCounter = 0;
  const lastFilled = new WeakMap();

  // ---------- helpers ----------
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const text = (el) => clean(el && (el.innerText || el.textContent));
  function ref(el) {
    if (!el.hasAttribute('data-vts-ref')) el.setAttribute('data-vts-ref', String(++refCounter) + '-' + Date.now());
    return el.getAttribute('data-vts-ref');
  }
  function send(payload) {
    if (window.__vtsPaused || typeof window.__vtsRecord !== 'function') return;
    payload.url = location.href;
    payload.title = document.title;
    window.__vtsRecord(payload);
  }
  function labelText(el) {
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    if (ids.length) return clean(ids.map((id) => text(document.getElementById(id))).join(' '));
    if (el.getAttribute('aria-label')) return clean(el.getAttribute('aria-label'));
    if (el.id) {
      const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (l) return text(l);
    }
    const wrapping = el.closest('label');
    return wrapping ? text(wrapping) : '';
  }
  // Best guess of role and accessible name, used only if Node cannot verify against the live page.
  function roleGuess(el) {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit.split(' ')[0];
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (tag === 'button' || (tag === 'input' && ['button', 'submit', 'reset'].includes(type))) return 'button';
    if (tag === 'a' && el.hasAttribute('href')) return 'link';
    if (tag === 'select') return el.multiple ? 'listbox' : 'combobox';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'input') {
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (['text', 'email', 'tel', 'url', 'search', 'number'].includes(type)) return type === 'number' ? 'spinbutton' : 'textbox';
    }
    if (/^h[1-6]$/.test(tag)) return 'heading';
    return null;
  }
  function nameGuess(el, role) {
    const l = labelText(el);
    if (l) return l;
    if (['button', 'link', 'heading', 'option', 'tab', 'menuitem'].includes(role)) return text(el) || clean(el.value) || clean(el.title);
    return clean(el.title) || null;
  }

  function kindOf(el) {
    if (el.matches('.k-dropdownlist[role="combobox"]')) return 'kendo.dropdownlist';
    if (el.closest('.k-combobox') && el.getAttribute('role') === 'combobox') return 'kendo.combobox';
    if (el.closest('.k-multiselect') && el.getAttribute('role') === 'combobox') return 'kendo.multiselect';
    if (el.closest('.k-datepicker') && el.matches('input')) return 'kendo.datepicker';
    if (el.matches('.k-grid')) return 'kendo.grid';
    if (el.matches('.k-window[role="dialog"]')) return el.classList.contains('k-dialog') ? 'kendo.dialog' : 'kendo.window';
    if (el.matches('input[type="checkbox"]')) return 'checkbox';
    if (el.matches('button, a, [role="button"], input[type="submit"], input[type="button"]')) return 'button';
    if (el.matches('input, textarea')) return 'input';
    return 'element';
  }

  const WRAPPERS = { 'kendo.dropdownlist': 'k-dropdownlist', 'kendo.combobox': 'k-combobox', 'kendo.multiselect': 'k-multiselect', 'kendo.window': 'k-window', 'kendo.dialog': 'k-window' };

  // Facts the Node side turns into ranked, validated locator candidates.
  function facts(el, forcedKind) {
    const kind = forcedKind || kindOf(el);
    const own = el.getAttribute(TEST_ID);
    let inner = null;
    if (!own && WRAPPERS[kind]) {
      const wrapper = el.closest('.' + WRAPPERS[kind]) || el;
      const holder = wrapper.querySelector('[' + TEST_ID + ']');
      inner = holder ? holder.getAttribute(TEST_ID) : null;
    }
    const role = roleGuess(el);
    return {
      ref: ref(el),
      tag: el.tagName.toLowerCase(),
      kind,
      testId: own || null,
      innerTestId: inner,
      wrapperClass: inner ? WRAPPERS[kind] : null,
      part: inner && (kind === 'kendo.combobox' || kind === 'kendo.multiselect') ? 'combobox' : null,
      label: labelText(el) || null,
      placeholder: el.getAttribute('placeholder') || null,
      text: ['button', 'link'].includes(role) ? (text(el) || clean(el.value)) : (kind === 'element' && text(el).length <= 80 ? text(el) || null : null),
      id: el.id || null,
      roleGuess: role,
      nameGuess: role ? nameGuess(el, role) : null,
    };
  }

  // ---------- Kendo detectors (verified against Kendo UI for jQuery 2026.4) ----------
  function popupOwner(el) {
    const container = el.closest('.k-animation-container, .k-popup, .k-calendar-container');
    if (!container) return null;
    const list = el.closest('[role="listbox"]') || container.querySelector('[role="listbox"]');
    const ids = [list && list.id, container.id, container.querySelector('[id]') && container.querySelector('[id]').id].filter(Boolean);
    for (const id of ids) {
      const owner = document.querySelector('[aria-controls="' + CSS.escape(id) + '"]');
      if (owner) return { owner, container };
    }
    return { owner: null, container };
  }
  function chipsOf(owner) {
    const wrapper = owner.closest('.k-multiselect');
    return wrapper ? Array.from(wrapper.querySelectorAll('.k-chip-list .k-chip-label')).map(text) : [];
  }
  function gridCell(el) {
    const grid = el.closest('.k-grid');
    if (!grid) return null;
    const cell = el.closest('td[role="gridcell"]');
    const row = el.closest('.k-grid-content [role="row"]');
    if (!cell || !row) return null;
    const headers = Array.from(grid.querySelectorAll('.k-grid-header [role="columnheader"]')).map(text);
    const cells = Array.from(row.children);
    const index = cells.indexOf(cell);
    const keyIndex = cells.findIndex((c, i) => headers[i] && text(c));
    return {
      grid,
      column: headers[index] || null,
      cellText: text(cell),
      rowKey: keyIndex >= 0 ? { column: headers[keyIndex], equals: text(cells[keyIndex]) } : null,
      button: el.closest('button, [role="button"], a'),
    };
  }

  // ---------- check mode: the next click adds an assertion instead of acting ----------
  function assertionFor(el) {
    const g = gridCell(el);
    if (g && g.rowKey) return { action: 'assert', target: facts(g.grid, 'kendo.grid'), row: g.rowKey, column: g.column, assert: { kind: 'gridCell', expected: g.cellText } };
    const dd = el.closest('.k-dropdownlist[role="combobox"]');
    if (dd) return { action: 'assert', target: facts(dd), assert: { kind: 'value', expected: text(dd.querySelector('.k-input-value-text')) } };
    const kInput = el.closest('.k-combobox, .k-multiselect, .k-datepicker');
    if (kInput) {
      const input = kInput.querySelector('input[role="combobox"]');
      if (input) {
        const k = kindOf(input);
        return { action: 'assert', target: facts(input), assert: { kind: 'value', expected: k === 'kendo.multiselect' ? chipsOf(input).join(', ') : input.value } };
      }
    }
    if (el.matches('input[type="checkbox"], input[type="radio"]')) return { action: 'assert', target: facts(el), assert: { kind: el.checked ? 'checked' : 'unchecked' } };
    if (el.matches('input, textarea, select')) return { action: 'assert', target: facts(el), assert: { kind: 'value', expected: el.value } };
    // Anchor the check on the nearest element with a stable identity, and check that it contains the clicked text.
    const t = text(el);
    const anchor = el.closest('[' + TEST_ID + '], [role="status"], [role="alert"], [aria-label], [aria-labelledby], h1, h2, h3, h4, h5, h6, button, a, label') || el;
    if (!t) return { action: 'assert', target: facts(anchor), assert: { kind: 'visible' } };
    const whole = text(anchor) === t;
    return { action: 'assert', target: facts(anchor), assert: { kind: whole ? 'text' : 'containsText', expected: t } };
  }

  function isCheckClick(ev) {
    return window.__vtsCheckMode || ev.altKey;
  }
  ['mousedown', 'mouseup', 'pointerdown', 'pointerup'].forEach((type) => document.addEventListener(type, (ev) => {
    if (!window.__vtsPaused && isCheckClick(ev)) { ev.preventDefault(); ev.stopImmediatePropagation(); }
  }, true));

  // ---------- event capture ----------
  document.addEventListener('click', (ev) => {
    const el = ev.target instanceof Element ? ev.target : null;
    if (!el || window.__vtsPaused) return;

    if (isCheckClick(ev)) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      window.__vtsCheckMode = false;
      if (typeof window.__vtsCheckModeChanged === 'function') window.__vtsCheckModeChanged(false);
      send(assertionFor(el));
      return;
    }

    const pop = popupOwner(el);
    if (pop) {
      if (!pop.owner) return;
      const option = el.closest('[role="option"]');
      const kind = kindOf(pop.owner);
      if (kind === 'kendo.dropdownlist' && option) send({ action: 'kendo.select', target: facts(pop.owner), value: text(option) });
      else if (kind === 'kendo.combobox' && option) send({ action: 'kendo.select', target: facts(pop.owner), value: text(option) });
      else if (kind === 'kendo.multiselect' && option) setTimeout(() => send({ action: 'kendo.multiSelect', target: facts(pop.owner), values: chipsOf(pop.owner) }), 80);
      else if (kind === 'kendo.datepicker') setTimeout(() => { if (pop.owner.value) send({ action: 'kendo.setDate', target: facts(pop.owner), value: pop.owner.value }); }, 80);
      return;
    }

    // Opening a Kendo list is part of the select intent, not a step.
    if (el.closest('.k-dropdownlist, .k-combobox .k-input-button, .k-datepicker .k-input-button, .k-multiselect .k-input-values, .k-multiselect .k-clear-value')) {
      const ms = el.closest('.k-multiselect');
      if (ms && el.closest('.k-chip-remove-action, .k-clear-value')) {
        const input = ms.querySelector('input[role="combobox"]');
        setTimeout(() => send({ action: 'kendo.multiSelect', target: facts(input), values: chipsOf(input) }), 80);
      }
      return;
    }
    if (el.closest('.k-chip-remove-action')) {
      const ms = el.closest('.k-multiselect');
      if (ms) {
        const input = ms.querySelector('input[role="combobox"]');
        setTimeout(() => send({ action: 'kendo.multiSelect', target: facts(input), values: chipsOf(input) }), 80);
      }
      return;
    }

    const g = gridCell(el);
    if (g) {
      if (!g.rowKey) return;
      send({ action: 'kendo.gridAction', target: facts(g.grid, 'kendo.grid'), row: g.rowKey, column: g.column,
        cellAction: g.button ? 'clickButton' : 'click', button: g.button ? (text(g.button) || g.button.getAttribute('aria-label')) : null });
      return;
    }

    const win = el.closest('.k-window[role="dialog"]');
    const btn = el.closest('button, [role="button"], input[type="submit"], input[type="button"]');
    if (win && btn) {
      send({ action: 'kendo.dialog', target: facts(win), button: clean(btn.getAttribute('aria-label')) || text(btn) || clean(btn.value) });
      return;
    }

    const box = el.closest('input[type="checkbox"]') || (el.closest('label') && el.closest('label').querySelector('input[type="checkbox"]'));
    if (box) {
      // The click event fires after the box toggles; read the new state.
      setTimeout(() => send({ action: box.checked ? 'check' : 'uncheck', target: facts(box) }), 0);
      return;
    }
    if (el.closest('input[type="radio"]')) { send({ action: 'click', target: facts(el.closest('input')) }); return; }

    const clickable = el.closest('button, a, [role="button"], [role="link"], [role="tab"], [role="menuitem"], input[type="submit"], input[type="button"], summary') || el;
    if (clickable.matches('input:not([type="submit"]):not([type="button"]), textarea, select, label')) return; // focusing a field is not an intent
    send({ action: 'click', target: facts(clickable) });
  }, true);

  function recordFill(el) {
    if (lastFilled.get(el) === el.value) return;
    lastFilled.set(el, el.value);
    send({ action: 'fill', target: facts(el), value: el.value, secret: el.type === 'password' });
  }

  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (window.__vtsPaused) return;
    if (el instanceof HTMLInputElement && el.closest('.k-datepicker')) {
      if (el.value) send({ action: 'kendo.setDate', target: facts(el), value: el.value });
      return;
    }
    if (el instanceof HTMLInputElement && el.closest('.k-combobox') && el.getAttribute('role') === 'combobox') {
      if (el.value) send({ action: 'kendo.select', target: facts(el), value: el.value });
      return;
    }
    if (el.closest && el.closest('.k-dropdownlist, .k-multiselect')) return;
    if (el instanceof HTMLSelectElement) { send({ action: 'selectOption', target: facts(el), value: el.selectedOptions[0] ? text(el.selectedOptions[0]) : el.value }); return; }
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
    if (['checkbox', 'radio', 'submit', 'button', 'file', 'hidden'].includes(el.type)) return;
    recordFill(el);
  }, true);

  document.addEventListener('keydown', (ev) => {
    const el = ev.target;
    if (window.__vtsPaused || ev.key !== 'Enter' || !(el instanceof HTMLInputElement)) return;
    if (el.closest('.k-dropdownlist, .k-combobox, .k-multiselect, .k-datepicker')) return;
    if (['checkbox', 'radio', 'submit', 'button'].includes(el.type)) return;
    recordFill(el);
    send({ action: 'press', target: facts(el), key: 'Enter' });
  }, true);

  // Called by the recorder before it stops, so a field the tester never left is not lost.
  window.__vtsFlush = () => {
    const el = document.activeElement;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      if (el.closest('.k-datepicker')) { if (el.value) send({ action: 'kendo.setDate', target: facts(el), value: el.value }); }
      else if (!el.closest('.k-combobox, .k-multiselect') && !['checkbox', 'radio', 'submit', 'button'].includes(el.type)) recordFill(el);
    }
  };
})();
