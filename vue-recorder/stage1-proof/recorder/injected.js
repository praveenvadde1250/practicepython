// VUE Test Studio - Stage 1 proof - injected recorder script.
// Runs inside every page of the recording browser (context.addInitScript).
// It observes user events and reports INTENT to the Node side through the
// window.__vtsRecord binding. It never changes the page, except for a
// temporary data-vts-ref attribute that lets Node find the target element.
(() => {
  if (window.__vtsInstalled) return;
  window.__vtsInstalled = true;
  window.__vtsPaused = false;

  let refCounter = 0;
  const TEST_ID_ATTR = 'data-controlname';

  function ref(el) {
    if (!el.hasAttribute('data-vts-ref')) el.setAttribute('data-vts-ref', String(++refCounter));
    return el.getAttribute('data-vts-ref');
  }

  function send(payload) {
    if (window.__vtsPaused || typeof window.__vtsRecord !== 'function') return;
    payload.url = location.href;
    window.__vtsRecord(payload);
  }

  function text(el) {
    return (el && (el.innerText || el.textContent) || '').replace(/\s+/g, ' ').trim();
  }

  function labelFor(el) {
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    if (ids.length) return ids.map((id) => text(document.getElementById(id))).join(' ').trim();
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label').trim();
    if (el.id) {
      const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (l) return text(l);
    }
    const wrapping = el.closest('label');
    return wrapping ? text(wrapping) : '';
  }

  // Facts the Node side uses to build locator candidates. Node validates every
  // candidate against the live page before storing it.
  function facts(el, kind) {
    const own = el.getAttribute(TEST_ID_ATTR);
    // Kendo for jQuery hides the original <input>/<select> inside the wrapper.
    // A data-controlname on that hidden element identifies the widget.
    const inner = !own && kind && kind.startsWith('kendo.') ? el.querySelector('[' + TEST_ID_ATTR + ']') : null;
    return {
      ref: ref(el),
      tag: el.tagName.toLowerCase(),
      kind: kind || 'element',
      testId: own || null,
      innerTestId: inner ? inner.getAttribute(TEST_ID_ATTR) : null,
      label: labelFor(el) || null,
      placeholder: el.getAttribute('placeholder') || null,
      text: ['button', 'a'].includes(el.tagName.toLowerCase()) || el.getAttribute('role') === 'button' ? text(el) : null,
      id: el.id || null,
    };
  }

  // ---- Kendo detectors (verified against Kendo UI for jQuery 2026.4 rendering) ----
  function kendoDropDown(el) {
    return el.closest('.k-dropdownlist[role="combobox"]');
  }
  function kendoPopupOption(el) {
    const option = el.closest('[role="option"]');
    const container = el.closest('.k-animation-container, .k-popup');
    if (!option || !container) return null;
    const listbox = option.closest('[role="listbox"]') || container.querySelector('[role="listbox"]');
    if (!listbox || !listbox.id) return null;
    const owner = document.querySelector('[aria-controls="' + CSS.escape(listbox.id) + '"]');
    return owner ? { option, owner } : null;
  }
  function kendoGridCell(el) {
    const grid = el.closest('.k-grid');
    if (!grid) return null;
    const cell = el.closest('td[role="gridcell"]');
    const row = el.closest('.k-grid-content [role="row"]');
    if (!cell || !row) return null;
    const headers = Array.from(grid.querySelectorAll('.k-grid-header [role="columnheader"]')).map(text);
    const cells = Array.from(row.children);
    const index = cells.indexOf(cell);
    // Row key: first column with a header and a non-empty value. The editor lets the tester change it later.
    let keyIndex = cells.findIndex((c, i) => headers[i] && text(c));
    return {
      grid,
      column: headers[index] || null,
      rowKey: keyIndex >= 0 ? { column: headers[keyIndex], equals: text(cells[keyIndex]) } : null,
      button: el.closest('button, [role="button"], a'),
    };
  }

  // ---- Event capture ----
  document.addEventListener('click', (ev) => {
    const el = ev.target instanceof Element ? ev.target : null;
    if (!el) return;

    const pick = kendoPopupOption(el);
    if (pick) {
      const kind = pick.owner.classList.contains('k-dropdownlist') ? 'kendo.dropdownlist' : 'kendo.unknown';
      send({ action: 'kendo.select', target: facts(pick.owner, kind), value: text(pick.option) });
      return;
    }
    if (kendoDropDown(el)) return; // Opening the dropdown is part of the "select" intent.
    if (el.closest('.k-animation-container, .k-popup')) return; // Other popup chrome is not an intent.

    const g = kendoGridCell(el);
    if (g) {
      if (!g.rowKey) return;
      send({
        action: 'kendo.gridAction',
        target: facts(g.grid, 'kendo.grid'),
        row: g.rowKey,
        column: g.column,
        cellAction: g.button ? 'clickButton' : 'click',
        button: g.button ? text(g.button) || g.button.getAttribute('aria-label') : null,
      });
      return;
    }

    const clickable = el.closest('button, a, [role="button"], [role="link"], input[type="checkbox"], input[type="radio"], input[type="submit"]') || el;
    if (clickable.matches('input[type="text"], input:not([type]), textarea')) return; // focusing a field is not an intent
    send({ action: 'click', target: facts(clickable) });
  }, true);

  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
    if (el.closest('.k-dropdownlist, .k-combobox, .k-multiselect, .k-datepicker')) return; // handled by adapters
    if (['checkbox', 'radio', 'submit', 'button'].includes(el.type)) return;
    send({ action: 'fill', target: facts(el), value: el.value, secret: el.type === 'password' });
  }, true);
})();
