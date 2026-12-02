# Access Simulator: Units, Lessons and the Authoring MCP Implementation Plan (Plan 5)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the teacher's MCP client create units and lessons (title, rich text and images as HTML, hints, one auto-marked exercise with success criteria), validate them, and publish them as content files that the static site shows in the task sidebar.

**Architecture:** Browser-safe content code in `src/content/` (types, validators, HTML sanitiser, exercise compiler, lesson validation) is shared by a Node-only local MCP server in `mcp/` (stdio, file-backed `ContentStore`) and by the app, which loads published content at build time with `import.meta.glob` and merges it into the existing task set. Checks, snapshots and the task layer are reused unchanged.

**Tech Stack:** TypeScript strict, React 19, Vite, Vitest (+jsdom), Playwright; NEW dependencies (dev tooling and one runtime): `@modelcontextprotocol/sdk` + `zod` (MCP server, dev only), `dompurify` (HTML sanitiser, runtime), `tsx` (run the server, dev only) — nothing else.

**Spec:** `docs/superpowers/specs/2026-12-02-lessons-mcp-design.md` (authority) and the earlier specs. Read first: `src/tasks/types.ts`, `src/tasks/snapshot.ts`, `src/tasks/index.ts`, `src/tasks/run.ts`, `src/checks/types.ts`, `src/ui/tasks/*`, `src/storage/schema.ts` (progress), `docs/superpowers/plans/2026-12-02-tasks-and-feedback.md`.

## Global Constraints

- `src/content/**` is browser-safe and pure (no `fs`, no `node:` imports, no React); `mcp/**` is Node-only and never imported by the app. The app bundle must not contain `mcp/`, `@modelcontextprotocol/*`, `zod`, the stored `example` solutions, or lesson drafts.
- Functions are pure where possible, never mutate inputs, and return `{ ok: false, errors }` with specific messages (path + fix) instead of throwing, except at process boundaries.
- Safety: lesson HTML is sanitised on write and again on render with the allow-list in the spec §5.4; tool inputs are ids/slugs and bytes, never paths; the store never writes outside `content/` and `public/lesson-assets/`; asset names are re-derived (hash + safe name); size limits enforced (image ≤ 1 MB, body ≤ 200 KB, ≤ 200 assets).
- Wrong feedback is the top anti-goal: a lesson cannot be published unless `validateLesson` passes (fails at start, passes with the example, every check well-formed, reference SQL runs on visible and hidden data). Uncertain checks stay `unsure`.
- Pupil progress is never lost: lessons are keyed by `lesson:<id>`; saved work for a known id is kept even if the lesson changed; unknown saved ids are ignored (existing `newSession` rules).
- Shell/UI rules from earlier plans: all open docs stay mounted and inactive ones hidden; no focus-stealing/global keys while hidden; half-typed edits are committed before Check/Reset/lesson switch (the existing task provider already does this — reuse it); tests use `waitFor`/`findBy` after async work; run `npx vitest run` three times for UI tasks; wording via the Edit tool and grep-verified; no Microsoft names/logos.
- Wording: every new user-facing sentence (sidebar and MCP error messages) is appended under "Drafted messages" in `docs/superpowers/plans/ui-wording-for-review.md`.
- Content files are stable JSON (2-space indent, fixed key order, trailing newline) so git diffs are readable.

## Review Focus

1. **Unsafe HTML reaching a pupil's browser**: script/event handler/`javascript:` URL/iframe/form/style/external image/SVG; HTML that is safe when written but unsafe when rendered; large `data:` URIs. Tests: Task 1 `sanitize rejects …` (≥15 attack strings), Task 5 `render sanitises again`.
2. **A lesson that cannot be failed or cannot be passed**: criteria already satisfied at the start, checks that the model answer fails, a reference query that errors or matches only the visible data. Tests: Task 2 `validateLesson`.
3. **Concurrent or partial writes**: two clients editing a lesson (revision conflict), a crash mid-write (atomic temp-file + rename), an invalid lesson file on disk (app skips it, no crash). Tests: Task 3.
4. **Content changing under a pupil**: a published lesson edited or unpublished while progress exists; ids stable; the sidebar still opens a pupil's saved lesson. Tests: Task 5.
5. **Tool misuse**: path-like ids (`../x`), huge inputs, deleting a unit with lessons without `confirm`, duplicate titles, reordering with missing ids. Tests: Tasks 3–4.

