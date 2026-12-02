import { describe, expect, it } from 'vitest'
import { starterLibrary } from '../../src/starter/library'
import { newWorkspace } from '../../src/workspace/workspace'
import { DUPLICATE_KEY_MESSAGE } from '../../src/workspace/design'
import { executeQuery, prepareQuery } from '../../src/workspace/queryRun'
import { deleteRecord, insertRecord, RI_CHILDREN, RI_ORPHAN, updateRecord, validateField } from '../../src/workspace/records'
import type { DatabaseModel, Field, Relationship } from '../../src/model/types'
import type { Workspace } from '../../src/workspace/types'

const lib = (): Workspace => newWorkspace(starterLibrary.model, starterLibrary.data)
const withRel = (ws: Workspace, patch: Partial<Relationship>): Workspace => ({
  ...ws,
  model: { ...ws.model, relationships: ws.model.relationships.map((r) => ({ ...r, ...patch })) },
})
const patchField = (ws: Workspace, table: string, name: string, patch: Partial<Field>): Workspace => ({
  ...ws,
  model: {
    ...ws.model,
    tables: ws.model.tables.map((t) => (t.name === table ? { ...t, fields: t.fields.map((f) => (f.name === name ? { ...f, ...patch } : f)) } : t)),
  },
})
const mustOk = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error('expected ok: ' + JSON.stringify(r))
  return r as Extract<T, { ok: true }>
}
const snapshot = (ws: Workspace) => JSON.stringify(ws)
const emailKeyed = (): Workspace =>
  newWorkspace(
    {
      tables: [
        {
          name: 'tblPeople',
          fields: [
            { name: 'Email', type: 'ShortText', fieldSize: 80 },
            { name: 'Name', type: 'ShortText', fieldSize: 30 },
          ],
          primaryKey: ['Email'],
        },
      ],
      relationships: [],
      queries: [],
    },
    { tblPeople: [{ Email: 'a@x', Name: 'A' }, { Email: 'b@x', Name: 'B' }] },
  )
const member = { FirstName: 'Zed', Surname: 'Young', Year: '9', Email: 'z@school.example' }

describe('validateField', () => {
  it('wraps validateValue', async () => {
    expect(await validateField(lib(), 'tblMembers', 'Year', '9')).toEqual({ ok: true, value: 9 })
    const bad = await validateField(lib(), 'tblMembers', 'Year', 'abc')
    expect(bad.ok).toBe(false)
  })
})

