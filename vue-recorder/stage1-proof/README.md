# Stage 1 proof: record and replay Kendo DropDownList and Grid

This is a throwaway proof of the riskiest parts of the [Stage 0 design](../docs/STAGE-0-DESIGN.md). It is not the product.
It shows that:

1. An injected recorder turns real mouse and keyboard actions into **intent steps** (`Select "Texas" in State`, `Click "View" in Licenses row where License No = "L-1002"`), not raw clicks on popup items.
2. Every stored locator is **validated on the live page** (unique, and the same element the user touched) and ranked by the design's priority.
3. JSON definitions are turned into a Page Object and a Playwright spec **one way only**.
4. The generated tests replay **10 consecutive times** with no edits and no fixed sleeps.
5. A failure names the step, the control and the likely cause in plain English.

The sample pages are synthetic. They are **not** VUE screens.

## How to run

Requirements: Node.js 22.18 or later (runs the `.ts` tools directly), internet access to npm.

```bash
cd vue-recorder/stage1-proof
npm install
npx playwright install chromium     # once per machine
npm run fetch-kendo-eval            # Grid only: downloads Kendo's commercial package for LOCAL EVALUATION (git-ignored)
npm run proof                       # adapters -> record -> generate -> replay x10
npx playwright show-report          # optional: HTML report with step names
```

Watch the recorder work: `HEADED=1 npx playwright test --project=record`.

If Chromium cannot be downloaded, point to an existing one: `PW_CHROMIUM_PATH=/path/to/chrome npm run proof`.

## What was tested and the actual results

Run on 12 Dec 2026 with Playwright 1.66.0, Kendo UI Core 2026.4.1111 (DropDownList) and the Kendo UI for jQuery 2026.4.1111 evaluation package (Grid), in headless Chromium on Linux.

| Step | Result |
|---|---|
| Adapter tests (`tests/adapters`, 4 DropDownList + 5 Grid) | 9 passed. Also 27 of 27 passed when repeated 3 times. |
| Record (`tests/proof/record.spec.ts`): DropDownList and Grid recordings, including pause and resume | 2 passed |
| Generate (`codegen/cli.ts`) | 2 Page Objects and 2 specs written to `generated/` |
| Replay: `--repeat-each=10 --workers=1` | **20 of 20 passed** (2 tests x 10 consecutive runs) |
| Failure message check: the definition was changed to select "Atlantis" | `Step 3 "Select "Atlantis" in State" failed. Control: State (Kendo dropdown) on AddressPage. The State dropdown opened but has no option "Atlantis". Options shown: Alabama, Alaska, ... Likely cause: the test data does not match this environment.` |

Recorded output is committed in [`definitions/`](definitions/) so you can see exactly what the recorder produced.

## What the proof found about Kendo 2026.4, which corrects the Stage 0 design

- **The Grid root has no `role="grid"`.** Headers and body are two tables. Headers are `th[role=columnheader]` and cells are `td[role=gridcell]`. The adapter finds the grid by label or test ID, and finds columns by header text.
- **`data-controlname` on a DropDownList lands on the hidden original `<input>`**, which Kendo puts inside the visible `span.k-dropdownlist[role=combobox]`. The fallback locator is stored as the test ID plus the Kendo wrapper, and it resolves to the visible control.
- **Kendo bug:** if data arrives while the list is open, Kendo re-renders it and leaves `aria-hidden="true"` on a list that is visible. Role-only lookups then find no options. The adapter includes hidden options and checks that they are really visible.
- **A click during Kendo's close animation can be lost.** The adapter retries opening until `aria-expanded="true"`, which is still an auto-wait and not a sleep.
- The DropDownList label gets an id (`State_label`), and the wrapper uses `aria-labelledby`. This makes role+name locators work well.

## Files

| Path | What it is |
|---|---|
| `recorder/injected.js` | Runs in the page and reports intent events. Has the Kendo detectors. |
| `recorder/locators.ts` | Builds candidate locators and validates each one on the live page |
| `recorder/recorder.ts` | Launches Chromium. Handles pause, resume and stop. Builds the element repository with no duplicate locators. |
| `schema/types.ts` | The Stage 1 subset of the Stage 0 schema |
| `codegen/generate.ts`, `codegen/cli.ts` | One-way generator. Writes only inside `generated/`, using atomic writes. |
| `runtime/kendo.ts` | DropDownList and Grid adapters |
| `runtime/step.ts` | `test.step` wrapper and the plain-English failure explainer |
| `samples/` | Synthetic sample pages |
| `scripts/serve.mjs` | Static server, bound to 127.0.0.1 only |
| `scripts/fetch-kendo-eval.mjs` | Downloads the Grid evaluation copy (git-ignored) |
| `scripts/proof.mjs` | Runs the whole proof |

## Known limitations (proof only)

- **Not yet run against VUE.** The adapters are verified against Kendo 2026.4 sample pages. VUE's own Kendo version and markup still need a check. I need a QA URL and a test account for that.
- **Licence:** the Grid sample page uses Kendo's commercial package under its trial terms, for local evaluation only. It is git-ignored and must not be committed or shipped. The console shows a "No license found" warning. DropDownList uses the free Apache-2.0 Kendo UI Core.
- **A script stands in for the tester.** The recordings were driven by Playwright actions, which produce real DOM events. A human with a headed browser has not been tested yet. That is Stage 3.
- **Locators are ranked after the event, not at the moment of the click.** If a click navigates away at once, the clicked element may be gone and its locator is flagged as weak. Stage 3 moves candidate building into the page.
- **Assertions were added by script**, standing in for the Stage 4 editor.
- **Grid scope:** only the current page is searched. Multi-row headers, locked columns, grouping and detail rows are not handled. The column index is found from header text at run time, so it is never stored, but hidden columns will need checking.
- **Not yet built:** variables, data files, login, custom steps, secrets masking. These are Stage 2 and Stage 5.