---

## File structure

```
src/content/types.ts        Unit, Lesson, Exercise, SuccessCriterion, ExerciseStart (Task 1)
src/content/validate.ts     runtime validators for units/lessons/checks (Task 1, check kinds Task 2)
src/content/sanitize.ts     sanitizeLessonHtml (DOMPurify, allow-list) (Task 1)
src/content/scenarios.ts    scenario registry (library variants) (Task 2)
src/content/compile.ts      lesson -> TaskDef; start resolution (Task 2)
src/content/validateLesson.ts  dry-run validation report (Task 2)
src/content/describe.ts     check kinds documentation for tools (Task 2)
mcp/store.ts                ContentStore interface + file implementation (Task 3)
mcp/server.ts, mcp/tools/*.ts   MCP server and tools (Task 4)
mcp/README.md               how to connect Claude Desktop/Code (Task 6)
src/content/load.ts         import.meta.glob loader + merge into TaskSet (Task 5)
src/ui/tasks/LessonPanel.tsx, TaskList.tsx (unit groups), TaskSidebar.tsx (criteria checklist) (Task 5)
content/units/…, public/lesson-assets/…   published content (sample unit in Task 6)
tests/content/, tests/mcp/, tests/ui/lessons.test.tsx, e2e/lessons.spec.ts
```

---

### Task 1: Content types, validators, HTML sanitiser

**Files:** Create `src/content/types.ts`, `src/content/validate.ts`, `src/content/sanitize.ts`; tests `tests/content/validate.test.ts`, `tests/content/sanitize.test.ts`; `package.json` (add `dompurify`).

**Interfaces — produces:**
- Types per spec §5.1: `Unit { id; title; summary?; order; status: 'draft'|'published'; revision: number }`; `ExerciseStart { scenario: string; relationships: boolean; tables?: string[]; savedQueries?: QueryDef[]; forms?: FormDef[]; reports?: ReportDef[] }`; `SuccessCriterion = { id; text; checks: Check[] } | { id; text; selfCheck: true }`; `Exercise { start: ExerciseStart; successCriteria: SuccessCriterion[]; example?: { model: DatabaseModel; data: Dataset } }`; `Lesson { id; unitId; title; order; status; revision; bodyHtml: string; hints: string[]; exercise: Exercise }`.
- `validateUnit(x: unknown): Result<Unit>`, `validateLesson(x: unknown, opts?): Result<Lesson>` where `type Result<T> = { ok: true; value: T } | { ok: false; errors: { path: string; message: string }[] }`. Rules: ids are slugs (`/^[a-z0-9][a-z0-9-]{0,63}$/`); title 1–120 chars; ≤ 20 hints each ≤ 500 chars; ≤ 12 criteria, ids unique, text 1–300 chars; `checks` non-empty for non-self criteria; unknown keys rejected; strings trimmed; numbers finite. (Check-kind validation is Task 2; here `checks` is validated structurally as an array of objects with a string `kind` and string `id`.)
- `sanitizeLessonHtml(html: string): { html: string; removed: string[] }` using DOMPurify with an explicit allow-list (tags: p, br, h2–h4, ul, ol, li, strong, em, u, code, pre, blockquote, table, thead, tbody, tr, th, td, img, a, span, div; attributes: `class` on all, `href`+`rel`+`target` on a (schemes http, https, mailto only; force `rel="noopener noreferrer"`), `src`+`alt`+`width`+`height` on img; img `src` must be `lesson-assets/<safe name>` or `data:image/(png|jpeg|gif|webp);base64,…` ≤ 200 KB; everything else removed, never `style`, never `id`, no SVG/MathML). `removed` lists human-readable descriptions of what was stripped ("<script> element", "onclick attribute"). Idempotent: sanitising twice gives the same result. Works in Node (jsdom) and the browser.
- `slugify(title: string, taken: Set<string>): string` (lowercase, ASCII, hyphens, ≤ 64 chars, suffix `-2`, `-3` when taken).

