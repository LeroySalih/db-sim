// Dry-run validation of a lesson (validate_lesson in the authoring tools). A lesson can be published
// only when this reports no problems: every check is well-formed, every checked criterion FAILS at the
// start, PASSES with the teacher's model answer, nothing is "unsure", and every reference SQL runs on
// the scenario's visible and hidden data (and is not empty or written with SQLite habits that give
// wrong values). Pure and browser-safe (sql.js); never throws.
// (Task 1's structural validator in validate.ts is also called validateLesson; this one is checkLesson.)
import { runChecks } from '../checks/runChecks'
import type { Check, CheckResult, CheckStatus, QueryCheck } from '../checks/types'
import { AccessDb } from '../engine/database'
import type { CellValue, DatabaseModel, Dataset } from '../model/types'
import { compileQuery } from '../query/compile'
import { runQuery } from '../query/run'
import type { LessonInfo, TaskDef } from '../tasks/types'
import { compileLesson, type CompileOptions } from './compile'
import type { ContentError, Lesson } from './types'
import type { QueryCheckOptIns } from './validate'

export interface ValidationReport {
  ok: boolean
  /** Everything that stops the lesson being published, in plain English. */
  problems: string[]
  /** Each criterion decided by checks, run on the starting database (each must be 'fail'). */
  atStart: { criterionId: string; status: CheckStatus }[]
  /** Each criterion decided by checks, run on the model answer (each must be 'pass'); absent without one. */
  withExample?: { criterionId: string; status: CheckStatus; message: string }[]
  /** Not problems, but worth a look: names the start lacks, references that may be too wide, and so on. */
  warnings: string[]
}

export interface CheckLessonOptions extends CompileOptions {
  /** A model answer to try instead of the lesson's stored `exercise.example` (which is then ignored). */
  example?: { model: DatabaseModel; data: Dataset }
}

/** The most records a model answer may hold in all (validation builds it more than once). */
export const MAX_EXAMPLE_RECORDS = 5000

// Drafted wording (docs/superpowers/plans/ui-wording-for-review.md).
/** The last sentence of the "depends on the ID numbers" problems: only query checks have allowKeyLiterals. */
const MSG_KEY_OPT_IN = {
  query: 'Describe the records by their values instead. If picking by ID number is really what you want, set "allowKeyLiterals": true on this check.',
  report: 'Describe the records by their values instead (for example WHERE Genre = \'Sci-Fi\'), or total every record the report shows. A report total cannot pick records by ID number: if that is really what you want, use a query check instead.',
  reportOnly: 'A report total cannot pick records by ID number: if that is really what you want, use a query check instead.',
}

