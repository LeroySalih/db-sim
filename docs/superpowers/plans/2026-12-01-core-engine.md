# Access Simulator: Core Engine Implementation Plan (Plan 1 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the headless core of the Access simulator: the Access object model, SQLite-in-the-browser engine, Access expression/criteria language, query-grid compiler, data validation, and the task checker with misconception detection. Everything is fully unit-tested, with no UI.

**Architecture:** A typed Access model (`src/model`) is the source of truth. It generates a SQLite schema that runs in sql.js (`src/engine`), with Access functions registered as custom SQL functions. Access expressions are parsed into a syntax tree (`src/dialect`) and emitted as SQLite SQL (to run) or Access SQL (for SQL view). Query grids (`src/query`) compile through the dialect layer. Checks (`src/checks`) build throwaway reference databases, compare results, and run mutation-based misconception detectors.

**Tech Stack:** TypeScript (strict), Vite 8 + React (scaffold only; UI comes in Plan 2), Vitest 5, sql.js 1.17 (SQLite WASM), Node 22 for tests.

**Spec:** `docs/superpowers/specs/2026-12-01-access-simulator-design.md`

**Later plans:** Plan 2: screens (nav pane, ribbon, Design view, Datasheet, Relationships window, Query grid, dialogs, design-change data migration, display formatting). Plan 3: task sidebar, IndexedDB persistence and export, 15 tasks + datasets + Access test list.

## Global Constraints

- Runs entirely in the browser; no backend. Core modules must not import React or DOM APIs (they run under Vitest in Node).
- Regional settings fixed to **UK**: dates entered/read as dd/mm/yyyy; `#01/02/2026#` in criteria = 1 February 2026; a literal only valid one way (e.g. `#02/13/2026#`) is read the way that is valid (13 February 2026); £ currency, 2 dp; `.` decimal separator; `,` list separator.
- **Access SQL view shows date literals in US order** (`#2/1/2026#` for 1 Feb 2026).
- Storage conventions in SQLite: Date/Time → ISO text `YYYY-MM-DD` or `YYYY-MM-DD HH:MM:SS`; Yes/No → integer `-1`/`0`; Currency → REAL; AutoNumber → `INTEGER PRIMARY KEY AUTOINCREMENT` when sole PK, else INTEGER with app-assigned value.
- Text comparison is **case-insensitive** (Access behaviour): Short/Long Text columns use `COLLATE NOCASE`; `Like` is case-insensitive.
- Wrong feedback is the top anti-goal: when the checker cannot be sure, it returns status `'unsure'` with the reason, never `'fail'`.
- Error message wording copies Access exactly where listed in this plan (exact strings in test assertions).
- No Microsoft branding or assets anywhere.

## Review Focus

1. **Null values**: criteria against nulls, `Is Null`, nulls in sort order (Access sorts nulls first ascending), nulls in result comparison. Expect Access behaviour. Test: Task 6 `nulls sort first ascending`, Task 9 `null equals null in result comparison`.
2. **Case in text**: `= "smith"` must match `Smith`; `Like "s*"` matches `Smith`. Test: Task 3 `text comparison is case-insensitive`, Task 5 `like is case-insensitive`.
3. **Impossible or partial dates**: `#31/02/2026#`, two-digit years, date/time values with a time part compared against a date literal. Test: Task 2 `rejects 31/02/2026`, `two-digit year pivot`, Task 6 `datetime with time excluded by <= date literal`.
4. **Empty or degenerate grids**: no shown fields, all criteria blank, a table with no columns used. Expect Access's "Query must have at least one destination field." Test: Task 6 `no shown fields error`.
5. **Pupil query not matching the reference schema** (renamed field, missing table): status `'unsure'`, specific message, no result comparison. Test: Task 9 `unknown field gives unsure`.

---

## File structure

```
access-sim/
  package.json, vite.config.ts, vitest.config.ts, tsconfig*.json   (scaffold)
  src/model/types.ts          Access object model types
  src/model/dates.ts          UK date parsing/formatting to ISO
  src/model/storage.ts        value ↔ SQLite storage conversion, DDL generation
  src/engine/sql.ts           sql.js loader (browser + node)
  src/engine/functions.ts     Access functions registered as SQLite UDFs
  src/engine/database.ts      AccessDb: build from model + dataset, exec
  src/dialect/ast.ts          expression AST types
  src/dialect/lexer.ts        tokens
  src/dialect/parser.ts       expressions + criteria cells → AST
  src/dialect/autocorrect.ts  Access criteria-cell auto-correction
  src/dialect/toSqlite.ts     AST → SQLite SQL (with type checks)
  src/dialect/toAccessSql.ts  AST → Access SQL text
  src/query/compile.ts        QueryDef → CompiledQuery
  src/query/run.ts            run a compiled query with parameter values
  src/validation/value.ts     typed input → stored value, with all field rules
  src/validation/inputMask.ts input mask matching
  src/validation/relationship.ts  relationship creation checks
  src/checks/types.ts         Check, CheckResult types
  src/checks/compare.ts       result-set comparison
  src/checks/schemaChecks.ts  table/field/key/data/relationship checks
  src/checks/queryChecks.ts   query result + structure checks
  src/checks/misconceptions.ts  mutation-based detectors
  src/checks/runChecks.ts     runs a task's checks
  tests/fixtures/library.ts   small library model + visible/hidden datasets for tests
  tests/**                    mirrors src/
```

