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

Not built yet: the task sidebar's content, saving work between visits, and the task checks in
the interface.

## Commands

- `npm run dev` starts the development server (http://localhost:5173).
- `npm test` runs the unit and component test suite.
- `npm run e2e` runs the end-to-end workflows in a real browser (Chromium, 1280×720). It starts
  the development server itself. The first time, install the browser with
  `npx playwright install chromium`.
- `SCREENSHOTS=1 npm run e2e -- screenshots` refreshes the review screenshots in
  `docs/superpowers/screenshots`.

In development builds the address can choose the starting database:
`http://localhost:5173/?start=library-norelationships` opens the library with no relationships
(used by the end-to-end tests). Production builds always open the starter library.