- [ ] **Step 1: Write failing tests**: validators accept a full valid unit/lesson and reject each rule with a path-bearing message; unknown keys; path-like ids (`../x`, `a/b`, `A B`); sanitiser keeps the allowed formatting and a `lesson-assets/…` image; strips ≥15 attack strings (script, `onerror`, `javascript:` href/src, `data:text/html`, iframe, object, embed, form/input, style tag/attr, svg onload, `<img src=http://evil>`, `<a href="vbscript:">`, base64 SVG, mXSS-style nested tags, comment/CDATA tricks, uppercase/entity-encoded schemes `jav&#x61;script:`); oversize `data:` image removed; links get `rel=noopener noreferrer`; idempotence; `removed` descriptions; `slugify` collisions and unicode.
- [ ] **Step 2: Run** `npx vitest run tests/content` → FAIL. **Step 3: Implement** (install `dompurify` with `npm i dompurify` and its types if needed; tests run the sanitiser under jsdom — add the jsdom docblock to the test file). **Step 4: Run** → PASS (×3), `npx tsc -b`.
- [ ] **Step 5: Commit** `feat: content types, validators and HTML sanitiser for lessons`.

---

### Task 2: Scenarios, check validation, exercise compiler, lesson validation

**Files:** Create `src/content/scenarios.ts`, `src/content/compile.ts`, `src/content/validateLesson.ts`, `src/content/describe.ts`; extend `src/content/validate.ts` (check-kind validators); tests `tests/content/scenarios.test.ts`, `compile.test.ts`, `validateLesson.test.ts`, `checks.test.ts`.

**Interfaces:**
- Consumes: `baseSnapshot`, `withoutRelationships`, `onlyTables`, `withSavedQuery` (src/tasks/snapshot.ts), `taskVisibleData`, `taskHiddenData`, `taskLibraryModel` (src/tasks/library.ts), `runChecks`, `Check` (src/checks), Plan 4 form/report types.
- Produces:
  - `scenarios: { id: string; title: string; description: string; tables: string[]; hasHiddenData: true }[]` and `resolveStart(start: ExerciseStart): Result<Snapshot>` (scenario `library` = full library; `relationships:false` removes relationships; `tables` keeps only those (error if unknown); `savedQueries` are compiled with `compileQuery` against the model and each must compile (message names the query); forms/reports must pass `formSourceProblem`/`reportSourceProblem`).
  - `scenarioData(id): { referenceModel: DatabaseModel; visible: Dataset; hidden: Dataset }` for query/report result checks.
  - Check-kind validators for EVERY kind in `src/checks/types.ts` (`tableExists`, `field`, `primaryKey`, `validationRule`, `record`, `recordCount`, `noInvalidData`, `relationship`, `query`, `queryStructure`, `form`, `report`): required fields, enums, nested shapes, names that must exist in the start snapshot where applicable (a `field` check on a table that is not in the start model is allowed only if the exercise creates it — so name-existence is a WARNING list, not an error), `referenceModel`/`visible`/`hidden` for query/report checks are FILLED IN by the compiler from the scenario (the author supplies only `referenceSql`, `orderMatters`, `sortKeys`, …), check ids unique per lesson (prefixed `<criterionId>/<n>` by the compiler).
  - `compileLesson(lesson: Lesson): { ok: true; task: TaskDef } | { ok: false; errors }`: `TaskDef` with `id: 'lesson:<id>'`, number from order, title, `skill: unit title`, `instructions: []` (the body is shown by the lesson panel), `hints`, `start` snapshot, `checks` flattened with a `criterionOf: Record<checkId, criterionId>` map returned alongside (extend `TaskDef` with optional `lesson?: { unitId; unitTitle; bodyHtml; criteria: { id; text; selfCheck?: true; checkIds: string[] }[] }`).
  - `validateLesson(lesson: Lesson, opts?: { example?: Workspace-like }): Promise<ValidationReport>` with `ValidationReport { ok: boolean; problems: string[]; atStart: { criterionId; status }[]; withExample?: { criterionId; status; message }[]; warnings: string[] }`. Rules: compile errors → problems; at the START state every non-self criterion must be `fail` (status `pass` → problem "criterion X already passes before the pupil does anything"; `unsure` → problem "can't be checked"); with the lesson's `example` (or `opts.example`) every non-self criterion must be `pass` (else problem naming the failing message); a lesson without an example cannot be published (problem "add a model answer with set_example_solution"); referenceSql errors reported by running the query check on both datasets.
  - `describeCheckKinds(): { kind; purpose; fields: Record<string,string>; example: unknown }[]` plain-English docs for the tools (used by `describe_check_kinds` and the guide).