describe('insertRecord', () => {
  it('insert assigns the next AutoNumber and advances the counter', async () => {
    const ws = lib()
    const r = mustOk(await insertRecord(ws, 'tblMembers', member))
    const row = r.value.data.tblMembers[10]
    expect(row).toMatchObject({ MemberID: 11, FirstName: 'Zed', Year: 9 })
    expect(r.value.autoCounters.tblMembers).toBe(11)
    expect(ws.data.tblMembers).toHaveLength(10)
  })

  it("a deleted last record's AutoNumber is not reused", async () => {
    let ws = mustOk(await insertRecord(lib(), 'tblMembers', member)).value
    ws = mustOk(await deleteRecord(ws, 'tblMembers', 10)).value
    ws = mustOk(await insertRecord(ws, 'tblMembers', member)).value
    expect(ws.data.tblMembers[10].MemberID).toBe(12)
  })

  it('insert validates each field and names the failing field', async () => {
    const r = await insertRecord(lib(), 'tblMembers', { ...member, Year: 'abc' })
    expect(r).toMatchObject({ ok: false, field: 'Year' })
  })

  it('validation text is used when set', async () => {
    const ws = patchField(lib(), 'tblMembers', 'Year', { validationRule: '>=7 And <=13', validationText: 'Year must be 7 to 13.' })
    const r = await insertRecord(ws, 'tblMembers', { ...member, Year: '20' })
    expect(r).toEqual({ ok: false, field: 'Year', message: 'Year must be 7 to 13.' })
  })

  it('Required blank gives the Required message', async () => {
    const ws = patchField(lib(), 'tblMembers', 'Surname', { required: true })
    const r = await insertRecord(ws, 'tblMembers', { ...member, Surname: '' })
    expect(r).toEqual({ ok: false, field: 'Surname', message: "You must enter a value in the 'Surname' field." })
    const absent = await insertRecord(ws, 'tblMembers', { FirstName: 'A', Year: '7' })
    expect(absent).toMatchObject({ ok: false, field: 'Surname' })
  })

  it('duplicate primary key is refused with the exact message', async () => {
    const r = await insertRecord(emailKeyed(), 'tblPeople', { Email: 'A@x', Name: 'Dup' })
    expect(r).toEqual({ ok: false, field: 'Email', message: DUPLICATE_KEY_MESSAGE })
  })

  it('Yes duplicates not allowed index refuses a repeat but allows several nulls', async () => {
    const ws = patchField(lib(), 'tblMembers', 'Email', { indexed: 'YesNoDuplicates' })
    const dup = await insertRecord(ws, 'tblMembers', { ...member, Email: 'ava.jones@school.example' })
    expect(dup).toMatchObject({ ok: false, field: 'Email', message: DUPLICATE_KEY_MESSAGE })
    // MemberID 4 already has a null Email; another null is fine.
    const nul = mustOk(await insertRecord(ws, 'tblMembers', { ...member, Email: '' }))
    expect(nul.value.data.tblMembers[10].Email).toBeNull()
  })

  it('composite primary key uniqueness uses the pair', async () => {
    const model: DatabaseModel = {
      tables: [
        {
          name: 'tblPair',
          fields: [
            { name: 'A', type: 'Number', fieldSize: 'LongInteger' },
            { name: 'B', type: 'Number', fieldSize: 'LongInteger' },
          ],
          primaryKey: ['A', 'B'],
        },
      ],
      relationships: [],
      queries: [],
    }
    const ws = newWorkspace(model, { tblPair: [{ A: 1, B: 1 }] })
    mustOk(await insertRecord(ws, 'tblPair', { A: '1', B: '2' }))
    expect(await insertRecord(ws, 'tblPair', { A: '1', B: '1' })).toMatchObject({ ok: false, message: DUPLICATE_KEY_MESSAGE })
  })

  it('orphan loan is refused with the exact message', async () => {
    const r = await insertRecord(lib(), 'tblLoans', { BookID: '999', MemberID: '1' })
    expect(r).toEqual({ ok: false, field: 'BookID', message: RI_ORPHAN('tblBooks') })
    expect(RI_ORPHAN('tblBooks')).toBe("You cannot add or change a record because a related record is required in table 'tblBooks'.")
  })

  it('null foreign key is allowed under enforced integrity', async () => {
    const r = mustOk(await insertRecord(lib(), 'tblLoans', { MemberID: '1' }))
    expect(r.value.data.tblLoans[10]).toMatchObject({ LoanID: 11, BookID: null, MemberID: 1 })
  })

  it('default value is applied when a field is not supplied', async () => {
    const ws = patchField(lib(), 'tblBooks', 'Genre', { defaultValue: 'Fiction' })
    const r = mustOk(await insertRecord(ws, 'tblBooks', { Title: 'T' }))
    expect(r.value.data.tblBooks[10]).toMatchObject({ BookID: 11, Genre: 'Fiction', Author: null })
  })
})

describe('updateRecord', () => {
  it('updates fields and copies rather than mutates', async () => {
    const ws = lib()
    const r = mustOk(await updateRecord(ws, 'tblMembers', 0, { Surname: 'Smythe' }))
    expect(r.value.data.tblMembers[0].Surname).toBe('Smythe')
    expect(ws.data.tblMembers[0].Surname).toBe('Jones')
  })

  it('AutoNumber cannot be edited', async () => {
    const r = await updateRecord(lib(), 'tblMembers', 0, { MemberID: '50' })
    expect(r).toEqual({ ok: false, field: 'MemberID', message: "You can't change this field because it is an AutoNumber." })
  })

  it('update key with cascade update changes children', async () => {
    const ws = withRel(lib(), { cascadeUpdate: true })
    const model: DatabaseModel = { ...ws.model, tables: ws.model.tables.map((t) => (t.name === 'tblBooks' ? { ...t, fields: t.fields.map((f) => (f.name === 'BookID' ? { ...f, type: 'Number', fieldSize: 'LongInteger' } : f)) } : t)) }
    const w2 = { ...ws, model }
    const r = mustOk(await updateRecord(w2, 'tblBooks', 0, { BookID: '100' }))
    expect(r.value.data.tblBooks[0].BookID).toBe(100)
    const ids = r.value.data.tblLoans.filter((l) => l.LoanID === 1 || l.LoanID === 5).map((l) => l.BookID)
    expect(ids).toEqual([100, 100])
    expect(w2.data.tblLoans[0].BookID).toBe(1)
  })

  it('update key without cascade is refused', async () => {
    const model: DatabaseModel = { ...lib().model, tables: lib().model.tables.map((t) => (t.name === 'tblBooks' ? { ...t, fields: t.fields.map((f) => (f.name === 'BookID' ? { ...f, type: 'Number' as const, fieldSize: 'LongInteger' as const } : f)) } : t)) }
    const ws = { ...lib(), model }
    expect(await updateRecord(ws, 'tblBooks', 0, { BookID: '100' })).toEqual({ ok: false, message: RI_CHILDREN('tblLoans') })
  })

  it('changing a foreign key to a missing parent is an orphan', async () => {
    expect(await updateRecord(lib(), 'tblLoans', 0, { BookID: '999' })).toMatchObject({ ok: false, message: RI_ORPHAN('tblBooks') })
  })

  it('duplicate primary key on update is refused, ignoring the row itself', async () => {
    const ws = emailKeyed()
    mustOk(await updateRecord(ws, 'tblPeople', 0, { Email: 'a@x' }))
    expect(await updateRecord(ws, 'tblPeople', 0, { Email: 'b@x' })).toMatchObject({ ok: false, message: DUPLICATE_KEY_MESSAGE })
  })
})