---

### Task 1: Project scaffold and sql.js loading

**Files:**
- Create: project via Vite `react-ts` template in `/Users/leroysalih/nodejs/access-sim` (keep existing `docs/`)
- Create: `vitest.config.ts`, `src/engine/sql.ts`, `tests/engine/sql.test.ts`, `.gitignore`

**Interfaces:**
- Produces: `loadSql(): Promise<SqlJsStatic>`. Memoised; in Node it locates `node_modules/sql.js/dist/sql-wasm.wasm`, in the browser it uses the Vite-imported asset URL (`sql.js/dist/sql-wasm.wasm?url`).

- [ ] **Step 1:** `git init`; scaffold with `npm create vite@latest tmp-scaffold -- --template react-ts`, move its contents into the project root, delete `tmp-scaffold`; `npm install`; `npm install sql.js`; `npm install -D vitest @types/sql.js`. Add `"test": "vitest run"` to scripts. Set `tsconfig` `strict: true`. `vitest.config.ts`: `environment: 'node'`, `include: ['tests/**/*.test.ts']`.
- [ ] **Step 2: Write the failing test** `tests/engine/sql.test.ts`:
```ts
test('loads sql.js and runs a query', async () => {
  const SQL = await loadSql();
  const db = new SQL.Database();
  expect(db.exec('select 1+1 as x')[0].values).toEqual([[2]]);
});
test('loadSql is memoised', async () => {
  expect(await loadSql()).toBe(await loadSql());
});
```
- [ ] **Step 3:** Run `npm test`. Expected: FAIL (module not found).
- [ ] **Step 4:** Implement `src/engine/sql.ts` (detect Node via `typeof window === 'undefined'`).
- [ ] **Step 5:** Run `npm test` → PASS. Run `npm run build` → succeeds.
- [ ] **Step 6:** Commit `chore: scaffold project with sql.js loader`.

---

### Task 2: Model types, UK dates, storage conversion, DDL

**Files:**
- Create: `src/model/types.ts`, `src/model/dates.ts`, `src/model/storage.ts`, `tests/fixtures/library.ts`
- Test: `tests/model/dates.test.ts`, `tests/model/storage.test.ts`

**Interfaces:**
- Produces (`types.ts`):
```ts
type DataType = 'ShortText'|'LongText'|'Number'|'Currency'|'DateTime'|'YesNo'|'AutoNumber';
type NumberSize = 'Byte'|'Integer'|'LongInteger'|'Single'|'Double';
type Indexed = 'No'|'YesDuplicates'|'YesNoDuplicates';
interface Field { name: string; type: DataType; fieldSize?: number | NumberSize; // number for text length (default 255)
  format?: string; inputMask?: string; defaultValue?: string; validationRule?: string;
  validationText?: string; required?: boolean; indexed?: Indexed; lookupValues?: string[]; }
interface Table { name: string; fields: Field[]; primaryKey: string[]; }
interface Relationship { id: string; oneTable: string; oneField: string; manyTable: string; manyField: string;
  enforceIntegrity: boolean; cascadeUpdate: boolean; cascadeDelete: boolean; }
type SortDir = 'asc'|'desc';
type TotalKind = 'GroupBy'|'Sum'|'Avg'|'Count'|'Min'|'Max'|'Where';
interface GridColumn { field: string; table?: string; total?: TotalKind; sort?: SortDir; show: boolean; criteria: string[]; }
interface QueryDef { name: string; sources: string[]; joins: { leftTable: string; leftField: string; rightTable: string; rightField: string }[];
  columns: GridColumn[]; totals: boolean; }
interface DatabaseModel { tables: Table[]; relationships: Relationship[]; queries: QueryDef[]; }
type CellValue = string | number | boolean | null;      // app-level: dates as ISO strings, Yes/No as boolean
type Dataset = Record<string, Record<string, CellValue>[]>;
```
`GridColumn.criteria[0]` is the Criteria row; `[1..]` are the "or" rows. `field` holds a field name, `*`, or a calculated expression `Alias: expr`. `QueryDef.sources` holds table or saved-query names.
- Produces (`dates.ts`):
  `parseUkDate(text: string): string | null` → ISO date or date-time, or null if invalid. Accepts `d/m/yyyy`, `dd/mm/yy`, an optional ` hh:mm[:ss]`, and ISO `yyyy-mm-dd`. Day/month order as in Global Constraints. Two-digit years: `00–29 → 20xx`, `30–99 → 19xx`.
  `isoToUsLiteral(iso: string): string` → `#2/1/2026#` form.
