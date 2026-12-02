# Units, Lessons and the Authoring MCP: Design Addendum (version 1.2)

Date: 2026-12-02
Status: approved by the teacher's standing instruction (do not wait for approval; a running version matters most). Every decision is the builder's call and open to correction. It extends `2026-12-01-access-simulator-design.md`; where they differ, this file wins for lessons and authoring.

## 1. Request (the teacher's words)

"Add MCP functionality to allow my client to create units and lessons. The MCP client will be able to add lesson titles, text, images as HTML. They will be able to define the success criteria / marking criteria for the lesson which will be a single exercise."

## 2. Intent and the one big assumption

Today the 19 tasks are written in code. The teacher wants to author **units** (a named group of lessons) and **lessons** (title, rich text and images as HTML, success criteria, and one exercise that is marked automatically) by talking to an MCP client such as Claude Desktop, without editing code.

**Assumption (builder's call, flagged for the teacher):** the site stays a static site with no server and no logins. So the MCP server is a **local stdio server** that the teacher runs on their own computer next to a clone of the repository. It reads and writes **content files** (`content/units/…`, `public/lesson-assets/…`). The site loads those files at build time and the teacher publishes by committing and pushing (the repository already has a remote). A hosted MCP with a database is a different project (accounts, hosting, safety); the content store is behind an interface (`ContentStore`) so a hosted store can replace the file store later without changing the tools.

## 3. Goals, non-goals, anti-goals

### Goals
- MCP tools to create, read, update, reorder and delete **units** and **lessons**; set lesson **title**, **body as HTML** (text and images), **hints**; add **images** (the client sends the picture, the server saves it and returns the tag to use); define the lesson's **single exercise** (which starting database, which objects the pupil starts with) and its **success criteria** (each a sentence for the pupil, with the machine-checkable checks that decide it).
- A **validation tool** that dry-runs a lesson: the exercise must be **marked as not done at the start**, must **pass with a supplied model answer**, and the result lists each criterion with pass/fail. Publishing is refused while validation fails.
- The app shows units and lessons in the task sidebar next to the built-in 19 tasks: unit headings, lesson text (sanitised HTML, images), the success criteria as a checklist that ticks as checks pass, Check/Hint/Reset as today. Progress is saved per lesson with the existing storage.
- The tools describe themselves (JSON schemas, a `describe_check_kinds` tool, a guide resource) so the client can author valid checks without reading the code.

### Non-goals (version 1.2)
- A hosted MCP, accounts, multi-teacher editing, live publishing to pupils without a build, an authoring UI in the app.
- New starting databases or datasets authored through MCP (version 1.2 offers the existing library scenarios; `list_scenarios` says which). Custom datasets are a later extension.
- Free-form JavaScript or SQL checks written by the client beyond the existing check kinds (the query check still takes `referenceSql`, validated by running it).
- Several exercises per lesson (one lesson = one exercise, as asked), video, scripts in lesson HTML, question types other than the exercise.

### Anti-goals
- **Unsafe HTML.** Lesson HTML is data from a tool; it is sanitised **on write and again on render** (no scripts, event handlers, iframes, forms, external resources, `javascript:` URLs). Images only from the lesson assets folder or small `data:image/png|jpeg|gif|webp` URIs.
- **Wrong feedback from a bad criterion.** A lesson cannot be published unless validation passes (fails at start, passes with the model answer, and every check is well-formed). The top anti-goal of the product still applies: uncertain checks give "couldn't check", not a guess.
- **Losing pupils' progress** when content changes: progress is keyed by lesson id and kept even if the lesson text or version changes; a lesson whose exercise changed keeps the pupil's saved copy (existing rule in `newSession`).
- **Path tricks.** Tool inputs are ids/slugs and bytes, never file paths; the server never writes outside `content/` and `public/lesson-assets/`.

## 4. Approaches considered

| | Approach | Decision |
|---|---|---|
| A | Local stdio MCP server writing content files that the static site loads at build time (publish = commit + push) | **Chosen**: fits "no server, no logins", cheap, reviewable in git, works offline |
| B | Hosted HTTP MCP with a database and auth; the app reads content from an API | Rejected for now: needs hosting, auth and pupil/teacher separation (the logins phase); the store interface keeps the door open |
| C | MCP tools that edit TypeScript task files | Rejected: unsafe, hard to validate, couples content to code |

## 5. Decisions

### 5.1 Content model (JSON files)
- `content/units/<unitId>/unit.json`: `{ id, title, summary?, order, status: 'draft'|'published', revision }`.
- `content/units/<unitId>/lessons/<lessonId>.json`: `{ id, unitId, title, order, status, revision, bodyHtml, hints: string[], exercise: { start, successCriteria[] , example? } }`.
- `start`: `{ scenario: string; relationships: boolean; tables?: string[] /* keep only these */; savedQueries?: QueryDef[]; forms?: …; reports?: … }` resolved against the scenario registry into a `{ model, data }` snapshot, using the existing snapshot helpers.
- `successCriteria[i]`: `{ id, text, checks: Check[] }` (`checks` non-empty) or `{ id, text, selfCheck: true }` (a tick-box the pupil ticks; not counted for passing). Criterion pass = all its checks pass; lesson pass = all non-self criteria pass.
- `example`: the teacher's model answer, a `{ model, data }` workspace used only by `validate_lesson` (stored so validation can be re-run; never shown to pupils; stripped from the browser bundle).
- Ids are slugs generated from titles, unique within their parent, stable after creation. `revision` increments on every change; updates may pass `expectedRevision` to avoid overwriting a concurrent edit.
- Images: `public/lesson-assets/<hash>-<name>.<ext>` (png, jpeg, gif, webp; ≤ 1 MB each; ≤ 200 per repository). `add_image` returns `{ url: 'lesson-assets/…', html: '<img src="…" alt="…">' }`. HTML uses base-relative URLs, resolved with the site's base path.

### 5.2 Tools (names are part of the contract)
`list_scenarios`, `describe_check_kinds`, `list_units`, `get_unit`, `create_unit`, `update_unit`, `reorder_units`, `delete_unit`, `create_lesson`, `get_lesson`, `update_lesson` (title, bodyHtml, hints, expectedRevision), `reorder_lessons`, `delete_lesson`, `add_image`, `set_exercise_start`, `set_success_criteria`, `set_example_solution`, `validate_lesson`, `publish_lesson`, `unpublish_lesson`, `publish_unit`. Destructive tools require `confirm: true` and describe what will be deleted. Every tool returns structured results and specific error messages naming the field and the fix.

### 5.3 App integration
Lessons from published units are merged into the existing `TaskSet` after the built-in tasks, as TaskDefs compiled from lesson JSON (`instructions` = a plain-text rendering is NOT used: the sidebar shows the sanitised `bodyHtml`). Task ids are `lesson:<lessonId>`. The task-set `version` includes a content hash so changes are visible in exports, but progress for known ids is always kept. The sidebar groups tasks under unit headings (the built-in 19 are the unit "Guided practice"), shows the lesson body in a collapsible section, and shows success criteria as a checklist that ticks per criterion after Check. Lessons are looked up at build time with `import.meta.glob`; a lesson with invalid content is skipped with a console warning and listed in a dev-only banner, never crashing the app.

### 5.4 Safety and quality gates
`bodyHtml` passes `sanitizeLessonHtml` (allow-list: p, br, h2–h4, ul, ol, li, strong, em, u, code, pre, blockquote, table family, img, a (http/https/mailto only, `rel=noopener`), span/div with class only) before saving (tool errors if anything is removed, listing what) and again before rendering. Check shapes are validated by a runtime validator for every `Check` kind with messages naming the path (`checks[1].fields[0]`). `validate_lesson` also runs `referenceSql` against the scenario's visible and hidden datasets.

## 6. Left to the builder
Module layout, the exact slug rules, JSON formatting (stable key order, 2-space indent so git diffs are readable), test strategy, the README guide.
