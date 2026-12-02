# Access Simulator: Forms and Reports Implementation Plan (Plan 4)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the Form and Report modules to the simulator: model, wizards, form data entry, form and report design views, report print preview, structural and result checks, and four new tasks, all saved with the pupil's work.

**Architecture:** Forms and reports are typed definitions stored in `DatabaseModel` (optional `forms`, `reports` arrays, like queries). Headless code in `src/workspace`, `src/forms`, `src/reports` builds, validates and evaluates them (Node-testable); React views plug into the existing shell contract (`src/ui/viewHost.tsx`). Expressions and totals reuse the SQL engine and dialect, so numbers match the queries' numbers. Checks extend `src/checks`; tasks 16–19 extend `src/tasks`.

**Tech Stack:** unchanged: React 19, TypeScript strict, Vite, Vitest (+jsdom), sql.js, Playwright. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-02-forms-reports-design.md` (this plan's authority) and `docs/superpowers/specs/2026-12-01-access-simulator-design.md`. Existing contracts to read first: `src/ui/viewHost.tsx` (shell contract), `docs/superpowers/plans/2026-12-02-screens.md` Global Constraints, `docs/superpowers/plans/2026-12-02-tasks-and-feedback.md`.

## Global Constraints

- `src/workspace`, `src/forms`, `src/reports`, `src/format`, `src/checks` never import React or touch the DOM (they run under Vitest in Node). Functions are pure, never mutate inputs (workspace rows/arrays are shared by reference), and return `{ok:false, message}` instead of throwing.
- UK regional settings (dd/mm/yyyy, £), as before. No Microsoft names/logos/icons; use Access's own object and section names (Record Source, Control Source, Report Header, Page Header, Group Header, Detail, Group Footer, Page Footer, Report Footer, Caption, Format).
- Shell rules (hard-won in earlier reviews): all open documents stay mounted and inactive ones are hidden; a view must not take focus or handle global keys while hidden (`useIsActiveDoc`); everything a view publishes (ribbon groups, handlers) is live only for the active doc; a half-typed edit is committed before Save, view switch or tab leave (`commit`/`flushPending`); any unsaved change is mirrored into the doc draft so the close prompt works; UI changes workspace only through `useApp().run(...)` ops.
- Data safety: opening a form never changes data; Form View edits go through the same `records.ts` operations and messages as the datasheet; a form on a query is read-only; deleting or renaming a table/query that a form or report uses follows the existing "in use" rules (refuse while open; rename updates the `source` of forms and reports).
- Keyboard: every control reachable by keyboard; designers support arrow-key move/resize of the selected control; roles `grid`, `tab`, `dialog`, `menu`, `toolbar` as appropriate.
- Wording: messages marked *(exact)* are Access's own and asserted verbatim; every other user-facing sentence is drafted: append it (one line: where, text) under "Drafted messages" in `docs/superpowers/plans/ui-wording-for-review.md` with the Edit tool (shell heredocs have silently failed before) and verify with grep. Behaviour you are unsure of goes under "Check in real Access" in the same file.
- Tests: component tests are jsdom (`// @vitest-environment jsdom` first line); every state read after an async operation uses `waitFor`/`findBy`; run `npx vitest run` three times before committing UI tasks (no flakiness); `npx tsc -b && npx vite build` before every commit; e2e last.
- Persistence: `forms`/`reports` are optional in saved workspaces (`isWorkspace` in `src/storage/schema.ts` must accept their absence and a valid presence); old saved work loads unchanged.

## Review Focus

1. **Wrong numbers in reports**: group totals, report totals, `Count(*)` and averages must equal the SQL engine's numbers for the same rows, including empty groups, Null values (Sum/Avg ignore nulls; `Count(field)` counts non-null, `Count(*)` counts rows), Currency rounding and a source with zero rows. Tests: Task 7 `totals equal the query totals`, `nulls`, `zero rows`.
2. **A hard-typed total passing as a real one**: a report whose total is typed text must fail the result check on the hidden dataset. Test: Task 11 `a typed number fails on the hidden data`.
3. **Editing the wrong record in a form** (continuous forms, filtered/sorted sources, record navigation after delete/new): Form View addresses records by object reference like the datasheet. Tests: Task 5.
4. **Renaming/deleting what a form or report depends on** (source table or query renamed, field renamed or deleted, source query deleted): definitions follow renames; a missing source or field shows a clear message in the view, never a blank screen; delete is refused while in use or the dependants are listed. Tests: Tasks 1, 3, 5, 7.
5. **Designer data loss**: moving/resizing/deleting controls, closing with unsaved changes, undo of a delete (one level), saving over an existing name. Tests: Tasks 6, 10.
6. **Page overflow and pagination errors** in the preview: more rows than one page, one very tall group, a control wider than the page, landscape, a group header at the bottom of a page, page X of Y. Tests: Task 7.

---

## File structure

```
src/model/types.ts           + FormDef, ReportDef, controls, bands (Task 1)
src/workspace/forms.ts       create/save/rename/delete forms; same for reports in reports.ts (Task 1)
src/workspace/reports.ts
src/exprs/evaluate.ts        record-source + per-record and aggregate expression evaluation (Task 2)
src/forms/generate.ts        Form Wizard / quick form generators (Task 4)
src/forms/recordSource.ts    resolve a form's record source (table or query) to rows (Task 5)
src/reports/build.ts         group/sort/aggregate, bands, pagination -> RenderedReport (Task 7)
src/reports/generate.ts      Report Wizard / quick report generators (Task 8)
src/checks/formReportChecks.ts  form/report check kinds (Task 11)
src/tasks/batchD.ts          tasks 16–19 (Task 11)
src/ui/forms/…               FormView, FormDesign, FormWizard, ControlCanvas, ControlProps (Tasks 4–6)
src/ui/reports/…             ReportPreview, ReportDesign, ReportWizard, GroupSortPane (Tasks 8–10)
src/ui/NavPane.tsx, Ribbon.tsx, commands.ts, Shell.tsx, state.ts   modified (Task 3)
tests/…  mirrors src; e2e/forms-reports.spec.ts (Task 12)
```