- [ ] **Step 1: Write failing tests**: scenario resolution (full; no relationships; subset; unknown table; saved query compile error); every check kind validator accept/reject (≥3 rejects each: missing field, wrong enum, wrong type); compile maps criteria→checkIds and preserves hints; `validateLesson` with: a correct example passes; criteria already satisfied at start flagged; wrong example flagged with the message; query check whose `referenceSql` errors flagged; query check right on visible but wrong on hidden (hard-coded value) flagged by the example failing hidden? (the example runs against BOTH datasets for query checks — assert that a query whose reference is hard-coded is reported); no example → problem; `unsure` handling; lessons rebuilt from three real task fixtures from `tests/tasks/fixtures` converted into lesson JSON (primary key task, validation-rule task, query task) all validate OK (proves the format can express the existing tasks).
- [ ] **Step 2–5:** run → FAIL; implement; run ×3 → PASS; `npx tsc -b`; commit `feat: lesson exercises compile to tasks, with check validation and dry-run validation`.

---

### Task 3: File-backed content store

**Files:** Create `mcp/store.ts`, `mcp/fsutil.ts`; tests `tests/mcp/store.test.ts` (temp directories under `os.tmpdir()`).

**Interfaces — produces:**
```ts
interface ContentStore {
  listUnits(): Promise<Unit[]>                       // sorted by order, then id
  getUnit(id: string): Promise<{ unit: Unit; lessons: Lesson[] } | null>
  putUnit(unit: Unit, opts?: { expectedRevision?: number }): Promise<Result<Unit>>
  deleteUnit(id: string): Promise<Result<{ deletedLessons: string[] }>>
  getLesson(id: string): Promise<Lesson | null>     // lesson ids are globally unique (slug of unit + title)
  putLesson(lesson: Lesson, opts?: { expectedRevision?: number }): Promise<Result<Lesson>>
  deleteLesson(id: string): Promise<Result<void>>
  putAsset(bytes: Uint8Array, name: string, mime: string): Promise<Result<{ url: string }>>
  listAssets(): Promise<string[]>
}
createFileStore(root: string): ContentStore  // root = repository root; writes under root/content and root/public/lesson-assets
```
- Rules: ids validated as slugs before any path is built (no traversal; symlink-safe: resolved path must start with the store dir); writes are atomic (write temp in the same dir, fsync, rename); `revision` auto-increments; `expectedRevision` mismatch → `{ok:false, errors:[{path:'revision', message:'… changed since you read it (now revision N)'}]}`; stable JSON formatting; reading skips and reports unparsable/invalid files in a `problems()` method rather than throwing; unit deletion removes its lessons' files and, only when `deleteUnit` is called by the tool with confirm, never orphans a lesson; `putAsset` accepts png/jpeg/gif/webp by magic bytes (not by the claimed mime alone), ≤ 1 MB, names `<8-hex hash>-<safe-name>.<ext>`, idempotent for identical bytes, refuses beyond 200 assets; a lesson's `unitId` must exist; lesson ids unique across units; `order` normalised (gaps allowed, ties broken by id).
- [ ] **Step 1: Write failing tests**: round trips; revision conflict; concurrent `putLesson` calls serialised (one per lesson id queue) with no lost update; crash simulation (temp file left behind is ignored and cleaned); path-traversal ids refused; symlink escape refused (create a symlink in the temp dir); corrupt JSON listed in `problems()`; asset magic-byte checks (a `.png` that is an HTML file refused), size limit, dedupe; delete unit removes lesson files; ordering.
- [ ] **Step 2–5:** run → FAIL; implement; run ×3 → PASS; `npx tsc -b`; commit `feat: file-backed content store with revisions and atomic writes`.

