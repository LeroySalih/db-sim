# Access Simulator: Tasks, Feedback and Saving Implementation Plan (Plan 3 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the working Access-like workspace (Plans 1 and 2) into a revision tool: 15 independent tasks on one school-library database with a visible and a hidden dataset, a task sidebar with Check / Hint / Reset and specific feedback from the Plan 1 checker, each task's work saved in the browser (IndexedDB), progress export/import, and attempt events ready for a future class system. The builder drafts all content; the teacher reviews it afterwards (spec §11).

**Architecture:** Task content is plain TypeScript data in `src/tasks/` (one file per batch), validated by a lint test and by known-correct / known-wrong fixture answers per task. A `TaskSession` layer (`src/tasks/session.ts`, headless) owns per-task workspace copies, progress and attempt events; a storage layer (`src/storage/`) persists them to IndexedDB with an in-memory fallback; a React `TaskProvider` and `<TaskSidebar>` plug into the Plan 2 shell through its `sidebar` slot. Checking converts the pupil's `Workspace` to the Plan 1 `PupilState` and calls `runChecks`.

**Tech Stack:** as Plans 1–2, plus `fake-indexeddb` (dev dependency, for storage tests). No other new dependencies.

**Specs and prior plans:** design `docs/superpowers/specs/2026-12-01-access-simulator-design.md` (§7 tasks and checking, §8 persistence, §9 attempt events, §11 content); Plan 1 `docs/superpowers/plans/2026-12-01-core-engine.md` and its follow-ups `docs/superpowers/plans/2026-12-01-core-engine-followups.md`; Plan 2 `docs/superpowers/plans/2026-12-02-screens.md`. Plan 2's review lists are in `docs/superpowers/plans/ui-wording-for-review.md`.

## Global Constraints

- **Wrong feedback is the top anti-goal.** When a check is not certain it returns `'unsure'` with a reason, never `'fail'`. Every task needs a known-correct answer that must PASS every check and known-wrong answers that must FAIL with the expected message/misconception.
- Tasks are **independent**: each has its own starting snapshot and its own saved copy; opening any task in any order works; Reset restores that task's snapshot only.
- UK settings (dd/mm/yyyy, £). No Microsoft names/logos in any text. Task wording reads like Edexcel iGCSE ICT exam questions ("Add a validation rule to the Price field so that…").
- Query checks run on a fresh reference database built from the task's `referenceModel` and the VISIBLE and HIDDEN datasets (spec §7.3a); a pupil's unsaved query is not checked. Query reference SQL follows the Plan 1 authoring contract in `src/checks/types.ts` (Yes/No are -1/0, `ACC_ROUND`, `ACC_DATE()`, `COLLATE NOCASE`, dates as ISO text). Every `orderMatters: true` query check must give `sortKeys`.
- Do not use date-offset parameter queries that the engine can't express; `>Date()-[Days]` now works (Plan 2, Task 1) but keep tasks to patterns the fixtures prove.
- `src/tasks`, `src/storage` (except the IndexedDB adapter file), and `src/tasks/session.ts` must not import React or the DOM.
- Message wording: new user-facing text is drafted wording; append each line to `docs/superpowers/plans/ui-wording-for-review.md` ("Drafted messages") with the Edit tool and grep to verify.
- Dependencies: only `fake-indexeddb` (dev) is added.

## Review Focus

1. **Correct pupil work that fails (or wrong work that passes)**: every task's known-correct fixture must pass all checks; wrong fixtures must fail. Includes variants: different but equivalent criteria, capitalisation (`sci-fi`), a field order the task doesn't care about. Test: Task 5 lint test + each content task's fixtures.
2. **State leaking between tasks**: editing task 4 must never change task 7's data; Reset task must give back the exact snapshot; loading a saved task after the snapshot definition changed. Test: Task 6 `snapshots are isolated (structuredClone)`, Task 8 `reset restores the snapshot only`.
3. **Check pressed with unsaved or half-typed work** (pending datasheet record, unsaved query design, half-typed property): Check must commit pending input first (Plan 2 `commitActive`), and tell the pupil to save an unsaved query rather than fail it. Test: Task 9.
4. **Storage failure**: IndexedDB unavailable, quota exceeded, corrupted/old saved data, import of a wrong-shaped file: the app keeps working, shows a warning, never crashes or overwrites good data with bad. Test: Task 7.
5. **Hint/progress edge cases**: hints reveal one at a time and the count is remembered; a task passed once stays "done" even if later work breaks it; progress totals; Reset everything with confirmation. Test: Task 8.

