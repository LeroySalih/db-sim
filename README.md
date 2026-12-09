# Database Practice

A standalone website for iGCSE ICT revision. It simulates the parts of a desktop
database program that the course examines: designing tables, setting field types and
validation, building relationships, and writing queries with a design grid or SQL.

Everything runs in the browser. A small SQL engine (sql.js) stores the tables, and a
dialect layer translates Access-style criteria and expressions into SQL. Tasks are
checked against the learner's database structure and query results.

## What works now

- **Shell**: title bar, ribbon (File, Home, Create, Database Tools and contextual tabs), a
  navigation pane listing tables and queries (open, design view, rename, delete), tabbed
  documents and message boxes in the program's style.
- **Tables**: Table Design view with field names, data types and a primary key; insert and
  delete rows; the Field Properties pane (field size, format, input mask, default value,
  validation rule and text, required, indexed, lookup lists); Save As, the no-primary-key
  question and data-loss warnings when a saved design changes.
- **Datasheet**: cell editing with the record saved on leaving it, validation messages that keep
  the cell in edit, UK dates (dd/mm/yyyy) and £ currency, sort A to Z / Z to A, delete record,
  and the record navigator.
- **Relationships**: the Relationships window with Show Table, drag a field onto a field to
  open Edit Relationships, Enforce Referential Integrity with the 1 and ∞ symbols, cascade
  options, editing and deleting lines; orphan records and deletes of related records are refused.
- **Queries**: Query Design with Show Table (tables and saved queries), join lines, the design
  grid (Field, Table, Total, Sort, Show, Criteria, or), calculated fields and totals; Run shows the
  results datasheet; parameter prompts ask for values; SQL view shows the query's SQL (read-only).
- **Forms**: Create → Form (a quick form), Form Wizard (Columnar or Tabular) and Form Design.
  Form View has record navigation, New and Delete, entry through the same validation as the
  datasheet, combo boxes, check boxes and calculated text boxes; a form on a query is read-only.
  Form Design has a field list (double-click or drag), a toolbox (label, text box, check box,
  combo box), moving and resizing with the mouse or keyboard, a property sheet and font
  formatting, one-level undo and Save As.
- **Reports**: Create → Report (a quick report), Report Wizard (fields, up to two grouping
  levels, up to two sorts, Sum/Avg/Min/Max and Count rows, Stepped or Block, portrait or
  landscape) and Report Design (bands, field list, Group, Sort, and Total pane, Page Setup).
  Print Preview shows A4 pages with page navigation, zoom and Print (every page on its own
  sheet).
- **Guided tasks**: 19 tasks on a school library database (data entry, table design,
  validation, input masks, lookups, relationships, queries, forms and reports). A sidebar shows the task, its
  hints one at a time, Check with feedback on each part, Reset task, and Export / Import of
  progress. Each task keeps its own copy of the pupil's work, saved in the browser (IndexedDB).
- **Units and lessons written by the teacher**: lessons written with an AI client through the
  authoring server (see "Writing lessons" below) are listed after the 19 tasks under their unit
  headings (the 19 are "Guided practice"). A lesson shows its text and pictures, its hints, and
  its success criteria as a checklist that ticks after Check; a pupil's work, pass and ticks are
  saved like a task's. One sample lesson is published: "Choose a primary key" in the unit
  "Primary keys (sample)".

- **Lessons page** (`/lessons`): every unit and lesson in order with a short outline; "Start lesson"
  opens the simulator on that lesson (`/app?task=<id>`). After such a link the address follows the
  open task, so a reload stays on it; an unknown id opens the saved task.

