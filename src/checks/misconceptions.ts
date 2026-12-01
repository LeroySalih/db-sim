// Misconception detectors. When a pupil's query gives the wrong answer, each
// detector proposes corrected versions (mutants) of the pupil's design. A
// misconception is reported only if one of its mutants matches the reference on
// both the visible and the hidden data, so a wrong explanation is never given.

import { ParseError } from '../dialect/ast'
import { autocorrectCriteria } from '../dialect/autocorrect'
import { tokenize, type Token } from '../dialect/lexer'
import { parseCriteria } from '../dialect/parser'
import { AccessDb } from '../engine/database'
import type { DatabaseModel, DataType, GridColumn, QueryDef } from '../model/types'
import { ALIAS, compileQuery } from '../query/compile'
import { compareOnDatabase, compileModel, promptProblem } from './queryChecks'
import type { QueryCheck } from './types'

export interface Detector {
  id: string
  message: string
  /** Corrected versions of the pupil's query; the input is never changed. */
  mutate(q: QueryDef, model: DatabaseModel): QueryDef[]
  /** A misconception visible from the design alone, without running any mutant. */
  detectStatically?(q: QueryDef, model: DatabaseModel): boolean
}

/** Most misconceptions reported for one query. */
const MAX_REPORTED = 2
/** Most mutants run against the reference for one query. */
export const MAX_MUTANTS = 200

const lower = (s: string) => s.toLowerCase()
const unbracket = (s: string) => s.trim().replace(/^\[(.*)\]$/, '$1')
const quote = (s: string) => `"${s.replace(/"/g, '""')}"`
const DECIMAL = /^-?\d+(\.\d+)?$/
const NUMERIC_FIELDS: ReadonlySet<DataType> = new Set(['Number', 'Currency', 'AutoNumber'])
const AGGREGATE_TOTALS = new Set(['Sum', 'Avg', 'Count', 'Min', 'Max'])

/** The table field a grid column shows directly, if any. */
function fieldOf(col: GridColumn, q: QueryDef, model: DatabaseModel) {
  const name = lower(unbracket(col.field))
  const sources = col.table ? [col.table] : q.sources
  for (const s of sources) {
    const table = model.tables.find((t) => lower(t.name) === lower(s))
    const field = table?.fields.find((f) => lower(f.name) === name)
    if (field) return field
  }
  return undefined
}

const isAggregate = (col: GridColumn, q: QueryDef) => q.totals && AGGREGATE_TOTALS.has(col.total ?? 'GroupBy')

/** The type the compiler autocorrects a column's criteria against (null for aggregates and calculations). */
function criteriaType(col: GridColumn, q: QueryDef, model: DatabaseModel): DataType | null {
  if (isAggregate(col, q)) return null
  return fieldOf(col, q, model)?.type ?? null
}

/** True when a column's value is a number: a numeric field, a calculation, or a numeric total. */
function isNumericColumn(col: GridColumn, q: QueryDef, model: DatabaseModel): boolean {
  const field = fieldOf(col, q, model)
  if (q.totals && (col.total === 'Sum' || col.total === 'Avg' || col.total === 'Count')) return true
  if (field) return NUMERIC_FIELDS.has(field.type)
  return ALIAS.test(col.field.trim())
}

/** Cell text as the compiler sees it after autocorrect. */
const corrected = (cell: string, col: GridColumn, q: QueryDef, model: DatabaseModel) =>
  autocorrectCriteria(cell, criteriaType(col, q, model)).trim()

function tokensOf(text: string): Token[] | null {
  try {
    return tokenize(text)
  } catch (e) {
    if (e instanceof ParseError) return null
    throw e
  }
}

const replaceToken = (text: string, tok: Token, by: string) => text.slice(0, tok.pos) + by + text.slice(tok.end)
const isKw = (tok: Token | undefined, ...words: string[]) => tok?.t === 'ident' && words.includes(lower(tok.v))

/**
 * One mutant per alternative text of each non-empty criteria cell. `alternatives`
 * receives the autocorrected cell text and returns replacement texts.
 */
function cellMutants(
  q: QueryDef,
  model: DatabaseModel,
  alternatives: (text: string, col: GridColumn) => string[],
): QueryDef[] {
  const out: QueryDef[] = []
  q.columns.forEach((col, c) => {
    col.criteria.forEach((cell, r) => {
      if (cell.trim() === '') return
      for (const alt of alternatives(corrected(cell, col, q, model), col)) {
        const m = structuredClone(q)
        m.columns[c].criteria[r] = alt
        out.push(m)
      }
    })
  })
  return out
}

/** Criteria rows that have at least one non-empty cell. */
const usedRows = (q: QueryDef) =>
  new Set(q.columns.flatMap((col) => col.criteria.flatMap((cell, r) => (cell.trim() === '' ? [] : [r]))))