---

## File structure

```
src/
  tasks/
    types.ts          TaskDef, TaskSet, AttemptEvent
    library.ts        base model + visible dataset (~40 rows/table) + hidden dataset
    snapshot.ts       helpers that derive each task's start snapshot from the base
    batchA.ts         tasks 1–5   (design/data entry)
    batchB.ts         tasks 6–9   (lookup, new table, records, relationship)
    batchC.ts         tasks 10–15 (queries)
    index.ts          taskSet: ordered list, ids, version
    run.ts            runTaskChecks(workspace, task) → results + attempt event
    session.ts        TaskSession: per-task workspaces, progress, hints, events (pure, serialisable)
  storage/
    schema.ts         saved-data shapes, version, validation of imported/loaded data
    memory.ts         in-memory store (fallback and tests)
    idb.ts            IndexedDB adapter (browser only)
    index.ts          openStore(): idb if available else memory + warning flag
    exportImport.ts   progress file build / parse
  ui/tasks/
    TaskProvider.tsx, TaskSidebar.tsx, TaskList.tsx, CheckResults.tsx, sidebar.css
tests/
  tasks/ storage/ ui/tasks/  (mirror)
  tasks/fixtures/   known-correct and known-wrong answers per task
e2e/tasks.spec.ts
docs/superpowers/plans/task-content-for-review.md   generated in Task 10
docs/superpowers/plans/access-test-list.md          generated in Task 10
```

---

### Task 1: Library scenario datasets

**Files:**
- Create: `src/tasks/library.ts`, `tests/tasks/library.test.ts`

**Interfaces:**
- Produces: `libraryModel: DatabaseModel` (tblBooks, tblMembers, tblLoans as in `tests/fixtures/library.ts` and `src/starter/library.ts`, with primary keys and the books→loans, members→loans relationships ENFORCED); `visibleData: Dataset` (about 40 rows in tblBooks, 40 in tblMembers, 50 in tblLoans); `hiddenData: Dataset` (same schema, same sizes, different rows). Field set per table is the same as the existing fixture plus nothing else; add no new columns.
- `src/starter/library.ts` is changed to re-export the new model/data (`starterLibrary` stays, `starterLibraryNoRelationships` stays) so the dev app keeps working; `tests/fixtures/library.ts` is NOT changed (Plan 1 tests keep their small fixture).

**Content rules (the builder drafts, the teacher reviews):** realistic UK school-library data: titles, authors, genres (Fantasy, Sci-Fi, Mystery, Biography, History, Cooking, Science, Poetry, Adventure, Romance), prices £2.99–£24.99 with several exactly £10.00 and £9.99, `Published` dates 1990–2025 including boundaries 31/12/1999, 01/01/2000, 01/01/2018, members Years 7–13 with the lowest and highest present, surnames with mixed case (`McDonald`, `o'Brien`), some null/empty emails, loans spanning Sept 2025–Jan 2026 with some `Returned = false`, a DueDate equal to LoanDate. The HIDDEN data has the same boundaries but different rows and extra edge cases: Price 0, Price exactly 10.00 and 9.99/10.01, nulls in nullable fields, a title with leading/trailing spaces, genre in different cases (`sci-fi`, `SCI-FI`), a member with no loans, a book with no loans, a loan on the last second of 2025-12-31. No real people's names; use invented names.

