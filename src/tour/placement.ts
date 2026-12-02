// Where the instruction card goes. Pure geometry (no DOM), so it can be tested without a browser.

export interface Box {
  top: number
  left: number
  width: number
  height: number
}
export interface Size {
  width: number
  height: number
}
export type Side = 'below' | 'above' | 'right' | 'left' | 'corner'
export interface Placement {
  top: number
  left: number
  side: Side
}

/** Grows a box by `pad` on every side (the ring sits just outside the control). */
export const padBox = (b: Box, pad: number): Box => ({ top: b.top - pad, left: b.left - pad, width: b.width + 2 * pad, height: b.height + 2 * pad })

export function sameBox(a: Box | null, b: Box | null): boolean {
  if (a === null || b === null) return a === b
  return Math.abs(a.top - b.top) < 0.5 && Math.abs(a.left - b.left) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)))

/**
 * Puts the card beside the target without covering it: below, else above, else to the right, else to
 * the left, whichever fits first inside the viewport. When none fits (a target as big as the window)
 * or there is no target, the card sits in the bottom-right corner.
 */
export function placeCard(target: Box | null, card: Size, viewport: Size, gap = 14, margin = 8): Placement {
  const maxLeft = viewport.width - card.width - margin
  const maxTop = viewport.height - card.height - margin
  const corner: Placement = { top: Math.max(margin, maxTop), left: Math.max(margin, maxLeft), side: 'corner' }
  if (!target) return corner

  const bottom = target.top + target.height
  const right = target.left + target.width
  const alignedLeft = clamp(target.left, margin, maxLeft)
  const alignedTop = clamp(target.top, margin, maxTop)
  const options: Placement[] = [
    { side: 'below', top: bottom + gap, left: alignedLeft },
    { side: 'above', top: target.top - gap - card.height, left: alignedLeft },
    { side: 'right', top: alignedTop, left: right + gap },
    { side: 'left', top: alignedTop, left: target.left - gap - card.width },
  ]
  const fits = (p: Placement) => p.top >= margin && p.left >= margin && p.top <= maxTop && p.left <= maxLeft
  return options.find(fits) ?? corner
}