const MSG = {
  noCriteria: 'Add at least one success criterion with checks: with only self-check criteria the exercise can never be marked.',
  alreadyPasses: (id: string) => `Criterion "${id}" already passes before the pupil does anything: change its checks or the starting database so that it fails at the start.`,
  checkAlreadyPasses: (label: string) => `${label} already passes at the start.`,
  pupilWouldSee: (message: string) => `The pupil would be told: "${message}"`,
  unsureAtStart: (label: string, message: string) => `${label} can't be checked at the start. ${MSG.pupilWouldSee(message)}`,
  noExample: 'There is no model answer: add a model answer with set_example_solution so the checks can be tried. A lesson cannot be published without one.',
  badExample: 'The model answer is not a database: it needs "model" (with "tables", "relationships" and "queries" lists of objects) and "data" (a list of records for each table).',
  exampleTooBig: (n: number) => `The model answer has ${n} records; the limit is ${MAX_EXAMPLE_RECORDS}.`,
  exampleUnknownTable: (name: string) => `The model answer has data for "${name}", which is not a table in its model.`,
  exampleBuild: (why: string) => `The model answer's database could not be built: ${why}`,
  failsWithExample: (id: string, message: string) => `Criterion "${id}" fails with the model answer. ${MSG.pupilWouldSee(message)}`,
  hardCoded: (id: string) => `Criterion "${id}": the model answer and the reference agree on the visible data but not on the hidden data, so one of them only works for the visible rows (a hard-coded list of IDs or a typed-in total).`,
  wrongOnHidden: (id: string, row: string) => `Criterion "${id}": the reference or the model answer is wrong on the hidden data (a hidden row such as ${row}).`,
  someHiddenRow: 'one with a missing value, a different case or a boundary value breaks it',
  onlyIn: (row: string, where: 'reference' | 'example') => `${row} is only in ${where === 'reference' ? 'the reference result' : "the model answer's result"}`,
  unsureWithExample: (label: string, message: string) => `${label} can't be checked with the model answer. ${MSG.pupilWouldSee(message)}`,
  checkLabel: (criterionId: string, n: string) => `Criterion "${criterionId}", check ${n}`,
  dataFailed: (label: string, dataset: string, why: string) => `${label}: the scenario's ${dataset} data could not be loaded: ${why}`,
  sqlFails: (label: string, what: string, dataset: string, why: string) => `${label}: ${what} does not run on the ${dataset} data: ${why}`,
  createdByExercise: (label: string, what: string, kind: 'table' | 'field', name: string, check: 'query' | 'report') =>
    `${label}: ${what} uses the ${kind} "${name}", which is not in the starting database. `
    + `A ${check} check can only use tables and fields that exist at the start; this lesson's exercise creates ${name}. `
    + 'Put the creation in a different lesson or check the table design with tableExists/field/primaryKey checks instead.',
  keyLiteral: (label: string, what: string, fragment: string) =>
    `${label}: ${what} picks records by their ID numbers (${fragment}), but the hidden data has different IDs, so a correct pupil answer would be marked wrong. Describe the records by their values instead, e.g. Genre = 'Sci-Fi'.`,
  exampleKeyLiteral: (label: string, fragment: string) =>
    `${label}: the model answer's query picks records by their ID numbers (${fragment}), but the hidden data has different IDs, so it only works for the visible rows.`,
  exampleKeyProblem: (label: string, fragment: string) =>
    `${label}: The model answer's query picks records by ID numbers (${fragment}); a pupil who describes the records by their values would be marked wrong when the hidden data has different IDs. Describe the records by their values instead.`,
  keyShuffle: (label: string, what: string, check: 'query' | 'report') =>
    `${label}: ${what} ${check === 'query' ? 'returns different records' : 'gives a different total'} when the ID numbers are different (it probably picks records by their ID numbers), but the hidden data has different IDs, so a correct pupil answer would be marked wrong. ${check === 'query' ? MSG_KEY_OPT_IN.query : MSG_KEY_OPT_IN.report}`,
  keyShuffleLimit: (label: string, what: string, check: 'query' | 'report') =>
    `${label}: ${what} ${check === 'query' ? 'returns different records' : 'gives a different total'} when the ID numbers are different; it uses LIMIT with random() or a sort that can tie, so this may only be the order of tied rows. Check it does not pick records by their ID numbers. ${check === 'query' ? 'If picking by ID number is really what you want, set "allowKeyLiterals": true on this check.' : MSG_KEY_OPT_IN.reportOnly}`,
  keyShiftFailed: (label: string, why: string) => `${label}: could not run the ID-shift test: ${why}`,
  exampleKeyShuffle: (label: string) =>
    `${label}: The model answer's query returns different records when the ID numbers are different (it probably picks records by their ID numbers); a pupil who describes the records by their values would be marked wrong when the hidden data has different IDs. Describe the records by their values instead. If picking by ID number is really what you want, set "allowKeyLiterals": true on this check.`,
  mayBeCreated: (label: string, name: string, check: 'query' | 'report') =>
    `${label}: if this lesson's exercise creates "${name}", note that ${check} checks only see the start database (see describe_check_kinds); otherwise check the spelling.`,
  noRows: (label: string, what: string, dataset: string) => `${label}: ${what} gives no rows on the ${dataset} data; the first column of the first row is the expected total.`,
  emptyVisible: (label: string) => `${label}: The reference query returns no rows on the visible data, so a pupil query that finds nothing would pass. Check the criteria in referenceSql.`,
  emptyHidden: (label: string) => `${label}: The reference query returns no rows on the hidden data. Check that this is intended (set "allowEmptyResult": true if it is).`,
  allRows: (label: string, table: string) => `${label}: the reference query returns every record of ${table}, so a query that selects everything would pass. Add criteria, or set "allowAllRows": true if that is intended.`,
  sortKey: (label: string, key: string, columns: string[]) => `${label}: the sort key "${key}" is not a column of the reference result (${columns.join(', ')}).`,
  lint: (label: string, what: string, message: string) => `${label}: ${what} ${message}`,
  lintDate: (fn: string) => `uses ${fn}; use ACC_DATE() or ACC_NOW() instead (SQLite's own date functions use UTC, not local time).`,
  lintRound: (fn: string) => `uses ${fn}; use ACC_ROUND(x, n) instead (Access rounds halves to even).`,
  lintBoolean: (item: string) => `column "${item}" is a comparison: booleans must be -1/0: write -(Price > 10) or a CASE.`,
  failed: (why: string) => `The lesson could not be validated: ${why}`,
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const fmt = (e: ContentError) => (e.path ? `${e.path}: ${e.message}` : e.message)
const lower = (s: string) => s.trim().toLowerCase()
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** "Criterion "c", check n" for a compiled check id `<criterionId>/<n>`. */
function labelOf(checkId: string): string {
  const i = checkId.lastIndexOf('/')
  return MSG.checkLabel(checkId.slice(0, i), checkId.slice(i + 1))
}

// ----- static lint of reference SQL -----

/**
 * Two same-length copies of the SQL: `code` with comments (line comments and block comments) turned into spaces, and
 * `blank` with the inside of every '…' string and "…" identifier blanked too.
 */
function scanSql(sql: string): { code: string; blank: string } {
  let code = ''
  let blank = ''
  let i = 0
  while (i < sql.length) {
    const ch = sql[i]
    if (ch === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i) < 0 ? sql.length : sql.indexOf('\n', i)
      code += ' '.repeat(end - i); blank += ' '.repeat(end - i); i = end
    } else if (ch === '/' && sql[i + 1] === '*') {
      const close = sql.indexOf('*/', i + 2)
      const end = close < 0 ? sql.length : close + 2
      const spaces = sql.slice(i, end).replace(/[^\n]/g, ' ')
      code += spaces; blank += spaces; i = end
    } else if (ch === "'" || ch === '"') {
      let j = i + 1
      while (j < sql.length) {
        if (sql[j] === ch && sql[j + 1] === ch) j += 2
        else if (sql[j] === ch) break
        else j++
      }
      const end = Math.min(j + 1, sql.length)
      code += sql.slice(i, end)
      blank += ch + ' '.repeat(Math.max(0, end - i - 2)) + (end - i >= 2 ? sql[end - 1] : '')
      i = end
    } else { code += ch; blank += ch; i++ }
  }
  return { code, blank }
}
const blankStrings = (sql: string) => scanSql(sql).blank

/** Top-level select-list items as [start, end) ranges of `sql` (none when the statement is not a plain SELECT). */
function selectItems(blank: string): [number, number][] {
  const m = /^\s*select\b/i.exec(blank)
  if (!m) return []
  const items: [number, number][] = []
  let depth = 0
  let from = m[0].length
  for (let i = from; i < blank.length; i++) {
    const ch = blank[i]
    if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (depth === 0 && ch === ',') { items.push([from, i]); from = i + 1 }
    else if (depth === 0 && /^from\b/i.test(blank.slice(i, i + 5)) && !/\w/.test(blank[i - 1] ?? ' ')) {
      items.push([from, i])
      return items
    }
  }
  items.push([from, blank.length])
  return items
}