function isTopLevelOr(text: string): boolean | null {
  try {
    const e = parseCriteria(text)
    return e.k === 'bin' && e.op === 'Or'
  } catch (e) {
    if (e instanceof ParseError) return null
    throw e
  }
}

/** All criteria rows merged into the Criteria row, so they combine with AND. */
function mergeRows(q: QueryDef, model: DatabaseModel): QueryDef[] {
  if (usedRows(q).size < 2) return []
  const m = structuredClone(q)
  for (const col of m.columns) {
    const cells = col.criteria.filter((cell) => cell.trim() !== '').map((cell) => corrected(cell, col, q, model))
    // Joining "a Or b" with And would change its meaning.
    if (cells.length > 1 && cells.some((cell) => isTopLevelOr(cell) !== false)) return []
    col.criteria = cells.length ? [cells.join(' And ')] : []
  }
  return [m]
}

/** Each column's Criteria-row cell moved to its own row, so they combine with OR. */
function splitRow(q: QueryDef): QueryDef[] {
  const rows = usedRows(q)
  if (rows.size !== 1 || !rows.has(0)) return []
  const withCriteria = q.columns.filter((col) => (col.criteria[0] ?? '').trim() !== '')
  if (withCriteria.length < 2) return []
  const m = structuredClone(q)
  let row = 0
  for (const col of m.columns) {
    const cell = col.criteria[0] ?? ''
    if (cell.trim() === '') continue
    col.criteria = new Array<string>(row).fill('').concat(cell)
    row++
  }
  return [m]
}

/** `Like "x"` with no wildcard becomes `Like "x*"` or `Like "*x*"`. */
function addWildcards(text: string): string[] {
  const tokens = tokensOf(text) ?? []
  return tokens.flatMap((tok, i) => {
    if (tok.t !== 'str' || /[*?]/.test(tok.v) || !isKw(tokens[i - 1], 'like')) return []
    return [replaceToken(text, tok, quote(`${tok.v}*`)), replaceToken(text, tok, quote(`*${tok.v}*`))]
  })
}

/** `="x*"` becomes `Like "x*"`. */
function useLike(text: string): string[] {
  const tokens = tokensOf(text) ?? []
  return tokens.flatMap((tok, i) => {
    const next = tokens[i + 1]
    const clauseStart = i === 0 || isKw(tokens[i - 1], 'and', 'or', 'not')
    if (tok.t !== 'op' || tok.v !== '=' || !clauseStart || next?.t !== 'str' || !/[*?]/.test(next.v)) return []
    return [replaceToken(text, tok, 'Like ')]
  })
}

const BOUNDARY_SWAP: Record<string, string> = { '>': '>=', '>=': '>', '<': '<=', '<=': '<' }

/** One mutant per comparison operator, swapping whether the boundary value is included. */
function swapBoundaries(text: string): string[] {
  const tokens = tokensOf(text) ?? []
  return tokens.flatMap((tok) => (tok.t === 'op' && tok.v in BOUNDARY_SWAP ? [replaceToken(text, tok, BOUNDARY_SWAP[tok.v])] : []))
}

/** Every quoted number in a numeric column's criteria unquoted (except Like patterns). */
function unquoteNumbers(q: QueryDef, model: DatabaseModel): QueryDef[] {
  const m = structuredClone(q)
  let changed = false
  m.columns.forEach((col, c) => {
    if (!isNumericColumn(q.columns[c], q, model)) return
    col.criteria = col.criteria.map((cell) => {
      if (cell.trim() === '') return cell
      const text = corrected(cell, q.columns[c], q, model)
      const tokens = tokensOf(text)
      if (!tokens) return cell
      // Right to left, so earlier token positions stay valid.
      let out = text
      for (let i = tokens.length - 1; i >= 0; i--) {
        const tok = tokens[i]
        if (tok.t === 'str' && DECIMAL.test(tok.v.trim()) && !isKw(tokens[i - 1], 'like')) {
          out = replaceToken(out, tok, String(Number(tok.v.trim())))
          changed = true
        }
      }
      return out
    })
  })
  return changed ? [m] : []
}

const sortable = (col: GridColumn) => !/(^|\.)\*$/.test(col.field.trim()) && col.total !== 'Where'

/** Each column's sort added (both directions), removed or flipped. */
function changeSorts(q: QueryDef): QueryDef[] {
  const out: QueryDef[] = []
  q.columns.forEach((col, c) => {
    if (!sortable(col)) return
    const options: (GridColumn['sort'] | undefined)[] = col.sort ? [undefined, col.sort === 'asc' ? 'desc' : 'asc'] : ['asc', 'desc']
    for (const sort of options) {
      const m = structuredClone(q)
      if (sort) m.columns[c].sort = sort
      else delete m.columns[c].sort
      out.push(m)
    }
  })
  return out
}

