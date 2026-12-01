# Access Simulator for iGCSE ICT Revision: Design

Date: 2026-12-01
Status: approved 2026-12-01

## 1. Intent

Pupils studying **Edexcel International GCSE ICT (4IT1)** have to build and query databases in the practical paper. Most centres use Microsoft Access for this, but pupils can't practise at home: Access is Windows-only, needs a licence, and won't run on Macs, iPads or Chromebooks. Teachers also mark practice `.accdb` files by hand, so feedback is slow.

This project is a **website that behaves like MS Access**, where pupils complete revision tasks from a sidebar and get **instant feedback** on their work. Their work is checked automatically by running it against a real database engine.

Success for the first version: a pupil on any laptop or Chromebook can open the site, work through about 15 tasks on one starter database, and get feedback that names their actual mistake. "Wrong answer" alone isn't enough; feedback should say something like "your two criteria are on separate rows, so Access treats them as OR".

## 2. Goals, non-goals, anti-goals

### Goals (v1)
- Tables: create, edit and delete tables in a **Design view** (field names, data types, field properties, primary key), and enter, edit and delete records in **Datasheet view**.
- Relationships: a **Relationships window** where pupils add tables, drag a field onto another to create a relationship, and set **Enforce Referential Integrity**.
- Queries: a **Query Design grid** (Field / Table / Sort / Show / Criteria / or rows, a Totals row, and calculated fields) that runs and shows results in a datasheet. Parameter queries are included.
- A **task sidebar** of about 15 tasks on one starter database, each with a **Check** button that gives specific feedback.
- Progress kept in the pupil's browser, with a reset per task and for everything.
- Data shapes that a later class and pupil management system can take over without a rewrite (see §9).

### Non-goals (v1)
- Logins, classes, a teacher dashboard or any server. These are planned for a later version.
- Forms and reports. These are also planned for later, and the design must leave room for them (navigation pane groups, object model).
- Macros, VBA, modules, action queries (update, append, delete, make-table), crosstab queries.
- Editing SQL directly. SQL view is **read-only** in v1.
- Importing or exporting real `.accdb` files.
- Tablets and phones. The target is a laptop or Chromebook with a mouse or trackpad, at 1280×720 or larger.
- A task-authoring UI. In v1, tasks are written as files by the teacher or developer.

### Anti-goals (failure even if it "works")
- **Feedback that is wrong.** Marking a correct answer as wrong, or passing a wrong one, destroys trust faster than having no checker at all. When the checker isn't sure, it should say so rather than guess.
- **Behaviour that differs from Access in ways that matter for the exam.** If pupils learn habits here that fail in real Access (for example, criteria syntax that only works here), the tool does harm.
- **A pixel copy of Microsoft's UI or branding.** It should feel like Access (same layout, same names for views and dialogs, same workflow) but without Microsoft logos, icons or the "Microsoft Access" name in the product.
- Tasks that don't read like exam questions.