---

### Task 1: Model, workspace operations, persistence

**Files:**
- Modify: `src/model/types.ts`, `src/workspace/types.ts` (if needed), `src/workspace/workspace.ts` (`checkObjectName` covers forms/reports; `renameTable`, `renameQuery`, `deleteTable`, `deleteQuery` follow), `src/storage/schema.ts` (`isWorkspace`), `src/tasks/snapshot.ts` (clone/filter helpers keep forms/reports), `src/starter/library.ts` (add `forms: []`, `reports: []`)
- Create: `src/workspace/forms.ts`, `src/workspace/reports.ts`
- Test: `tests/workspace/forms.test.ts`, `tests/workspace/reports.test.ts`, extend `tests/workspace/workspace.test.ts`, `tests/storage/schema.test.ts`

**Interfaces:**
- Produces in `src/model/types.ts`:
  - `interface Rect { x: number; y: number; w: number; h: number }` (pixels)
  - `interface ControlStyle { bold?: boolean; italic?: boolean; fontSize?: number; align?: 'left'|'center'|'right'; format?: string }`
  - `type FormControlKind = 'label'|'textbox'|'checkbox'|'combobox'`; `interface FormControl { id: string; kind: FormControlKind; name: string; caption?: string; source?: string; rect: Rect; style?: ControlStyle; rowSource?: string[] }` (`source` = field name or `=expression`; `rowSource` = combo box's own value list)
  - `interface FormSection { height: number; controls: FormControl[] }`; `interface FormDef { name: string; source: string; defaultView: 'single'|'continuous'; width: number; header: FormSection; detail: FormSection; footer: FormSection }`
  - `type ReportControlKind = 'label'|'textbox'|'line'`; `interface ReportControl { id: string; kind: ReportControlKind; name: string; caption?: string; source?: string; rect: Rect; style?: ControlStyle }`
  - `interface Band { height: number; controls: ReportControl[] }`
  - `interface ReportGroup { field: string; dir: SortDir; header: boolean; footer: boolean }`
  - `interface ReportDef { name: string; source: string; groups: ReportGroup[]; sort: { field: string; dir: SortDir }[]; page: { orientation: 'portrait'|'landscape' }; reportHeader: Band; pageHeader: Band; groupHeaders: (Band|null)[]; detail: Band; groupFooters: (Band|null)[]; pageFooter: Band; reportFooter: Band }`
  - `DatabaseModel` gains `forms?: FormDef[]; reports?: ReportDef[]`.
  - Helpers `export const formsOf = (m: DatabaseModel) => m.forms ?? []` and `reportsOf` (use these everywhere; never read `model.forms` directly).
- `src/workspace/forms.ts`: `saveForm(ws, def: FormDef, replaceName?: string): OpResult`; `renameForm(ws, old, new): OpResult`; `deleteForm(ws, name): OpResult`; `formSourceProblem(ws, def): string | null` (missing source or bound field: drafted message naming it). `src/workspace/reports.ts`: the same four for reports (`saveReport`, `renameReport`, `deleteReport`, `reportSourceProblem`, which also checks group/sort fields).
- Rules: object names are unique across tables, queries, forms and reports (`checkObjectName` extended; existing tests stay green). `renameTable`/`renameQuery` update `source` of forms/reports; `deleteTable`/`deleteQuery` are **refused** while any form/report uses them (drafted message "The table 'X' is used by the form 'Y'. Delete the form first." and the report/query variants), as queries already refuse. `saveForm`/`saveReport` refuse a missing source with the compile-style message "Cannot find the input table or query 'X'." and never store a duplicate control id.
- Persistence: `isWorkspace` accepts absent or valid `forms`/`reports` arrays (each element an object with string `name`), rejects non-arrays.

- [ ] **Step 1: Write failing tests**: `old saved workspace without forms still loads`; `isWorkspace rejects forms that is not an array`; `names are unique across all four object kinds (case-insensitive)`; `saveForm adds then replaces by name`; `saveForm refuses a missing source`; `renameTable updates form and report sources`; `renameQuery updates form and report sources`; `deleteTable refused while a form uses it, message names the form`; `deleteQuery refused while a report uses it`; `renameForm/deleteForm`; `inputs are never mutated` (deep-frozen); `snapshot clone keeps forms and reports`; `formSourceProblem reports a deleted field`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run && npx tsc -b` → PASS. **Step 5: Commit** `feat: forms and reports in the model, with workspace operations and persistence`.

---

### Task 2: Expression evaluation for forms and reports

**Files:**
- Create: `src/exprs/evaluate.ts`, `src/exprs/recordSource.ts`
- Modify: `src/dialect/toSqlite.ts` / `parser.ts` (aggregate functions `Sum`, `Avg`, `Count`, `Min`, `Max`, `Count(*)` accepted ONLY when the emit option `aggregates: true` is passed; criteria/query grids keep rejecting them with the existing message), `src/dialect/ast.ts` if a `star` argument node is needed
- Test: `tests/exprs/evaluate.test.ts`, extend `tests/dialect/toSqlite.test.ts`

**Interfaces:**
- Consumes: `compileQuery`/`runQuery` (src/query), `AccessDb`, `parseExpression`, `emitSqlite`, `formatColumn`.
- Produces:
  - `type RecordSource = { sql: string; params: (string|number|null)[]; columns: string[]; types: (DataType|null)[]; prompts: string[] }` and `resolveRecordSource(ws: Workspace, source: string): { ok: true; rs: RecordSource } | { ok: false; message: string }`: a table → `SELECT * FROM "table"`, a saved query → its compiled SQL (`prompts` lists parameter prompts; the caller supplies answers).
  - `interface EvalContext { db: AccessDb; rs: RecordSource; answers: Record<string,string> }`; `evaluateRecordExpr(ctx, expr: string, rowWhere?: { column: string; value: CellValue }[], kind: 'record'|'aggregate'): Promise<{ ok: true; value: CellValue } | { ok: false; message: string }>`: `kind: 'record'` evaluates a per-record expression against the FIRST row matching `rowWhere` (or a row given by the caller via `rowValues`); `kind: 'aggregate'` evaluates over ALL rows matching `rowWhere` (a group), or the whole source when absent. Implementation: wrap the record source as a subselect `src`, compile the expression with `emitSqlite` (field refs resolve to `src` columns; `[Page]`/`[Pages]` are NOT handled here), run `SELECT <expr> FROM (<rs.sql>) AS src WHERE …`, convert results with the column types.
  - `evaluateRowExpr(ctx, expr, row: Record<string, CellValue>): Promise<EvalResult>` for calculated controls bound to a displayed record (substitute the row's values as literals via a one-row `VALUES`/CTE).
  - Unknown field or function → `{ok:false, message}` with Plan 1's wording (e.g. `Undefined function 'X' in expression.`).

- [ ] **Step 1: Write failing tests** (against `starterLibrary` data): `Sum([Price]) over the whole tblBooks equals the query total`; `Sum over a group (Genre = "Sci-Fi")`; `Avg ignores nulls`; `Count(*) counts rows and Count([Email]) counts non-null`; `Min and Max of a date return dates`; `a per-record expression [Price]*2 for a given row`; `empty source: Sum is Null, Count(*) is 0`; `aggregates are rejected in a query criteria cell (existing message unchanged)`; `Count(*)` parses; `unknown field gives a clear message`; `saved query as source with a parameter uses the supplied answer`; `Date() and Now() work`; `text concatenation & with Null`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS (existing dialect/query tests unchanged and green). **Step 5: Commit** `feat: aggregate and record expression evaluation over a record source`.

---

### Task 3: Shell plumbing: objects, nav pane, ribbon, documents

**Files:**
- Modify: `src/app/state.ts` (Doc kinds `form` with views `design|form`, `report` with views `design|preview`; drafts; `ObjectKind` gains `form|report`), `src/ui/NavPane.tsx` (groups **Forms**, **Reports**, icons in `icons.tsx`), `src/ui/Ribbon.tsx` (Create tab: Form, Form Design, Form Wizard, Report, Report Design, Report Wizard; commands call stubs until later tasks), `src/ui/commands.ts` (`openObject`, `renameObject`, `deleteObject`, `closeDocument`, in-use rules for forms/reports), `src/ui/Shell.tsx` (view registry entries with placeholder views and the error boundary), `src/tasks/*` only if the task layer enumerates object kinds
- Test: extend `tests/app/state.test.ts`, `tests/ui/shell.test.tsx`

**Interfaces:**
- Consumes: Task 1 workspace ops.
- Produces: `Doc` union members `{ id; kind:'form'; name; view:'design'|'form'; draft?: FormDef; isNew?: true }` and `{ id; kind:'report'; name; view:'design'|'preview'; draft?: ReportDef; isNew?: true }`; `ObjectKind = 'table'|'query'|'form'|'report'`; `useCommands().openForm(name, view)`, `openReport(name, view)`, `newForm(kind: 'blank'|'quick'|'wizard')`, `newReport(...)` (wizard/quick bodies come in Tasks 4 and 8; here they open a drafted "coming soon"-free no-op that Task 4/8 replace — implement as an overridable registry `registerCreateHandler(kind, fn)`); the nav pane context menu: Open, Design View, Rename, Delete; double-click opens Form View / Print Preview. Views register through the existing `viewFor`/`registerView` mechanism with placeholders.
- Rules: rename/delete refused while the object (or an open draft of a query/form/report that depends on it) is open — the same messages family as tables/queries; closing a new unsaved form/report with no change closes silently, with changes asks the exact `Do you want to save changes to the design of form 'Form1'?` / `…report 'Report1'?` (Yes/No/Cancel); all doc-switch paths go through `canSwitchView`/`commit` like tables.

- [ ] **Step 1: Write failing tests**: `nav pane lists Forms and Reports groups, alphabetical`; `double-click opens a form in Form View and a report in Print Preview` (stub views); `Create tab has the six commands`; `Design View menu item opens design view`; `rename and delete are refused while open (messages)`; `deleting a table used by a form is refused with the form's name`; `closing an unchanged new form closes silently; changed asks the exact question`; `state: openDoc twice activates existing; renameDoc/dropDocs for forms and reports`; `sort order and ids stable`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** ×3 → PASS, `tsc`, `vite build`. **Step 5: Commit** `feat: forms and reports in the navigation pane, ribbon and document model`.

---

### Task 4: Form generators and Form Wizard

**Files:**
- Create: `src/forms/generate.ts`, `src/ui/forms/FormWizard.tsx`, `src/ui/forms/forms.css`
- Modify: `src/ui/commands.ts` / `Shell.tsx` (register create handlers: Form (quick), Form Wizard)
- Test: `tests/forms/generate.test.ts`, `tests/ui/formWizard.test.tsx`

**Interfaces:**
- Consumes: `resolveRecordSource` (for the list of source columns), model types, workspace ops.
- Produces: `generateForm(opts: { name: string; source: string; fields: string[]; layout: 'columnar'|'tabular'; title?: string }, ws: Workspace): FormDef` (pure; throws nothing, returns a def even for an empty field list). Rules: Columnar — Form Header holds a title label (default title = form name; bold 16px; height 48); Detail: for each field a label (caption = field name, x 16, w 120) and a bound control at x 144 (w 220; check box for Yes/No fields (w 24); combo box for fields with `lookupValues` (rowSource copied from the field); text box otherwise), 32px row pitch, detail height = 16 + 32·n; `defaultView: 'single'`; width 400. Tabular — labels in the Form Header row beneath the title (x spaced by field width from type: text 120/160, number 80, currency 90, date 100, Yes/No 60), bound controls in a 28px Detail row at the same x; `defaultView: 'continuous'`. Control names `lbl<Field>`/`txt<Field>`/`chk<Field>`/`cbo<Field>` (Access naming), unique ids. Source fields come from `resolveRecordSource` columns for queries and the table's fields for tables.
- UI: `<FormWizard>` modal dialog (role dialog, focus trap): step list on one screen (not paged): Table/Query select; Available / Selected Fields lists with `>`, `>>`, `<`, `<<` buttons AND double-click AND keyboard (Enter/Delete); Layout radio (Columnar/Tabular); form title text; Finish creates the form through `saveForm` (name = title, made unique with a numeric suffix if taken), opens it in Form View, and closes the dialog. Quick Form (ribbon Create → Form with a table/query selected in the nav pane, else the active datasheet's source): all fields, Columnar, name = source name (unique-suffixed).

- [ ] **Step 1: Write failing tests**: generator (columnar positions and control kinds for a Yes/No and a lookup field; tabular header labels aligned with detail controls; empty field list; control ids unique; query source fields; name collisions); wizard (`opens with the first table selected`; `adding and removing fields by buttons and by keyboard`; `Finish is disabled until a field is selected`; `Finish creates the form and opens it`; `name clash gets a suffix`; `Cancel changes nothing`; `quick form from the selected table`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** ×3 → PASS, `tsc`, build. **Step 5: Commit** `feat: Form Wizard and quick form`.

---

### Task 5: Form View (data entry)

**Files:**
- Create: `src/forms/recordSource.ts` (record fetching for a form: rows of the source with their stored indices for tables), `src/ui/forms/FormView.tsx`, `src/ui/forms/ControlView.tsx`
- Modify: `src/ui/Shell.tsx` (register), `src/ui/viewHost.tsx` only if `commit`/`discard` need new options
- Test: `tests/forms/recordSource.test.ts`, `tests/ui/formView.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–4; `records.ts` (`validateField`, `insertRecord`, `updateRecord`, `deleteRecord`), `formatValue`/`editText`, Datasheet's patterns (read `src/ui/datasheet/Datasheet.tsx`: serial key queue, commit by object reference, publish `commit`/`discard`/`canSwitchView`/`onSave`).
- Produces: `<FormView name />` registered for `{kind:'form', view:'form'}`. Behaviour: renders Form Header, then Detail (single: one record; continuous: all records stacked) and Form Footer at their section heights with controls absolutely positioned; bound text boxes show `formatValue` text and edit as text (validated on leaving the control with `validateField`, same messages; the control stays in edit with the typed text on error); check boxes toggle and save; combo boxes show the value list; calculated text boxes (`=…`) are read-only and evaluated with `evaluateRowExpr`; aggregate expressions in header/footer via `evaluateRecordExpr`; labels static. **Record navigator** bar: First, Previous, `Record: n of N` (an input to jump), Next, Last, New (blank record), Delete (with the exact datasheet confirmation); new record saved on leaving it (Access behaviour); record save uses `insertRecord`/`updateRecord` with errors in the usual dialog and the record staying in edit; Esc undoes the current control (then the record). Forms on a query source are **read-only** (controls disabled, New/Delete disabled, message "This form is read-only because it is based on a query." drafted). A missing source or bound field shows the `formSourceProblem` message in the document area (not a blank screen). Publishes `commit`, `discard`, `onSave` (Ctrl+S saves the record), `canSwitchView` exactly like the datasheet; found-by-reference record addressing; hidden-view rules.

- [ ] **Step 1: Write failing tests**: `a columnar form shows the first record and Record: 1 of 10`; `Next/Previous/First/Last`; `editing a text box saves on leaving the record and the datasheet shows it`; `invalid value keeps the control in edit with the message`; `Esc restores`; `New opens a blank record and saves on navigating away`; `Delete asks the exact confirmation; a book with loans shows the related-records message`; `check box toggles and saves`; `combo box offers the lookup list`; `a calculated text box shows the value and is read-only`; `continuous form shows all records and edits the right one`; `form on a query is read-only`; `missing source shows the message`; `tab switch commits a pending record`; `a hidden form takes no focus`; `record numbers survive a delete`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (extract shared record-editing helpers from `Datasheet.tsx` only if it reduces duplication, keeping all datasheet tests green). **Step 4: Run** ×3 → PASS, `tsc`, build. **Step 5: Commit** `feat: form view with record navigation, entry and validation`.

---

### Task 6: Form Design view

**Files:**
- Create: `src/ui/forms/FormDesign.tsx`, `src/ui/forms/ControlCanvas.tsx`, `src/ui/forms/ControlProps.tsx`, `src/forms/edit.ts` (pure edit functions), design CSS
- Modify: `src/ui/Shell.tsx`, ribbon contextual group (Design: View, Add Existing Fields, Label, Text Box, Check Box, Combo Box, Bold, Align, Delete)
- Test: `tests/forms/edit.test.ts`, `tests/ui/formDesign.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–5; the Table Design view as the pattern for draft/save/close/`canSwitchView`/flush (`src/ui/design/TableDesign.tsx`) and `SaveAsDialog` (name label "Form Name").
- Produces: pure `src/forms/edit.ts` — `addControl(f, section: 'header'|'detail'|'footer', kind, at: {x,y}, opts?)` (bound when `opts.field` given: label + control pair like Access when dragging a field), `moveControl(f, id, dx, dy)`, `resizeControl(f, id, dw, dh)` (min 8×8, snapped to 4px), `deleteControl(f, id)`, `setControl(f, id, patch)`, `setSectionHeight(f, section, h)`, `setDefaultView(f, v)`, `uniqueControlName(f, base)`; all return new `FormDef`, clamp into the section's bounds, never duplicate ids/names, ignore unknown ids (return the same object).
- `<FormDesign name />`: three section bands on a 4px-snapped canvas with the toolbox in the ribbon group, a **field list** pane (source columns; double-click or drag a field onto the canvas adds a bound control with its label), selection (click, Shift-click multi, Tab cycles controls), move/resize by pointer (handles) and keyboard (arrows move 4px, Shift+arrows resize, Delete deletes), a **property sheet** pane (Caption/Name/Control Source/Format/Font Bold/Italic/Size/Align/Row Source for combos/Default View of the form), one-level **Undo** (Ctrl+Z) for the last edit, draft mirroring and the exact close prompt, Save As with `checkObjectName`, `flushPending` for typed property edits (commit before Save/Run/view switch, lesson from `PropertySheet`), switching to Form View via `canSwitchView` ("You must save the form first. Do you want to save it now?" drafted). Control Source typed text is validated (field exists, or `=` + parses) and refused with the message when not; a bound field that no longer exists shows in the property sheet with a warning.

- [ ] **Step 1: Write failing tests**: edit.ts (add/move/resize/delete clamp and snap; unique names; unknown id no-op; inputs unmutated); UI (`field list adds a bound text box with a label`; `moving by keyboard`; `resizing by keyboard`; `property sheet edits caption and the canvas updates`; `Control Source refuses an unknown field`; `bold/align via ribbon`; `Delete key removes and Ctrl+Z restores`; `Save As asks a name, refuses a taken name`; `close prompt exact text, No discards, Cancel keeps`; `switch to Form View asks to save first`; `Ctrl+S with a half-typed property saves the property` (flush); `hidden design tab ignores keys`; `a form whose source was renamed still opens in design`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** ×3 → PASS, `tsc`, build. **Step 5: Commit** `feat: form design view with field list, toolbox, canvas and property sheet`.

---

### Task 7: Report build engine and pagination

**Files:**
- Create: `src/reports/build.ts`, `src/reports/paginate.ts`, `src/reports/types.ts`
- Test: `tests/reports/build.test.ts`, `tests/reports/paginate.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2 (`resolveRecordSource`, `evaluateRecordExpr`, `evaluateRowExpr`), `formatColumn`/`formatValue`, `ReportDef`.
- Produces:
  - `interface PlacedControl { id: string; kind: 'label'|'textbox'|'line'; x: number; y: number; w: number; h: number; text: string; style: ControlStyle }`; `interface PlacedBand { kind: 'reportHeader'|'pageHeader'|'groupHeader'|'detail'|'groupFooter'|'pageFooter'|'reportFooter'; level?: number; height: number; controls: PlacedControl[] }`; `interface RenderedPage { number: number; width: number; height: number; bands: PlacedBand[] }`; `interface RenderedReport { pages: RenderedPage[]; warnings: string[]; rowCount: number }`.
  - `buildReport(ws: Workspace, def: ReportDef, answers: Record<string,string>): Promise<{ ok: true; report: RenderedReport } | { ok: false; message: string }>`.
- Rules: **ordering** — group fields first (their `dir`), then `sort` fields (their `dir`); Null sorts first ascending (Access). **Bands per page**: Report Header once (first page); Page Header at the top of every page; for each group change at level i, Group Header i (if present) then rows; Group Footer i after the last row of the group (inner levels first); Report Footer after the last row; Page Footer at the bottom of every page. **Evaluation**: text boxes with `source` a field name show `formatColumn`-style text with the control's `format` (else the field's format); `=expr` per-record controls (Detail) via `evaluateRowExpr`; aggregates in group/report bands via `evaluateRecordExpr(kind:'aggregate')` with the group's key predicate (or whole source); non-aggregate expressions in a group header use the group's first row; `[Page]`/`[Pages]` substituted after pagination; `=Now()`/`=Date()` evaluated once per build. **Pagination** (`paginate`): A4 at 96 dpi (portrait 794×1123, landscape 1123×794), margins 48px, usable height = page height − 96 − Page Header height − Page Footer height; bands never split; a Group Header is kept with the next band (moves to the next page if it would be last on a page); a tall band that cannot fit an empty page is placed anyway and a warning "A section is taller than the page." is recorded. **Warnings** (drafted): "This report is wider than the page." when any control's `x+w` exceeds page width − 96 (once); a missing source/field returns `{ok:false}` with `reportSourceProblem`.

- [ ] **Step 1: Write failing tests**: `rows ordered by group then sort fields; descending honoured; nulls first`; `group headers and footers appear once per group in the right order (two levels)`; `group footer Sum equals the query total for that group`; `report footer Sum and Count(*) over all rows`; `Avg ignores nulls; a group of all-null Price gives an empty Sum`; `zero rows: report header, page header/footer and report footer only; Sum empty, Count 0`; `calculated detail control [Price]*2`; `formats: currency control shows £; date control dd/mm/yyyy`; `[Page] and [Pages] substituted`; `100 rows paginate to several pages with page header on each and report header only on the first`; `group header never last on a page`; `landscape page size`; `a control wider than the page produces the warning`; `a band taller than the page does not loop forever`; `the same report built on the hidden dataset gives different totals (a typed number cannot match)`; `missing field returns ok:false with the message`; `inputs are never mutated`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS, `tsc`. **Step 5: Commit** `feat: report engine with grouping, aggregates and A4 pagination`.

---

### Task 8: Report generators and Report Wizard

**Files:**
- Create: `src/reports/generate.ts`, `src/ui/reports/ReportWizard.tsx`, `src/ui/reports/reports.css`
- Modify: `src/ui/commands.ts` / `Shell.tsx` (register create handlers: Report (quick), Report Wizard)
- Test: `tests/reports/generate.test.ts`, `tests/ui/reportWizard.test.tsx`

**Interfaces:**
- Produces: `generateReport(opts: { name: string; source: string; fields: string[]; groups: string[] /* ≤2 */; sort: { field: string; dir: SortDir }[] /* ≤2 */; summaries: { field: string; kinds: ('Sum'|'Avg'|'Min'|'Max'|'Count')[] }[]; layout: 'stepped'|'block'; orientation: 'portrait'|'landscape'; title?: string }, ws: Workspace): ReportDef` (pure). Rules: Report Header = bold 18px title label (default the report name) + a text box `=Date()` right-aligned; Page Header (Stepped) = one bold label per non-grouped field above a rule line; (Block) empty; Page Footer = `=Now()` left and `="Page " & [Page] & " of " & [Pages]` right; Group Header i = a bold text box bound to the group field (Block adds field labels beside values); Detail = one text box per non-grouped field, widths from type (text 140–180 by `fieldSize`, number 70, currency 80, date 90, Yes/No 40), x laid out left to right with 8px gaps, row height 20; Group Footer i / Report Footer = for each summary a label `Sum`/`Avg`/… and a text box `=Sum([Field])` etc. under the field's column (group footer only when the group has `footer: true`; the wizard turns footers on whenever summaries are selected); `Count` summary = `=Count(*)` labelled "Count"; widths scale down (min 40) so the total fits the page's usable width, otherwise the generator switches to landscape and notes it in a returned `notes: string[]` (drafted "The report was made landscape so every column fits."). Names `lbl…/txt…` unique, ids unique.
- UI: `<ReportWizard>` dialog (same patterns as FormWizard): source, fields, grouping levels (up to 2, from the selected fields; Up/Down order), sort (up to 2 fields, Ascending/Descending toggle), "Summary Options" for numeric fields (Sum/Avg/Min/Max checkboxes + a Count rows checkbox), Layout (Stepped/Block), Orientation, title; Finish saves via `saveReport` (unique name) and opens Print Preview. Quick Report: all fields, no grouping, Stepped, portrait.

- [ ] **Step 1: Write failing tests**: generator (stepped/block structure; group header/footer bands exist only for chosen groups; summaries produce `=Sum([Price])` in the footers aligned under the Price column; sort ordering; ≥ 10 fields switches to landscape with the note; names/ids unique; non-numeric summary ignored; empty fields list); wizard (`grouping choices come only from selected fields`; `summary options only for numeric fields`; `Finish disabled with no fields`; `Finish builds and opens the preview`; `Cancel changes nothing`; `quick report`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** ×3 → PASS, `tsc`, build. **Step 5: Commit** `feat: Report Wizard and quick report`.

---

### Task 9: Print Preview view

**Files:**
- Create: `src/ui/reports/ReportPreview.tsx`, `src/ui/reports/preview.css`, `src/ui/reports/print.css`
- Modify: `src/ui/Shell.tsx`, ribbon contextual group (Print Preview: Print, Zoom (Fit page / 100% / 50%), Portrait, Landscape, First/Previous/Next/Last page, Close Print Preview)
- Test: `tests/ui/reportPreview.test.tsx`

**Interfaces:**
- Consumes: `buildReport`, `ParameterDialog`/the query runner's parameter prompt (read `src/ui/query/queryRunner.tsx` and reuse it for sources that have prompts: answer once per open, re-ask when the preview is refreshed), Task 8.
- Produces: `<ReportPreview name />` registered for `{kind:'report', view:'preview'}`. Shows pages as white A4 boxes on a grey desk, controls absolutely positioned with their text/style; a navigator `Page: n of N` with First/Previous/Next/Last and a page-number input; zoom; warning banner listing `warnings`; builds lazily when active (not while hidden) and re-builds when the workspace changed while it was hidden; errors/missing source show a message in place of pages (never blank); **Print** calls `window.print()` after setting `@page { size: A4 portrait|landscape; margin: 0 }`; `print.css` hides everything except the preview pages (`@media print`) and prints one `.page` per sheet with page breaks. Portrait/Landscape buttons change `def.page.orientation` through a workspace op (updates the saved report; if the report is a draft, the draft). Keyboard: PageUp/PageDown change page; Ctrl+P prints (when active).

- [ ] **Step 1: Write failing tests**: `shows page 1 of N with the report header on page 1 only`; `page navigation buttons and keyboard`; `zoom changes the page scale`; `Landscape changes the page size`; `warning banner for a wide control`; `a source query with a parameter asks for it once`; `missing source shows the message`; `hidden preview does not build; becomes active and builds`; `data changed while hidden refreshes on return`; `Print calls window.print (spy) and sets the page size style`; `the preview text equals buildReport's text`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** ×3 → PASS, `tsc`, build. **Step 5: Commit** `feat: report print preview with page navigation, zoom and print`.