/** Each column's Show box toggled. */
function toggleShows(q: QueryDef): QueryDef[] {
  return q.columns.map((_, c) => {
    const m = structuredClone(q)
    m.columns[c].show = !m.columns[c].show
    return m
  })
}

/** True when the query's sources fall into more than one group of joined tables. */
function hasUnjoinedSources(q: QueryDef): boolean {
  if (q.sources.length < 2) return false
  const names = q.sources.map(lower)
  const reached = new Set([names[0]])
  for (let grew = true; grew; ) {
    grew = false
    for (const j of q.joins) {
      const [l, r] = [lower(j.leftTable), lower(j.rightTable)]
      if (reached.has(l) !== reached.has(r) && names.includes(l) && names.includes(r)) {
        reached.add(reached.has(l) ? r : l)
        grew = true
      }
    }
  }
  return names.some((n) => !reached.has(n))
}

export const detectors: Detector[] = [
  {
    id: 'criteria-split-across-rows',
    message: 'Your criteria are on separate rows, so Access treats them as OR. Put them on the same row for AND.',
    mutate: mergeRows,
  },
  {
    id: 'criteria-should-be-or',
    message: 'Your criteria are on the same row, so Access treats them as AND. Put them on separate rows for OR.',
    mutate: (q) => splitRow(q),
  },
  {
    id: 'like-without-wildcard',
    message: 'Like needs a wildcard such as * to match part of a value.',
    mutate: (q, model) => cellMutants(q, model, addWildcards),
  },
  {
    id: 'wildcard-without-like',
    message: 'An = sign looks for an exact match, so * is treated as a real character. Use Like for wildcards.',
    mutate: (q, model) => cellMutants(q, model, useLike),
  },
  {
    id: 'boundary',
    message: 'Check your boundary: should the value itself be included (>= or <=)?',
    mutate: (q, model) => cellMutants(q, model, swapBoundaries),
  },
  {
    id: 'sort-wrong',
    message: "Check the Sort row: the field or direction isn't right.",
    mutate: (q) => changeSorts(q),
  },
  {
    id: 'show-wrong',
    message: "Check the Show row: a field is shown that shouldn't be, or hidden when it should be shown.",
    mutate: (q) => toggleShows(q),
  },
  {
    id: 'quoted-number',
    message: "Numbers don't need quotation marks in criteria.",
    mutate: unquoteNumbers,
  },
  {
    id: 'missing-join',
    message: "Your tables aren't joined, so every row is matched with every other row. Add a relationship or join line.",
    mutate: () => [],
    detectStatically: (q) => hasUnjoinedSources(q),
  },
]

/**
 * Explains why the pupil's query `q` gives the wrong answer for `check`, by the first
 * (at most two) detectors whose mutant matches the reference on both datasets.
 * `pupilQueries` are the pupil's saved queries, for queries built on other queries.
 */
export async function detectMisconceptions(
  q: QueryDef,
  check: QueryCheck,
  pupilQueries: QueryDef[] = check.referenceModel.queries,
): Promise<{ id: string; message: string }[]> {
  const model = compileModel(check, pupilQueries)
  let visible: AccessDb | undefined
  let hidden: AccessDb | undefined
  try {
    try {
      visible = await AccessDb.create(check.referenceModel, check.visible)
      hidden = await AccessDb.create(check.referenceModel, check.hidden)
    } catch {
      return []
    }
    const dbs = [visible, hidden]

    /** True only when the query compiles and equals the reference on every run of both datasets. */
    const matches = (mutant: QueryDef): boolean => {
      let cq
      try {
        cq = compileQuery(mutant, model)
      } catch {
        return false
      }
      if (promptProblem(cq, check) !== null) return false
      return dbs.every((db) => compareOnDatabase(db, cq, check).kind === 'equal')
    }

    // A query that already matches has nothing to explain (its mutants could match too).
    if (matches(q)) return []

    const found: { id: string; message: string }[] = []
    let budget = MAX_MUTANTS
    for (const d of detectors) {
      if (found.length >= MAX_REPORTED) break
      let hit = d.detectStatically?.(q, model) ?? false
      if (!hit && budget > 0) {
        let mutants: QueryDef[]
        try {
          mutants = d.mutate(q, model)
        } catch {
          mutants = [] // a detector bug must never turn a plain fail into an error
        }
        for (const mutant of mutants) {
          if (budget-- <= 0) break
          if (matches(mutant)) {
            hit = true
            break
          }
        }
      }
      if (hit) found.push({ id: d.id, message: d.message })
    }
    return found
  } finally {
    visible?.close()
    hidden?.close()
  }
}