---

### Task 4: The MCP server and tools

**Files:** Create `mcp/server.ts` (entry, stdio), `mcp/tools/*.ts` (units, lessons, images, exercise, validation, publishing, meta), `mcp/guide.ts` (text for the guide resource); modify `package.json` (`"mcp": "tsx mcp/server.ts"`, deps `@modelcontextprotocol/sdk`, `zod`, `tsx`), `tsconfig.node.json` (include `mcp`); tests `tests/mcp/tools.test.ts` (in-memory MCP client↔server transport with a temp store).

**Interfaces:** the tool list in the spec §5.2 with these contracts (each tool has a zod input schema with descriptions, returns `{ content: [{type:'text', text: <json>}], structuredContent, isError }`; errors are `isError: true` with `{ errors: [{path, message}] }`):
- `list_scenarios()`, `describe_check_kinds()`; `list_units()` (id, title, status, lessonCount); `get_unit({unitId})` (unit + lesson summaries); `create_unit({title, summary?})`; `update_unit({unitId, title?, summary?, expectedRevision?})`; `reorder_units({unitIds})`; `delete_unit({unitId, confirm})` (without `confirm: true` returns what would be deleted and does nothing); `publish_unit({unitId})`/`unpublish_unit`.
- `create_lesson({unitId, title, bodyHtml?})` → `{lessonId}` (draft; default empty exercise with scenario `library`); `get_lesson({lessonId})` (full lesson incl. example); `update_lesson({lessonId, title?, bodyHtml?, hints?, expectedRevision?})` (body sanitised on write: if anything is removed the tool still saves the sanitised HTML and returns `removed` so the client can fix it); `reorder_lessons({unitId, lessonIds})`; `delete_lesson({lessonId, confirm})`; `add_image({filename, dataBase64, alt})` → `{url, html}`; `set_exercise_start({lessonId, scenario, relationships, tables?, savedQueries?, expectedRevision?})`; `set_success_criteria({lessonId, criteria: [...], expectedRevision?})` (replaces the list; validates every check; returns warnings); `set_example_solution({lessonId, model, data})` (a workspace the pupil would end with; validated; size-limited; stored in the lesson file); `validate_lesson({lessonId})` → `ValidationReport`; `publish_lesson({lessonId})` (runs `validateLesson`; refuses with the report when not ok; a lesson in a draft unit is saved as published but invisible until its unit is published, and the result says so); `unpublish_lesson`.
- Resources: `guide://authoring` (markdown: workflow, HTML allowed, image workflow, writing success criteria, check kinds with examples, validation and publishing). Prompts: `author_lesson` (a short template that walks the client through the workflow).
- Behaviour (ruling): a published lesson stays published when edited, but an edit to its `exercise` fields (start, criteria, example) is accepted ONLY if `validateLesson` still passes — otherwise the tool refuses the edit and returns the report; title, body and hints edits are always allowed (body is re-sanitised). Every result states the lesson's status.
- Safety: input size caps (body 200 KB, image 1 MB decoded, total request 4 MB), ids validated, no tool touches paths, the server never logs HTML bodies, stdio only (no network listener).
- [ ] **Step 1: Write failing tests** with an in-memory client: tool listing contains every tool with descriptions; the full authoring flow (create unit → create lesson → update body with an image added via `add_image` → set start → set criteria → set example → validate → publish) succeeds and files appear in the temp store; each tool's error paths (unknown ids, path-like ids, missing `confirm`, bad check, revision conflict, sanitiser removed list, oversize inputs, publish refused with report, editing exercise of a published lesson refused when it breaks validation); `describe_check_kinds` covers every kind in `src/checks/types.ts` (test fails if a kind is added without documentation); guide resource and prompt exist; the server module imports nothing from `src/ui`.
- [ ] **Step 2–5:** run → FAIL; implement; run ×3 → PASS; `npx tsc -b`; a manual smoke run `npm run mcp` answers an `initialize` request over stdio (documented in the report with output); commit `feat: authoring MCP server for units and lessons`.