- [ ] **Step 1: Write failing tests** (`library.test.ts`): `visible and hidden build into a database without errors` (AccessDb.create with the model, both datasets); `row counts are 40/40/50 in both datasets`; `every loan references an existing book and member in both datasets`; `visible and hidden share no complete rows` (compare JSON of rows per table); `boundary rows exist in visible data` (price 10.00 and 9.99; Year 7 and 13; Published 1999-12-31 and 2000-01-01); `hidden data contains the edge cases listed` (price 0, null email, lower-case genre variant, a member with no loans, a book with no loans); `starterLibrary still exports the model with relationships`.
- [ ] **Step 2: Run** `npx vitest run tests/tasks` → FAIL. **Step 3: Implement** the files (data written out as literal arrays; keep each dataset in its own const). **Step 4: Run** → PASS; `npx tsc -b` clean.
- [ ] **Step 5: Commit** `feat: library scenario with visible and hidden datasets`.

---

### Task 2: Task types and start-snapshot helpers

**Files:**
- Create: `src/tasks/types.ts`, `src/tasks/snapshot.ts`, `tests/tasks/snapshot.test.ts`

**Interfaces:**
- Produces:
  - `interface TaskDef { id: string; number: number; title: string; skill: string; instructions: string[] /* paragraphs, plain text with **bold** allowed */; hints: string[]; start: { model: DatabaseModel; data: Dataset }; checks: Check[]; reference?: string /* teacher-facing note */ }`
  - `interface TaskSet { id: string; version: number; title: string; tasks: TaskDef[] }`
  - `interface AttemptEvent { taskSetId: string; taskSetVersion: number; taskId: string; timestamp: string /* ISO */; passed: boolean; failedCheckIds: string[]; unsureCheckIds: string[]; misconceptionIds: string[] }`
  - Snapshot helpers (all pure, deep-cloning via `structuredClone`, never mutating `libraryModel`/data): `baseSnapshot(): { model; data }` (library with enforced relationships and the VISIBLE data); `withoutRelationships(s)`, `withoutPrimaryKeys(s, tables?)`, `withoutTable(s, name)`, `withoutField(s, table, field)`, `withFieldChanged(s, table, field, patch)`, `withRecordsRemoved(s, table, n?)`, `withSavedQuery(s, QueryDef)`, `onlyTables(s, names)` (drops other tables, their data, and relationships that touch them).
  - `startWorkspace(task: TaskDef): Workspace` = `newWorkspace(structuredClone(task.start.model), structuredClone(task.start.data))` — snapshot isolation guaranteed.

- [ ] **Step 1: Write failing tests**: `baseSnapshot is a deep copy` (mutating a returned row doesn't change the next `baseSnapshot()` call); each helper returns a new object and never mutates its input (deep-freeze the input); `withoutRelationships clears relationships only`; `onlyTables drops related relationships and data`; `withFieldChanged patches one field`; `withRecordsRemoved(s, 'tblLoans', 5)` leaves 5 fewer rows; `startWorkspace isolates two workspaces` (editing one's data does not change the other's, nor the task's `start`).
- [ ] **Step 2–4: Run → FAIL; implement; PASS; tsc clean.** **Step 5: Commit** `feat: task types and start-snapshot helpers`.

---

### Task 3: Content batch A — tasks 1–5 (data entry and table design)

**Files:**
- Create: `src/tasks/batchA.ts`, `tests/tasks/fixtures/batchA.ts`, `tests/tasks/batchA.test.ts`

**Interfaces:** Consumes Task 2 helpers and Plan 1 `Check` kinds (`src/checks/types.ts`), `runChecks(checks, pupil: PupilState)`. Produces `batchA: TaskDef[]` (ids `t01`…`t05`).