- Produces (`storage.ts`):
  `toStorage(field: Field, v: CellValue): string|number|null`, `fromStorage(field: Field, v: unknown): CellValue`, `tableDdl(t: Table, rels: Relationship[]): string`.

- [ ] **Step 1: Write the failing tests:**
```ts
// dates.test.ts
expect(parseUkDate('01/02/2026')).toBe('2026-02-01');
expect(parseUkDate('02/13/2026')).toBe('2026-02-13');        // only valid as m/d
expect(parseUkDate('31/02/2026')).toBeNull();                  // 'rejects 31/02/2026'
expect(parseUkDate('1/2/29')).toBe('2029-02-01');              // 'two-digit year pivot'
expect(parseUkDate('1/2/30')).toBe('1930-02-01');
expect(parseUkDate('01/02/2026 14:30')).toBe('2026-02-01 14:30:00');
expect(parseUkDate('2026-02-01')).toBe('2026-02-01');
expect(isoToUsLiteral('2026-02-01')).toBe('#2/1/2026#');
// storage.test.ts
expect(toStorage(yesNoField, true)).toBe(-1);
expect(fromStorage(yesNoField, 0)).toBe(false);
expect(tableDdl(members, [])).toContain('"Surname" TEXT COLLATE NOCASE');
expect(tableDdl(loans, [rel /* enforceIntegrity, cascadeDelete */])).toMatch(/REFERENCES "tblMembers"\("MemberID"\) ON DELETE CASCADE/);
expect(tableDdl(loans, [{ ...rel, enforceIntegrity: false }])).not.toContain('REFERENCES');
```
- [ ] **Step 2:** Run `npm test` → FAIL.
- [ ] **Step 3:** Write `tests/fixtures/library.ts` exporting `libraryModel: DatabaseModel` (tblBooks: BookID AutoNumber PK, Title, Author, Genre ShortText, Price Currency, Published DateTime, InStock YesNo; tblMembers: MemberID AutoNumber PK, FirstName, Surname, Year Number Integer, Email; tblLoans: LoanID AutoNumber PK, BookID, MemberID Number LongInteger, LoanDate, DueDate DateTime, Returned YesNo; relationships Books 1–∞ Loans and Members 1–∞ Loans with integrity), `visibleData: Dataset` (about 10 rows per table, including one null Email, a mixed-case surname, and a loan date with a time part) and `hiddenData: Dataset` (different rows with boundary values). Test-only; the real content comes in Plan 3.
- [ ] **Step 4:** Implement `dates.ts`, `types.ts`, `storage.ts`. SQLite types: ShortText/LongText → `TEXT COLLATE NOCASE`; Number/AutoNumber → `INTEGER` (Byte/Integer/LongInteger) or `REAL` (Single/Double); Currency → `REAL`; DateTime → `TEXT`; YesNo → `INTEGER`. Primary key → `PRIMARY KEY(...)`. `indexed: 'YesNoDuplicates'` → a `UNIQUE` constraint on that column (test: `expect(tableDdl(withUniqueEmail, [])).toMatch(/UNIQUE\("Email"\)/)`). FKs only when `enforceIntegrity`, with `ON UPDATE CASCADE`/`ON DELETE CASCADE` per flags.
- [ ] **Step 5:** Run `npm test` → PASS.
- [ ] **Step 6:** Commit `feat: access model types, UK dates, storage and DDL`.

---

### Task 3: Engine: AccessDb with Access functions

**Files:**
- Create: `src/engine/functions.ts`, `src/engine/database.ts`
- Test: `tests/engine/database.test.ts`, `tests/engine/functions.test.ts`

