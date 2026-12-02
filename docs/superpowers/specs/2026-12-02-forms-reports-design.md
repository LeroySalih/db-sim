# Forms and Reports: Design Addendum (version 1.1)

Date: 2026-12-02
Status: approved by the teacher's standing instruction ("do not wait for my approval; getting a version running matters more"). Every decision below is the builder's call, open to correction. It extends `2026-12-01-access-simulator-design.md`; where the two differ, this file wins for forms and reports.

## 1. Intent

The first release covers tables, relationships and queries. The teacher asked for the next phase: **forms and reports**, so pupils can revise the rest of the database part of Edexcel iGCSE ICT (4IT1) practical work. The builder could not read the 4IT1 specification, so the feature list in §3 is a reasoned guess and goes on the teacher's "check against the specification" list (as spec §3 requires).

Success: a pupil can (a) build a form with the Form Wizard or by hand, enter and edit records in it; (b) build a report that groups, sorts and totals, view it as a print preview, and print it; (c) complete new tasks that check their forms and reports, with feedback in the same style as the first 15 tasks.

## 2. Goals, non-goals, anti-goals

### Goals
- **Forms:** Form Wizard (choose source, fields, layout Columnar or Tabular, title); quick Form (one click from a selected table or query); blank Form Design; **Form View** for data entry (record navigation, new, edit, delete, same validation and messages as the datasheet); **Design View** (field list, toolbox, drag/resize controls, property sheet).
- **Reports:** Report Wizard (source, fields, up to two grouping levels, up to two sort fields, summary Sum/Avg/Min/Max/Count on numeric fields, layout Stepped or Block, orientation, title); quick Report; blank Report Design; **Print Preview** (A4 pages, page navigation, zoom, Print); **Design View** (bands, field list, toolbox, property sheet, **Group, Sort, and Total** pane).
- Calculated controls: `=[Price]*[Quantity]`, `=Sum([Price])`, `=Count(*)`, `=Avg(...)`, `=Min(...)`, `=Max(...)`, `=Now()`, `=Date()`, `="Page " & [Page] & " of " & [Pages]`, using the existing expression dialect.
- Forms and reports are saved with the work (the same autosave, export and import), appear in the navigation pane under **Forms** and **Reports**, and survive renames of their source.
- Forms and reports are checkable: new check kinds and four new tasks (16–19).

### Non-goals (version 1.1)
- Subforms and subreports, charts, images, option groups, tab controls, command buttons and macros, VBA, `On Click` events, conditional formatting, mailing labels, Layout View, Datasheet view of a form, Justified layout, report grouping on date intervals, more than two group levels, page break controls, report `Running Sum`, snaking columns.
- Exact page layout of real Access. The preview is a faithful approximation on A4 with fixed margins; pagination rules are simplified (§5.3).
- Forms on queries are **read-only** (Access allows editing some queries; the simulator does not).

### Anti-goals
- A report or form that looks right but whose numbers differ from the engine's truth (a wrong total is worse than a missing one). Totals come from the same SQL engine as queries.
- Habits that fail in real Access (names, expression syntax, section names). Use Access's names: Report Header, Page Header, Group Header, Detail, Group Footer, Page Footer, Report Footer; Control Source; Record Source; Caption; Format.
- Microsoft names, logos, icons or the Office look.

## 3. Feature list and exam alignment (to check against the 4IT1 specification)

Assumed practical skills: create a data entry form with given fields in a given order and a title; use a combo box or lookup; add a heading/label; change font size, bold, alignment; use the form to add a record. Create a report from a table or query; group by a field; sort; add totals (Sum, Count, Average) at group and report level; add header/footer text, date and page number; choose landscape or portrait; make columns fit the page; show a name in the report header. If the specification lists anything outside this, the teacher says so and it is added.

## 4. Approaches considered

| | Approach | Decision |
|---|---|---|
| A | Store forms and reports as typed definitions in the model (like queries); render with React; evaluate expressions with the existing SQL engine; print through the browser | **Chosen**: consistent with "the model is the source of truth", checkable by the same machinery, small |
| B | Store HTML/CSS and let pupils edit it | Rejected: not Access, not checkable |
| C | A generic canvas/graphics library | Rejected: new dependency, little gain |

