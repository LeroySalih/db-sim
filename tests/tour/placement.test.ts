import { describe, expect, it } from 'vitest'
import { padBox, placeCard, sameBox } from '../../src/tour/placement'

const card = { width: 300, height: 120 }
const vp = { width: 1280, height: 720 }

describe('placeCard', () => {
  it('goes below the target when there is room, aligned to its left edge', () => {
    const p = placeCard({ top: 100, left: 200, width: 80, height: 30 }, card, vp)
    expect(p).toEqual({ side: 'below', top: 144, left: 200 })
  })

  it('goes above when there is no room below', () => {
    const p = placeCard({ top: 650, left: 200, width: 80, height: 30 }, card, vp)
    expect(p.side).toBe('above')
    expect(p.top).toBe(650 - 14 - 120)
  })

  it('goes to the side for a tall target at the bottom and top of the window', () => {
    const p = placeCard({ top: 4, left: 10, width: 100, height: 712 }, card, vp)
    expect(p.side).toBe('right')
    expect(p.left).toBe(124)
  })

  it('goes left when the target is against the right edge and tall', () => {
    const p = placeCard({ top: 4, left: 1100, width: 170, height: 712 }, card, vp)
    expect(p.side).toBe('left')
    expect(p.left).toBe(1100 - 14 - 300)
  })

  it('keeps the card inside the window when the target is near the right edge', () => {
    const p = placeCard({ top: 100, left: 1250, width: 25, height: 25 }, card, vp)
    expect(p.side).toBe('below')
    expect(p.left + card.width).toBeLessThanOrEqual(vp.width - 8)
  })

  it('uses the bottom-right corner when nothing fits or there is no target', () => {
    expect(placeCard(null, card, vp)).toEqual({ side: 'corner', top: 592, left: 972 })
    expect(placeCard({ top: 0, left: 0, width: 1280, height: 720 }, card, vp).side).toBe('corner')
  })

  it('never puts the card off the top-left of a small window', () => {
    const p = placeCard(null, card, { width: 200, height: 100 })
    expect(p.top).toBeGreaterThanOrEqual(8)
    expect(p.left).toBeGreaterThanOrEqual(8)
  })
})

describe('box helpers', () => {
  it('padBox grows a box on all sides', () => {
    expect(padBox({ top: 10, left: 20, width: 30, height: 40 }, 4)).toEqual({ top: 6, left: 16, width: 38, height: 48 })
  })
  it('sameBox ignores sub-pixel differences', () => {
    const a = { top: 1, left: 2, width: 3, height: 4 }
    expect(sameBox(a, { ...a, top: 1.2 })).toBe(true)
    expect(sameBox(a, { ...a, top: 3 })).toBe(false)
    expect(sameBox(null, null)).toBe(true)
    expect(sameBox(a, null)).toBe(false)
  })
})
