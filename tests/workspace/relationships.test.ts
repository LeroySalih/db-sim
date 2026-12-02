import { describe, expect, it } from 'vitest'
import { starterLibrary } from '../../src/starter/library'
import { newWorkspace } from '../../src/workspace/workspace'
import { addRelationship, autoJoins, deleteRelationship, editRelationship, moveTableBox, relationshipKind } from '../../src/workspace/relationships'
import type { Field, Relationship } from '../../src/model/types'
import type { Workspace } from '../../src/workspace/types'

const lib = (): Workspace => newWorkspace(starterLibrary.model, starterLibrary.data)
const bare = (): Workspace => {
  const ws = lib()
  return { ...ws, model: { ...ws.model, relationships: [] } }
}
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
const booksLoans: Omit<Relationship, 'id'> = {
  oneTable: 'tblBooks', oneField: 'BookID', manyTable: 'tblLoans', manyField: 'BookID',
  enforceIntegrity: true, cascadeUpdate: false, cascadeDelete: false,
}

describe('addRelationship', () => {
  it('adds tblBooks to tblLoans one-to-many with integrity', async () => {
    const ws = bare()
    const before = JSON.stringify(ws)
    const r = mustOk(await addRelationship(ws, booksLoans)).value
    expect(r.kind).toBe('OneToMany')
    expect(r.ws.model.relationships).toHaveLength(1)
    expect(r.ws.model.relationships[0]).toMatchObject({ id: 'tblBooks.BookID-tblLoans.BookID', enforceIntegrity: true })
    expect(JSON.stringify(ws)).toBe(before)
  })

  it('a second relationship on the same pair is refused', async () => {
    const ws = mustOk(await addRelationship(bare(), booksLoans)).value.ws
    const r = await addRelationship(ws, { ...booksLoans, enforceIntegrity: false })
    expect(r.ok).toBe(false)
  })

  it('mismatched data types use the Plan 1 message', async () => {
    const r = await addRelationship(bare(), { ...booksLoans, manyField: 'LoanDate' })
    expect(r).toEqual({ ok: false, message: 'Relationship must be on the same number of fields with the same data types.' })
  })

  it('existing orphan rows refuse enforcement', async () => {
    const ws = bare()
    const loans = ws.data['tblLoans']
    const orphaned: Workspace = { ...ws, data: { ...ws.data, tblLoans: [{ ...loans[0], BookID: 99999 }, ...loans.slice(1)] } }
    const r = await addRelationship(orphaned, booksLoans)
    expect(r).toEqual({ ok: false, message: "Data in the table 'tblLoans' violates referential integrity rules." })
    expect(mustOk(await addRelationship(orphaned, { ...booksLoans, enforceIntegrity: false })).value.ws.model.relationships).toHaveLength(1)
  })

  it('cascades are cleared when enforcement is off', async () => {
    const r = mustOk(await addRelationship(bare(), { ...booksLoans, enforceIntegrity: false, cascadeUpdate: true, cascadeDelete: true })).value
    expect(r.ws.model.relationships[0]).toMatchObject({ cascadeUpdate: false, cascadeDelete: false })
  })

  it('unknown tables or fields come back as failures', async () => {
    expect((await addRelationship(bare(), { ...booksLoans, manyTable: 'nope' })).ok).toBe(false)
    expect((await addRelationship(bare(), { ...booksLoans, manyField: 'nope' })).ok).toBe(false)
  })
})

describe('editRelationship', () => {
  it('clears cascades when enforcement is turned off', () => {
    const ws = lib()
    const id = ws.model.relationships[0].id
    return editRelationship(ws, id, { enforceIntegrity: false, cascadeUpdate: true, cascadeDelete: true }).then((r) => {
      expect(mustOk(r).value.model.relationships.find((x) => x.id === id)).toMatchObject({ enforceIntegrity: false, cascadeUpdate: false, cascadeDelete: false })
    })
  })

  it('re-validates when turning enforcement on', async () => {
    const ws = mustOk(await addRelationship(bare(), { ...booksLoans, enforceIntegrity: false })).value.ws
    const loans = ws.data['tblLoans']
    const orphaned: Workspace = { ...ws, data: { ...ws.data, tblLoans: [{ ...loans[0], BookID: 99999 }, ...loans.slice(1)] } }
    const r = await editRelationship(orphaned, ws.model.relationships[0].id, { enforceIntegrity: true, cascadeUpdate: false, cascadeDelete: false })
    expect(r.ok).toBe(false)
    const ok = await editRelationship(ws, ws.model.relationships[0].id, { enforceIntegrity: true, cascadeUpdate: true, cascadeDelete: false })
    expect(mustOk(ok).value.model.relationships[0]).toMatchObject({ enforceIntegrity: true, cascadeUpdate: true })
  })

  it('unknown id fails', async () => {
    expect((await editRelationship(lib(), 'zzz', { enforceIntegrity: false, cascadeUpdate: false, cascadeDelete: false })).ok).toBe(false)
  })
})