## 5. Decisions

### 5.1 Model (addition to `DatabaseModel`)
`forms: FormDef[]` and `reports: ReportDef[]`, both **optional** in stored data (older saved work loads with `[]`). A form or report has a unique name across all objects (tables, queries, forms, reports), like other objects.
- **Controls** have an id, kind, name, bounds `{x,y,w,h}` in pixels (96 per inch), caption (labels), **control source** (a field name, or `=expression`), style `{bold, italic, fontSize, align, format}`.
- **Form kinds:** label, text box, check box, combo box (value list: from the field's lookup values, or the control's own list). A form has Form Header, Detail and Form Footer sections with heights, and `defaultView: 'single' | 'continuous'` (Columnar → single, Tabular → continuous).
- **Report:** `source`, `groups[]` (field, sort direction, header on/off, footer on/off, max two), `sort[]` (field, direction, max two after groups), bands (Report Header, Page Header, Group Header n, Detail, Group Footer n, Page Footer, Report Footer; each with height and controls), `page: { orientation }`. Control kinds: label, text box, line.
- Record source is a table or a saved query. A query with parameters asks for them (the existing Enter Parameter Value dialog) when a form opens or a report previews.

### 5.2 Expressions
The existing dialect is reused. New for forms/reports: the aggregate functions `Sum`, `Avg`, `Count` (including `Count(*)`), `Min`, `Max` are allowed **only in report controls, and in form header/footer controls**; `[Page]` and `[Pages]` only in Page Header/Footer. Evaluation: per-record expressions run in SQL against the record source; aggregates run over the group's rows (or the whole source for the report footer). Results are formatted with the control's `format` (the named formats of `src/format/display.ts`).

### 5.3 Preview and pagination
A4 at 96 dpi: portrait 794×1123, landscape 1123×794, 48px margins. Page Header and Page Footer repeat on every page; Report Header on the first page only; Report Footer after the last detail row. A group header is never left alone at the bottom of a page (it moves with its first row). Controls wider than the page are **reported to the pupil** in Design view and Print Preview ("This report is wider than the page"), because fitting width is an exam skill. Print uses `window.print()` with a print stylesheet that shows only the preview pages and `@page` size.

### 5.4 Wizards
Wizards generate the same definitions the design view edits (no hidden state): the tests assert the generated definitions. Form Wizard places a label and text box per field (Columnar: label left, box right, 32px row pitch (decided in Plan 4 Task 4); Tabular: labels in the header, boxes in one detail row). Report Wizard places labels in the Page Header (Stepped) or beside values (Block), group header/footer controls, summaries in footers, a title in the Report Header, and picks column widths from the field type.

### 5.5 Tasks and checks
New check kinds: `form` (exists with name pattern or any name, source, bound fields present and in order, control kinds, caption text, default view, record count after entry) and `report` (source, group field, sort fields, aggregate in a named band, title text in Report Header, orientation, no control wider than the page). Reports are also checked by **result**: the preview model's totals must equal the reference totals on the visible and hidden datasets, so a hard-typed number fails (anti-goal). Tasks 16–19: Form Wizard, form with combo box and formatting, grouped report with totals, sorted report with calculated field and header. Content is drafted by the builder and reviewed by the teacher, as before.

### 5.6 Navigation, ribbon, shell
Navigation pane groups: Tables, Queries, Forms, Reports. Create tab: Table Design, Query Design; **Form, Form Design, Form Wizard; Report, Report Design, Report Wizard**. Documents: `form` (views `design`, `form`), `report` (views `design`, `preview`). Close prompts, rename/delete-while-open rules, drafts, error boundaries and active-doc gating follow the existing shell contract (`src/ui/viewHost.tsx`).

## 6. Left to the builder
Exact pixel sizes, styling, ids of controls, internal module layout, the pagination algorithm details within §5.3, choice of sample tasks.