/** True when `t` is wholly wrapped in one pair of parentheses. */
function wrapped(t: string): boolean {
  if (!t.startsWith('(') || !t.endsWith(')')) return false
  let depth = 0
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '(') depth++
    else if (t[i] === ')') depth--
    if (depth === 0 && i < t.length - 1) return false
  }
  return true
}

/** True when the item compares at its own level (outside nested calls), giving 1/0 instead of -1/0. */
function isBareComparison(item: string): boolean {
  let t = item.trim().replace(/^distinct\s+/i, '')
  // -(…) and CASE give -1/0 themselves; a CASE anywhere is the author choosing the values.
  if (t.startsWith('-') || /\bcase\b/i.test(t)) return false
  while (wrapped(t)) t = t.slice(1, -1).trim()
  if (/^select\b/i.test(t)) return false // a scalar subquery: its WHERE is not a select-list comparison
  let depth = 0
  let level = ''
  for (const ch of t) {
    if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (depth === 0) level += ch
    if (depth > 0 && ch !== '(') level += ' '
  }
  return /[<>=]|!=|\band\b|\bor\b/i.test(level)
}

/**
 * Problems with a reference SQL that runs but gives values the simulator does not (src/checks/types.ts
 * states the contract): SQLite date functions and 'now' (UTC), bare ROUND (not half-to-even), and
 * select-list comparisons (1/0, not -1/0). Each message starts with a verb ("uses …", "column … is …").
 */