**Interfaces:**
- Consumes: `loadSql`, model types, `toStorage`, `fromStorage`, `tableDdl`.
- Produces:
```ts
interface ResultSet { columns: string[]; rows: CellValue[][]; }
class AccessDb {
  static async create(model: DatabaseModel, data: Dataset): Promise<AccessDb>;
  exec(sql: string, params?: (string|number|null)[]): ResultSet;   // raw storage values
  insert(table: string, row: Record<string, CellValue>): void;     // throws SqlError
  close(): void;
}
class SqlError extends Error { code: 'constraint_fk'|'constraint_unique'|'constraint_notnull'|'syntax'|'other'; }
```
- Registered UDFs (names fixed, used by `toSqlite`): `ACC_LIKE(value, pattern)` (Access wildcards `* ? # [abc] [!abc] [a-z]`, case-insensitive; null value → null); `ACC_YEAR`, `ACC_MONTH`, `ACC_DAY` (ISO text in); `ACC_DATE()` (today ISO); `ACC_NOW()`; `ACC_ROUND(x, n)` (**banker's rounding**, as Access does); `ACC_UCASE`, `ACC_LCASE`, `ACC_LEFT`, `ACC_RIGHT`, `ACC_LEN`.
- `create` runs `PRAGMA foreign_keys = ON`, creates tables in an order that respects FKs, and inserts the dataset through `toStorage`.

- [ ] **Step 1: Write the failing tests:**
```ts
test('builds library db and counts rows', ...)  // exec('select count(*) from "tblBooks"') equals visibleData length
test('text comparison is case-insensitive', ...) // where "Surname" = 'smith' finds 'Smith'
test('enforced relationship blocks orphan loan', ...) // insert loan with MemberID 999 throws SqlError code 'constraint_fk'
test('ACC_LIKE', () => {
  expect(like('Smith','s*')).toBe(1); expect(like('Ann','?nn')).toBe(1);
  expect(like('A1','A#')).toBe(1); expect(like('Bob','[!A]*')).toBe(1); expect(like('Bob','[A-C]ob')).toBe(1);
  expect(like(null,'*')).toBeNull();
});
test('ACC_ROUND uses bankers rounding', () => { expect(round(2.5,0)).toBe(2); expect(round(3.5,0)).toBe(4); expect(round(1.005*100,0)).toBe(100); });
```
(`like`/`round` are helpers running `select ACC_LIKE(?,?)` through `exec`.)
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `functions.ts` (`registerAccessFunctions(db: Database): void`) and `database.ts`. Map sqlite error text to `SqlError.code`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: sqlite engine with access functions`.

---

### Task 4: Dialect lexer and parser

**Files:**
- Create: `src/dialect/ast.ts`, `src/dialect/lexer.ts`, `src/dialect/parser.ts`
- Test: `tests/dialect/parser.test.ts`

**Interfaces:**
- Produces (`ast.ts`):
```ts
type Expr =
 | { k: 'num'; v: number } | { k: 'str'; v: string } | { k: 'date'; iso: string } | { k: 'bool'; v: boolean } | { k: 'null' }
 | { k: 'ref'; table?: string; name: string }          // [Field] or [Table].[Field] or bare identifier
 | { k: 'subject' }                                    // the implicit field in a criteria cell
 | { k: 'unary'; op: '-'|'Not'; e: Expr }
 | { k: 'bin'; op: '+'|'-'|'*'|'/'|'&'|'='|'<>'|'<'|'>'|'<='|'>='|'And'|'Or'; l: Expr; r: Expr }
 | { k: 'like'; e: Expr; pattern: Expr; not: boolean }
 | { k: 'between'; e: Expr; lo: Expr; hi: Expr; not: boolean }
 | { k: 'in'; e: Expr; list: Expr[]; not: boolean }
 | { k: 'isnull'; e: Expr; not: boolean }
 | { k: 'call'; name: string; args: Expr[] };
class ParseError extends Error { pos: number }
```
- Produces (`parser.ts`): `parseExpression(text: string): Expr` (calculated fields, validation rules after autocorrect) and `parseCriteria(text: string): Expr` (a criteria cell: a leading operator or `Like`/`Between`/`In`/`Is`/`Not` applies to `{k:'subject'}`, and `And`/`Or` between such clauses each get their own subject, e.g. `>5 And <10`).
- Keywords are case-insensitive. Strings use `"..."` or `'...'` with doubled-quote escaping. Date literals `#...#` go through `parseUkDate`; an invalid date throws `ParseError`. Precedence (low→high): Or, And, Not, comparison/Like/Between/In/Is, `&`, `+ -`, `* /`, unary `-`.

- [ ] **Step 1: Write the failing tests** (assert ASTs with `toEqual`):
```ts
parseCriteria('>5')               → bin('>', subject, num 5)
parseCriteria('>5 And <10')       → bin('And', bin('>',subject,5), bin('<',subject,10))
parseCriteria('Between 10 And 20')→ between(subject, 10, 20)
parseCriteria('Like "S*"')        → like(subject, str 'S*')
parseCriteria('Not "Smith"')      → unary Not of bin('=', subject, str)   // Not + value implies =
parseCriteria('In ("A","B")')     → in(subject, [...])
parseCriteria('Is Not Null')      → isnull(subject, not:true)
parseCriteria('#01/02/2026#')     → bin('=', subject, date '2026-02-01')  // bare value implies =
parseExpression('[Price]*[Qty]')  → bin('*', ref Price, ref Qty)
parseExpression('[tblBooks].[Title] & " (" & [Author] & ")"') → nested '&'
parseExpression('IIf([Price]>10,"High","Low")') → call IIf
expect(() => parseCriteria('#31/02/2026#')).toThrow(ParseError)
expect(() => parseCriteria('>')).toThrow(ParseError)
```
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement as a recursive-descent parser.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: access expression and criteria parser`.

---

### Task 5: Autocorrect, SQLite emission, Access SQL emission

**Files:**
- Create: `src/dialect/autocorrect.ts`, `src/dialect/toSqlite.ts`, `src/dialect/toAccessSql.ts`
- Test: `tests/dialect/autocorrect.test.ts`, `tests/dialect/toSqlite.test.ts`, `tests/dialect/toAccessSql.test.ts`

**Interfaces:**
- Produces:
```ts
autocorrectCriteria(cell: string, fieldType: DataType | null): string   // returns corrected cell text, shown back in the grid
type Scope = { resolve(ref: { table?: string; name: string }): { sql: string; type: DataType | 'Calculated' } | null };
interface EmitResult { sql: string; params: string[] }                   // params = parameter prompt texts in order of first use
emitSqlite(e: Expr, scope: Scope, subject?: { sql: string; type: DataType | 'Calculated' }): EmitResult
emitAccessSql(e: Expr, subjectText?: string): string
class AccessError extends Error {}                                       // carries an exact Access message
```
- Autocorrect rules (**conservative set only**, per spec §11):
  1. A bare word or words with no operator or quotes, on a text field → quoted: `smith` → `"smith"`.
  2. Unquoted or quoted text containing `*` or `?`, with no operator → `Like "S*"`. (`="S*"` typed explicitly is left alone; the misconception detector handles it.)
  3. A date-shaped bare value on a DateTime field → `#01/02/2026#`.
  4. `Not smith` → `Not "smith"`.
  Anything else is left unchanged.
- `emitSqlite` rules: a `ref` that `scope.resolve` can't find becomes a **parameter** `?` (its name is recorded in `params`, de-duplicated, so a repeated prompt asks once); `date` → `'YYYY-MM-DD'`; `bool` → `-1`/`0`; `like` → `ACC_LIKE(x, p)` (and `NOT`); `&` → `COALESCE(l,'') || COALESCE(r,'')`; `IIf` → `CASE WHEN … THEN … ELSE … END`; `Year/Month/Day/Date/Now/Round/UCase/LCase/Left/Right/Len` → the `ACC_*` UDFs; any other function → `AccessError("Undefined function '<Name>' in expression.")`. Type check: comparing a Number/Currency/AutoNumber subject or ref with a non-numeric string literal, or a DateTime with a string literal that isn't a date → `AccessError('Data type mismatch in criteria expression.')`.
- `emitAccessSql`: Access-style text with `[Table].[Field]`, `"strings"`, dates via `isoToUsLiteral`, keywords capitalised as Access does (`Like`, `Between`, `And`, `Or`, `Is Null`).

- [ ] **Step 1: Write the failing tests:**
```ts
expect(autocorrectCriteria('smith','ShortText')).toBe('"smith"');
expect(autocorrectCriteria('S*','ShortText')).toBe('Like "S*"');
expect(autocorrectCriteria('"S*"','ShortText')).toBe('Like "S*"');
expect(autocorrectCriteria('="S*"','ShortText')).toBe('="S*"');
expect(autocorrectCriteria('01/02/2026','DateTime')).toBe('#01/02/2026#');
expect(autocorrectCriteria('>5','Number')).toBe('>5');
// toSqlite: run emitted SQL against AccessDb(libraryModel, visibleData) and assert row counts
test('like is case-insensitive') // criteria Like "s*" on Surname matches 'Smith'
test('parameter becomes ?')      // [Enter surname] → params ['Enter surname']; repeated prompt appears once
test('undefined function', () => expect(() => emit('Foo([Price])')).toThrow("Undefined function 'Foo' in expression."))
test('type mismatch', () => expect(() => emitCriteria('"abc"', priceSubject)).toThrow('Data type mismatch in criteria expression.'))
test('numeric string on number field ok') // '"5"' on Price does not throw
// toAccessSql
expect(emitAccessSql(parseCriteria('#01/02/2026#'), '[tblLoans].[LoanDate]')).toBe('[tblLoans].[LoanDate]=#2/1/2026#');
```
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement the three modules.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: criteria autocorrect and sqlite/access sql emitters`.

---

### Task 6: Query compiler and runner

**Files:**
- Create: `src/query/compile.ts`, `src/query/run.ts`
- Test: `tests/query/compile.test.ts`, `tests/query/run.test.ts`

**Interfaces:**
- Consumes: parser, `autocorrectCriteria`, `emitSqlite`, `emitAccessSql`, `AccessDb`.
- Produces:
```ts
interface CompiledQuery { sqlite: string; accessSql: string; params: string[]; columnNames: string[]; }
compileQuery(q: QueryDef, model: DatabaseModel): CompiledQuery     // throws AccessError
runQuery(db: AccessDb, cq: CompiledQuery, paramValues: Record<string, string>): ResultSet  // values via fromStorage-equivalent typing
```
- Rules:
  - SELECT list: columns with `show: true`, in grid order. `*` expands to every field of that table. Calculated `Alias: expr` uses the alias. An unnamed expression gets `Expr1`, `Expr2`… In totals queries, aggregate columns are named `SumOfPrice`, `AvgOfPrice`, `CountOfBookID`, `MinOf…`, `MaxOf…` unless an alias is given.
  - FROM: each source is a table, or a saved query compiled recursively into a `WITH "name" AS (...)` CTE. `joins` → `INNER JOIN … ON`. Sources with no join path → comma (cross) join, as in Access.
  - WHERE: for each criteria row index *i*, AND together every column's `criteria[i]` (with the column expression as subject). Rows are ORed. Criteria are autocorrected first using the column's field type.
  - Totals: `GroupBy` → GROUP BY. Criteria on GroupBy and aggregate columns → HAVING. `Where` columns → WHERE and are never shown.
  - ORDER BY: columns with `sort`, left to right, including columns with `show: false`. SQLite's nulls-first ascending matches Access.
  - Errors: no shown columns → `AccessError('Query must have at least one destination field.')`. A field not in its table → treated as a parameter (Access behaviour).
  - Parameter values: converted by the type of the column whose criteria use them (DateTime via `parseUkDate`; Number via `Number()`); unknown type → string.

- [ ] **Step 1: Write the failing tests** (on `libraryModel` + `visibleData`, expected row counts computed by hand from the fixture and written as literal numbers):
```ts
test('single criterion')                 // Genre "Fantasy" → N rows
test('AND on one row')                   // Genre "Fantasy" and Price >10
test('OR across rows')                   // criteria ['"Fantasy"'] / ['', '"Horror"'] shape
test('sort desc then asc, hidden sort column')
test('nulls sort first ascending')       // sort Email asc → first row Email null
test('datetime with time excluded by <= date literal') // loan at '2026-02-01 14:00:00' not in <=#01/02/2026#
test('calculated field alias and Expr1 naming')
test('totals: Count by Genre → CountOfBookID column')
test('join from relationships returns member surnames with loans')
test('no join gives cross product')      // rows = books × members
test('saved query as source')
test('parameter query', () => runQuery(db, cq, { 'Enter genre': 'Fantasy' }) ...)
test('no shown fields error') // throws 'Query must have at least one destination field.'
test('access sql text') // expect(cq.accessSql).toBe('SELECT tblBooks.Title\nFROM tblBooks\nWHERE (((tblBooks.Genre)="Fantasy"));')
```
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Access SQL formatting copies Access's style: `SELECT … FROM … WHERE (((…)));` with Access's bracket nesting, `ORDER BY`. Exact form only for single-table queries is asserted; joins are formatted as `FROM tblA INNER JOIN tblB ON tblA.X = tblB.X`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: query grid compiler and runner`.

---

### Task 7: Data validation and relationship checks

**Files:**
- Create: `src/validation/inputMask.ts`, `src/validation/value.ts`, `src/validation/relationship.ts`
- Test: `tests/validation/*.test.ts`

**Interfaces:**
- Produces:
```ts
matchInputMask(mask: string, input: string): { ok: true; stored: string } | { ok: false }
  // characters 0 9 L ? A a & C > < \ and literals; stored value without literals (Access default)
validateValue(db: AccessDb, field: Field, input: string): { ok: true; value: CellValue } | { ok: false; message: string }
validateRelationship(model: DatabaseModel, db: AccessDb, rel: Relationship): { ok: true; kind: 'OneToOne'|'OneToMany' } | { ok: false; message: string }
```
- `validateValue` order: empty input → `Required` check (message `You must enter a value in the '<Table>.<Field>' field.`; Plan 2 passes the qualified name; here, `field.name` is enough) or null; type conversion (Number/Currency numeric; DateTime via `parseUkDate`; YesNo accepts Yes/No/True/False/-1/0) → else `The value you entered isn't valid for this field.`; text over `fieldSize` → same message; input mask → `The value you entered isn't appropriate for the input mask '<mask>' specified for this field.`; validation rule (autocorrect + `parseCriteria` with the subject bound to `?`, run `SELECT CASE WHEN (<rule>) THEN 1 ELSE 0 END` on `db`; result `0` fails, null passes, as in Access) → `validationText` or Access's default `One or more values are prohibited by the validation rule '<rule>' set for '<field>'. Enter a value that the expression for this field can accept.`
- `validateRelationship` messages (exact): type mismatch → `Relationship must be on the same number of fields with the same data types.` (AutoNumber ↔ Number LongInteger counts as matching); enforcing with no unique index/PK on the one side → `No unique index found for the referenced field of the primary table.`; existing orphans when enforcing → `Data in the table '<manyTable>' violates referential integrity rules.` Kind is OneToOne when both sides are unique.

- [ ] **Step 1: Write the failing tests:** mask `00000` accepts `12345`, rejects `12a45`; mask `>L<??????` stores `Smith` from `smith`; `validateValue` on Price with rule `>0` and text `Price must be positive`: `'-1'` → that message, `'5'` ok, `''` → ok null; rule `>=1` behaves the same for `'0'`; date `'31/02/2026'` invalid; Required Surname empty → required message; relationship Books.BookID→Loans.BookID ok OneToMany; Title→BookID mismatch message; orphan loan in data → violates message.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: field validation and relationship checks`.

---

### Task 8: Check types, schema/data/relationship checks, runner

**Files:**
- Create: `src/checks/types.ts`, `src/checks/schemaChecks.ts`, `src/checks/runChecks.ts`
- Test: `tests/checks/schemaChecks.test.ts`

**Interfaces:**
- Produces:
```ts
type Check = { id: string; failMessage?: string } & (
 | { kind: 'tableExists'; table: string }
 | { kind: 'field'; table: string; field: string; expect: Partial<Omit<Field,'name'|'validationRule'>> }
 | { kind: 'primaryKey'; table: string; fields: string[] }
 | { kind: 'validationRule'; table: string; field: string; shouldPass: string[]; shouldFail: string[] }
 | { kind: 'record'; table: string; match: Record<string, CellValue> }
 | { kind: 'recordCount'; table: string; count: number }
 | { kind: 'noInvalidData'; table: string }
 | { kind: 'relationship'; oneTable: string; oneField: string; manyTable: string; manyField: string; enforceIntegrity: boolean }
 | QueryCheck | QueryStructureCheck );        // defined in Task 9
interface CheckResult { checkId: string; status: 'pass'|'fail'|'unsure'; message: string; misconceptions: { id: string; message: string }[] }
interface PupilState { model: DatabaseModel; data: Dataset }
runChecks(checks: Check[], pupil: PupilState): Promise<CheckResult[]>
```
- Each failing check produces a plain-English message naming what is wrong (e.g. `Field size of Email in tblMembers is 255; it should be 50.`) unless `failMessage` is set. Table and field name matching is case-insensitive (Access is). `validationRule` runs `validateValue` on each sample input. `noInvalidData` re-validates every stored value.

- [ ] **Step 1: Write the failing tests:** one passing and one failing case per check kind, asserting status and message substring, including: field size message text above; `>0` and `>=1` both pass a check with shouldPass `['1','5']`, shouldFail `['0','-3']`; table named `TBLMEMBERS` satisfies `tableExists tblMembers`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (dispatching query kinds to Task 9 via a stub that returns `unsure` until then). **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: schema, data and relationship checks`.

---

### Task 9: Query checks and result comparison

**Files:**
- Create: `src/checks/compare.ts`, `src/checks/queryChecks.ts`
- Modify: `src/checks/types.ts`, `src/checks/runChecks.ts`
- Test: `tests/checks/compare.test.ts`, `tests/checks/queryChecks.test.ts`

**Interfaces:**
- Produces:
```ts
interface QueryCheck { kind: 'query'; query: string;          // pupil's saved query name
  referenceSql: string;                                      // SQLite SQL written by the task author
  referenceModel: DatabaseModel; visible: Dataset; hidden: Dataset;
  orderMatters: boolean; columnOrderMatters: boolean;
  parameterRuns?: { pupil: Record<string, string>; reference: (string | number)[] }[]; }
  // one comparison per run: pupil prompt text → typed value; reference = positional ? params for referenceSql
interface QueryStructureCheck { kind: 'queryStructure'; query: string;
  showsFields?: string[]; sortedBy?: { field: string; dir: SortDir }[]; calcAlias?: string; hasParameter?: boolean; }
compareResults(pupil: ResultSet, ref: ResultSet, o: { orderMatters: boolean; columnOrderMatters: boolean }):
  { equal: true } | { equal: false; reason: 'columns'|'rowCount'|'values'|'order'; detail: string }
```
- Query check flow (spec §7.3a): the pupil's query is missing → `fail` (`There's no saved query called '<name>'.`). Compile the pupil's `QueryDef` against `referenceModel` (pupil's saved queries included). If a field or table reference doesn't resolve in `referenceModel` → `unsure`, `Your query uses [<name>], but the table has no field with that name. Check your table design matches the task.`. Note that with Task 6's rule this shows up as an unexpected parameter, so a param whose name matches no `parameterRuns[].pupil` key is treated as an unknown field. An `AccessError` (type mismatch, undefined function, no destination field) is a genuine pupil mistake that real Access would also show, so → `fail` with `When you run this query, Access says: "<message>"`. A `SqlError` or any other exception most likely means a bug in the simulator → `unsure` with `couldn't check this query: <message>`. Build fresh `AccessDb`s from `referenceModel` + `visible`, then `+ hidden`. Run pupil and reference on each (each parameter run separately). Visible fails → `fail`. Visible passes, hidden fails → `fail` with misconception `works-only-on-visible-data`.
- Comparison: numbers equal within `1e-6` relative; strings exact; booleans and `-1/0` equivalent; null equals null; rows as a multiset unless `orderMatters`. When `!columnOrderMatters`, map each reference column to a pupil column by name (case-insensitive), else by identical value multiset; no mapping → `reason: 'columns'`. Fallback messages: `Your query returned <n> rows; the expected answer has <m>. Check your criteria.`, `Your query shows <n> columns; the task needs <m>.`, `Your rows are right but in the wrong order. Check the Sort row.`
- `queryStructure` reads the saved `QueryDef` directly.

- [ ] **Step 1: Write the failing tests:**
```ts
test('null equals null in result comparison')
test('currency float tolerance')                        // 0.1+0.2 vs 0.3 equal
test('multiset compare ignores order unless required')
test('column mapping by name when order does not matter')
test('correct pupil query passes on both datasets')
test('pupil query wrong on visible fails with row-count message')
test('visible ok hidden wrong fails with works-only-on-visible-data') // pupil hard-codes IDs that happen to match visible
test('unknown field gives unsure')                      // pupil query uses [Surnme]
test('type mismatch gives fail with access message')    // criteria "abc" on Price
test('parameter runs each compared')
test('structure: sortedBy and hasParameter')
```
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement and wire into `runChecks`. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: query result and structure checks`.

---

### Task 10: Misconception detectors

**Files:**
- Create: `src/checks/misconceptions.ts`
- Modify: `src/checks/queryChecks.ts` (call detectors when a query check fails on the visible data)
- Test: `tests/checks/misconceptions.test.ts`

**Interfaces:**
- Produces:
```ts
interface Detector { id: string; message: string; mutate(q: QueryDef, model: DatabaseModel): QueryDef[] }
const detectors: Detector[];
detectMisconceptions(q: QueryDef, check: QueryCheck): Promise<{ id: string; message: string }[]>
```
- Approach: **mutation testing.** Each detector proposes corrected versions of the pupil's query. If any mutant matches the reference on **both** visible and hidden data, the misconception is reported. Stop after the first two matches. Detectors also run statically where no mutation is needed (`missing-join`).

| id | mutation / test | message |
|---|---|---|
| `criteria-split-across-rows` | merge all criteria rows into row 0 | `Your criteria are on separate rows, so Access treats them as OR. Put them on the same row for AND.` |
| `criteria-should-be-or` | move each column's row-0 criterion to its own row | `Your criteria are on the same row, so Access treats them as AND. Put them on separate rows for OR.` |
| `like-without-wildcard` | add `*` at the end, or wrap the pattern in `*…*` | `Like needs a wildcard such as * to match part of a value.` |
| `wildcard-without-like` | replace `="x*"` with `Like "x*"` | `An = sign looks for an exact match, so * is treated as a real character. Use Like for wildcards.` |
| `boundary` | swap `>`↔`>=` and `<`↔`<=` per criterion | `Check your boundary: should the value itself be included (>= or <=)?` |
| `sort-wrong` | add, remove or flip the sort on each column | `Check the Sort row: the field or direction isn't right.` |
| `show-wrong` | toggle Show on each column | `Check the Show row: a field is shown that shouldn't be, or hidden when it should be shown.` |
| `quoted-number` | unquote numeric strings on Number/Currency columns | `Numbers don't need quotation marks in criteria.` |
| `missing-join` (static) | two or more sources with no join path | `Your tables aren't joined, so every row is matched with every other row. Add a relationship or join line.` |

- [ ] **Step 1: Write the failing tests:** one per detector. Build a correct reference and a pupil query with exactly that mistake, and assert that `detectMisconceptions` returns that id first. Also: a correct query returns `[]`, and an unrelated wrong query (wrong field entirely) returns `[]`, not a false misconception.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Run the full suite `npm test` → all PASS; `npx tsc --noEmit` → no errors.
- [ ] **Step 6:** Commit `feat: misconception detectors`.
