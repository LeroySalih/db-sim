import { describe, expect, test } from 'vitest'
import { loadSql } from '../../src/engine/sql'
import { fromStorage, tableDdl, toStorage } from '../../src/model/storage'
import type { Field, Relationship, Table } from '../../src/model/types'
import { libraryModel } from '../fixtures/library'

const table = (name: string): Table => {
  const t = libraryModel.tables.find((x) => x.name === name)
  if (!t) throw new Error(`fixture has no ${name}`)
  return t
}
const members = table('tblMembers')
const loans = table('tblLoans')
const books = table('tblBooks')

const yesNoField: Field = { name: 'InStock', type: 'YesNo' }
const dateField: Field = { name: 'LoanDate', type: 'DateTime' }
const currencyField: Field = { name: 'Price', type: 'Currency' }
const textField: Field = { name: 'Title', type: 'ShortText' }

const rel: Relationship = {
  id: 'members-loans',
  oneTable: 'tblMembers',
  oneField: 'MemberID',
  manyTable: 'tblLoans',
  manyField: 'MemberID',
  enforceIntegrity: true,
  cascadeUpdate: false,
  cascadeDelete: true,
}

describe('toStorage / fromStorage', () => {
  test('Yes/No is stored as -1 / 0', () => {
    expect(toStorage(yesNoField, true)).toBe(-1)
    expect(toStorage(yesNoField, false)).toBe(0)
    expect(fromStorage(yesNoField, 0)).toBe(false)
    expect(fromStorage(yesNoField, -1)).toBe(true)
  })

  test('null stays null', () => {
    expect(toStorage(textField, null)).toBeNull()
    expect(toStorage(dateField, null)).toBeNull()
    expect(fromStorage(yesNoField, null)).toBeNull()
    expect(fromStorage(currencyField, undefined)).toBeNull()
  })

  test('dates are stored as ISO text, UK entry accepted', () => {
    expect(toStorage(dateField, '01/02/2026')).toBe('2026-02-01')
    expect(toStorage(dateField, '2026-02-01 14:30:00')).toBe('2026-02-01 14:30:00')
    expect(fromStorage(dateField, '2026-02-01')).toBe('2026-02-01')
    expect(() => toStorage(dateField, '31/02/2026')).toThrow()
  })

  test('numbers and text', () => {
    expect(toStorage(currencyField, 7.99)).toBe(7.99)
    expect(toStorage(currencyField, '7.99')).toBe(7.99)
    expect(() => toStorage(currencyField, 'abc')).toThrow()
    expect(fromStorage(currencyField, 7.99)).toBe(7.99)
    expect(toStorage(textField, 'Hello')).toBe('Hello')
    expect(fromStorage(textField, 'Hello')).toBe('Hello')
  })
})

describe('tableDdl', () => {
  test('text columns compare case-insensitively', () => {
    expect(tableDdl(members, [])).toContain('"Surname" TEXT COLLATE NOCASE')
  })

  test('maps each Access type to a SQLite type', () => {
    const ddl = tableDdl(books, [])
    expect(ddl).toContain('"BookID" INTEGER PRIMARY KEY AUTOINCREMENT')
    expect(ddl).toContain('"Price" REAL')
    expect(ddl).toContain('"Published" TEXT')
    expect(ddl).toContain('"InStock" INTEGER')
    expect(tableDdl(members, [])).toContain('"Year" INTEGER')
  })

  test('Single/Double numbers are REAL', () => {
    const t: Table = {
      name: 'tblM',
      fields: [
        { name: 'A', type: 'Number', fieldSize: 'Double' },
        { name: 'B', type: 'Number', fieldSize: 'Single' },
        { name: 'C', type: 'Number', fieldSize: 'Byte' },
      ],
      primaryKey: [],
    }
    const ddl = tableDdl(t, [])
    expect(ddl).toContain('"A" REAL')
    expect(ddl).toContain('"B" REAL')
    expect(ddl).toContain('"C" INTEGER')
  })

  test('composite primary key becomes a PRIMARY KEY clause', () => {
    const t: Table = {
      name: 'tblLink',
      fields: [
        { name: 'A', type: 'Number' },
        { name: 'B', type: 'Number' },
      ],
      primaryKey: ['A', 'B'],
    }
    expect(tableDdl(t, [])).toContain('PRIMARY KEY("A", "B")')
  })

  test('indexed without duplicates becomes UNIQUE', () => {
    const withUniqueEmail: Table = {
      ...members,
      fields: members.fields.map((f) =>
        f.name === 'Email' ? { ...f, indexed: 'YesNoDuplicates' } : f,
      ),
    }
    expect(tableDdl(withUniqueEmail, [])).toMatch(/UNIQUE\("Email"\)/)
    expect(tableDdl(members, [])).not.toContain('UNIQUE')
  })

  test('foreign keys only when integrity is enforced', () => {
    expect(tableDdl(loans, [rel])).toMatch(
      /REFERENCES "tblMembers"\("MemberID"\) ON DELETE CASCADE/,
    )
    expect(tableDdl(loans, [{ ...rel, enforceIntegrity: false }])).not.toContain('REFERENCES')
    expect(tableDdl(loans, [{ ...rel, cascadeUpdate: true }])).toContain('ON UPDATE CASCADE')
    expect(tableDdl(members, [rel])).not.toContain('REFERENCES')
  })

  test('DDL for the fixture runs in SQLite and enforces relationships', async () => {
    const SQL = await loadSql()
    const db = new SQL.Database()
    db.run('PRAGMA foreign_keys = ON')
    for (const t of libraryModel.tables) db.run(tableDdl(t, libraryModel.relationships))
    db.run(`INSERT INTO "tblMembers"("FirstName","Surname") VALUES ('Ann','smith')`)
    expect(db.exec(`SELECT COUNT(*) FROM "tblMembers" WHERE "Surname" = 'SMITH'`)[0].values).toEqual([[1]])
    expect(() =>
      db.run(`INSERT INTO "tblLoans"("BookID","MemberID") VALUES (99, 99)`),
    ).toThrow(/FOREIGN KEY/)
    db.close()
  })
})