export function lintReferenceSql(sql: string): string[] {
  const out: string[] = []
  const { code, blank } = scanSql(sql)
  const seen = new Set<string>()
  for (const m of blank.matchAll(/(?<![\w.])(date|datetime|strftime)\s*\(/gi)) {
    const fn = `${m[1]}(`
    if (!seen.has(fn.toLowerCase())) { seen.add(fn.toLowerCase()); out.push(MSG.lintDate(fn)) }
  }
  // 'now' as an argument of a function (date('now'), datetime(x, 'now')), not as an ordinary value.
  if (/[(,]\s*'now'/i.test(code)) out.push(MSG.lintDate("'now'"))
  const round = /(?<![\w.])(round)\s*\(/i.exec(blank)
  if (round) out.push(MSG.lintRound(`${round[1]}(`))
  for (const [a, b] of selectItems(blank)) {
    if (isBareComparison(blank.slice(a, b))) out.push(MSG.lintBoolean(code.slice(a, b).trim()))
  }
  return out
}

const NUM = '[-+]?\\d+(?:\\.\\d+)?'
/** A literal number, also as a quoted string ('5'), which SQLite turns into a number when compared. */
const VAL = `(?:${NUM}|'\\s*${NUM}\\s*')`

/** End of a quoted run starting at `i` (quote character `q`, doubled to escape); exclusive. */
function quotedEnd(s: string, i: number, q: string): number {
  let j = i + 1
  while (j < s.length) {
    if (s[j] === q && s[j + 1] === q) j += 2
    else if (s[j] === q) return j + 1
    else j++
  }
  return s.length
}

/**
 * Two same-length copies for finding key columns: `code` (comments blanked) and `text`, where quoted
 * identifiers ([x], `x`, and "x" used as a name) become the bare name between spaces, a '…' string
 * holding only a number is kept, and every other string is blanked.
 */
function keyScan(sql: string): { code: string; text: string } {
  const { code } = scanSql(sql)
  let text = ''
  let i = 0
  while (i < code.length) {
    const ch = code[i]
    if (ch === "'" || ch === '"') {
      const end = quotedEnd(code, i, ch)
      const lit = code.slice(i, end)
      const inner = ' ' + lit.slice(1, lit.length >= 2 ? -1 : undefined) + (lit.length >= 2 ? ' ' : '')
      const blanked = ch + ' '.repeat(Math.max(0, lit.length - 2)) + (lit.length >= 2 ? ch : '')
      if (ch === "'") text += /^'\s*[-+]?\d+(?:\.\d+)?\s*'$/.test(lit) ? lit : blanked
      else {
        // SQLite reads "x" as a name where a name fits, else as text: best effort, a name next to a dot,
        // or followed by a comparison, IN, BETWEEN or IS.
        const ident = /\.\s*$/.test(code.slice(0, i)) || /^\s*(?:\.|==|=|<>|!=|<=|>=|<|>|(?:not\s+)?in\b|between\b|is\b)/i.test(code.slice(end))
        // A number in double quotes in a value position is text that SQLite compares as a number.
        const number = /^"\s*[-+]?\d+(?:\.\d+)?\s*"$/.test(lit)
        text += ident ? inner : number ? "'" + lit.slice(1, -1) + "'" : blanked
      }
      i = end
    } else if (ch === '[' || ch === '`') {
      const close = code.indexOf(ch === '[' ? ']' : '`', i + 1)
      if (close < 0) { text += ch; i++; continue }
      // A name with spaces ([Book ID]) is one name: join it so its last word cannot look like a key.
      text += ' ' + code.slice(i + 1, close).replace(/\s/g, '_') + ' '
      i = close + 1
    } else {
      text += ch
      i++
    }
  }
  return { code, text }
}

/**
 * Every place the SQL picks records by literal ID numbers: one of `keys` (primary-key or AutoNumber field
 * names; bare, [bracketed], `backticked` or "quoted", optionally table-qualified) compared with a number
 * or a number in quotes (=, <>, <, >, IS …, also arithmetic such as 2 + 3), IN a list holding a number, or
 * BETWEEN numbers, either way round. Other strings, comments, parameters, subqueries, functions of the
 * key (ABS(BookID)) and joins on fields are not flagged. Returns the fragments as written.
 */
export function findKeyLiterals(sql: string, keys: string[]): string[] {
  if (keys.length === 0) return []
  const { code, text } = keyScan(sql)
  const key = `(?:\\w+\\s*\\.\\s*)?(?:${keys.map(escapeRe).join('|')})\\b`
  const op = '(?:==|=|<>|!=|<=|>=|<|>|\\bis(?:\\s+not)?\\b)'
  const arith = '\\s*[-+*/%]\\s*'
  const term = `(?:${VAL}|\\(\\s*${VAL}(?:${arith}${VAL})*\\s*\\))`
  const expr = `${term}(?:${arith}${term})*(?![\\w.'])`
  // After a comparison the whole arithmetic term is shown, names included (BookID = 5 + Price).
  const rhs = `${term}(?:${arith}(?:${term}|[\\w.]+))*(?![\\w.'])`
  const item = `(?:${VAL}|\\?\\d*|[:@$]\\w+)`
  const patterns = [
    `(?<![\\w.])${key}\\s*(?:(?:not\\s+)?in\\s*\\(\\s*${item}\\s*(?:,\\s*${item}\\s*)*\\)|(?:not\\s+)?between\\s+${expr}\\s+and\\s+${expr}|${op}\\s*${rhs})`,
    `(?<![\\w.'])${VAL}\\s*${op}\\s*${key}`,
  ]
  const spans: [number, number][] = []
  for (const p of patterns) {
    for (const m of text.matchAll(new RegExp(p, 'gi'))) {
      // An IN list of parameters only (IN (?, :b)) has no literal.
      if (/\bin\s*\(/i.test(m[0]) && !/[(,]\s*'?\s*[-+]?\d/.test(m[0].slice(m[0].search(/\(/)))) continue
      let a = m.index
      let b = m.index + m[0].length
      if (a > 0 && '["`'.includes(code[a - 1])) a--
      if (b < code.length && ']"`'.includes(code[b])) b++
      spans.push([a, b])
    }
  }
  spans.sort((x, y) => x[0] - y[0])
  const out: string[] = []
  let last = -1
  for (const [a, b] of spans) {
    if (a < last) continue
    out.push(code.slice(a, b).trim())
    last = b
  }
  return out
}

/** All key-literal fragments joined with ", ", or undefined when there are none (see findKeyLiterals). */
export function findKeyLiteral(sql: string, keys: string[]): string | undefined {
  const found = findKeyLiterals(sql, keys)
  return found.length ? found.join(', ') : undefined
}

/** Primary-key and AutoNumber field names of a model (where ID numbers live). */
const keyNames = (model: DatabaseModel) =>
  [...new Set(model.tables.flatMap((t) => [...t.primaryKey, ...t.fields.filter((f) => f.type === 'AutoNumber').map((f) => f.name)]))]

/**
 * The criteria of the model answer's query that pick records by literal ID numbers, as "Field: criterion".
 * Each criterion on a key column is read as SQL ("[Field] <criterion>", "= " added when it starts with a
 * value) and checked with findKeyLiterals, so both sides have the same coverage.
 */
function exampleKeyLiteral(c: QueryCheck, example: { model: DatabaseModel }): string | undefined {
  const keys = keyNames(c.referenceModel).map(lower)
  const q = example.model.queries.find((x) => lower(x.name) === lower(c.query))
  const hits: string[] = []
  for (const col of q?.columns ?? []) {
    const name = col.field.split('.').pop()!.trim().replace(/^\[|\]$/g, '')
    if (!keys.includes(lower(name))) continue
    for (const cr of col.criteria) {
      const t = cr.trim()
      const sql = /^(?:==|=|<>|!=|<=|>=|<|>|in\b|not\b|between\b|is\b)/i.test(t) ? `[${name}] ${t}` : `[${name}] = ${t}`
      if (findKeyLiterals(sql, [name]).length > 0) hits.push(`${name}: ${t}`)
    }
  }
  return hits.length ? hits.join(', ') : undefined
}

// ----- the key-shuffle net: does a result depend on the ID numbers themselves? -----

/**
 * Added to every ID value; results are mapped back by subtracting it from integers at least this big.
 * 1,000,003 is prime, so moving the IDs also changes BookID % m and BookID & 1 for every small m (an
 * offset such as 1,000,000 would leave % 2, % 5, % 100 … unchanged and let them through).
 */
export const KEY_OFFSET = 1_000_003

/**
 * The fields moved by the ID-shift test, per table: every Number/AutoNumber field named like a primary-key
 * or AutoNumber field (so same-named foreign keys follow), plus the many side of any relationship whose
 * one side is moved.
 */
function shiftedFields(model: DatabaseModel): Map<string, Set<string>> {
  const keys = new Set(keyNames(model).map(lower))
  const numeric = (t: string, f: string) => {
    const field = model.tables.find((x) => x.name === t)?.fields.find((x) => x.name === f)
    return field?.type === 'AutoNumber' || field?.type === 'Number'
  }
  const out = new Map<string, Set<string>>()
  const add = (t: string, f: string) => { if (!out.has(t)) out.set(t, new Set()); out.get(t)!.add(f) }
  for (const t of model.tables) for (const f of t.fields) if (keys.has(lower(f.name)) && numeric(t.name, f.name)) add(t.name, f.name)
  for (const r of model.relationships) if (out.get(r.oneTable)?.has(r.oneField) && numeric(r.manyTable, r.manyField)) add(r.manyTable, r.manyField)
  return out
}

/** A copy of the data with every shifted field moved up by KEY_OFFSET. */
function remapKeys(model: DatabaseModel, data: Dataset): Dataset {
  const fields = shiftedFields(model)
  const out: Dataset = {}
  for (const [name, rows] of Object.entries(data)) {
    const cols = [...(fields.get(name) ?? [])]
    out[name] = rows.map((r) => {
      const n = { ...r }
      for (const col of cols) if (typeof n[col] === 'number') n[col] = (n[col] as number) + KEY_OFFSET
      return n
    })
  }
  return out
}

/** Every ID value in the data (values of the shifted fields). */
function keyValues(model: DatabaseModel, data: Dataset): Set<number> {
  const out = new Set<number>()
  for (const [table, cols] of shiftedFields(model)) {
    for (const row of data[table] ?? []) for (const col of cols) if (typeof row[col] === 'number') out.add(row[col] as number)
  }
  return out
}

const unmapKey = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= KEY_OFFSET ? v - KEY_OFFSET : v)
const resultKey = (rows: unknown[][]) => rows.map((r) => rowKey(r.map(unmapKey))).sort().join('\n')

/**
 * The parameter sets to try on the moved data: a parameter that is an ID value may be an ID the pupil is
 * asked for (Enter book ID), or a number that only happens to equal one (Year = 7), so every way of
 * moving those parameters is tried (all subsets up to 4 of them, else none and all).
 */
function parameterVariants<T>(values: T[], movable: (v: T) => boolean, move: (v: T) => T): T[][] {
  const idx = values.flatMap((v, i) => (movable(v) ? [i] : []))
  const masks = idx.length <= 4 ? Array.from({ length: 1 << idx.length }, (_, m) => m) : [0, (1 << idx.length) - 1]
  return masks.map((mask) => values.map((v, i) => {
    const k = idx.indexOf(i)
    return k >= 0 && (mask >> k) & 1 ? move(v) : v
  }))
}

/** `differs` when the result changes with the IDs whatever is moved; `error` when the moved copy could not be built. */
export interface KeyShiftResult { differs: boolean; error?: string }

/**
 * Runs `original` on the data and each of `shifted` on the data with every ID moved. The result depends
 * on the IDs when NO shifted variant gives the same rows (as a multiset, key values mapped back). An
 * error on the original data counts as "no difference" (other gates report it).
 */
async function keyShift(model: DatabaseModel, data: Dataset, original: (db: AccessDb) => unknown[][], shifted: ((db: AccessDb) => unknown[][])[]): Promise<KeyShiftResult> {
  let a: AccessDb | undefined
  let b: AccessDb | undefined
  try {
    let want: string
    try {
      a = await AccessDb.create(model, data)
      want = resultKey(original(a))
    } catch {
      return { differs: false }
    }
    try {
      b = await AccessDb.create(model, remapKeys(model, data))
    } catch (e) {
      return { differs: false, error: errorText(e) }
    }
    for (const run of shifted) {
      try {
        if (resultKey(run(b)) === want) return { differs: false }
      } catch {
        // this variant does not run: try the next
      }
    }
    return { differs: true }
  } finally {
    a?.close()
    b?.close()
  }
}

/** The ID-shift test for a reference SQL, for each parameter run (see keyShift). */
export async function referenceKeyShift(sql: string, model: DatabaseModel, data: Dataset, runs: (string | number)[][] = [[]]): Promise<KeyShiftResult> {
  const ids = keyValues(model, data)
  for (const params of runs.length ? runs : [[]]) {
    const variants = parameterVariants(params, (p) => typeof p === 'number' && ids.has(p), (p) => (p as number) + KEY_OFFSET)
    const r = await keyShift(model, data, (db) => db.exec(sql, params).rows, variants.map((v) => (db: AccessDb) => db.exec(sql, v).rows))
    if (r.differs || r.error !== undefined) return r
  }
  return { differs: false }
}

/**
 * Whether a reference SQL's result depends on the ID numbers themselves (whatever its spelling): it is run
 * on the data and on a copy whose IDs are moved by KEY_OFFSET (parameters that are IDs may move with them),
 * for each parameter run. Never mutates its inputs.
 */
export async function referenceDependsOnKeys(sql: string, model: DatabaseModel, data: Dataset, runs: (string | number)[][] = [[]]): Promise<boolean> {
  return (await referenceKeyShift(sql, model, data, runs)).differs
}

/** The same test for the model answer's saved query, compiled as the query check compiles it. */
async function exampleKeyShift(c: QueryCheck, example: { model: DatabaseModel }): Promise<KeyShiftResult> {
  const q = example.model.queries.find((x) => lower(x.name) === lower(c.query))
  if (!q) return { differs: false }
  let cq: ReturnType<typeof compileQuery>
  try {
    cq = compileQuery(q, { ...c.referenceModel, queries: example.model.queries })
  } catch {
    return { differs: false }
  }
  const ids = keyValues(c.referenceModel, c.visible)
  for (const run of c.parameterRuns ?? [{ pupil: {}, reference: [] }]) {
    const entries = Object.entries(run.pupil)
    const isId = ([, v]: [string, string]) => /^\s*\d+\s*$/.test(v) && ids.has(Number(v))
    const variants = parameterVariants(entries, isId, ([k, v]) => [k, String(Number(v) + KEY_OFFSET)] as [string, string])
    const r = await keyShift(c.referenceModel, c.visible, (db) => runQuery(db, cq, run.pupil).rows,
      variants.map((v) => (db: AccessDb) => runQuery(db, cq, Object.fromEntries(v)).rows))
    if (r.differs || r.error !== undefined) return r
  }
  return { differs: false }
}

/** True when a LIMIT result may legitimately change with the IDs: random order, or a sort whose last key can tie. */
function limitMayTie(sql: string, keys: string[]): boolean {
  const blank = blankStrings(sql)
  if (/\brandom\s*\(/i.test(blank)) return true
  const order = /\border\s+by\s+([\s\S]*?)(?:\blimit\b|$)/i.exec(blank)
  if (!order) return false // scan order follows the IDs, which keep their order when moved
  const items = order[1].split(',').map((x) => x.trim().replace(/\s+(asc|desc)\s*$/i, '').split('.').pop()!.replace(/^[[`"]|[\]`"]$/g, '').trim())
  const last = items[items.length - 1]
  return !keys.some((k) => lower(k) === lower(last))
}

// ----- reference SQL on the scenario's data -----

interface SqlJob {
  what: string
  sql: string
  runs: (string | number)[][]
  check: 'query' | 'report'
  needsRow?: boolean
  sortKeys?: string[]
  optIns?: QueryCheckOptIns
}
interface Findings { problems: string[]; warnings: string[]; createdName: boolean; keyLiteral: boolean }

/** Tables and fields the checks name that the start lacks: what the exercise asks the pupil to create (lower case). */
function createdNames(task: TaskDef): Set<string> {
  const model = task.start.model
  const tables = new Set(model.tables.map((t) => lower(t.name)))
  const fields = new Set(model.tables.flatMap((t) => t.fields.map((f) => lower(f.name))))
  const out = new Set<string>()
  const table = (n: string) => { if (!tables.has(lower(n))) out.add(lower(n)) }
  const field = (n: string) => { if (!fields.has(lower(n))) out.add(lower(n)) }
  for (const c of task.checks) {
    switch (c.kind) {
      case 'tableExists': case 'recordCount': case 'noInvalidData': table(c.table); break
      case 'field': case 'validationRule': table(c.table); field(c.field); break
      case 'primaryKey': table(c.table); c.fields.forEach(field); break
      case 'record': table(c.table); Object.keys(c.match).forEach(field); break
      case 'relationship': table(c.oneTable); table(c.manyTable); field(c.oneField); field(c.manyField); break
      default: break
    }
  }
  return out
}

/** The single table a plain `SELECT … FROM t [WHERE|ORDER|GROUP …]` reads, else undefined. */
function singleSource(sql: string): string | undefined {
  const blank = blankStrings(sql)
  if ((blank.match(/\bfrom\b/gi) ?? []).length !== 1 || /\bjoin\b/i.test(blank)) return undefined
  const m = /\bfrom\s+[[`"]?(\w+)[\]`"]?(?:\s+(?:as\s+)?(?!(?:where|order|group|limit)\b)\w+)?\s*(?:$|;|\b(?:where|order|group|limit)\b)/i.exec(blank)
  return m?.[1]
}

/** Runs each reference SQL on both datasets: errors, empty or everything-results, missing sort keys, lint. */
async function referenceFindings(c: Check, created: Set<string>): Promise<Findings> {
  let model: DatabaseModel, visible: Dataset, hidden: Dataset
  let jobs: SqlJob[]
  if (c.kind === 'query') {
    ;({ referenceModel: model, visible, hidden } = c)
    jobs = [{ what: 'the reference query', sql: c.referenceSql, runs: c.parameterRuns?.map((r) => r.reference) ?? [[]], check: 'query', sortKeys: c.sortKeys, optIns: c as QueryCheckOptIns }]
  } else if (c.kind === 'report' && c.result) {
    ;({ referenceModel: model, visible, hidden } = c.result)
    jobs = c.result.totals.map((t, i) => ({ what: `the reference SQL of total ${i + 1}`, sql: t.referenceSql, runs: [[]], check: 'report' as const, needsRow: true }))
  } else return { problems: [], warnings: [], createdName: false, keyLiteral: false }
  const label = labelOf(c.id)
  const f: Findings = { problems: [], warnings: [], createdName: false, keyLiteral: false }
  const keys = keyNames(model)
  for (const job of jobs) {
    const what = job.check === 'query' ? 'the reference SQL' : job.what
    for (const m of lintReferenceSql(job.sql)) f.problems.push(MSG.lint(label, what, m))
    if (job.optIns?.allowKeyLiterals) continue
    const What = job.check === 'query' ? 'The reference query' : `The ${job.what.replace(/^the /, '')}`
    const ids = findKeyLiteral(job.sql, keys)
    if (ids !== undefined) {
      f.keyLiteral = true
      f.problems.push(MSG.keyLiteral(label, What, ids))
    } else {
      // Spelling-independent: does the result change when only the ID numbers change?
      const shift = await referenceKeyShift(job.sql, model, visible, job.runs)
      if (shift.error !== undefined) f.warnings.push(MSG.keyShiftFailed(label, shift.error))
      else if (shift.differs) {
        if (/\blimit\b/i.test(blankStrings(job.sql)) && limitMayTie(job.sql, keys)) f.warnings.push(MSG.keyShuffleLimit(label, What, job.check))
        else {
          f.keyLiteral = true
          f.problems.push(MSG.keyShuffle(label, What, job.check))
        }
      }
    }
  }
  const startTables = new Set(model.tables.map((t) => lower(t.name)))
  const startFields = new Set(model.tables.flatMap((t) => t.fields.map((x) => lower(x.name))))
  const visibleRows = new Map<SqlJob, boolean>()
  for (const [name, data] of [['visible', visible], ['hidden', hidden]] as const) {
    let db: AccessDb
    try {
      db = await AccessDb.create(model, data)
    } catch (e) {
      f.problems.push(MSG.dataFailed(label, name, errorText(e)))
      continue
    }
    try {
      for (const job of jobs) {
        for (const params of job.runs) {
          let columns: string[], rows: unknown[]
          try {
            ;({ columns, rows } = db.exec(job.sql, params))
          } catch (e) {
            const missing = /no such (table|column): ([\w.]+)/i.exec(errorText(e))
            const missingName = missing?.[2].split('.').pop() ?? ''
            const absent = missing && !(missing[1].toLowerCase() === 'table' ? startTables : startFields).has(lower(missingName))
            if (missing && absent && created.has(lower(missingName))) {
              f.createdName = true
              f.problems.push(MSG.createdByExercise(label, job.what, missing[1].toLowerCase() === 'table' ? 'table' : 'field', missingName, job.check))
            } else {
              f.problems.push(MSG.sqlFails(label, job.what, name, errorText(e)))
              if (missing && absent) f.problems.push(MSG.mayBeCreated(label, missingName, job.check))
            }
            break
          }
          if (job.needsRow && rows.length === 0) f.problems.push(MSG.noRows(label, job.what, name))
          if (job.check === 'query' && !job.optIns?.allowEmptyResult) {
            if (name === 'visible' && rows.length === 0) f.problems.push(MSG.emptyVisible(label))
            if (name === 'hidden' && rows.length === 0 && visibleRows.get(job)) f.warnings.push(MSG.emptyHidden(label))
          }
          if (name === 'visible') {
            if (rows.length > 0) visibleRows.set(job, true)
            for (const k of job.sortKeys ?? []) if (!columns.some((col) => col.toLowerCase() === k.toLowerCase())) f.problems.push(MSG.sortKey(label, k, columns))
            const source = job.check === 'query' && !job.optIns?.allowAllRows && rows.length > 0 ? singleSource(job.sql) : undefined
            if (source) {
              try {
                const n = Number(db.exec(`SELECT COUNT(*) FROM "${source.replace(/"/g, '""')}"`).rows[0][0])
                if (n === rows.length) f.warnings.push(MSG.allRows(label, model.tables.find((t) => lower(t.name) === lower(source))?.name ?? source))
              } catch {
                // not a table (a CTE or view name): nothing to compare with
              }
            }
          }
        }
      }
    } finally {
      db.close()
    }
  }
  return { problems: [...new Set(f.problems)], warnings: [...new Set(f.warnings)], createdName: f.createdName, keyLiteral: f.keyLiteral }
}

// ----- the model answer -----

const isObjList = (x: unknown) => Array.isArray(x) && x.every(isObj)

function isDatabase(x: unknown): x is { model: DatabaseModel; data: Dataset } {
  if (!isObj(x) || !isObj(x.model) || !isObj(x.data)) return false
  const m = x.model
  if (!isObjList(m.tables) || !isObjList(m.relationships) || !isObjList(m.queries)) return false
  if ((m.forms !== undefined && !isObjList(m.forms)) || (m.reports !== undefined && !isObjList(m.reports))) return false
  return Object.values(x.data).every(isObjList)
}

/** Problems with the model answer as a database of its own (it must build before checks can say anything). */
async function exampleProblems(x: unknown): Promise<string[]> {
  if (!isDatabase(x)) return [MSG.badExample]
  const records = Object.values(x.data).reduce((n, rows) => n + rows.length, 0)
  if (records > MAX_EXAMPLE_RECORDS) return [MSG.exampleTooBig(records)]
  const names = new Set(x.model.tables.map((t) => t.name))
  const unknown = Object.keys(x.data).filter((k) => !names.has(k))
  if (unknown.length) return unknown.map(MSG.exampleUnknownTable)
  try {
    ;(await AccessDb.create(x.model, x.data)).close()
  } catch (e) {
    return [MSG.exampleBuild(errorText(e))]
  }
  return []
}

/** Whether the reference SQL or the model answer's query picks rows by literal ID numbers (a hard-coded list of IDs). */
function usesKeyLiterals(c: QueryCheck, example: { model: DatabaseModel }): boolean {
  return findKeyLiteral(c.referenceSql, keyNames(c.referenceModel)) !== undefined || exampleKeyLiteral(c, example) !== undefined
}

const cellKey = (v: CellValue | unknown) => (v === true ? '-1' : v === false ? '0' : v === null || v === undefined ? '' : String(v).trim().toLowerCase())
const rowKey = (row: unknown[]) => JSON.stringify(row.map(cellKey).sort())
const shownRow = (columns: string[], row: unknown[]) => {
  const text = JSON.stringify(Object.fromEntries(columns.map((c, i) => [c, row[i]])))
  return text.length > 200 ? text.slice(0, 199) + '…}' : text
}

/** A hidden row that is in one result and not the other, said in words; undefined if it can't be found. */
async function differingHiddenRow(c: QueryCheck, example: { model: DatabaseModel }): Promise<string | undefined> {
  const q = example.model.queries.find((x) => lower(x.name) === lower(c.query))
  if (!q) return undefined
  let db: AccessDb | undefined
  try {
    const cq = compileQuery(q, { ...c.referenceModel, queries: example.model.queries })
    db = await AccessDb.create(c.referenceModel, c.hidden)
    const run = c.parameterRuns?.[0] ?? { pupil: {}, reference: [] }
    const ref = db.exec(c.referenceSql, run.reference)
    const mine = runQuery(db, cq, run.pupil)
    const mineKeys = new Set(mine.rows.map(rowKey))
    const refKeys = new Set(ref.rows.map(rowKey))
    const onlyRef = ref.rows.find((r) => !mineKeys.has(rowKey(r)))
    if (onlyRef) return MSG.onlyIn(shownRow(ref.columns, onlyRef), 'reference')
    const onlyMine = mine.rows.find((r) => !refKeys.has(rowKey(r)))
    if (onlyMine) return MSG.onlyIn(shownRow(mine.columns, onlyMine), 'example')
    return undefined
  } catch {
    return undefined
  } finally {
    db?.close()
  }
}

/** Author-voiced problems for a check that fails with the model answer. */
async function failureProblem(c: Check, r: CheckResult, criterionId: string, example: { model: DatabaseModel }): Promise<string> {
  const ids = r.misconceptions.map((m) => m.id)
  if (ids.includes('typed-total')) return MSG.hardCoded(criterionId)
  if (c.kind === 'query' && ids.includes('works-only-on-visible-data')) {
    if (usesKeyLiterals(c, example)) return MSG.hardCoded(criterionId)
    return MSG.wrongOnHidden(criterionId, (await differingHiddenRow(c, example)) ?? MSG.someHiddenRow)
  }
  // A report total or calculated box that is right only on the visible data (no typed-in value found).
  if (c.kind === 'report' && /other data|^=Count\(\[/.test(r.message)) return MSG.wrongOnHidden(criterionId, MSG.someHiddenRow)
  return MSG.failsWithExample(criterionId, r.message)
}

function statusOf(criterion: LessonInfo['criteria'][number], results: CheckResult[]): CheckStatus {
  const mine = results.filter((r) => criterion.checkIds.includes(r.checkId))
  if (mine.some((r) => r.status === 'fail')) return 'fail'
  if (mine.length === 0 || mine.some((r) => r.status === 'unsure')) return 'unsure'
  return 'pass'
}

/**
 * Dry-runs a lesson: compiles it, runs each reference SQL on the visible and hidden data, runs the checks
 * on the starting database and on the model answer (`opts.example`, else the lesson's `exercise.example`).
 * `ok` is true only when there are no problems. Never throws and never mutates its inputs.
 */
export async function checkLesson(input: Lesson, opts: CheckLessonOptions = {}): Promise<ValidationReport> {
  try {
    // A model answer given here replaces the stored one, so a broken stored one must not block compiling.
    let lessonInput: unknown = input
    if (opts.example !== undefined && isObj(input) && isObj(input.exercise)) {
      const { example: _ignored, ...exercise } = input.exercise
      lessonInput = { ...input, exercise }
    }
    const compiled = compileLesson(lessonInput as Lesson, opts)
    const warnings = compiled.warnings.map(fmt)
    if (!compiled.ok) return { ok: false, problems: compiled.errors.map(fmt), atStart: [], warnings }
    const { task } = compiled
    const criteria = (task.lesson?.criteria ?? []).filter((c) => !c.selfCheck)
    if (criteria.length === 0) return { ok: false, problems: [MSG.noCriteria], atStart: [], warnings }

    const problems: string[] = []
    const created = createdNames(task)
    const quiet = new Set<string>() // checks already explained by an author-voiced problem
    const keyFlagged = new Set<string>() // checks whose reference picks records by ID
    for (const c of task.checks) {
      const f = await referenceFindings(c, created)
      problems.push(...f.problems)
      warnings.push(...f.warnings)
      if (f.createdName || f.keyLiteral) quiet.add(c.id)
      if (f.keyLiteral) keyFlagged.add(c.id)
    }

    const startResults = await runChecks(task.checks, structuredClone(task.start))
    const atStart = criteria.map((c) => ({ criterionId: c.id, status: statusOf(c, startResults) }))
    for (const a of atStart) if (a.status === 'pass') problems.push(MSG.alreadyPasses(a.criterionId))
    for (const r of startResults) if (r.status === 'unsure' && !quiet.has(r.checkId)) problems.push(MSG.unsureAtStart(labelOf(r.checkId), r.message))
    for (const [i, c] of criteria.entries()) {
      if (c.checkIds.length < 2 || atStart[i].status === 'pass') continue
      for (const r of startResults) if (c.checkIds.includes(r.checkId) && r.status === 'pass') warnings.push(MSG.checkAlreadyPasses(labelOf(r.checkId)))
    }

    const example = opts.example !== undefined ? opts.example : isObj(input) && isObj(input.exercise) ? input.exercise.example : undefined
    if (example === undefined) {
      problems.push(MSG.noExample)
      return { ok: false, problems, atStart, warnings }
    }
    const bad = await exampleProblems(example)
    if (bad.length || !isDatabase(example)) {
      problems.push(...bad)
      return { ok: false, problems, atStart, warnings }
    }
    for (const c of task.checks) {
      if (c.kind !== 'query' || (c as QueryCheckOptIns).allowKeyLiterals) continue
      const ids = exampleKeyLiteral(c, example)
      if (ids === undefined) {
        const shift = await exampleKeyShift(c, example)
        const failed = shift.error !== undefined ? MSG.keyShiftFailed(labelOf(c.id), shift.error) : undefined
        if (failed !== undefined && !warnings.includes(failed)) warnings.push(failed)
        if (!shift.differs) continue
      }
      // When the reference is flagged too, that problem already stops the lesson: a warning is enough.
      if (keyFlagged.has(c.id)) {
        if (ids !== undefined) warnings.push(MSG.exampleKeyLiteral(labelOf(c.id), ids))
        continue
      }
      // With a clean reference, the model answer's ID numbers are the only thing that makes this pass.
      problems.push(ids !== undefined ? MSG.exampleKeyProblem(labelOf(c.id), ids) : MSG.exampleKeyShuffle(labelOf(c.id)))
      quiet.add(c.id)
    }
    const results = await runChecks(task.checks, structuredClone({ model: example.model, data: example.data }))
    const withExample = criteria.map((c) => {
      const status = statusOf(c, results)
      const mine = results.filter((r) => c.checkIds.includes(r.checkId))
      const shown = status === 'pass' ? mine : mine.filter((r) => r.status !== 'pass')
      return { criterionId: c.id, status, message: shown.map((r) => r.message).join(' ') }
    })
    const byId = new Map(task.checks.map((c) => [c.id, c]))
    for (const r of results) {
      if (quiet.has(r.checkId)) continue
      if (r.status === 'fail') problems.push(await failureProblem(byId.get(r.checkId)!, r, compiled.criterionOf[r.checkId], example))
      else if (r.status === 'unsure') problems.push(MSG.unsureWithExample(labelOf(r.checkId), r.message))
    }
    return { ok: problems.length === 0, problems, atStart, withExample, warnings }
  } catch (e) {
    return { ok: false, problems: [MSG.failed(errorText(e))], atStart: [], warnings: [] }
  }
}
