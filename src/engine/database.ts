// SQLite-backed Access database: builds tables from the model, loads a dataset
// and runs SQL with the Access functions registered.

import type { Database } from 'sql.js'
import { tableDdl, toStorage } from '../model/storage'
import type { CellValue, DatabaseModel, Dataset, Table } from '../model/types'
import { registerAccessFunctions } from './functions'
import { loadSql } from './sql'

export interface ResultSet {
  columns: string[]
  rows: CellValue[][]
}

export type SqlValue = string | number | null
export type SqlParams = SqlValue[] | Record<string, SqlValue>

export type SqlErrorCode = 'constraint_fk' | 'constraint_unique' | 'constraint_notnull' | 'syntax' | 'other'

export class SqlError extends Error {
  readonly code: SqlErrorCode
  constructor(code: SqlErrorCode, message: string) {
    super(message)
    this.name = 'SqlError'
    this.code = code
  }

  static from(e: unknown): SqlError {
    if (e instanceof SqlError) return e
    const message = e instanceof Error ? e.message : String(e)
    return new SqlError(codeFor(message), message)
  }
}

function codeFor(message: string): SqlErrorCode {
  if (/FOREIGN KEY constraint failed/i.test(message)) return 'constraint_fk'
  if (/UNIQUE constraint failed/i.test(message)) return 'constraint_unique'
  if (/NOT NULL constraint failed/i.test(message)) return 'constraint_notnull'
  if (/syntax error|incomplete input|unrecognized token/i.test(message)) return 'syntax'
  return 'other'
}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`

/** Orders tables so every enforced relationship's one-side table is created first. */
function creationOrder(model: DatabaseModel): Table[] {
  const ordered: Table[] = []
  const done = new Set<string>()
  const visiting = new Set<string>()
  const visit = (t: Table) => {
    if (done.has(t.name) || visiting.has(t.name)) return // cycles: SQLite checks FKs at use, not at CREATE
    visiting.add(t.name)
    for (const r of model.relationships) {
      if (r.enforceIntegrity && r.manyTable === t.name && r.oneTable !== t.name) {
        const parent = model.tables.find((x) => x.name === r.oneTable)
        if (parent) visit(parent)
      }
    }
    visiting.delete(t.name)
    done.add(t.name)
    ordered.push(t)
  }
  model.tables.forEach(visit)
  return ordered
}

export class AccessDb {
  private readonly db: Database
  private readonly model: DatabaseModel

  private constructor(db: Database, model: DatabaseModel) {
    this.db = db
    this.model = model
  }

  static async create(model: DatabaseModel, data: Dataset): Promise<AccessDb> {
    const SQL = await loadSql()
    const adb = new AccessDb(new SQL.Database(), model)
    try {
      adb.db.run('PRAGMA foreign_keys = ON')
      registerAccessFunctions(adb.db)
      const tables = creationOrder(model)
      for (const t of tables) adb.run(tableDdl(t, model.relationships))
      for (const t of tables) for (const row of data[t.name] ?? []) adb.insert(t.name, row)
    } catch (e) {
      adb.close()
      throw e
    }
    return adb
  }

  /** Runs one statement and returns raw storage values; `params` are positional or named (`{ $name: v }`). */
  exec(sql: string, params: SqlParams = []): ResultSet {
    try {
      const stmt = this.db.prepare(sql)
      try {
        stmt.bind(params)
        const rows: CellValue[][] = []
        while (stmt.step()) rows.push(stmt.get() as CellValue[])
        return { columns: stmt.getColumnNames(), rows }
      } finally {
        stmt.free()
      }
    } catch (e) {
      throw SqlError.from(e)
    }
  }

  insert(table: string, row: Record<string, CellValue>): void {
    const t = this.model.tables.find((x) => x.name === table)
    if (!t) throw new SqlError('other', `The table '${table}' does not exist.`)
    const names = Object.keys(row)
    let values: (string | number | null)[]
    try {
      values = names.map((name) => {
        const f = t.fields.find((x) => x.name === name)
        if (!f) throw new Error(`The field '${name}' does not exist in '${table}'.`)
        return toStorage(f, row[name])
      })
    } catch (e) {
      throw new SqlError('other', e instanceof Error ? e.message : String(e))
    }
    const sql = names.length
      ? `INSERT INTO ${q(table)} (${names.map(q).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`
      : `INSERT INTO ${q(table)} DEFAULT VALUES`
    this.exec(sql, values)
  }

  close(): void {
    this.db.close()
  }

  private run(sql: string): void {
    try {
      this.db.run(sql)
    } catch (e) {
      throw SqlError.from(e)
    }
  }
}