---

### Task 10: Report Design view and Group, Sort, and Total pane

**Files:**
- Create: `src/reports/edit.ts` (pure), `src/ui/reports/ReportDesign.tsx`, `src/ui/reports/BandCanvas.tsx`, `src/ui/reports/GroupSortPane.tsx`, `src/ui/reports/ReportProps.tsx`
- Modify: `src/ui/Shell.tsx`, ribbon contextual group (Design: View, Add Existing Fields, Label, Text Box, Line, Group & Sort, Bold, Align, Delete)
- Test: `tests/reports/edit.test.ts`, `tests/ui/reportDesign.test.tsx`, `tests/ui/groupSort.test.tsx`

**Interfaces:**
- Produces pure `src/reports/edit.ts`: `addControl(r, band: BandRef, kind, at, opts?)`, `moveControl`, `resizeControl`, `deleteControl`, `setControl`, `setBandHeight`, `addGroup(r, field, dir)`, `removeGroup(r, index)`, `moveGroup(r, from, to)`, `setGroup(r, index, patch)` (toggling a header/footer creates or removes the band; removing a group removes its bands and their controls), `addSort(r, field, dir)`, `removeSort`, `setOrientation`; `BandRef = 'reportHeader'|'pageHeader'|'detail'|'pageFooter'|'reportFooter'|{ groupHeader: number }|{ groupFooter: number }`; all pure, clamped, no duplicate ids/names. Limits: ≤2 groups, ≤2 sort fields (extra adds refused with a drafted message).
- `<ReportDesign name />`: bands stacked and labelled with Access's section names; same canvas/selection/keyboard/undo/property-sheet behaviour as `FormDesign` (reuse its pieces: factor shared canvas code to `src/ui/designer/` if it avoids duplication; keep Form tests green); field list adds a bound text box (+ label in Page Header for Stepped); **Group, Sort, and Total** pane (ribbon Group & Sort, opens as a panel under the design): rows "Group on <field> ascending/descending, with header section / without, with footer section / without", "Sort by …", Add a group / Add a sort (choose a field), Up/Down/Delete; changes go through `edit.ts`; Report Header/Footer, Page Header/Footer toggles via a section context menu (Access: Show/Hide); property sheet (Name, Control Source, Format, Font, Align, Section Height); orientation via ribbon (Page Setup); wide-control warning shown in design too; draft mirroring, exact close prompt `Do you want to save changes to the design of report 'Report1'?`, Save As ("Report Name"), flush, `canSwitchView` to Print Preview ("You must save the report first. Do you want to save it now?" drafted).

