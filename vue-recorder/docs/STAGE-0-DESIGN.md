# VUE Test Studio: Stage 0 design

Status: **Draft v2 for approval** (updated with praveen's answers, 12 Dec 2026). Design only, no code.
Date: 12 Dec 2026. Playwright at time of writing: 1.66.0 (npm, 10 Dec 2026).

Working name for the tool: **VUE Test Studio** (rename freely). "VUE" is the product under test, not Vue.js.

> **As built (Stages 2 to 6, 12 Dec 2026).** The design held, with these simplifications to keep the dependency list short (2 runtime packages: `@playwright/test` and `ajv`):
> - Server: Node's built-in `http` with Server-Sent Events, instead of Fastify and `ws`.
> - UI: plain JavaScript modules served as-is, instead of React and Vite. No build step.
> - CSV: a small RFC 4180 parser in `src/runtime/data.ts`, instead of `papaparse`.
> - Licence check: `scripts/check-licenses.mjs`, instead of `license-checker`.
> - Folder layout: `src/`, `ui/`, `schema/`, `samples/`, `tests/` in `vue-recorder/` (see the README).
> - Login tests get an automatic check on the final page address, so the saved session is taken after sign-in completes.
> See `../README.md` for results and known limitations.

---

## 1. Answers received and remaining questions

Answers from praveen (12 Dec 2026) and how they change the design:

| # | Topic | Answer | Design effect |
|---|-------|--------|---------------|
| Q1 | Kendo variant/version | Kendo UI for jQuery, 2023 or later | Confirms A1. Hybrid adapter (section 3.3) stands. No legacy rendering branch. |
| Q2 | Login | Testers configure the base URL and credentials themselves; a login test must run before any test | Login is a recorded **login test** run as a Playwright setup project before every run (section 3.4). Studio gets a Settings screen for base URL and credentials per environment. |
| Q3 | Stable test IDs | Mostly present as `data-controlname` attributes | Playwright `testIdAttribute` set to `data-controlname`. Most controls become **strong** locators. Kendo hides the original input, so adapters must map a `data-controlname` on a hidden input to its visible wrapper (section 3.3). |
| Q4 | Tester machines | No proxy | Proxy handling removed from install. Playwright's Chromium downloads normally. |
| Q7 | Kendo commercial licence | Not sure | Grid sample page cannot be built from free sources. Plan in section 3.5. |

Still open (do not block Stage 1):

| # | Question | If unanswered |
|---|----------|---------------|
| Q3a | Exact attribute spelling: `data-controlname` or `data-controlnames`? | Assume `data-controlname`; it is one setting in `vue.project.json`. |
| Q4a | OS and admin rights on tester machines | Assume Windows 10/11 without admin; install uses a per-user Node.js. |
| Q5 | QA and staging URLs | Testers enter them in Settings; nothing hard-coded. |
| Q6 | Build capacity and target date | Stages are sized, not dated. |
| Q7a | Can the VUE development team share their licensed Kendo files and licence key for internal test use? | Grid uses plan B in section 3.5. |
| Q8 | DOM samples: `outerHTML` of one DropDownList (closed and open) and one Grid from VUE QA, data scrubbed | Stage 1 must capture these itself from VUE QA, which needs a QA URL and a test account. All Kendo selectors stay **unverified** until then. |

## 2. Assumptions (current)

- A1. Kendo UI for **jQuery**, 2023 or later (confirmed). Stage 1 checked the rendering against Kendo 2026.4: the DropDownList wrapper has `role="combobox"`. The Grid root has **no** `role="grid"`; it uses `columnheader`/`row`/`gridcell` roles. See `stage1-proof/README.md`. **VUE's own markup is still unverified (Q8).**
- A2. Login is a username/password form that a recorded login test can complete. No MFA in QA. Credentials are entered by the tester in Settings and stored only in the git-ignored `.env.local`.
- A3. Test ID attribute `data-controlname`, present on most controls.
- A4. Windows 10/11, no admin rights assumed, **no proxy**, outbound npm and Playwright browser downloads allowed.
- A5. Environments (QA, staging, ...) are configured by testers in Settings, each with its own base URL and credentials.
- A6. One developer, part-time. No date assumed.
- A7. Testers keep their work in a Git repo or a shared drive; the tool itself does not need Git.
- A8. VUE content is in the main frame. iFrames are designed for but not in MVP.

## 3. The four decisions

### 3.1 Recorder

Verified against current sources:
- Playwright Codegen docs ([playwright.dev/docs/codegen](https://playwright.dev/docs/codegen)) document CLI flags (`--save-storage`, `--load-storage`, `--viewport-size`, etc.) and three assertion types (visibility, text, value). They document **no** API or plugin point to add an output language, intercept recorded actions, or change how actions are recorded. The recorder is reachable programmatically only through private/internal APIs, which can change in any release.
- playwright-crx ([npm](https://www.npmjs.com/package/playwright-crx), [README](https://cdn.jsdelivr.net/npm/playwright-crx@0.15.0/README.md)): Apache-2.0. Latest release **0.15.0 on 11 Jun 2025**, about 18 months behind Playwright 1.66. It re-packages Playwright's own recorder as a Chrome extension using `chrome.debugger`; customisation is limited to language, test-ID attribute and side panel vs popup. Changing recording behaviour means forking it and its patched Playwright subtree.

| Option | Pros | Cons |
|---|---|---|
| A. Post-process Codegen output | Zero recorder code; Playwright's good locator generator. | Output is source code, so we must parse TS to rebuild intent. Kendo popups are recorded as raw clicks on list items in a detached popup, which breaks rule 5. No supported hook for pause/resume semantics, weak-locator flags or fallbacks. Breaks when Codegen output changes. |
| B. **Own injected event recorder** in a Playwright-launched Chromium (`context.addInitScript` + `page.exposeBinding`) | We own the event model, so Kendo intent, ranked fallbacks, weak flags, masking and pause/resume are natural. Uses only public, stable Playwright APIs. Same browser engine as playback. | We write and maintain locator generation and event coalescing (typing, change, Enter). Most effort of the three. |
| C. Build on playwright-crx | Records in the tester's own Chrome; recorder UI exists. | Stale vs current Playwright; same Kendo/intent problem as A; extending needs a fork; extensions are often blocked by enterprise Chrome policy; `chrome.debugger` shows a warning bar. |

**Recommendation: B.** Trade-off: more code in Stages 1 and 3, in exchange for full control over intent recording and no dependence on private APIs.

With `data-controlname` present, most VUE controls will have a unique test-ID candidate. Rule 4's order is kept (role, label, test ID, ...), but a role or label candidate that is not unique falls through to the test ID, so in practice many VUE elements will store the test ID as primary and role/label as fallbacks.

How B builds locators without inventing anything: the injected script proposes candidates in priority order (role+name, label, test ID, placeholder, text, scoped CSS). The Node side then **validates every candidate with real Playwright locators** (`getByRole`, `getByLabel`, ...) on the live page: it must resolve to exactly one element, and to the same element the tester touched. Only validated candidates are stored, ranked. The accessible name is computed with `dom-accessibility-api` (MIT), the same algorithm family Playwright uses.

### 3.2 UI

| Option | Pros | Cons |
|---|---|---|
| A. **Local web app** (Node server on `127.0.0.1`, UI in the default browser) | One command start; no packaging, signing or admin rights; easiest to build and test with Playwright itself; can be wrapped in Electron later without rewrite. | Two windows while recording (Studio + recording browser). Needs Node.js on the machine (portable zip works without admin). |
| B. Desktop app (Electron) | Single window; feels like a product; good for commercial distribution. | Installer, code signing and auto-update work; larger download; harder on locked-down machines. |
| C. VS Code extension | Free editor shell, file tree, Git. | Testers must install and learn VS Code; it is a developer tool and pushes them toward code. |

**Recommendation: A**, bound to `127.0.0.1` only. Trade-off: a slightly less polished two-window experience now, in exchange for the simplest install on locked-down Windows machines. Keep UI and server separable so B is a wrapper later.

Stack (all permissive licences): TypeScript, Node.js LTS, `@playwright/test` (Apache-2.0), Fastify (MIT), `ws` (MIT), React + Vite (MIT), Ajv (MIT), `dom-accessibility-api` (MIT), `papaparse` (MIT) for CSV. A licence check (`license-checker` allow-list: MIT, Apache-2.0, BSD, ISC) runs in Stage 2.

### 3.3 Kendo widget detection and driving (assumed jQuery variant)

| Option | Pros | Cons |
|---|---|---|
| A. Drive through the widget API (`kendo.widgetInstance(el)`, then `.value()`, `.select()`, `.trigger('change')`) | Very stable; no popup handling. | Not what a user does: skips focus, popup, filtering and change events, so it can pass when the real UI is broken. jQuery only. |
| B. Detect by ARIA role + Kendo class, drive like a user through ARIA | Tests the real UI; works for every Kendo variant because themes share `k-` classes and ARIA; same code for Firefox/WebKit later. | Depends on Kendo's rendered DOM, which changes between versions; needs per-version checks. |
| **C. Hybrid: B for driving, A read-only for waiting and diagnosis** | Real-user actions plus reliable state reads (e.g. "dataSource still loading", "item 'Texas' not in data"), which give plain-English failure causes. | Two paths to maintain; A part only exists for jQuery. |

**Recommendation: C.** Trade-off: a little more adapter code, in exchange for real-user fidelity and better failure messages.

How it works (all selectors below are **unverified until Q1's DOM sample**):
- **Detection at record time:** walk up from the event target to the nearest element that matches an adapter's `detect()` (e.g. wrapper with `role="combobox"` and class `k-dropdownlist`; for jQuery also `data-role="dropdownlist"` on the original input). Clicks inside Kendo popups (`.k-animation-container`, `.k-popup`) are **not** recorded as clicks; the adapter turns "open + click option" into one intent step: `select "Texas" in "State"`.
- **Driving at playback:** locate the widget by its label/role (`getByRole('combobox', { name: 'State' })`), open it, find the popup **through `aria-controls`/`aria-owns`** (never by position), pick `getByRole('option', { name: 'Texas', exact: true })`, then assert the widget shows "Texas". Virtualised or filtered lists: type the text into the filter first.
- **Test IDs on Kendo controls:** Kendo for jQuery hides the original `<input>`/`<select>` and renders a visible wrapper. If VUE puts `data-controlname` on the original element, the adapter resolves the visible wrapper from it (wrapper ancestor, or the element whose `aria-controls`/`aria-owns` links to the same widget). Which of these applies is **unverified until Q8**. The stored locator is always the test ID as written in the DOM; the mapping lives in the adapter, not in the test.
- **Adapters in MVP:** DropDownList, ComboBox, MultiSelect, DatePicker (type the date in the input in the configured format; calendar popup only as fallback), Window/Dialog (scope steps inside `role="dialog"` by title; close via its button name), Grid.
- **Stage 1 corrections (verified on Kendo 2026.4):** the Grid is located by label or test ID, not `role="grid"`. Kendo can leave `aria-hidden="true"` on a visible option list, so options are matched with `includeHidden` plus a real visibility check. Opening is retried until `aria-expanded="true"`.
- **Grid intent:** steps address cells by **column header text and a row key**, never by index: `click "Edit" in Policies grid row where "Policy No" = "{{policyNo}}"`. At run time the adapter finds the column index from `role="columnheader"` text, then the row with that cell value. Paging/virtual scroll: MVP supports paged grids by searching visible page only and failing with a clear message; scrolling search is Stage 5.
- **Dynamic content:** wait with `expect(...).toBeVisible()` / `toBeHidden()` on the loading indicator and on the target; no sleeps.

### 3.4 Login state across runs

Verified against [playwright.dev/docs/auth](https://playwright.dev/docs/auth): the recommended pattern is a `setup` project that logs in and saves `storageState`; tests depend on it. State files must be git-ignored. `sessionStorage` is not saved by `storageState` (a documented workaround exists); IndexedDB is saved only with `indexedDB: true`; expired state must be deleted.

| Option | Pros | Cons |
|---|---|---|
| A. Login steps inside every test | Simple, always fresh. | Slow; login failure fails every test; credentials pass through every trace. |
| **B. Setup project, saved `storageState` per environment and role** | Official pattern; fast; login code in one place; tracing turned off for the setup project so credentials never reach traces. | Stale state must be detected and refreshed; sessionStorage-based auth needs the extra snippet. |
| C. Manual login capture (tester logs in by hand once in a headed browser; tool saves state) | Works with SSO/MFA. | Manual step when the session expires; cannot run unattended. |

**Recommendation: B, shaped to your answer.** Trade-off: one login per run (not per test), in exchange for fast runs, credentials in one place, and no credentials in traces.

How it works:
1. **Settings screen** in Studio: per environment, the tester enters base URL, username and password, and picks which test is the login test. Base URL and username go to `vue.project.json`; the password goes only to `.env.local` (git-ignored) as `VUE_<ENV>_PASSWORD`. The password field is write-only in the UI.
2. **Login test**: a normal recorded test (`tests/login.test.json`, marked `"role": "login"`) whose username and password steps use `{{username}}` and the secret `{{password}}`. Testers record and edit it like any other test.
3. **Every run** starts with the login test as a Playwright setup project (`dependencies: ['login']`). It saves `storageState` to `.auth/<env>.json`. All selected tests start already logged in. If the login test fails, no other test runs and the report says "Login failed" with the reason.
4. The login project runs with `trace: 'off'` and secret fields masked in screenshots, so the password never lands in a trace or image.
5. If VUE keeps the session in `sessionStorage`, the generated login project also saves and restores it using the snippet in the Playwright auth docs. **Unverified** until we see how VUE stores its session.

Option C (manual capture) stays in the design for future apps with SSO/MFA, not built in MVP.

### 3.5 Grid sample page without a confirmed Kendo licence

Verified: the `kendo-ui-core` npm package (2026.4.1111, Apache-2.0) contains DropDownList, ComboBox, MultiSelect, DatePicker, Window and Dialog, but **no Grid**. Grid is commercial-only.

| Option | Pros | Cons |
|---|---|---|
| A. Licensed Kendo files from the VUE dev team, loaded from a local, git-ignored folder | Real Grid behaviour on a controlled page | Needs Q7a; files and key must never be committed or shipped |
| B. **Run Grid adapter tests against a real VUE QA Grid page**, plus offline tests against a scrubbed static DOM snapshot | No licence needed; tests the real thing | Depends on QA being up and on test data; snapshot tests cover detection and locating only, not behaviour |
| C. Use a 30-day Telerik trial | Quick | Trial terms do not suit ongoing tests or distribution; expires |

**Recommendation: B now, move to A if the licence is confirmed.** The five other adapters get sample pages built on Kendo UI Core, committed to the repo. The Grid adapter suite is tagged `@vue-qa` and runs when a QA URL and login are configured.

## 4. Architecture

```mermaid
flowchart LR
  subgraph Tester PC
    UI[Studio UI<br/>React in default browser]
    subgraph Server[Studio server - Node, 127.0.0.1 only]
      API[REST + WebSocket API]
      REC[Recorder controller]
      GEN[Code generator]
      RUN[Run controller]
      VAL[Schema validator + migrations]
    end
    subgraph Browser[Recording Chromium - Playwright]
      INJ[Injected recorder script<br/>+ Kendo detectors]
      APP[VUE Onboarding page]
    end
    subgraph Workspace[Workspace folder - local files]
      DEF[tests/*.test.json<br/>pages/*.pages.json<br/>data/*.csv]
      CUS[custom/*.ts<br/>never touched]
      OUT[generated/*.ts<br/>DO NOT EDIT]
      RES[results/: HTML report, traces, screenshots]
      SEC[.env.local, .auth/ - ignored]
    end
    PW[Playwright Test runner<br/>+ runtime lib: adapters, masking,<br/>failure explainer, live reporter]
  end
  UI <--> API
  API --> REC --> Browser
  INJ -- raw events --> REC
  REC -- validated steps + locators --> DEF
  API --> VAL --> DEF
  DEF --> GEN --> OUT
  OUT -. imports .-> CUS
  API --> RUN --> PW
  PW --> OUT
  PW -- step events --> RUN -- live status --> UI
  PW --> RES
  SEC --> PW
```

Data flow is one way: **JSON definitions → generator → TypeScript → Playwright.** Nothing reads TypeScript back into JSON.

Key runtime pieces (hand-written library, versioned with the tool, not generated):
- **Adapters** (`runtime/kendo/*.ts`): one per control, each with `detect`, `describe` (plain-English intent), `perform`, `read` (for assertions), `explainFailure`.
- **Live reporter**: a Playwright custom reporter that forwards `onStepBegin/onStepEnd` to the Studio over WebSocket. Each definition step becomes one `test.step()` named in plain English, so the HTML report and trace show the tester's own step names.
- **Failure explainer**: maps Playwright errors (timeout waiting for locator, strict-mode violation with N matches, `expect` mismatch, navigation error) plus adapter state to text like: *Step 7 "Select 'Texas' in State" failed: the State dropdown opened but had no option 'Texas'. Options shown: Alabama, Alaska, ... Likely cause: test data or the list did not finish loading.*
- **Locator policy at run time**: the **primary** locator only. If it fails, the explainer tries the stored fallbacks *read-only* and reports "fallback #2 (label 'State') finds one element; accept it?" The tester promotes it in the editor. No silent switching.
- **Secrets**: variables marked `secret` resolve from `process.env` / `.env.local`; step names show `••••`; secret fields are passed to screenshot `mask`; the auth setup project has `trace: 'off'`; logs pass through a redactor that replaces known secret values.
- **Rerun failed**: `playwright test --last-failed` (documented in Playwright CLI).

## 5. Test definition JSON

Two kinds of source files, both versioned with `schemaVersion` and migrated forward by the tool:
- `pages/<Page>.pages.json`: the **element repository** (one entry per control, ranked locators). Steps reference elements by id, which is how Page Objects have no duplicate locators.
- `tests/<name>.test.json`: steps.

### 5.1 JSON Schema (draft 2020-12, abridged to the parts that define structure)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://vue-test-studio.local/schema/test-1.0.json",
  "title": "VUE Test Studio test definition",
  "type": "object",
  "required": ["schemaVersion", "id", "name", "steps"],
  "additionalProperties": false,
  "properties": {
    "schemaVersion": { "const": "1.0" },
    "id": { "type": "string", "pattern": "^[a-z0-9-]+$" },
    "name": { "type": "string", "minLength": 1 },
    "description": { "type": "string" },
    "tags": { "type": "array", "items": { "type": "string" } },
    "role": { "enum": ["test", "login"], "default": "test", "description": "'login' marks the test run as setup before every run" },
    "environment": { "type": "string", "description": "Default environment key from vue.project.json" },
    "login": { "type": "string", "description": "Auth role key, e.g. 'producerAdmin'; omit for no login" },
    "variables": {
      "type": "object",
      "additionalProperties": { "$ref": "#/$defs/variable" }
    },
    "data": {
      "type": "object",
      "required": ["file"],
      "properties": {
        "file": { "type": "string", "pattern": "^data/.+\\.(csv|json)$" },
        "rowName": { "type": "string", "description": "Column used to name each data-driven run" }
      }
    },
    "steps": { "type": "array", "items": { "$ref": "#/$defs/stepOrGroup" } }
  },
  "$defs": {
    "variable": {
      "type": "object",
      "properties": {
        "value": { "type": ["string", "number", "boolean"] },
        "fromEnv": { "type": "string" },
        "fromData": { "type": "string", "description": "Column in the data file" },
        "secret": { "type": "boolean", "default": false }
      },
      "oneOf": [
        { "required": ["value"] }, { "required": ["fromEnv"] }, { "required": ["fromData"] }
      ]
    },
    "elementRef": {
      "type": "string",
      "pattern": "^[A-Za-z][A-Za-z0-9]*\\.[A-Za-z][A-Za-z0-9]*$",
      "description": "<Page>.<element> from pages/*.pages.json"
    },
    "text": { "type": "string", "description": "Literal or {{variable}} template" },
    "stepOrGroup": {
      "oneOf": [ { "$ref": "#/$defs/group" }, { "$ref": "#/$defs/step" } ]
    },
    "group": {
      "type": "object",
      "required": ["id", "group", "steps"],
      "properties": {
        "id": { "type": "string" },
        "group": { "type": "string", "description": "Group title shown to tester" },
        "steps": { "type": "array", "items": { "$ref": "#/$defs/step" } }
      }
    },
    "step": {
      "type": "object",
      "required": ["id", "action"],
      "properties": {
        "id": { "type": "string" },
        "label": { "type": "string", "description": "Optional tester-written name; else generated from intent" },
        "disabled": { "type": "boolean" },
        "action": {
          "enum": ["goto", "click", "fill", "press", "check", "uncheck",
                   "kendo.select", "kendo.multiSelect", "kendo.setDate",
                   "kendo.gridAction", "kendo.dialog",
                   "assert", "custom"]
        },
        "element": { "$ref": "#/$defs/elementRef" },
        "url": { "$ref": "#/$defs/text" },
        "value": { "$ref": "#/$defs/text" },
        "values": { "type": "array", "items": { "$ref": "#/$defs/text" } },
        "key": { "type": "string" },
        "row": {
          "type": "object",
          "required": ["column", "equals"],
          "properties": { "column": { "type": "string" }, "equals": { "$ref": "#/$defs/text" } }
        },
        "column": { "type": "string" },
        "cellAction": { "enum": ["click", "doubleClick", "clickButton", "read"] },
        "button": { "type": "string" },
        "assert": {
          "type": "object",
          "required": ["kind"],
          "properties": {
            "kind": { "enum": ["visible", "hidden", "text", "containsText", "value",
                               "enabled", "disabled", "checked", "unchecked", "url",
                               "gridCell", "gridRowExists", "gridRowCount"] },
            "expected": { "$ref": "#/$defs/text" },
            "timeoutMs": { "type": "integer", "minimum": 1000, "maximum": 60000 }
          }
        },
        "custom": {
          "type": "object",
          "required": ["module", "export"],
          "properties": {
            "module": { "type": "string", "pattern": "^custom/[A-Za-z0-9_-]+\\.ts$" },
            "export": { "type": "string" },
            "args": { "type": "object" }
          }
        },
        "saveAs": { "type": "string", "description": "Store a read value into a variable" },
        "recorded": {
          "type": "object",
          "description": "Recorder metadata, read-only in the editor",
          "properties": { "at": { "type": "string", "format": "date-time" }, "url": { "type": "string" } }
        }
      },
      "allOf": [
        { "if": { "properties": { "action": { "enum": ["click","fill","check","uncheck","kendo.select","kendo.multiSelect","kendo.setDate","kendo.gridAction","kendo.dialog"] } } },
          "then": { "required": ["element"] } },
        { "if": { "properties": { "action": { "const": "goto" } } }, "then": { "required": ["url"] } },
        { "if": { "properties": { "action": { "const": "assert" } } }, "then": { "required": ["assert"] } },
        { "if": { "properties": { "action": { "const": "custom" } } }, "then": { "required": ["custom"] } },
        { "if": { "properties": { "action": { "const": "kendo.gridAction" } } }, "then": { "required": ["row", "cellAction"] } }
      ]
    }
  }
}
```

Element repository entry (separate schema `pages-1.0.json`, same style):

```json
{
  "kind": "kendo.dropdownlist",
  "description": "State",
  "within": "ApplicantPage.addressSection",
  "locators": [
    { "strategy": "role", "role": "combobox", "name": "State", "exact": true },
    { "strategy": "label", "text": "State" },
    { "strategy": "css", "css": "[data-section='address'] .k-dropdownlist" }
  ],
  "strength": "strong",
  "warnings": []
}
```

`strength` is computed by the recorder: **strong** (role+name or test ID, unique), **ok** (label/placeholder), **weak** (text or CSS only, or name looks generated, e.g. contains a GUID or long digit run). Weak elements show an amber flag in the editor. Auto-generated IDs and positional XPath are rejected at validation time.

### 5.2 Example

`pages/ApplicantPage.pages.json` (element names are **illustrative, not real VUE screens**):

```json
{
  "schemaVersion": "1.0",
  "page": "ApplicantPage",
  "urlPattern": "/onboarding/applicant",
  "elements": {
    "firstName": { "kind": "input", "description": "First name",
      "locators": [ { "strategy": "testId", "value": "FirstName" },
                    { "strategy": "label", "text": "First name" } ], "strength": "strong", "warnings": [] },
    "state": { "kind": "kendo.dropdownlist", "description": "State",
      "locators": [ { "strategy": "role", "role": "combobox", "name": "State", "exact": true },
                    { "strategy": "label", "text": "State" } ], "strength": "strong", "warnings": [] },
    "licensesGrid": { "kind": "kendo.grid", "description": "Licenses grid",
      "locators": [ { "strategy": "role", "role": "grid", "name": "Licenses" } ], "strength": "strong", "warnings": [] },
    "save": { "kind": "button", "description": "Save button",
      "locators": [ { "strategy": "role", "role": "button", "name": "Save", "exact": true } ], "strength": "strong", "warnings": [] }
  }
}
```

`tests/add-applicant-texas.test.json`:

```json
{
  "schemaVersion": "1.0",
  "id": "add-applicant-texas",
  "name": "Add applicant with Texas license",
  "tags": ["smoke"],
  "environment": "qa",
  "login": "onboardingUser",
  "variables": {
    "firstName": { "fromData": "first_name" },
    "licenseNo": { "fromData": "license_no" }
  },
  "data": { "file": "data/applicants.csv", "rowName": "first_name" },
  "steps": [
    { "id": "s1", "action": "goto", "url": "{{baseUrl}}/onboarding/applicant" },
    { "id": "g1", "group": "Applicant details", "steps": [
      { "id": "s2", "action": "fill", "element": "ApplicantPage.firstName", "value": "{{firstName}}" },
      { "id": "s3", "action": "kendo.select", "element": "ApplicantPage.state", "value": "Texas" }
    ]},
    { "id": "s4", "action": "click", "element": "ApplicantPage.save" },
    { "id": "s5", "action": "assert", "element": "ApplicantPage.licensesGrid",
      "row": { "column": "License No", "equals": "{{licenseNo}}" },
      "assert": { "kind": "gridRowExists" } },
    { "id": "s6", "action": "custom", "label": "Check premium rule",
      "custom": { "module": "custom/premiumRules.ts", "export": "checkTexasFee", "args": { "expectedFee": 50 } } }
  ]
}
```

Generated output (shape only, for orientation): `generated/tests/add-applicant-texas.spec.ts` with one `test()` per CSV row, each step wrapped in `test.step('Select "Texas" in State', ...)`, calling `ApplicantPage.state` from `generated/pages/ApplicantPage.ts` and `kendo.dropdownlist.select(...)` from the runtime library. Every generated file starts with `// GENERATED by VUE Test Studio from tests/add-applicant-texas.test.json. DO NOT EDIT.` and a hash of its inputs.

Custom step contract (`custom/*.ts`, written by a developer once, used by testers by name):

```ts
export async function checkTexasFee(ctx: StepContext, args: { expectedFee: number }): Promise<void>
// StepContext = { page, vars, log, expect }  (from the runtime library)
```

## 6. Folder structure

Tool repository (this repo, `vue-recorder/`):

```
vue-recorder/
  package.json                 npm workspaces; "install" + "start" scripts
  docs/                        this design, later the tester guide
  packages/
    schema/                    JSON Schemas, TS types, migrations, validator
    recorder/                  injected script, event coalescing, locator ranking
    codegen/                   JSON -> spec.ts + Page Objects (pure functions)
    runtime/                   imported by generated code
      kendo/                   dropdownlist, combobox, multiselect, datepicker, dialog, grid
      reporter/                live step reporter
      explain/                 failure explainer
      secrets/                 masking and redaction
    server/                    Fastify API, WebSocket, record/run controllers
    studio-ui/                 React UI
  samples/
    kendo-pages/               adapter sample pages (Kendo UI Core where possible)
    demo-workspace/            example workspace used by tests
  tests/
    adapters/                  one Playwright suite per adapter against sample pages
    codegen/                   golden-file tests, custom-file-untouched tests
    e2e/                       Studio UI driven by Playwright
```

Tester workspace (created by `npm run studio -- init`, one per application):

```
my-vue-tests/
  vue.project.json             environments, auth roles, test-ID attribute, date format
  tests/*.test.json            source of truth
  pages/*.pages.json           source of truth (element repository)
  data/*.csv                   synthetic data only
  custom/*.ts                  hand-written, never touched by the tool
  generated/                   regenerated every run; DO NOT EDIT
  results/                     HTML report, traces, screenshots (ignored)
  .auth/                       saved login state (ignored)
  .env.local                   credentials (ignored)
  .gitignore                   created by init
```

Regeneration rule: the generator **deletes and rewrites only `generated/`**, writes via temp-file + rename, and the test suite asserts `custom/` file hashes are unchanged after re-record and regenerate.

## 7. Main screen wireframes

**Home / Tests**
```
+--------------------------------------------------------------------------+
| VUE Test Studio      Environment: [QA v]   Login: OK (expires 18:30)     |
+--------------------------------------------------------------------------+
| [+ Record new test]  [Run selected]  [Rerun failed]   Search [_______]   |
|                                                                          |
| [ ] Name                              Steps  Last run      Result  Flags |
| [x] Add applicant with Texas license    15   today 14:02   PASS     -    |
| [ ] Edit license in grid                 9   today 14:03   FAIL     1 !  |
| [ ] Terminate producer                  22   never         -        -    |
+--------------------------------------------------------------------------+
```

**Recording** (Studio window; the app opens in a separate Chromium window)
```
+------------------------------- Recording --------------------------------+
| ● REC   [Pause] [Stop & save]   Add check: [Visible] [Text] [Value] [...]|
+--------------------------------------------------------------------------+
| 1  Go to /onboarding/applicant                                           |
| 2  Type "{{firstName}}" in First name                                    |
| 3  Select "Texas" in State                     (Kendo dropdown)          |
| 4  Click Save                                                            |
| 5  ! Click "Submit"                    weak locator: text only  [Fix]    |
+--------------------------------------------------------------------------+
| Tip: hold Alt and click an element to add a check instead of clicking it |
+--------------------------------------------------------------------------+
```

**Step editor**
```
+------------------------- Add applicant with Texas ----------------------+
| Steps                               | Step 3                             |
| ≡ 1 Go to applicant page            | Action  [Select in dropdown   v]   |
| ▾ Applicant details                 | Control [State (ApplicantPage) v]  |
|   ≡ 2 Type {{firstName}} in First   | Value   [Texas_____] [{x} var]     |
|   ≡ 3 Select "Texas" in State   ◀   | Locator ● Role: combobox "State"   |
| ≡ 4 Click Save                      |         ○ Label: "State"           |
| ≡ 5 Check row License No = ...      |         [Highlight in browser]     |
| ≡ 6 Custom: Check premium rule      | [Duplicate] [Disable] [Delete]     |
| [+ Step] [+ Check] [+ Group]        |                                    |
+-------------------------------------+------------------------------------+
| Data: data/applicants.csv (3 rows)  [Edit data]          [Save] [Run ▶]  |
+--------------------------------------------------------------------------+
```

**Settings / Environments**
```
+------------------------------ Settings ----------------------------------+
| Environment   [QA v]  [+ Add environment]                                |
| Base URL      [https://__________________________]                       |
| Username      [qa.tester01_______]                                       |
| Password      [••••••••] [Change]   saved only on this PC (.env.local)   |
| Login test    [Login to VUE      v]  [Record login test] [Test login ▶]  |
| Test ID attr  [data-controlname___]                                      |
+--------------------------------------------------------------------------+
```

**Run / failure**
```
+------------------------------ Run: 3 tests -------------------------------+
| Add applicant (row: Alice)   ✓ ✓ ✓ ✓ ✓ ✓  PASS 12.4s                      |
| Add applicant (row: Bob)     ✓ ✓ ✗        FAIL at step 3                  |
|                                                                          |
|  Step 3 "Select 'Texas' in State" failed.                                |
|  Control: State (Kendo dropdown) on Applicant page.                      |
|  Likely cause: the list opened but had no option "Texas".                |
|  Options shown: Alabama, Alaska, Arizona ...                             |
|  [Screenshot] [Log] [Open trace] [Rerun failed]                          |
+--------------------------------------------------------------------------+
```

## 8. Top risks

| # | Risk | Impact | Mitigation | Proved in |
|---|------|--------|------------|-----------|
| R1 | Kendo DOM/ARIA differs from assumption A1 | Adapters wrong | Get DOM sample (Q1); adapters keyed by version; Stage 1 proves DropDownList + Grid | Stage 1 |
| R2 | Our locator generator picks poor locators | Flaky tests, fails 10-run criterion | Validate every candidate with real Playwright locators; uniqueness + same-element check; weak flags | Stage 1, 3 |
| R3 | Login test is brittle, or VUE keeps its session in sessionStorage | Every run fails at login | Login test is a normal editable test; sessionStorage snippet; clear "Login failed" message | Stage 2 |
| R4 | Secrets leak into traces/screenshots/logs | Compliance | Setup project with trace off; screenshot `mask`; log redactor; test that greps outputs for the secret value | Stage 2 |
| R5 | No admin rights on Windows | Install fails | Per-user Node.js; Playwright browsers in the user profile (no proxy, so download works) | Q4a, Stage 6 |
| R6 | Dynamic loading and virtualised lists/grids | Flaky or "not found" | Adapter waits on loading state via auto-wait; filter-by-typing; clear message for off-page rows | Stage 1, 5 |
| R7 | No Kendo commercial licence for a Grid sample page | Grid adapter tests depend on VUE QA availability | Section 3.5 plan B; switch to plan A if licence confirmed | Stage 1 |
| R11 | `data-controlname` sits on Kendo's hidden input, not the visible control | Test-ID locators hit invisible elements | Adapter maps hidden input to visible wrapper; verified in Stage 1 on real VUE DOM | Stage 1 |
| R8 | Recorder event coalescing (typing, blur, Enter, autocomplete) gets steps wrong | Tester confusion | Unit tests per event pattern; pause/resume boundaries flush pending input | Stage 3 |
| R9 | Playwright upgrades change behaviour | Regressions | Pin exact Playwright version per tool release; adapter suite runs on upgrade | Ongoing |
| R10 | 30-minute first-use target | Acceptance fails | Usability test with one real tester at end of Stage 4 | Stage 4 |

## 9. What happens next

On approval, Stage 1 builds a throwaway proof: the injected recorder records one Kendo DropDownList selection (on a Kendo UI Core sample page) and one Grid row action (on a VUE QA Grid page, per section 3.5), stores them as JSON, generates a spec, and replays it 10 times. If it fails, this design is revised before Stage 2.
