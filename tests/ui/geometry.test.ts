// Relationships window geometry (Task 11): table boxes, field anchors, relationship lines and
// the 1 / ∞ symbols.
import { describe, expect, it } from 'vitest'
import type { Relationship, Table } from '../../src/model/types'
import { boxRect, fieldAnchor, kindSymbols, lineBetween } from '../../src/ui/relationships/geometry'

const table = (n: number): Table => ({
  name: `t${n}`,
  fields: Array.from({ length: n }, (_, i) => ({ name: `f${i}`, type: 'ShortText' as const })),
  primaryKey: [],
})

const rel = (enforceIntegrity: boolean): Relationship => ({
  id: 'r',
  oneTable: 'a',
  oneField: 'x',
  manyTable: 'b',
  manyField: 'x',
  enforceIntegrity,
  cascadeUpdate: false,
  cascadeDelete: false,
})

describe('geometry', () => {
  it('boxRect height grows with field count', () => {
    const small = boxRect(table(2), { x: 10, y: 20 })
    const big = boxRect(table(5), { x: 10, y: 20 })
    expect(small).toMatchObject({ x: 10, y: 20 })
    expect(big.width).toBe(small.width)
    expect(big.height).toBeGreaterThan(small.height)
    expect(boxRect(table(6), { x: 0, y: 0 }).height - big.height).toBe(big.height - boxRect(table(4), { x: 0, y: 0 }).height)
  })

  it('fieldAnchor is on the chosen side, lower for later fields', () => {
    const r = boxRect(table(3), { x: 100, y: 50 })
    expect(fieldAnchor(r, 0, 'left').x).toBe(100)
    expect(fieldAnchor(r, 0, 'right').x).toBe(100 + r.width)
    expect(fieldAnchor(r, 2, 'left').y).toBeGreaterThan(fieldAnchor(r, 1, 'left').y)
    expect(fieldAnchor(r, 2, 'left').y).toBeLessThan(r.y + r.height)
  })

  it('lineBetween leaves facing sides', () => {
    const one = boxRect(table(3), { x: 0, y: 0 })
    const many = boxRect(table(4), { x: 400, y: 100 })
    const pts = lineBetween(one, 0, many, 2)
    expect(pts).toHaveLength(4) // three segments
    expect(pts[0]).toEqual(fieldAnchor(one, 0, 'right'))
    expect(pts[3]).toEqual(fieldAnchor(many, 2, 'left'))
    // elbow: horizontal, vertical, horizontal
    expect(pts[1].y).toBe(pts[0].y)
    expect(pts[2].x).toBe(pts[1].x)
    expect(pts[3].y).toBe(pts[2].y)

    // many box on the left: exits the left of the one box, enters the right of the many box
    const back = lineBetween(many, 1, one, 0)
    expect(back[0]).toEqual(fieldAnchor(many, 1, 'left'))
    expect(back[3]).toEqual(fieldAnchor(one, 0, 'right'))
  })

  it('overlapping boxes route out the right side', () => {
    const one = boxRect(table(3), { x: 0, y: 0 })
    const many = boxRect(table(3), { x: 60, y: 200 })
    const pts = lineBetween(one, 1, many, 2)
    expect(pts).toHaveLength(4)
    expect(pts[0]).toEqual(fieldAnchor(one, 1, 'right'))
    expect(pts[3]).toEqual(fieldAnchor(many, 2, 'right'))
    expect(pts[1].x).toBeGreaterThan(Math.max(pts[0].x, pts[3].x))
    expect(pts[2].x).toBe(pts[1].x)
  })

  it('kindSymbols shows 1 and ∞ only when enforced', () => {
    expect(kindSymbols(rel(true), 'OneToMany')).toEqual({ one: '1', many: '∞' })
    expect(kindSymbols(rel(true))).toEqual({ one: '1', many: '∞' })
    expect(kindSymbols(rel(true), 'OneToOne')).toEqual({ one: '1', many: '1' })
    expect(kindSymbols(rel(false), 'OneToMany')).toEqual({ one: '', many: '' })
    expect(kindSymbols(rel(false), 'OneToOne')).toEqual({ one: '', many: '' })
  })
})