describe('deleteRelationship', () => {
  it('removes it', () => {
    const ws = lib()
    const id = ws.model.relationships[0].id
    const r = mustOk(deleteRelationship(ws, id)).value
    expect(r.model.relationships.find((x) => x.id === id)).toBeUndefined()
    expect(ws.model.relationships.length).toBeGreaterThan(r.model.relationships.length)
    expect(deleteRelationship(ws, 'zzz').ok).toBe(false)
  })
})

describe('relationshipKind', () => {
  it('detects one-to-one on a primary-key many side', () => {
    const ws = lib()
    const rel = { ...ws.model.relationships[0], manyTable: 'tblBooks', manyField: 'BookID' }
    expect(relationshipKind(ws.model, rel)).toBe('OneToOne')
    expect(relationshipKind(ws.model, ws.model.relationships[0])).toBe('OneToMany')
  })
  it('detects one-to-one on a unique-indexed many side', () => {
    const ws = patchField(lib(), 'tblLoans', 'BookID', { indexed: 'YesNoDuplicates' })
    expect(relationshipKind(ws.model, ws.model.relationships[0])).toBe('OneToOne')
  })
  it('needs both sides unique, like Plan 1 (a unique many side alone is one-to-many)', async () => {
    const ws = bare()
    // one side tblLoans.MemberID (not unique), many side tblMembers.MemberID (primary key)
    const rel = { ...booksLoans, oneTable: 'tblLoans', oneField: 'MemberID', manyTable: 'tblMembers', manyField: 'MemberID', enforceIntegrity: false }
    expect(relationshipKind(ws.model, rel)).toBe('OneToMany')
    expect(mustOk(await addRelationship(ws, rel)).value.kind).toBe('OneToMany')
    // both primary keys: one-to-one in both
    const both = { ...booksLoans, manyTable: 'tblMembers', manyField: 'MemberID', enforceIntegrity: false }
    expect(relationshipKind(ws.model, both)).toBe('OneToOne')
    expect(mustOk(await addRelationship(ws, both)).value.kind).toBe('OneToOne')
  })
})

describe('autoJoins', () => {
  it('returns joins only for tables in sources', () => {
    const { model } = lib()
    expect(autoJoins(model, ['tblBooks', 'tblLoans'])).toEqual([
      { leftTable: 'tblBooks', leftField: 'BookID', rightTable: 'tblLoans', rightField: 'BookID' },
    ])
    expect(autoJoins(model, ['tblBooks', 'tblMembers'])).toEqual([])
    expect(autoJoins(model, ['tblBooks', 'someSavedQuery'])).toEqual([])
  })
})

describe('moveTableBox', () => {
  it('stores the position without mutating', () => {
    const ws = lib()
    const moved = moveTableBox(ws, 'tblBooks', { x: 10, y: 20 })
    expect(moved.layout.relationships['tblBooks']).toEqual({ x: 10, y: 20 })
    expect(ws.layout.relationships['tblBooks']).toBeUndefined()
  })
})

describe('relationship ids (M1)', () => {
  it('a new relationship never reuses an existing id (e.g. one kept through a table rename)', async () => {
    const ws = bare()
    const stale: Relationship = { ...booksLoans, id: 'tblBooks.BookID-tblLoans.BookID', oneTable: 'tblMembers', oneField: 'MemberID', manyField: 'MemberID' }
    const withStale = { ...ws, model: { ...ws.model, relationships: [stale] } }
    const r = mustOk(await addRelationship(withStale, booksLoans)).value
    const ids = r.ws.model.relationships.map((x) => x.id)
    expect(new Set(ids).size).toBe(2)
  })
})