describe('deleteRecord', () => {
  it('delete a book that has loans is refused (exact message)', async () => {
    const r = await deleteRecord(lib(), 'tblBooks', 0)
    expect(r).toEqual({ ok: false, message: RI_CHILDREN('tblLoans') })
    expect(RI_CHILDREN('tblLoans')).toBe("You cannot delete or change the record because table 'tblLoans' includes related records.")
  })

  it('delete a book with no loans works', async () => {
    const r = mustOk(await deleteRecord(lib(), 'tblBooks', 2))
    expect(r.value.data.tblBooks).toHaveLength(9)
  })

  it('delete with cascade removes loans', async () => {
    const ws = withRel(lib(), { cascadeDelete: true })
    const r = mustOk(await deleteRecord(ws, 'tblBooks', 0))
    expect(r.value.data.tblBooks).toHaveLength(9)
    expect(r.value.data.tblLoans.map((l) => l.LoanID)).toEqual([2, 3, 4, 6, 7, 8, 9, 10])
    expect(ws.data.tblLoans).toHaveLength(10)
  })
})

describe('invalid operations', () => {
  it('all operations leave the input workspace untouched on failure', async () => {
    const ws = lib()
    const before = snapshot(ws)
    const ref = ws.data.tblBooks
    const results = [
      await insertRecord(ws, 'tblLoans', { BookID: '999' }),
      await insertRecord(ws, 'tblMembers', { Year: 'abc' }),
      await updateRecord(ws, 'tblLoans', 0, { BookID: '999' }),
      await updateRecord(ws, 'tblMembers', 0, { MemberID: '5' }),
      await deleteRecord(ws, 'tblBooks', 0),
      await deleteRecord(ws, 'tblMembers', 0),
    ]
    expect(results.every((r) => !r.ok)).toBe(true)
    expect(snapshot(ws)).toBe(before)
    expect(ws.data.tblBooks).toBe(ref)
  })

  it('also leaves the workspace untouched on success', async () => {
    const ws = lib()
    const before = snapshot(ws)
    mustOk(await insertRecord(ws, 'tblMembers', member))
    mustOk(await updateRecord(ws, 'tblMembers', 0, { Surname: 'X' }))
    mustOk(await deleteRecord(ws, 'tblBooks', 2))
    expect(snapshot(ws)).toBe(before)
  })

  it('bad table or row index is refused', async () => {
    expect(await insertRecord(lib(), 'nope', {})).toMatchObject({ ok: false })
    expect(await updateRecord(lib(), 'tblBooks', 99, {})).toMatchObject({ ok: false })
    expect(await deleteRecord(lib(), 'tblBooks', -1)).toMatchObject({ ok: false })
  })
})

describe('C3: Yes/No values are never Null', () => {
  it('an inserted record with an untouched Yes/No stores No and matches the criteria No', async () => {
    const ws = mustOk(await insertRecord(lib(), 'tblLoans', { BookID: '1', MemberID: '1', LoanDate: '01/12/2026' })).value
    const added = ws.data.tblLoans[ws.data.tblLoans.length - 1]
    expect(added.Returned).toBe(false)
    const q = {
      name: 'q',
      sources: ['tblLoans'],
      joins: [],
      columns: [
        { field: 'LoanID', table: 'tblLoans', show: true, criteria: [''] },
        { field: 'Returned', table: 'tblLoans', show: true, criteria: ['No'] },
      ],
      totals: false,
    }
    const p = prepareQuery(ws, q)
    if (!p.ok) throw new Error(p.message)
    const r = await executeQuery(ws, p.cq, {})
    if (!r.ok) throw new Error(r.message)
    expect(r.result.rows.map((row) => row[0])).toContain(added.LoanID)
  })

  it('updating a Yes/No to blank stores No', async () => {
    const ws = mustOk(await updateRecord(lib(), 'tblBooks', 0, { InStock: '' })).value
    expect(ws.data.tblBooks[0].InStock).toBe(false)
  })
})