- [ ] **Step 1: Write failing tests**: edit.ts (group add/remove/move/toggle creates/removes bands and controls; sort limits; clamp; unique ids; unknown no-op; inputs unmutated); UI (`bands appear with Access's names`; `field list adds bound text box in Detail`; `Group & Sort pane adds a group and a Group Header band appears`; `turning off the footer removes its band after confirming that its controls are deleted`; `typing =Sum([Price]) in a group footer text box is accepted; =Sum([Nope]) is refused`; `keyboard move/resize/delete + undo`; `orientation change`; `Save As, exact close prompt, flush on Ctrl+S`; `switch to Print Preview asks to save first`; `hidden design ignores keys`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** ×3 → PASS, `tsc`, build. **Step 5: Commit** `feat: report design view with bands, field list and Group, Sort, and Total pane`.

---

### Task 11: Form and report checks, tasks 16–19

**Files:**
- Create: `src/checks/formReportChecks.ts`, `src/tasks/batchD.ts`, `tests/checks/formReportChecks.test.ts`, `tests/tasks/batchD.test.ts`
- Modify: `src/checks/types.ts` (new `Check` kinds), `src/checks/runChecks.ts` (dispatch), `src/tasks/index.ts` (add `batchD`, bump `version` to 2, keep ids/numbers 1–15 unchanged), `src/tasks/library.ts` if a scenario helper is needed, the authoring lint (`tests/tasks/lint.test.ts` or wherever it lives: extend for the new kinds), `src/storage/schema.ts` only if progress for task-set version 1 would be rejected (it must keep loading: tasks 1–15 progress survives the version bump; add a test)
- Test: as above, plus fixtures (known-correct and known-wrong forms/reports per task)

**Interfaces:**
- Produces new check kinds in `Check`:
  - `{ kind: 'form'; form?: string /* exact name, else any form with this source */; source: string; fields?: string[] /* bound in this order, by tab/position */; controlKinds?: Record<string, FormControlKind>; captions?: { text: string; section?: 'header'|'detail'|'footer' }[] /* a label with this text (case-insensitive contains) */; defaultView?: 'single'|'continuous'; style?: { field: string; bold?: boolean; minFontSize?: number; align?: 'left'|'center'|'right' }[]; records?: { table: string; match: Record<string, CellValue> } /* a record entered through the form exists */ }`
  - `{ kind: 'report'; report?: string; source: string; groupBy?: { field: string; dir?: SortDir; header?: boolean; footer?: boolean }[]; sortedBy?: { field: string; dir: SortDir }[]; titleText?: string /* in Report Header */; aggregates?: { band: 'reportFooter'|{ groupFooter: number }; fn: 'Sum'|'Avg'|'Count'|'Min'|'Max'; field?: string }[]; orientation?: 'portrait'|'landscape'; fitsPage?: true; result?: { referenceModel: DatabaseModel; visible: Dataset; hidden: Dataset; totals: { band: 'reportFooter'|{ groupFooter: number }; fn: 'Sum'|'Avg'|'Count'|'Min'|'Max'; field?: string; referenceSql: string /* one row; first column is the expected value; same authoring contract as QueryCheck.referenceSql */; groupKey?: string }[] } }` (when `result` is present the report is built on fresh databases made from `referenceModel` + `visible`, then + `hidden`, using the PUPIL'S saved report definition, and each total text is compared with the reference value)
- Behaviour: structural checks inspect the saved definition by the PUPIL'S saved name or by the unique form/report with the required source (a name given in the task text is checked exactly; otherwise any); **result checks** build the report (Task 7) on the fresh reference databases built from `visible` AND `hidden` datasets (as query checks do) and compare the printed total texts/values with `referenceSql` results (so a hard-typed total passes on neither dataset); a report that fails to build (missing field) is `fail` with the build message for structure-visible problems and `unsure` for engine errors (anti-goal: wrong feedback). Messages are specific ("The report has no group on Genre", "The Group Footer for Genre should show the Sum of Price"). Misconceptions: `typed-total` (a text box with a literal number where a Sum is expected), `total-in-wrong-band` (aggregate in Detail), `group-without-header`, `no-sort-after-group`.
- Tasks (builder-drafted for teacher review; wording in `task-content-for-review.md` style; each independent with its own start snapshot of the library database, as tasks 1–15): **16** Form Wizard: create a columnar form for tblMembers with FirstName, Surname, Year; title "Member details". **17** Form with a combo box and formatting: a form for tblBooks where Genre is a combo box (value list on Genre already in the start snapshot), the title label bold and at least 16 px, Price right-aligned; enter one new book through the form (record check). **18** Report grouped by Genre with Sum of Price in the Group Footer and a Count in the Report Footer, title in the Report Header, portrait. **19** Report from a saved query `qryExpensive` (given in the start snapshot), sorted by Title, a calculated control `=[Price]*1.2` labelled "Price inc VAT", landscape, fits the page. Hints (3 each), failMessages, fixtures for each task: known-correct definitions that must pass on visible and hidden, and ≥3 known-wrong that must fail with the expected message. The authoring lint rejects: a task with no checks; a result check without `referenceSql` for its totals; a hint count ≠ 3.

- [ ] **Step 1: Write failing tests**: check engine (each structural rule pass/fail with message; `typed total` fails on hidden data and gives the `typed-total` misconception; `wrong band`; renamed form still found by source; two forms ambiguous → name required message; build error → unsure vs fail rules; inputs never mutated); tasks (every fixture correct passes, wrongs fail with the stated message; task set version 2 and old progress still loads; lint).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** ×3 → PASS, `tsc`, build. **Step 5: Commit** `feat: form and report checks and tasks 16-19`.

---

### Task 12: End-to-end, documents, wrap-up

**Files:**
- Create: `e2e/forms-reports.spec.ts`
- Modify: `README.md` (what works now, how to add form/report checks), `docs/superpowers/plans/ui-wording-for-review.md` (complete: every new user-facing string in `src/forms`, `src/reports`, `src/ui/forms`, `src/ui/reports`; "Check in real Access" additions: Wizard layouts and page sizes, pagination, Null sort order in reports, Form View new-record behaviour, read-only forms on queries, Report Header date, print stylesheet), `docs/superpowers/plans/task-content-for-review.md` + `access-test-list.md` (regenerate with the existing generator so tasks 16–19 appear; add report/form behaviours to the Access test list), screenshots under `docs/superpowers/screenshots/` (Form View, Form Design, Report Design, Print Preview grouped report)
- Test: the e2e spec; unit tests for the generator if needed

**Contents:**
- **e2e (Playwright, real browser, fresh page each, no sleeps):** (1) Create → Form Wizard for tblBooks (Title, Author, Price), Finish → Form View shows record 1; New → type a book → navigate away → the datasheet shows it; invalid price shows the error and keeps editing. (2) Report Wizard on tblBooks grouped by Genre with Sum of Price, Finish → Print Preview shows group headers and the exact totals for the starter data; Next page works for a long report; switching to Landscape changes the page. (3) Form Design: add a bound control from the field list, bold the title, Save As, reopen in Form View; close prompt. (4) Report Design: add a group through the Group & Sort pane, Save, preview. (5) Task 18 end to end: build the report, press Check → passes; a typed total fails with the typed-total message. (6) Reload keeps forms and reports (IndexedDB) and Export/Import carries them.
- Fix APP bugs the real browser finds (with jsdom regression tests where jsdom can express them); log them in the report.
- Final verification: `npm test` (×3), `npx tsc -b`, `npm run build`, `npm run e2e` (×2) all green.

- [ ] **Step 1: Write the e2e specs** (role/name locators; stable aria labels where needed). **Step 2: Run** → fix app bugs. **Step 3: Docs, regenerate review documents, screenshots.** **Step 4: Full verification.** **Step 5: Commit** `test: forms and reports end-to-end; review documents`.

---

## Self-review notes (plan against the addendum)

- §5.1 model: Task 1. §5.2 expressions/aggregates: Task 2 (+ `[Page]/[Pages]` in Task 7). §5.3 preview/pagination/print: Tasks 7, 9. §5.4 wizards: Tasks 4, 8. §5.5 checks and tasks 16–19: Task 11. §5.6 nav/ribbon/shell: Task 3. Designers: Tasks 6, 10. Form data entry: Task 5. Persistence/export: Tasks 1, 12.
- Non-goals (subforms, charts, macros, Layout View, more than two groups) are not planned.
- Hard rule carried from earlier reviews: commit pending edits before leaving a document; mirror unsaved designs into the doc draft; never run queries while a doc is hidden.
