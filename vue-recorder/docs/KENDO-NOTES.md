# Kendo UI notes for the adapters

Verified against **Kendo UI for jQuery 2026.4.1111** in Chromium (Playwright 1.66.0), on the synthetic sample pages in `samples/`. Nothing here has been checked against VUE itself yet. Items marked **unverified** are assumptions.

The adapters drive Kendo controls through ARIA roles and real user actions (click, type, keys). They use the Kendo widget API only to **read** state, in one place (DatePicker), and never to set values.

## Shared

| Fact | Where it matters |
|---|---|
| Popup lists are `ul[role=listbox] > li[role=option]`, linked from the control by `aria-controls`. | `listboxOf`, `clickOption` |
| `aria-busy` is absent for about 100 ms after page load, then `"true"` while a remote data source loads, then `"false"`. Pre-set values (chips, shown text) appear only after the load. | `loaded()` waits for `aria-busy="false"` or for options, then gives up quietly after 3 s (for `autoBind: false`). |
| After a rebind while open, Kendo can leave `aria-hidden="true"` on a list that is visible. | Options are matched with `includeHidden` and then checked for real visibility. |
| A click during the close animation can be swallowed. | `openList` retries: click, then Alt+ArrowDown, then ArrowDown. |
| On MultiSelect, `aria-expanded` can stay `"false"` while the list is visible. | "Open" means `aria-expanded="true"` **or** the listbox is visible. |

## DropDownList

- The visible control is the wrapper `span.k-dropdownlist[role=combobox][aria-controls=<id>_listbox]`.
- The original `<input>` (which carries `data-controlname`) is hidden **inside** the wrapper. A `getByTestId` locator therefore finds the hidden input. The recorder stores the wrapper as `kendoWrapper` so the generated locator resolves to the visible span.
- The shown value is in `.k-input-value-text`.
- The `<label for=id>` gets id `<id>_label` and the wrapper is `aria-labelledby` it, so `getByRole('combobox', { name })` works.

## ComboBox

- The visible `input[role=combobox]` sits inside `span.k-combobox`. `data-controlname` is on the hidden original input inside the wrapper.
- The adapter types the value (filters long lists), opens the list with the toggle button `button.k-input-button`, then clicks the exact option.

## MultiSelect

- The visible `input[role=combobox]` sits inside `.k-multiselect`. `data-controlname` is on the hidden `<select multiple>` inside the wrapper.
- Chips: `.k-chip-list .k-chip`, label `.k-chip-label`, remove button `.k-chip-remove-action`.
- **Escape on a focused MultiSelect clears all its values.** The adapter closes the list by blurring instead.
- `autoClose` (the default) starts a close animation after each pick. The adapter waits for the list to hide before picking the next value.

## DatePicker

- `data-controlname` is on the visible `input[role=combobox][aria-controls=<id>_dateview]`.
- Typing the date in the project date format and pressing Tab sets it. The calendar popup is not used.
- Invalid text stays in the box while the widget value is `null`. The adapter reads `kendo.widgetInstance(jQuery(el)).value()` (read-only) to detect it. Without the widget API it falls back to checking the shown text.

## Window and Dialog

- Both render `div.k-window[role=dialog][aria-labelledby=<title id>]`. A Dialog also has class `k-dialog`.
- `data-controlname` is on the content `div` inside, not on the `k-window`.
- The title-bar close button has `aria-label="Close"`.
- Dialog action buttons are normal `button` elements named by their text.

## Grid

- Kendo UI Core (Apache-2.0) has **no Grid**. Grid tests use the commercial package under trial terms (`npm run fetch-kendo-eval`, git-ignored, evaluation only) and are skipped when it is missing.
- The Grid root `div.k-grid` has **no** `role=grid` in 2026.4.
- Headers: `.k-grid-header [role=columnheader]`. Rows: `.k-grid-content [role=row]`. Cells: `td[role=gridcell]`.
- Rows are found by **column header text plus a value**, never by stored position. The column index is read from the headers at run time.
- **Unverified:** the adapter waits for `.k-loading-mask` to disappear when the grid loads remote data. The sample grid uses local data, so this path has not been exercised.

## Not covered yet

- Virtualised lists (very long DropDownList/ComboBox). Typing to filter should work for ComboBox. DropDownList with `filter` is **unverified**.
- Kendo for Angular/React/Vue wrappers: their DOM is different and is out of scope.
- Controls inside iframes are not recorded.
