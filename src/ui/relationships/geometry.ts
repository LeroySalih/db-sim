// Pure geometry for the Relationships window: table box rectangles, the point where a field's
// line leaves a box, the 3-segment elbow line between two fields, and the 1 / ∞ end symbols.
import type { Relationship, Table } from '../../model/types'

export interface Point {
  x: number
  y: number
}
export interface Rect extends Point {
  width: number
  height: number
}

export const BOX_WIDTH = 170
export const HEADER_HEIGHT = 24
export const ROW_HEIGHT = 20
/** Space under the last field. */
export const BOX_PADDING = 6
/** Shortest horizontal run out of a box before the line turns. */
export const STUB = 24

export function boxRect(table: Table, pos: Point): Rect {
  return { x: pos.x, y: pos.y, width: BOX_WIDTH, height: HEADER_HEIGHT + table.fields.length * ROW_HEIGHT + BOX_PADDING }
}

/** Middle of a field's row, on the left or right edge of its box. */
export function fieldAnchor(rect: Rect, fieldIndex: number, side: 'left' | 'right'): Point {
  return {
    x: side === 'left' ? rect.x : rect.x + rect.width,
    y: rect.y + HEADER_HEIGHT + fieldIndex * ROW_HEIGHT + ROW_HEIGHT / 2,
  }
}

const overlapX = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width

/**
 * Four points (three segments: across, up/down, across) from the one field to the many field,
 * leaving the sides of the boxes that face each other. When the boxes overlap horizontally there
 * are no facing sides, so the line goes out of the right side of both.
 */
export function lineBetween(oneRect: Rect, oneField: number, manyRect: Rect, manyField: number): Point[] {
  if (overlapX(oneRect, manyRect)) {
    const a = fieldAnchor(oneRect, oneField, 'right')
    const b = fieldAnchor(manyRect, manyField, 'right')
    const x = Math.max(a.x, b.x) + STUB
    return [a, { x, y: a.y }, { x, y: b.y }, b]
  }
  const oneLeft = oneRect.x + oneRect.width <= manyRect.x
  const a = fieldAnchor(oneRect, oneField, oneLeft ? 'right' : 'left')
  const b = fieldAnchor(manyRect, manyField, oneLeft ? 'left' : 'right')
  const x = (a.x + b.x) / 2
  return [a, { x, y: a.y }, { x, y: b.y }, b]
}

export type RelationshipKind = 'OneToOne' | 'OneToMany'

/** The symbols drawn at each end of a line: `1` and `∞` (or `1`) only when integrity is enforced. */
export function kindSymbols(
  rel: Pick<Relationship, 'enforceIntegrity'>,
  kind: RelationshipKind = 'OneToMany',
): { one: '1' | ''; many: '∞' | '1' | '' } {
  if (!rel.enforceIntegrity) return { one: '', many: '' }
  return { one: '1', many: kind === 'OneToOne' ? '1' : '∞' }
}

/** The Relationship Type text shown in the Edit Relationships dialog. */
export const kindLabel = (kind: RelationshipKind) => (kind === 'OneToOne' ? 'One-To-One' : 'One-To-Many')
