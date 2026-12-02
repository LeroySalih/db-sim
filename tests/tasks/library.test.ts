import { describe, expect, it } from 'vitest'
import { AccessDb } from '../../src/engine/database'
import { starterLibrary } from '../../src/starter/library'
import { taskLibraryModel, taskVisibleData, taskHiddenData } from '../../src/tasks/library'
import type { Dataset } from '../../src/model/types'

const sets: [string, Dataset][] = [
  ['visible', taskVisibleData],
  ['hidden', taskHiddenData],
]

describe('task library scenario', () => {
  it('visible and hidden build into a database without errors', async () => {
    for (const [, data] of sets) {
      const db = await AccessDb.create(structuredClone(taskLibraryModel), structuredClone(data))
      expect(db).toBeTruthy()
    }
  })

  it('has the same tables and fields as the small fixture, with enforced relationships', () => {
    expect(taskLibraryModel.tables.map((t) => t.name)).toEqual(['tblBooks', 'tblMembers', 'tblLoans'])
    expect(taskLibraryModel.tables.map((t) => t.fields.length)).toEqual([7, 5, 6])
    expect(taskLibraryModel.relationships.length).toBe(2)
    expect(taskLibraryModel.relationships.every((r) => r.enforceIntegrity)).toBe(true)
    expect(taskLibraryModel.tables.every((t) => t.primaryKey.length === 1)).toBe(true)
  })

  it('row counts are 40/40/50 in both datasets', () => {
    for (const [, d] of sets) {
      expect([d.tblBooks.length, d.tblMembers.length, d.tblLoans.length]).toEqual([40, 40, 50])
    }
  })

  it('primary keys are consecutive from 1', () => {
    for (const [, d] of sets) {
      expect(d.tblBooks.map((r) => r.BookID)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1))
      expect(d.tblMembers.map((r) => r.MemberID)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1))
      expect(d.tblLoans.map((r) => r.LoanID)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1))
    }
  })

  it('every loan references an existing book and member in both datasets', () => {
    for (const [, d] of sets) {
      const books = new Set(d.tblBooks.map((r) => r.BookID))
      const members = new Set(d.tblMembers.map((r) => r.MemberID))
      for (const l of d.tblLoans) {
        expect(books.has(l.BookID)).toBe(true)
        expect(members.has(l.MemberID)).toBe(true)
      }
    }
  })

  it('text fields respect their field size and money has at most 2 decimals', () => {
    for (const [, d] of sets) {
      for (const t of taskLibraryModel.tables) {
        for (const f of t.fields) {
          for (const row of d[t.name]) {
            const v = row[f.name]
            if (f.type === 'ShortText' && typeof v === 'string') expect(v.length).toBeLessThanOrEqual(f.fieldSize as number)
            if (f.type === 'Currency' && typeof v === 'number') expect(Math.round(v * 100)).toBeCloseTo(v * 100, 6)
            if (f.type === 'YesNo') expect(typeof row[f.name]).toBe('boolean')
          }
        }
      }
    }
  })

  it('visible and hidden share no complete rows', () => {
    for (const t of ['tblBooks', 'tblMembers', 'tblLoans']) {
      const vis = new Set(taskVisibleData[t].map((r) => JSON.stringify(r)))
      for (const r of taskHiddenData[t]) expect(vis.has(JSON.stringify(r))).toBe(false)
    }
  })

  it('boundary rows exist in visible data', () => {
    const b = taskVisibleData.tblBooks
    expect(b.some((r) => r.Price === 10)).toBe(true)
    expect(b.some((r) => r.Price === 9.99)).toBe(true)
    expect(b.some((r) => r.Published === '1999-12-31')).toBe(true)
    expect(b.some((r) => r.Published === '2000-01-01')).toBe(true)
    expect(b.some((r) => r.Published === '2018-01-01')).toBe(true)
    const years = taskVisibleData.tblMembers.map((r) => r.Year as number)
    expect(Math.min(...years)).toBe(7)
    expect(Math.max(...years)).toBe(13)
    const loans = taskVisibleData.tblLoans
    expect(loans.some((r) => r.LoanDate === r.DueDate)).toBe(true)
    expect(loans.some((r) => r.Returned === false)).toBe(true)
  })

  it('documented visible counts hold', () => {
    const d = taskVisibleData
    expect(d.tblBooks.filter((r) => r.Genre === 'Sci-Fi').length).toBe(4)
    expect(d.tblBooks.filter((r) => (r.Price as number) > 10).length).toBe(DOC.over10)
    expect(d.tblBooks.filter((r) => r.Price === 10).length).toBe(DOC.exactly10)
    expect(d.tblBooks.filter((r) => r.Price === 9.99).length).toBe(DOC.is999)
    expect(d.tblBooks.filter((r) => r.InStock === false).length).toBe(DOC.outOfStock)
    expect(d.tblMembers.filter((r) => r.Email === null).length).toBe(DOC.nullEmail)
    expect(d.tblMembers.filter((r) => r.Email === '').length).toBe(DOC.emptyEmail)
    expect(d.tblLoans.filter((r) => r.Returned === false).length).toBe(DOC.notReturned)
  })

  it('hidden data contains the edge cases listed', () => {
    const d = taskHiddenData
    const prices = d.tblBooks.map((r) => r.Price)
    for (const p of [0, 9.99, 10, 10.01]) expect(prices).toContain(p)
    expect(d.tblBooks.some((r) => r.Price === null)).toBe(true)
    expect(d.tblBooks.some((r) => r.Author === null)).toBe(true)
    expect(d.tblBooks.some((r) => r.Published === null)).toBe(true)
    expect(d.tblBooks.some((r) => typeof r.Title === 'string' && r.Title !== r.Title.trim())).toBe(true)
    expect(d.tblBooks.some((r) => r.Genre === 'sci-fi')).toBe(true)
    expect(d.tblBooks.some((r) => r.Genre === 'SCI-FI')).toBe(true)
    for (const dt of ['1999-12-31', '2000-01-01', '2018-01-01']) expect(d.tblBooks.some((r) => r.Published === dt)).toBe(true)
    expect(d.tblMembers.some((r) => r.Email === null)).toBe(true)
    expect(d.tblMembers.some((r) => r.Email === '')).toBe(true)
    const years = d.tblMembers.map((r) => r.Year as number)
    expect(Math.min(...years)).toBe(7)
    expect(Math.max(...years)).toBe(13)
    const loanedMembers = new Set(d.tblLoans.map((r) => r.MemberID))
    const loanedBooks = new Set(d.tblLoans.map((r) => r.BookID))
    expect(d.tblMembers.some((r) => !loanedMembers.has(r.MemberID))).toBe(true)
    expect(d.tblBooks.some((r) => !loanedBooks.has(r.BookID))).toBe(true)
    expect(d.tblLoans.some((r) => r.LoanDate === '2025-12-31 23:59:59')).toBe(true)
    expect(d.tblLoans.some((r) => r.LoanDate === r.DueDate)).toBe(true)
  })

  it('starterLibrary still exports the model with relationships', () => {
    expect(starterLibrary.model.relationships.length).toBe(2)
    expect(starterLibrary.data.tblBooks.length).toBe(10)
  })
})

const DOC = { over10: 14, exactly10: 4, is999: 5, outOfStock: 8, nullEmail: 4, emptyEmail: 2, notReturned: 14 }