**Content (the builder drafts; exam style; each with 3 hints from nudge to near-answer; each check has a clear `failMessage` where the default is too generic):**
1. **Enter records**: "Open tblMembers and add two new members: …" (`start`: base snapshot with 38 members). Checks: `record` matches for each new row (typed compare), `recordCount`. (Spec's "sort by title" task is replaced because view sorting is not checkable; note this in the review doc.)
2. **Primary key**: start with tblLoans without a primary key. Check `primaryKey` tblLoans `['LoanID']`.
3. **Add a field**: add `Email` (Short Text, size 50) to a table lacking it (use `withoutField`). Check `field` type/size, `Required` not set.
4. **Validation rule + text**: Price must be between £0 and £50, with validation text "Price must be between £0 and £50". Checks: `validationRule` with shouldPass/shouldFail value lists (e.g. pass `0`, `0.01`, `10`, `50`; fail `-1`, `50.01`, `100`) and a `field` check for the exact validation text.
5. **Input mask**: Member email or postcode-style field gets an input mask; a `field` check on `inputMask` using a behavioural alternative where possible — if the mask text is checked, accept equivalent masks via a list.

**Fixtures (`tests/tasks/fixtures/batchA.ts`):** for each task a `correct: Workspace-mutating function or {model,data} state` that must pass ALL checks, and at least two `wrong` states with the expected failing check id and a substring of the message (e.g. task 4: rule `>0` only fails at `50.01`; rule `<=50` only fails at `-1`; rule text missing).

- [ ] **Step 1: Write failing tests** (`batchA.test.ts`): `every task has 3 hints, instructions and ≥1 check`; for each task `correct passes every check` via `runChecks`; each wrong fixture `fails with its expected check id and message fragment`; `start snapshot does not already pass the task` (running checks on the untouched start gives not-all-pass); `task start states are isolated` (uses `startWorkspace`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `batchA.ts` and fixtures. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: tasks 1-5 with fixtures`.

---

### Task 4: Content batch B — tasks 6–9

**Files:** Create `src/tasks/batchB.ts`, `tests/tasks/fixtures/batchB.ts`, `tests/tasks/batchB.test.ts`. Same structure, rules and test list as Task 3.

**Content:**
6. **Value-list lookup**: Genre on tblBooks becomes a combo box with the 10 genres (checks `field` `lookupValues` as a set, order-insensitive).
7. **Create a table from a specification**: build `tblAuthors` (AuthorID AutoNumber PK, Name, Country, Born Date/Time) — start has no such table; checks: `tableExists`, `field` per field, `primaryKey`.
8. **Enter valid records**: records that satisfy given validation rules (start has a rule on Year 7–13); checks `record`s and `noInvalidData` (note: Plan 1's `checkNoInvalidData` must return unsure on an unevaluable rule — Task 6 fixes this).
9. **Create a relationship with referential integrity**: start without relationships (`withoutRelationships`); check `relationship` books→loans enforced and members→loans enforced.

- [ ] Steps as Task 3 (RED → implement → GREEN). Commit `feat: tasks 6-9 with fixtures`.

---

### Task 5: Content batch C — tasks 10–15 (queries) and the authoring lint

**Files:** Create `src/tasks/batchC.ts`, `src/tasks/index.ts`, `tests/tasks/fixtures/batchC.ts`, `tests/tasks/batchC.test.ts`, `tests/tasks/lint.test.ts`.

**Interfaces:**
- `batchC: TaskDef[]` (ids `t10`…`t15`); `index.ts` exports `taskSet: TaskSet` (`id: 'library-v1'`, `version: 1`, tasks `[...batchA, ...batchB, ...batchC]` in number order 1–15) and `taskById(id)`.
- Query tasks use the `QueryCheck` shape: each has `referenceSql` per the authoring contract, `referenceModel` (the start model plus any expected additions), `visible: visibleData`, `hidden: hiddenData`, `orderMatters`, `columnOrderMatters`, `sortKeys` whenever `orderMatters`. Query tasks start from `baseSnapshot()` (relationships in place) and the pupil saves a query with a given name (e.g. `qryExpensiveBooks`).
- Fixtures are `QueryDef` grids (`correct` + `wrong` variants). Wrong variants cover the Plan 1 misconception detectors relevant to each task: OR criteria on separate rows vs one row, `Like` without wildcard, missing join (cartesian), number in quotes, wrong sort direction, `>` vs `>=` boundary, hard-coded values that only work on the visible data.

**Content:** 10 query with a single criterion (e.g. Genre = Sci-Fi); 11 AND criteria + sort (e.g. Price > 10 and InStock = Yes, sorted by Title); 12 OR criteria (two genres); 13 wildcards and date ranges (`Like "S*"`, `Between #01/01/2000# And #31/12/2009#`); 14 calculated field (`Total: [Price]*1.2` or a loan duration with `[DueDate]-[LoanDate]`) — avoid anything the engine can't evaluate; 15 totals query AND a parameter query (two queries; second uses `[Enter genre]` with `parameterRuns` for two different answers).
`queryStructure` checks where the task wants them (query saved with the name, shown fields, sort field, calculated alias, parameter present).

**Authoring lint (`lint.test.ts`, over ALL 15 tasks):** ids and numbers unique and ordered 1–15; each task has non-empty title, ≥1 instruction paragraph, exactly 3 hints, ≥1 check; check ids unique within a task; every query check has `referenceSql` that RUNS without error on both datasets against `referenceModel`; every `orderMatters` check has `sortKeys`; every `sortKeys` entry is a column of the reference result; reference SQL contains no `ROUND(` without `ACC_`, no `date('now')`, no `datetime('now')`; `start` builds into a database; the untouched start does not satisfy all checks; no text contains "Microsoft"; instructions mention no field/table that the task's referenceModel/start doesn't have (parse `tbl…` identifiers).

- [ ] **Step 1: Write failing tests** as above (`batchC.test.ts`: for each query task `correct passes`, each `wrong fails with the expected misconception id or message fragment`; at least these misconceptions are exercised across the batch: or-on-separate-rows, like-without-wildcard, missing-join, quoted-number, sort-direction, boundary-off-by-one, works-only-on-visible-data; plus `a differently written but equivalent correct query passes` for tasks 11 and 13; `lint.test.ts`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; if a correct fixture is judged `unsure`/`fail`, fix the TASK or engine only after checking `docs/superpowers/plans/2026-12-01-core-engine-followups.md` for the cause; do not weaken a check to pass.
- [ ] **Step 5: Commit** `feat: tasks 10-15, task set index and authoring lint`.

---

### Task 6: Running checks, attempt events, and checker hardening

**Files:**
- Create: `src/tasks/run.ts`, `tests/tasks/run.test.ts`
- Modify: `src/checks/schemaChecks.ts` (`checkNoInvalidData`), `tests/checks/schemaChecks.test.ts`

**Interfaces:**
- Consumes: Plan 2 `Workspace`; Plan 1 `runChecks`, `PupilState`, `CheckResult`.
- Produces: `interface TaskRun { results: CheckResult[]; allPassed: boolean; hasUnsure: boolean; event: AttemptEvent }`; `runTaskChecks(task: TaskDef, ws: Workspace, now?: Date): Promise<TaskRun>` — builds `PupilState` from `ws.model`/`ws.data` (deep-cloned), calls `runChecks`, derives the event (`passed` = every check `pass`; `unsure` is not a pass), never throws (an exception becomes a single `unsure` result "Something went wrong while checking this task. Your work is safe — try Check again.").
- `checkNoInvalidData`: when a field's validation rule can't be evaluated, return `unsure` with the reason (instead of `fail`) — the Plan 1 parked item.
- Message for a task whose query check names a query the pupil has not saved comes from Plan 1 ("…"); `runTaskChecks` adds no extra text.

- [ ] **Step 1: Write failing tests**: `runTaskChecks returns results and an attempt event with failed ids` (task 2 untouched start → failedCheckIds includes the primaryKey check); `passed is true only when every check passes`; `unsure counts as not passed and is listed in unsureCheckIds`; `the pupil workspace is not mutated`; `a thrown error becomes a single unsure result`; `event timestamp uses the injected now`; `checkNoInvalidData gives unsure for an unevaluable rule`.
- [ ] **Steps 2–4: Run → FAIL; implement; PASS.** **Step 5: Commit** `feat: run task checks with attempt events; unsure on unevaluable rules`.

---

### Task 7: Storage layer and progress export/import

**Files:**
- Create: `src/storage/schema.ts`, `memory.ts`, `idb.ts`, `index.ts`, `exportImport.ts`, `tests/storage/storage.test.ts`, `tests/storage/exportImport.test.ts`

**Interfaces:**
- `interface SavedTask { taskId: string; workspace: Workspace; hintsShown: number; passed: boolean; passedAt?: string; lastModified: string }`
- `interface SavedProgress { schemaVersion: 1; taskSetId: string; taskSetVersion: number; tasks: Record<string, SavedTask>; events: AttemptEvent[]; currentTaskId: string | null }`
- `interface Store { available: boolean /* false = in-memory fallback */; load(): Promise<SavedProgress | null>; saveTask(t: SavedTask): Promise<void>; saveMeta(m: { currentTaskId: string|null; events: AttemptEvent[] }): Promise<void>; clearTask(id: string): Promise<void>; clearAll(): Promise<void> }`
- `openStore(): Promise<Store>` — IndexedDB when `indexedDB` exists and a test write succeeds, else the in-memory store with `available: false`.
- `validateProgress(x: unknown, taskSet: TaskSet): { ok: true; progress: SavedProgress } | { ok: false; reason: string }` — checks shape, schemaVersion, taskSetId, drops tasks whose ids are not in the task set, rejects a workspace whose model/data are not objects of the right shape; NEVER throws.
- `buildExport(progress): string` (pretty JSON with `app: 'database-practice'`, schemaVersion, exportedAt) and `parseImport(text, taskSet): { ok: true; progress } | { ok: false; reason }` (invalid JSON, wrong app, wrong version, wrong set → plain-English reasons, drafted).

- [ ] **Step 1: Write failing tests** (with `fake-indexeddb/auto` imported in the storage test; memory-store tests run the same shared contract): `save then load round-trips a task workspace`; `clearTask removes only that task`; `clearAll empties everything`; `saveMeta stores events and current task`; `quota/transaction error from saveTask rejects with a readable error and leaves older data intact` (simulate by a failing store wrapper); `openStore falls back to memory with available:false when indexedDB is missing`; `a corrupted record is skipped by load rather than failing the whole load`; `validateProgress rejects wrong shape / unknown task ids dropped / wrong schemaVersion`; `export → import round-trip equals the progress`; `import of invalid JSON, a different app, or a newer schemaVersion gives a plain-English reason and changes nothing`.
- [ ] **Step 2: Run** → FAIL (`npm i -D fake-indexeddb` first). **Step 3: Implement.** **Step 4: Run** → PASS; `npx tsc -b`. **Step 5: Commit** `feat: IndexedDB storage with in-memory fallback; progress export/import`.

---

### Task 8: Task session (headless)

**Files:**
- Create: `src/tasks/session.ts`, `tests/tasks/session.test.ts`

**Interfaces:** pure, serialisable state + functions (no React, no storage calls):
- `interface TaskSession { taskSetId: string; currentTaskId: string; tasks: Record<string, { workspace: Workspace; hintsShown: number; passed: boolean; passedAt?: string; lastModified: string; touched: boolean }>; events: AttemptEvent[] }`
- `newSession(taskSet: TaskSet, saved?: SavedProgress | null): TaskSession` — every task present; a task with a saved copy uses it, otherwise `startWorkspace(task)`; `currentTaskId` from saved or first task.
- `selectTask(s, id)`, `updateWorkspace(s, id, ws, now)` (marks touched, sets lastModified), `showNextHint(s, id, task): TaskSession` (max `task.hints.length`), `recordAttempt(s, id, run: TaskRun, now): TaskSession` (appends the event; `passed` becomes true and stays true once passed; sets passedAt on first pass), `resetTask(s, task)` (workspace back to `startWorkspace(task)`, `hintsShown: 0`, `touched: false`, KEEPS `passed` and events — progress is not erased by reset; document this choice), `resetAll(s, taskSet)` (everything incl. events and passed), `progressOf(s, taskSet): { passed: number; total: number }`, `toSavedProgress(s, taskSet): SavedProgress`.

- [ ] **Step 1: Write failing tests**: `newSession starts every task from its snapshot`; `saved task copies are used and the rest start fresh`; `editing task 4 leaves task 7's workspace deep-equal to its snapshot` (isolation); `reset restores the snapshot only for that task`; `reset keeps passed status and events`; `resetAll clears passed and events`; `hints reveal one at a time up to the limit and the count persists through toSavedProgress/newSession`; `a task passed once stays passed after a later failing attempt` and the failing event is still recorded; `progressOf counts passed tasks`; `a saved task unknown to the task set is ignored`; `saved data for a task whose snapshot changed (taskSetVersion differs) still loads the pupil's saved copy` (pupil work is never silently replaced).
- [ ] **Steps 2–4: Run → FAIL; implement; PASS.** **Step 5: Commit** `feat: task session state`.

---

### Task 9: Task provider and sidebar UI

**Files:**
- Create: `src/ui/tasks/TaskProvider.tsx`, `TaskSidebar.tsx`, `TaskList.tsx`, `CheckResults.tsx`, `sidebar.css`, `tests/ui/tasks/taskSidebar.test.tsx`
- Modify: `src/App.tsx`, `src/main.tsx`, `src/ui/Shell.tsx` only as needed to feed `sidebar` and to key the workspace by task

**Interfaces:**
- Consumes: Task 6–8 modules; Plan 2 `App` props (`initialWorkspace`, `sidebar`), `useApp()`, viewHost `commitActive()` (Plan 2 final wave; if its name differs, use what `src/ui/viewHost.tsx` exports), `storage.openStore()`.
- `<TaskProvider taskSet store?>` loads saved progress (`openStore`, `newSession`), exposes `useTasks()` → `{ session, current: TaskDef, select(id), check(): Promise<TaskRun | null>, hint(), resetTask(), resetAll(), exportProgress(): void, importProgress(file): Promise<void>, storageAvailable: boolean }`. It remounts the Plan 2 workspace when the task changes (`<App key={taskId} initialWorkspace=…>` pattern or the shell's reset action — whichever Plan 2 exposes), and autosaves (debounced 500 ms and on `visibilitychange`/`pagehide`) the current task's workspace via `store.saveTask`; a failed save sets a visible "couldn't save" warning flag without crashing.
- Sidebar: collapsible (button + keyboard; collapsed by default width ≈ 32px; the document area gets the freed space); header "Task N of 15" with progress "3 of 15 done"; task list (number, title, ✓ when passed, current highlighted, keyboard navigable); instructions; **Check** (commits pending input via `commitActive()` first; if a query check's query is unsaved or a design has unsaved changes, show drafted "Save your work first, then press Check." instead of running); results list ✓ / ✗ / "?" (unsure shown as "We couldn't check this part: <reason>") with each message and any misconception messages; **Hint** (reveals the next hint, shows "Hint 2 of 3", disabled at 3); **Reset task** (confirm: "Reset this task? Your changes to this task will be lost."); a "More" menu with Reset everything (confirm), Export progress, Import progress (file input), storage warning banner when `!storageAvailable` ("Your progress can't be saved in this browser (private browsing?). Use Export progress to keep your work.").
- On a fully passed Check: a short "All checks passed ✓" banner; if some `unsure`, "Some parts couldn't be checked."

- [ ] **Step 1: Write failing tests** (jsdom, `fake-indexeddb` or an injected memory store; use `waitFor`/`findBy` after every async action): `shows task 1 instructions and "Task 1 of 15"`; `selecting a task switches the workspace to that task's snapshot` (edit task 2, switch to task 3 and back: task 2 keeps the edit, task 3 untouched); `Check runs and shows a failing check message`; `a passing fixture shows all passed and the list gets a tick`; `unsure result shows the "couldn't check" wording`; `Check commits a half-typed datasheet record first` (type into the datasheet new-record row, press Check; record present in results); `Check with an unsaved query tells the pupil to save` (task 10 start, build query, don't save, Check → the save message, no check run); `Hint reveals one hint at a time and disables at the end`; `Reset task asks first and restores the snapshot; Cancel keeps work`; `Reset everything clears progress after confirmation`; `sidebar collapses and expands by keyboard`; `storage unavailable shows the warning banner`; `a failed save shows the "couldn't save" warning and the app keeps working`; `Export produces a file and Import of a valid file restores progress`; `import of an invalid file shows the reason and changes nothing`; `reload restores the saved work` (unmount, mount again with the same store → edited task present).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (CSS with `theme.css` variables; roles: `complementary`, `list`, `button`, `status`/`alert` for results). **Step 4: Run** → PASS ×3 (no flakiness), `npx tsc -b && npx vite build`. **Step 5: Commit** `feat: task sidebar with Check, Hint, Reset, progress and saving`.

---

### Task 10: End-to-end, teacher documents, wrap-up

**Files:**
- Create: `e2e/tasks.spec.ts`, `scripts/generate-review-docs.ts` (run with `npx tsx` or vitest-node; add `tsx` dev dependency ONLY if needed, otherwise implement as a Vitest test that writes the files), `docs/superpowers/plans/task-content-for-review.md`, `docs/superpowers/plans/access-test-list.md`
- Modify: `README.md`, `docs/superpowers/plans/ui-wording-for-review.md`, `src/main.tsx` (final wiring), `package.json`

**Contents:**
- **e2e (Playwright, real browser, fresh page each):** (1) open task 2 (primary key), fail Check with the specific message, set the key in Design view, save, Check passes and the list shows a tick; (2) work in task 4, switch to task 5 and back — work kept; reload the page — work and progress restored (IndexedDB); (3) task 10: build and SAVE the query, Check passes; unsaved query gives the save message; (4) Hint reveals; Reset task; (5) sidebar collapse frees space (assert document width grows).
- **`task-content-for-review.md`** (generated from the task files by `scripts/generate-review-docs.ts`; regenerated by `npm run docs:review`): for each task: number, title, skill, instructions, hints, each check in plain English (kind + target + expected), failMessage, the reference SQL for queries, which wrong-answer fixtures exist and what feedback they trigger, plus a dataset notes section (row counts, boundary rows, hidden-data edge cases) and a "deviations from the spec outline" list (task 1 changed from "sort by title" because view sorting isn't checkable).
- **`access-test-list.md`** (generated by running sample criteria/expressions through the real engine): a table with columns Input (as typed in the criteria cell), Autocorrected text, Result on the visible data (rows count + first rows) for ≥25 samples: `smith`, `S*`, `Like "S*"`, `M Or F`, `Sum(Price) > "20"` (quoted number vs aggregate), `>=#01/01/2000#`, `Between 5 And 10`, `Is Null`, `Not "Fantasy"`, `In ("Fantasy","Sci-Fi")`, `>Date()-30`, `[Enter genre]`, word-sort order cases (`Sci-Fi` vs `Science`), bracketed aliases, etc., each with an empty "Real Access result" column for the teacher to fill in. Include the ledger items from `docs/superpowers/plans/2026-12-01-core-engine-followups.md` marked "Add to the teacher's Access test list".
- README: how to run, how tasks are structured, how to add a task (files, checks, fixtures, lint), `npm run docs:review`.
- `ui-wording-for-review.md`: append Plan 3's drafted messages (check the file is complete: every new user-facing string in `src/tasks`, `src/storage`, `src/ui/tasks`).
- Final verification: `npm test` (×3), `npx tsc -b`, `npm run build`, `npm run e2e` (×2) all green.

- [ ] **Step 1: Write e2e specs and the docs generator** (generator output is deterministic; add a Vitest test that regenerating gives the committed files unchanged). **Step 2: Run** e2e → fix APP bugs found (with regression tests), not specs. **Step 3: Generate and commit docs.** **Step 4: Full verification.** **Step 5: Commit** `test: task end-to-end workflows; teacher review documents`.

---

## Self-review notes (plan against spec)

- §7.1 task set: tasks 1–15 (task 1 deliberately changed; documented). Independent tasks with own snapshots and saved copies: Tasks 2, 8. §7.2 task format: Task 2. §7.3 checks: Plan 1 kinds used in Tasks 3–5; §7.3a fresh reference databases: already in Plan 1, used via `referenceModel` in Task 5. §7.4 Check button, feedback, misconceptions, hints one at a time: Tasks 5, 9. §8 persistence, reset task/all, export/import, storage-unavailable warning: Tasks 7–9. §9 attempt events: Tasks 2, 6, 8. §10 testing: fixtures per task (Tasks 3–5), e2e (Task 10). §11 content and Access test list: Tasks 1, 3–5, 10.
- Plan 1 parked items handled: `checkNoInvalidData` unsure (Task 6), sortKeys lint (Task 5), snapshots cloned (Tasks 2, 8), Access test list (Task 10). Reference QueryDef option: not built (authors write SQL; lint covers the contract).
- Not in v1 (by design): logins, forms, reports, outer joins, task-authoring UI.