## 3. Constraints
- Runs entirely in the browser. Hosted as a static site, with no backend in v1.
- Must work in current Chrome (including on Chromebooks), Edge, Safari and Firefox.
- No personal data collected or sent anywhere in v1.
- **Regional settings: UK** (decided by the teacher). The simulator behaves like Access on a Windows machine set to English (United Kingdom): dates shown and entered as dd/mm/yyyy; date literals in criteria such as `#01/02/2026#` read as 1 February 2026 (Access's own handling of literals that can only be valid one way, e.g. `#13/02/2026#`, should be copied); currency shown as £ with 2 decimal places; `.` as the decimal separator; `,` as the list separator in functions. Named formats (Short Date, Medium Date, Long Date, Currency) use their UK forms. This is fixed in v1, with no setting to change it. As in real Access, the read-only SQL view shows date literals in US order (`#2/1/2026#`), because Access SQL is always in US order whatever the regional settings.
- Exam alignment: the builder (or teacher) must check the feature list in §5 against the current 4IT1 specification and sample assessment materials. Anything there that's missing from §5 gets raised, not silently added.

## 4. Approaches considered

| | Approach | Trade-offs | Decision |
|---|---|---|---|
| **A** | React + TypeScript SPA, SQLite in the browser via **sql.js** (WebAssembly), our own Access-to-SQLite translator, checks run in the browser | Instant, works offline, free static hosting, SQLite is close to Access's SQL dialect. A determined pupil could find the answers in the bundle, which is acceptable for revision. | **Chosen** |
| B | Node server running each pupil's queries against Postgres | Answers stay hidden and it's closer to the future account system. But it adds latency, sandboxing for each pupil, hosting costs, and Postgres is further from Access syntax. Too much infrastructure for v1. | Rejected for v1. Revisit when logins arrive. |
| C | A pure-JavaScript SQL engine (AlaSQL) in the browser | Lighter, but weaker support for joins, grouping and dates. Edge cases would produce wrong feedback (an anti-goal). | Rejected |

When logins are added, approach A is to be reviewed. The likely change is moving the *checking* to the server so answers aren't shipped to the browser, while keeping the in-browser engine for running work.

## 5. What the pupil sees

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ [File] Home  Create  Database Tools                (simplified ribbon)        │
├──────────────┬──────────────────────────────────────────────┬────────────────┤
│ All Objects  │ [tblMembers ×] [qryLateLoans ×] [Relationships×]│ TASK 4 of 15   │
│ ▾ Tables     │                                              │ Add a field    │
│   tblBooks   │   (active document: Design view /            │ "Email" to     │
│   tblMembers │    Datasheet / Query grid / Relationships)   │ tblMembers…    │
│   tblLoans   │                                              │                │
│ ▾ Queries    │                                              │ [Check]        │
│   qryLate…   │                                              │ ✗ Field size   │
│              │                                              │  should be 50  │
│              │                                              │ [Hint] [Reset] │
└──────────────┴──────────────────────────────────────────────┴────────────────┘
```

- **Navigation pane** (left): objects grouped by type. Right-click menu for Open, Design View, Rename and Delete.
- **Documents** (centre): tabbed, like Access's tabbed documents mode.
- **Ribbon** (top): simplified. It shows only the commands v1 supports, with Access's names and positions (e.g. Create → Table Design, Create → Query Design, Database Tools → Relationships, Home → View switcher, Run on the query tab).
- **Task sidebar** (right): task list and progress, the current task's instructions, Check, Hint and Reset. It can be collapsed.

### 5.1 Tables
- **Data types:** Short Text, Long Text, Number (field sizes Byte, Integer, Long Integer, Single, Double), Currency, Date/Time, Yes/No, AutoNumber.
- **Field properties:** Field Size, Format (a subset of named formats for Date/Time, Number and Currency, plus `>` and `<` for text), Input Mask (characters `0 9 L ? A a & C > <` and literals), Default Value, Validation Rule, Validation Text, Required, Indexed (No / Yes duplicates OK / Yes no duplicates).
- **Lookup:** value-list lookups (a combo box in the datasheet) are in v1. Lookups based on another table are out unless the specification check (§3) says they're needed.
- **Primary key:** set or remove from the Design view toolbar or the row selector's right-click menu. Composite keys are allowed.
- **Saving a design** behaves like Access: a prompt for a name on first save, and warnings when a change would lose data (for example, shortening a field size or changing a type when existing data won't convert). Pupils can accept or cancel.
- **Datasheet:** add, edit and delete records, sort ascending or descending by column. Input masks, validation rules, Required and type checks are enforced **on leaving the field or record**, with Access-style messages (using the pupil's Validation Text if they set one). AutoNumber is filled in automatically.

### 5.2 Relationships
- Show Table dialog. Tables appear as field-list boxes that can be moved, with the primary key shown.
- Drag a field onto a field to open the **Edit Relationships** dialog: the matched fields, Enforce Referential Integrity, Cascade Update, Cascade Delete, and the relationship type it detects (One-to-One or One-to-Many).
- Lines are drawn with `1` and `∞` symbols when referential integrity is enforced.
- Access's errors are reproduced: mismatched data types, no unique index on the "one" side, and existing data that breaks referential integrity.
- Once enforced, the datasheet blocks orphan records and deletes on the "one" side (unless cascade is on), with Access-style messages.
- Relationship layout positions are saved.

### 5.3 Queries
- **Show Table**, then tables appear in the top pane. Joins come from relationships automatically, or are drawn in the query. v1 supports inner joins only. Join properties (outer joins) are out.
- **Grid rows:** Field, Table, Total (when switched on), Sort, Show, Criteria, or, plus further or rows.
- **Calculated fields** like `Total: [Price]*[Quantity]`, with `+ - * /`, `&` for joining text, brackets, and the functions `Year`, `Month`, `Day`, `Date()`, `Now()`, `Round`, `UCase`, `LCase`, `Left`, `Right`, `Len` and `IIf`.
- **Totals:** Group By, Sum, Avg, Count, Min, Max, Where.
- **Criteria (the Access criteria language):** `=`, `<>`, `<`, `>`, `<=`, `>=`, `Between … And …`, `Like` with `*`, `?`, `#` and `[ ]` wildcards, `Not`, `Is Null`, `Is Not Null`, `In (…)`, `And`, `Or`, text literals in quotes, date literals in `#…#`, `True`/`False`/`Yes`/`No`, and field references in `[…]`. Like Access, a plain value typed into a criteria cell is treated as `= value`, and Access's auto-correction is copied (for example, `smith` becomes `"smith"`, and a bare `S*` becomes `Like "S*"`).
- **Parameter queries:** a `[Prompt text]` that doesn't match a field opens an "Enter Parameter Value" dialog when the query runs.
- **Run** shows the results in a datasheet. **SQL view** shows the Access-style SQL the grid represents, read-only.
- Queries are saved, appear in the navigation pane, and can be used as the source for other queries.
- Errors use Access-style messages: "Data type mismatch in criteria expression", undefined function, unknown field (which then triggers a parameter prompt, as in Access).

## 6. Architecture

```
src/
  model/        Access-level object model (source of truth)
  engine/       sql.js wrapper: builds and syncs SQLite from the model, runs SQL
  dialect/      Access criteria/expression parser → AST → SQLite SQL; AST → Access SQL for SQL view
  ui/           navigation pane, ribbon, Design view, Datasheet, Relationships, Query grid, dialogs
  tasks/        task definitions, check runner, misconception detectors
  storage/      IndexedDB persistence, export/import of progress
```

**The model is the source of truth, not SQLite.** SQLite can't represent Access field properties (input masks, Validation Text, formats, Currency, Yes/No display, AutoNumber behaviour). The app holds a typed Access model (`Database → Tables → Fields + properties, Relationships, Queries (stored as the grid's state, not as SQL)`) and creates or updates the SQLite schema from it. Rules SQLite can't enforce the way Access does, such as validation rules, input masks and Required with Access semantics, are enforced in the app's data-entry layer.

**The dialect layer is the riskiest part** and gets the most tests. It parses Access expressions into a syntax tree, then produces:
1. SQLite SQL to run, handling date literals (dates stored as ISO text), `Like` wildcard translation, case-insensitive text comparison as in Access, Yes/No as 0 and -1 shown as Yes/No, and `IIf` → `CASE`.
2. Access-style SQL for SQL view.

A test suite of criteria and expressions should capture known Access results, ideally checked against real Access by the teacher for a sample of cases.

**Saved query grid state, not SQL,** so the checker can inspect structure (which fields, sort order, criteria rows) as well as results.

## 7. Tasks and checking

### 7.1 Starter database and task set
One scenario, a **school library** (my proposal, which the teacher can swap): `tblBooks`, `tblMembers`, `tblLoans`. It ships with a **visible dataset** (about 30–60 rows per table) and a **hidden dataset** with the same schema but different data, chosen to catch answers that only work by coincidence. The hidden data should include edge cases such as boundary values, nulls, and case variations.

Task set outline (about 15 tasks, increasing difficulty; final wording by the teacher in exam style):
1. Open tblBooks and sort by title
2. Set a primary key
3. Add a field with a given type and field size
4. Add a validation rule with validation text
5. Add an input mask
6. Set a value-list lookup
7. Create a new table from a specification
8. Enter records that satisfy the rules
9. Create a one-to-many relationship with referential integrity
10. Query with a single criterion
11. Query with AND criteria, sorted
12. Query with OR criteria
13. Query with wildcards and date ranges
14. Query with a calculated field
15. Totals query and parameter query

**Tasks are independent, for targeted practice** (decided by the teacher). Every task has its own **starting snapshot** of the library database, set up exactly as that task needs, and a pupil can open any task in any order without doing the others first. The numbering is a suggested route from easier to harder, not a requirement.

- Each task keeps **its own saved copy** of the pupil's work. Moving between tasks never carries changes across.
- "Reset task" puts that task's copy back to its starting snapshot.
- Task authors build each snapshot from the shared scenario, e.g. the relationship task starts with tables that already have primary keys and data, and the query tasks start with the relationships already in place.

### 7.2 Task definition format
Tasks are data files (JSON or TypeScript objects) containing: `id`, `title`, `instructions` (markdown), `startSnapshot`, `checks[]`, `hints[]` (shown one at a time) and `reference` (for queries, the reference grid or SQL).

### 7.3 Check types
- **Schema checks:** table exists, field exists with type, size and properties, primary key, index, lookup values. Validation rules are checked **by behaviour, not text**: a list of values that should pass or fail is tested against the pupil's rule, so `>0` and `>=1` both pass for an integer field.
- **Data checks:** a record exists or matches, a record count, no invalid data.
- **Relationship checks:** exists between the given fields, referential integrity on, type One-to-Many.
- **Query checks:**
  - **Result equivalence:** the pupil's query is run against both the visible **and the hidden** dataset and compared with the reference query. Rules: column count and order must match when the task says so, values compared with type awareness (dates, currency to 2 decimal places, Yes/No), row order compared only when the task asks for a sort.
  - **Structure checks** where the task requires them: query saved with the given name, specific fields shown, sorted by field X, a calculated field named Y, a parameter prompt present.
- **Parameter queries** are checked by running them with preset parameter values from the task definition.

### 7.3a How query checks run (my call)
Query checks **never run against the pupil's live database**. For each query check, the checker builds a fresh, throwaway SQLite database from the task's **reference schema** (the expected database structure at that point in the task set, stored in the task definition), loads it with the canonical **visible** dataset, and compiles the pupil's saved query grid against it. It then repeats this with the **hidden** dataset. The reference query runs on the same two databases.

- So pupil edits to data (adding or deleting records in earlier tasks) can't make a correct query look wrong.
- If the pupil's query refers to a table or field that isn't in the reference schema (for example, they renamed a field), the check reports that specifically ("Your query uses [Surname], but the table has no field with that name. Check your table design matches the task.") and does **not** compare results.
- If the pupil's query fails to compile or run on the reference database for any other reason, the checker reports "couldn't check this query" with the error, rather than marking it wrong.
- Fields that the reference schema adds beyond the starter tables get values in both datasets. Task authors supply them as part of the dataset files.

### 7.4 Feedback
- A **Check** button, not live marking. Pupils decide when to submit, as they would in an exam. Results list each check as ✓ or ✗ with a plain-English message.
- **Misconception detectors** run when a query check fails and give a specific reason. v1 set:
  - criteria on separate or rows when they should be on one row (and the reverse)
  - `Like` with no wildcard, or a wildcard with no `Like` in a way that changes meaning
  - a table added to a query with no join (giving every combination of rows)
  - a text comparison on a numeric or date field, or a number in quotes
  - a sort missing, on the wrong field, or in the wrong direction
  - Show unticked on a needed field, or an extra field shown
  - `>` vs `>=` boundary errors (spotted with the hidden dataset)
  - results that are correct on the visible data but wrong on the hidden data ("your query only works for this data")
- When no detector matches, the fallback message describes the difference: "Your query returned 12 rows, the expected answer has 9. Check your criteria."
- **Hints** are written by the task author and revealed one at a time.

## 8. Persistence
- Each task's working copy (model + data + query grids) and the overall task progress are saved to **IndexedDB** automatically on each change, keyed by task.
- "Reset task" (back to that task's starting snapshot) and "Reset everything" (all tasks and progress) are available, with a confirmation.
- **Export / import progress** as a JSON file, so a pupil can move between devices without logins.
- If storage is unavailable (private browsing), the app still works with an on-screen warning that progress won't be saved.

## 9. Preparing for accounts (not built in v1)
- Every Check press records an **attempt event**: `{taskSetId, taskId, timestamp, passed, failedCheckIds[], misconceptionIds[]}`. In v1 these go into IndexedDB and the export file. Later, they go to a server unchanged.
- Task sets have stable IDs and versions, so later results can be attributed correctly.
- The future teacher view (class progress, common mistakes) is designed around these events.

## 10. Testing
- **Dialect layer:** extensive unit tests of expression → SQLite SQL → result, including dates, wildcards, null handling and case sensitivity.
- **Checks:** for each task, at least one known-correct answer that must pass, and several known-wrong answers that must fail with the expected misconception. These are written as fixture model states.
- **UI:** end-to-end tests for each main workflow (design a table, create a relationship, build and run a query, complete a task).

## 11. Content: who writes what
Decided by the teacher: **the builder drafts all content and the teacher reviews it.** That covers:
- the 15 task instructions in Edexcel exam style, with hints
- each task's starting snapshot and reference answer
- the visible dataset and the hidden dataset (including the edge cases in §7.1)
- the known-correct and known-wrong fixture answers for each task (§10)

Content goes to the teacher for review in batches, before the task-and-checker work for that batch is finished.

**Checking against real Access (my call):** the builder also gives the teacher a short list of sample criteria, expressions and queries, each with the result the simulator gives. The teacher checks them in real Access where possible, and any confirmed results become tests. Until a behaviour is confirmed, the simulator is conservative: it copies only the Access auto-corrections the builder is confident of, and the checker says "couldn't check" rather than guessing.

## 12. Decided vs left to the builder

**Decided:** approach A (React + TypeScript + sql.js, static site); the v1 feature list in §5; model-as-source-of-truth; behaviour-based validation-rule checks; visible + hidden datasets; Check button with misconception detectors; IndexedDB + JSON export; attempt-event format; no logins, forms or reports in v1.

**Teacher decisions:** standalone site; no logins in v1; independent tasks; UK regional settings; builder drafts content, teacher reviews.

**My calls (open to correction):** school-library scenario; read-only SQL view; inner joins only; value-list lookups only; desktop/Chromebook only; tasks as code files; Check button rather than live marking; query checks on a fresh reference database (§7.3a); Access test list for the teacher (§11).

**Left to the builder:** build tool (Vite is the obvious choice), state management, component and grid libraries, styling approach, exact visual design (Access-like layout and feel without Microsoft assets), hosting provider, and the internal design of the parser.