- **Progress page** (`/progress`): where every sign-in lands (the landing page's button and the
  simulator's title bar). It lists the same units and lessons as the lessons page, each marked
  Completed (its checks passed once), Started (worked on, hinted or ticked) or Not started, with a
  bar per unit; each lesson title opens that lesson in the simulator. It reads the same saved work
  the simulator writes (`loadSavedProgress` in src/site/progress.ts), so it has no store of its own:
  today that is the signed-in user's browser database; when signed-in work moves to the server,
  only that function changes. With sign-in off (dev builds) it shows the signed-out workspace.

## Commands

- `npm run dev` starts the development server (http://localhost:5173). `/` opens the tasks.
- `npm test` runs the unit and component tests (Vitest), including the task fixtures, the
  authoring lint and the check that the teacher's review documents are up to date.
- `npm run e2e` runs the end-to-end workflows in a real browser (Chromium, 1280×720). It starts
  the development server itself, or reuses one already running on port 5173. The first time,
  install the browser with `npx playwright install chromium`. The specs are in `e2e/`:
  `workflows` (tables, relationships, queries), `tasks` (the task sidebar and saving),
  `forms-reports` (wizards, Form View entry, both designers, Print Preview, tasks 17 and 18,
  reload and Export/Import), `print` (print media: only the pages, one A4 sheet each, checked by
  printing to PDF), `layout` (everything reachable at 1280×720) and `lessons` (the sample
  lesson: unit heading, text and picture, the criteria ticking after Check, a reload, unsafe HTML
  in a lesson file not running, an unpublished lesson hidden).
  `npm run e2e -- forms-reports` runs one spec.
- `npm run mcp` starts the lesson authoring server on stdio (for an MCP client; see `mcp/README.md`).
- `npx tsx scripts/seed-sample-lesson.ts --replace` makes the sample lesson again through the
  authoring tools (`npm test` checks the committed sample matches what it makes).
- `npx tsx scripts/seed-course-lessons.ts --replace` makes the course lessons again (the units Tables,
  Relationships, Queries, Forms and Reports in `content/units/`, each lesson as a walkthrough and an
  on-your-own part) through the authoring tools; the lessons themselves are in `scripts/course-lessons.ts`.
- `npm run docs:review` regenerates the teacher's review documents (see below) from the task
  files and the engine. Run it after changing a task, a fixture or the engine, and commit the
  result: `npm test` fails while they are out of date.
- `SCREENSHOTS=1 npm run e2e -- screenshots` refreshes the review screenshots in
  `docs/superpowers/screenshots`.
- `npm run build` type-checks and builds the production site into `dist/`.

### Development-only start options

In development builds `?start=` opens the plain workspace on a known database, without the task
sidebar (the Plan 2 end-to-end tests use these):

- `http://localhost:5173/?start=library` opens the small starter library.
- `http://localhost:5173/?start=library-norelationships` opens it with no relationships.

Production builds ignore `?start=` and always open the tasks.

## Signing in (optional)

Pupils can sign in; work is then kept per user in the browser. `AUTH_PROVIDER` chooses how:

- `dino` (the default): sign in with DINO. Off unless the site is built with `VITE_DINO_ORIGIN`. Client registration values, build settings and the deploy command are in [docs/DINO-SIGN-IN.md](docs/DINO-SIGN-IN.md).
- `ums`: sign in with the school identity service (Keycloak + UMS) through a small sign-in server in `server/` that keeps the refresh token off the browser. Settings, the Keycloak and UMS registration, and how it works are in [docs/UMS-SIGN-IN.md](docs/UMS-SIGN-IN.md).

## How the tasks are built

- `src/tasks/library.ts`: the library scenario: the table design, the **visible** data the
  pupil sees and the **hidden** data the query checks also run on (to catch answers that only fit
  the visible rows). Its header lists the boundary rows and edge cases.
- `src/tasks/snapshot.ts`: helpers that make each task's start database from the library
  (`baseSnapshot`, `withoutPrimaryKeys`, `withoutField`, `withFieldChanged`, `withoutRelationships`, …).
- `src/tasks/batchA.ts` (tasks 1-5), `batchB.ts` (6-9), `batchC.ts` (10-15), `batchD.ts`
  (16-19, forms and reports): the task
  definitions (`TaskDef` in `src/tasks/types.ts`): id, number, title, skill, instructions
  (`**bold**` allowed), exactly 3 hints, the start snapshot, the checks and a teacher-facing
  `reference` note. `src/tasks/index.ts` puts them in order as the task set.
- Checks (`src/checks/types.ts`): `tableExists`, `field`, `primaryKey`, `validationRule` (tested
  by behaviour with values that should pass and fail), `record`, `recordCount`, `noInvalidData`,
  `relationship`, `query` (the pupil's saved query against reference SQL on both datasets) and
  `queryStructure` (fields shown, sort, calculated field name, parameter prompt), `form` and
  `report` (see "Adding a form or report check" below). A check may give
  its own `failMessage`; otherwise the checker writes one. Reference SQL must follow the contract
  in `src/checks/types.ts` (Yes/No as -1/0, `ACC_*` functions, `COLLATE NOCASE` for text).
- `src/tasks/run.ts` runs a task's checks; `src/tasks/session.ts` holds progress; `src/storage`
  saves it (IndexedDB, with an in-memory fallback) and reads and writes the progress file;
  `src/ui/tasks` is the sidebar.

### Adding a task

1. Add a `TaskDef` to the right batch file (or a new batch listed in `src/tasks/index.ts`), with
   the next id (`t16`) and number. Build its `start` from a snapshot helper.
2. Write the checks. Give every ordered query check `sortKeys`, and name every saved query and
   prompt in the instructions exactly as the checks expect them.
3. Add fixtures in `tests/tasks/fixtures/` (batchA/B for design and data tasks, batchC for
   queries): one correct answer, any differently written answers that must also pass, and at
   least two wrong answers with the check they should fail and a fragment of its message (or the
   misconception it should report). The batch tests run them through the real checker.
4. Run `npm test`. `tests/tasks/lint.test.ts` checks the whole task set: ids and numbers in order,
   3 hints, unique check ids, the start builds and does not already pass, bold words name real
   tables and fields, reference SQL follows the contract and runs on both datasets, and sort keys
   are result columns.
5. Run `npm run docs:review` and send the teacher the updated task-content document.

### Adding a form or report check

Form and report checks are in `src/checks/formReportChecks.ts` (shapes in `src/checks/types.ts`).
Give either the object's name (`form` / `report`) or only its `source`: then every saved form or
report on that table or query is tried and the check passes if any one does.

- `kind: 'form'`: `fields` (bound controls, in this order: header, Detail, footer, then top to
  bottom and left to right; other fields may be there too), `controlKinds` (e.g.
  `{ Genre: 'combobox' }`), `captions` (a label containing the text, optionally in the header),
  `defaultView` (`single` or `continuous`), `style` (`bold`, `minFontSize` in the Font Size box's
  units, `align`, on a field's bound control or a label containing the text) and `records`
  (a record that must then be in the table, e.g. one typed in Form View).
- `kind: 'report'`: `groupBy` (field, level, direction, header and footer), `sortedBy`,
  `titleText` (a Report Header label), `aggregates` (a text box such as `=Sum([Price])` in a
  band: `{ groupFooter: 0 }` or `'reportFooter'`), `calculated` (a Detail expression and its
  label), `orientation`, `fitsPage`, and `result`: totals worked out on the visible and hidden
  data, each compared with its `referenceSql` (one number; no SQLite `ROUND`), so a total typed in
  as a number fails.
- Fixtures go in `tests/tasks/fixtures/batchD.ts`: build forms and reports with the wizards'
  generators (`generateForm`, `generateReport`), then change them as a pupil would in Design
  view. Wrong fixtures give the whole failing message, and the misconception where there is one
  (`typed-total`, `total-in-wrong-band`, `group-without-header`, `no-sort-after-group`).
- The real-browser side (wizards, Form View, designers, Print Preview) is covered by
  `e2e/forms-reports.spec.ts`; add a workflow there for a new kind of form or report task.

## Writing lessons (authoring)

Teachers write units and lessons without editing code, by talking to an AI client (Claude Desktop
or Claude Code) connected to the **lesson authoring server** in `mcp/`. The server runs on the
teacher's own computer next to a clone of this repository and writes content files only:

- `content/units/<unit>/unit.json` and `content/units/<unit>/lessons/<lesson>.json`
- pictures in `public/lesson-assets/`

The workflow is: create a unit → create a lesson → write its text (pictures with `add_image`) and
hints → choose the starting database → set the success criteria and their checks → give a model
answer → `validate_lesson` → `publish_lesson` (and `publish_unit`) → **commit and push**. Pupils
see the lesson once the pushed files are built into the site. A lesson cannot be published unless
every checked criterion fails at the start and passes with the model answer.

**Setup, the tool list, a worked example, safety notes and troubleshooting: [mcp/README.md](mcp/README.md).**

How the app uses the files: `src/tasks/index.ts` finds them at build time; `src/content/load.ts`
validates them and adds each published lesson of a published unit to the task set as task
`lesson:<id>` (lesson text is sanitised again before it is shown, in `src/ui/tasks/LessonPanel.tsx`);
the model answers are removed from the browser bundle by the `stripExamples` plugin in
`vite.config.ts`. `npm test` validates every content file, and `npm run docs:review` adds each
published lesson, with its validation run, to the task-content review document.

## What the teacher should review

- `docs/superpowers/plans/task-content-for-review.md`: every task's instructions, hints and
  checks in plain English, the reference SQL, and the exact feedback each prepared wrong answer
  gets; then every published lesson (text, hints, success criteria and what the model answer
  gets). Generated.
- `docs/superpowers/plans/access-test-list.md`: sample criteria and expressions with what the
  simulator does on the visible data, then sample reports (totals, pages, Control Sources, Null
  sort order) as the report engine builds them, and an empty "Real Access result" column to fill
  in from real Access. Generated.
- `docs/superpowers/plans/ui-wording-for-review.md`: every message the simulator drafts (rather
  than copies from Access), and behaviours to check in real Access.