---

### Task 5: App integration: load content, show lessons

**Files:** Create `src/content/load.ts`, `src/ui/tasks/LessonPanel.tsx`; modify `src/tasks/index.ts` (merged task set), `src/tasks/types.ts` (optional `TaskDef.lesson`, `TaskSet` unit info), `src/ui/tasks/TaskList.tsx` (unit headings), `src/ui/tasks/TaskSidebar.tsx` (lesson panel + criteria checklist), `src/ui/tasks/sidebar.css`, `src/main.tsx` if needed; tests `tests/content/load.test.ts`, `tests/ui/lessons.test.tsx`; `vite.config.ts` only if the loader needs it.

**Interfaces:**
- `loadContent(modules: Record<string, unknown>): { units: Unit[]; lessons: Lesson[]; problems: string[] }` (pure; takes the globbed JSON modules; validates each file; skips invalid ones with a message; only `published` lessons in `published` units; sorted).
- `buildTaskSet(builtIn: TaskSet, content: LoadedContent): TaskSet` (pure): built-in tasks first (unit "Guided practice"), then lessons by unit order, ids `lesson:<id>`; `version` = `builtIn.version + hash(content)` as a number (hash → 0..99999); `id` unchanged (`library-v1`) so old saved progress still loads; tasks that fail `compileLesson` are skipped with a message.
- `src/tasks/index.ts` keeps exporting `taskSet` (now the merged set) built from `import.meta.glob('/content/units/**/*.json', { eager: true })` with `example` removed from each lesson at load (use the `import: 'default'` plus a Vite `define`/plugin step so `example` is stripped from the bundle: implement a tiny Vite plugin `stripExamples` in `vite.config.ts` that rewrites lesson JSON modules without `exercise.example`, test it).
- `LessonPanel({ task })`: renders `sanitizeLessonHtml(task.lesson.bodyHtml).html` into a `div.lesson-body` via `dangerouslySetInnerHTML` (the ONLY place), resolves `lesson-assets/…` against `import.meta.env.BASE_URL`, images have `loading="lazy"`; collapsible (`aria-expanded`), the body is not announced twice; keyboard reachable; a lesson with empty body shows nothing.
- Sidebar: success criteria checklist (`role="list"`, each item "✓/✗/–" + text + visually hidden status), updated from the last Check's results mapped through `criterionOf`/`checkIds` (a criterion passes when all its checks pass; `unsure` shows "couldn't be checked"; before the first Check all show "not checked yet"); self-check criteria are tick boxes saved per lesson in `localStorage`-free session state — RULING: self-check ticks are kept in the saved task's workspace-independent field `selfChecks?: string[]` added to `SavedTask`/`TaskState` (storage schema stays version 1 with an optional field; old data still validates; export/import carries it).
- Unit headings in the task list (`role="group"` with the unit title as its label), numbering continues; a lesson that is no longer in the set but has saved progress is ignored (existing rule).
- [ ] **Step 1: Write failing tests**: `loadContent` (valid, invalid file skipped with message, draft excluded, unpublished unit excluded, ordering); `buildTaskSet` (built-ins first, ids, version changes with content, old progress with `taskSetId: 'library-v1'` still loads — reuse the storage test helper); stripExamples plugin removes `example` from the module text; LessonPanel renders allowed HTML, strips a script smuggled into a content file (render-time sanitising), resolves image URLs against BASE_URL, collapses; sidebar criteria checklist updates after Check for a lesson fixture (pass, fail, unsure), self-check tick persists across a task switch and reload (fake IndexedDB as in existing tests); unit headings; keyboard navigation of the task list across headings still works; a lesson that fails to compile is skipped and reported (dev-only banner text when `import.meta.env.DEV`).
- [ ] **Step 2–5:** run → FAIL; implement; run ×3 → PASS; `npx tsc -b && npx vite build` (assert the built bundle does not contain `example`, `@modelcontextprotocol` or `zod` — a test greps `dist/assets/*.js`); commit `feat: show published units and lessons in the task sidebar`.

