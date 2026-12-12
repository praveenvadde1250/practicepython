# VUE Test Studio: guide for testers

VUE Test Studio records what you do in VUE and turns it into an automated test. You do not need to write code. Everything stays on your computer.

## 1. Install (once)

You need Node.js 22.18 or later (LTS) from nodejs.org.

- **Windows:** double-click `install.cmd`.
- **Mac or Linux:** run `./install.sh` in a terminal.

## 2. Start the Studio

- **Windows:** double-click `start.cmd`.
- **Mac or Linux:** run `./start.sh`.

The Studio opens in your browser at `http://127.0.0.1:4321`. Keep the black window open while you work. Close it to stop the Studio.

## 3. Set up the environment (once per environment)

Open **Settings**.

1. In **Environments and sign-in**, type the **Base URL** of VUE (for example the QA address), and the **User name**.
2. Type the **Password** and click **Save password**. It is kept only on this computer, in the workspace file `.env.local`. It is hidden as `••••` in steps, logs and reports.
3. In **Application**, set **Start page for new recordings** (the page where most tests start) and click **Save settings**. The **Test ID attribute** for VUE is `data-controlname`.

To add another environment (for example staging), type its name and click **+ Add environment**. Pick the environment to use in the top right corner.

## 4. Record the login test (once)

The login test runs before every other test, so each test starts signed in.

1. On **Tests**, set **Start page** to the login page, for example `/login`.
2. Click **Record login test**. A browser window opens.
3. Sign in as usual. The password is recorded as `{{password}}` automatically.
4. Click **■ Stop and save** in the Studio. A check on the page address after sign-in is added for you.
5. Open the test, click the step that types your user name, and change the value to `{{username}}`. Click **Save**. Now the test uses whatever user name is in Settings.

## 5. Record a test

1. On **Tests**, type a **Test name**, for example "Add producer with Texas license".
2. Click **● Record new test**. The Studio signs in with the login test first, then opens the browser.
3. Use VUE as normal. Each action appears as a step in the Studio. Kendo lists, combo boxes, multi-selects, date pickers, windows and grids are recorded by meaning, for example *Select "Texas" in Resident state*.
4. **Add checks** so the test knows what "correct" looks like. Click **✓ Add check** in the Studio, then click the text, field, check box or grid cell in the browser. Or hold **Alt** and click it.
5. **❚❚ Pause** stops recording while you do something that should not be in the test. **▶ Resume** continues.
6. Click **■ Stop and save**. **Discard** throws the recording away.

## 6. Review and edit

Click a test to open the editor.

- Click a step to change it on the right: the action, the control, the value or the check.
- Use the arrows or drag the **⠿** handle to reorder. **Duplicate** and **Delete** are next to each step.
- Tick several steps and click **Group marked steps** to give them a name, such as "Fill address".
- **+ Add step** and **+ Add check** insert after the selected step.
- **Record more steps** continues recording at the end of the test.
- A **⚠** next to a step means its control is hard to find reliably. Open the **Controls** tab to see the ways the Studio can find it, and choose another one if a developer suggests it. The Studio never switches silently.
- Click **Save**. If something is wrong, the Studio explains it in plain words.

### Variables and test data

- **Variables** tab: create a variable such as `firstName` and use it in any value as `{{firstName}}`. Its value can be fixed, come from a test data column, or come from an environment variable (mark it secret to hide it).
- **Test data** tab: create a CSV file with one row per run. The test runs once per row, named by the column you choose.

## 7. Run

- On **Tests**, tick tests and click **▶ Run selected**, or click **Run all**.
- **Repeat** runs each test several times, to check it is stable.
- **Show the browser** lets you watch the run.
- **Rerun failed** runs only the tests that failed last time.

The **Run results** page shows each step live. When a step fails you see:

- which step failed and on which control, in plain English, with the expected and actual value;
- a screenshot at the moment of failure;
- a full trace in the **HTML report** (click the test, then the trace).

Example: *Step 14 "Check Status shows "Producer rejected"" failed. Control: Status on OnboardingPage. The check did not match. Expected: "Producer rejected". Actual: "Producer submitted".*

## 8. Custom steps (developers)

When something cannot be recorded, a developer adds a **custom step file** in Settings. It appears in `custom/` in the workspace, and you add it to a test with **+ Add step > Custom step**. The Studio never changes files in `custom/`.

## Good habits

- Use synthetic test data only. Never use real customer data.
- Add at least one check at the end of every test.
- Prefer checks on messages and values that matter to the business, not on layout.
- If a step often fails because the page is slow, set **Wait up to (seconds)** on the check rather than adding pauses.

## Where things are

The workspace folder (shown at the bottom of Settings) holds everything:

| Folder | What it is |
|---|---|
| `tests/` | One JSON file per test. This is the source of truth. |
| `pages/` | The controls each page uses and how to find them. |
| `data/` | CSV test data. |
| `custom/` | Hand-written code from developers. Never changed by the Studio. |
| `generated/` | Playwright code made from the tests. Rebuilt on every run. Do not edit. |
| `results/` | Last run, screenshots, traces and the HTML report. |
| `.env.local` | Passwords and secrets. Do not share or commit it. |
