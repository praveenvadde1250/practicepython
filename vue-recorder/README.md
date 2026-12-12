# VUE Test Studio

A local, low-code Playwright tool for testing **VUE Onboarding** (an insurance producer platform built with Kendo UI for jQuery). QA engineers who don't code can **Record > Review > Edit > Run > Report**. Everything runs on the tester's computer. No database, no server infrastructure, and no data is sent to any external service.

- Testers: read [docs/USER-GUIDE.md](docs/USER-GUIDE.md).
- Design and decisions: [docs/STAGE-0-DESIGN.md](docs/STAGE-0-DESIGN.md).
- Kendo DOM facts the adapters rely on: [docs/KENDO-NOTES.md](docs/KENDO-NOTES.md).
- `stage1-proof/` is the throwaway Stage 1 proof, kept for reference.

## Install and start

Needs Node.js 22.18 or later. One command each:

| | Windows | Mac / Linux |
|---|---|---|
| Install (once) | `install.cmd` | `./install.sh` |
| Start | `start.cmd` | `./start.sh` |

The Studio opens at `http://127.0.0.1:4321`. Tests live in `workspace/` next to the tool (change it with `--workspace DIR` or `VTS_WORKSPACE_DIR`).

Command line, for CI or developers:

```sh
node src/cli.ts run [--env qa] [--test ID ...] [--rerun-failed] [--repeat N] [--headed]
node src/cli.ts generate | validate | init
```

## How it works

```
tests/*.test.json  ──►  generated/tests/*.spec.ts  ──►  Playwright runner  ──►  results/ (live status, screenshots, traces, HTML report)
pages/*.pages.json ──►  generated/pages/*.ts (Page Objects)
custom/*.ts        ◄──  imported by "custom" steps, never touched by the Studio
```

- **Source of truth:** versioned JSON (`schemaVersion: "1.0"`, JSON Schema in `schema/`). Code is generated one way on every run. Generated files carry a "DO NOT EDIT" header.
- **Recorder** (`src/recorder/`): an injected script in Chromium records intent. Kendo controls become steps such as `kendo.select "Texas" in Resident state`, not clicks on popup DOM. Each control gets ranked locators (role, label, test ID, placeholder, text, scoped CSS), each validated to match exactly one element. Weak locators are flagged; the Studio never switches locator silently.
- **Runtime** (`src/runtime/`): Kendo adapters for DropDownList, ComboBox, MultiSelect, DatePicker, Window/Dialog and Grid. Playwright auto-waiting only, no fixed sleeps. Failures are rewritten into plain English naming the step, the control and the likely cause. Secrets are masked everywhere.
- **Login:** the login test runs as a Playwright setup project before every run and saves the session (`storageState`) for the other tests.
- **Studio** (`src/server/`, `ui/`): a local web app bound to 127.0.0.1 only, with Host and Origin checks and JSON-only change requests.

## Test results (12 Dec 2026, Chromium, Linux sandbox)

Run them with `npm test` (needs `npx playwright install chromium`; the Grid tests also need `npm run fetch-kendo-eval`).

| Suite | Command | Result |
|---|---|---|
| Unit (schema, validation, codegen, CSV, secrets) | `npm run test:unit` | **18 of 18 passed** |
| Kendo adapters on sample pages | `npm run test:adapters -- --repeat-each 3` | **81 of 81 passed** (27 tests × 3) |
| End-to-end through the Studio UI | `npm run test:e2e` | **6 of 6 passed** in 1.6 min |
| Licences | `npm run licenses` | 14 installed packages, all on the allow-list (MIT, Apache-2.0, BSD-3-Clause) |

Adapter tests per control: DropDownList 5, ComboBox 3, MultiSelect 4, DatePicker 3, Window/Dialog 5, Grid 7.

The end-to-end test drives the Studio the way a tester would, against the synthetic demo app in `samples/demo-app/`:

1. Sets the base URL, user name, password and start page in Settings. The password never appears in project files.
2. Records the login test and switches its user name to `{{username}}`. The password is recorded as `{{password}}`.
3. Records a **15-step** onboarding workflow: 3 text fields, Kendo DropDownList, ComboBox, MultiSelect (2 values), DatePicker, a check box, a Kendo Window, a Kendo Dialog, one check via **Add check** and one via **Alt+click**. All 15 steps come out as intended actions with strong locators.
4. Adds a check in the step editor, saves, and runs the test **10 consecutive times: 10 of 10 passed, 0 failed**. The password does not appear anywhere in `results/` or `generated/`.
5. Creates and edits a custom step file, records more steps, and regenerates twice: **custom files unchanged** (SHA-256 compared).
6. Breaks a check on purpose. The Studio shows: *Step 14 "Check Status shows "Producer rejected"" failed. Control: Status (control) on OnboardingPage. The check did not match. Expected: "Producer rejected". Actual: "Producer submitted".* with a screenshot.

## Acceptance criteria status

| Criterion | Status |
|---|---|
| Non-programmer records, asserts and replays a 15-step workflow within 30 minutes | **Not yet measured.** The 15-step flow is automated end to end; the 30-minute target needs a pilot with a real tester on VUE. |
| Test passes 10 consecutive runs | Met on the demo app (10 of 10). Not yet run against VUE. |
| Re-recording and regeneration leave custom files unchanged | Met (end-to-end test 5). |
| Each adapter has automated tests against a sample page | Met. Grid tests need the Kendo trial package (see below). |
| Failure names the step, the control and the likely cause in plain English | Met (end-to-end test 6, adapter failure tests). |

## Known limitations

- **Not yet run against VUE.** All results are on synthetic sample pages built with Kendo UI for jQuery 2026.4.1111. VUE screens, selectors and Kendo settings may differ. First step on VUE: record the login test and one real flow, then review the Controls tab for weak locators.
- **Kendo Grid licence.** Kendo UI Core (Apache-2.0) has no Grid. The Grid sample uses the commercial package under trial terms, downloaded on demand into the git-ignored `vendor/kendo-eval/` for evaluation only. The Grid adapter itself uses no Kendo code. Confirm the Kendo licence before shipping Grid tests, or test the Grid against a VUE QA page.
- **Unverified Kendo behaviour:** the Grid waits for `.k-loading-mask` to disappear (sample grid uses local data); DropDownList with `filter` and virtualised lists are untested.
- **Not recorded:** iframes, new tabs and pop-up windows, file uploads, drag and drop, hover-only menus. Use a custom step for these.
- **Chromium only** in the MVP.
- **The date format** is one per project (Settings). Mixed formats need a custom step.
- The Studio is single-user: one recording or run at a time.

## Developer notes

- Node 22.18+ runs the TypeScript directly (type stripping): no enums or parameter properties in `src/`.
- `npm run samples` serves the sample pages on port 4510. Kendo UI Core is bundled per module from `kendo-ui-core` (the all-in-one file needs the non-Apache `kendo-drawing`).
- In sandboxes without the Playwright browser download, set `PW_CHROMIUM_PATH` to a Chromium binary.
- End-to-end tests run the recording browser headless with `VTS_RECORDER_HEADLESS=1` and drive it over `VTS_RECORDER_CDP_PORT`.