---

### Task 6: Sample content, docs, end-to-end, wrap-up

**Files:** Create `content/units/sample-primary-keys/unit.json` + one lesson created THROUGH the MCP tools in a script (`scripts/seed-sample-lesson.ts`, run once and committed output; also exercised by a test), `mcp/README.md` (connect Claude Desktop/Claude Code: config JSON snippet with `command: "npx", args: ["tsx","mcp/server.ts"], cwd`; the authoring workflow; publishing = commit and push; troubleshooting), `e2e/lessons.spec.ts`; modify `README.md` (what works now; authoring section), `docs/superpowers/plans/ui-wording-for-review.md`, `docs/superpowers/plans/task-content-for-review.md` generator to include published lessons (extend `scripts/generate-review-docs.ts` or the docs test; keep determinism test green).

- [ ] **Step 1: e2e** (Playwright, fresh page each, no sleeps): the sample lesson appears under its unit in the task list; its text and image render; criteria show "not checked yet"; doing the exercise and pressing Check ticks the criteria and the lesson in the list; a script/`onerror` payload placed in a content file (use a test-only content override via a dev query option `?content=…` OR a build-time fixture directory selected by an env var — choose one, document it) does not execute (assert `window.__pwned` stays undefined); reload keeps progress; unpublished lessons are absent.
- [ ] **Step 2:** seed the sample through the real tools (so the tools are exercised end to end), validate it (`validate_lesson` passes), publish; commit the content files.
- [ ] **Step 3: Docs**: README + mcp/README (copy-paste config for Claude Desktop on macOS/Windows; the tool list; a worked example conversation); wording doc (tool error messages and sidebar strings); regenerate review docs.
- [ ] **Step 4: Full verification**: `npm test` ×3, `npx tsc -b`, `npm run build`, `npm run e2e` ×2, plus a stdio smoke test of `npm run mcp` (initialize + tools/list) in the report.
- [ ] **Step 5: Commit** `feat: sample lesson, authoring guide and end-to-end checks for lessons`.

---

## Self-review notes (plan against the addendum)

- §3 goals: tools (Task 4), body HTML + images (Tasks 1, 3, 4), single exercise with criteria and hints (Tasks 2, 4), validation + publish gate (Tasks 2, 4), app display with criteria checklist and progress (Task 5), self-describing tools (Tasks 2, 4, 6).
- §3 anti-goals: unsafe HTML (Tasks 1, 5), wrong feedback (Task 2 gate), progress safety (Task 5), path tricks (Task 3).
- §5.3 merge into the existing task set and storage compatibility: Task 5. §5.4 sanitiser rules: Task 1.
- Not planned (non-goals): hosted store, authoring UI, custom datasets, several exercises per lesson.
