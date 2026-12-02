// Shared by the Form Design and Report Design edits (src/forms/edit.ts, src/reports/edit.ts): the
// 4px design grid, clamping, unique control names and ids, merging a style patch and applying a
// property patch restricted to what a control kind has. Pure and headless (no React, no DOM).
import type { ControlStyle, Rect } from '../model/types'

/** The design grid (pixels). */
export const GRID = 4
/** The smallest width or height a control can be resized to. */
export const MIN_SIZE = 8

export const snap = (n: number): number => Math.round(n / GRID) * GRID
export const snapUp = (n: number): number => Math.ceil(n / GRID) * GRID
/** `n` kept within [lo, hi] (lo wins when hi < lo). */
export const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(n, Math.max(lo, hi)))
/** A delta or size that is not a finite number counts as 0 (never a NaN rect). */
export const finite = (n: number): number => (Number.isFinite(n) ? n : 0)
export const sameRect = (a: Rect, b: Rect): boolean => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

const lower = (s: string) => s.toLowerCase()

/** `base` if no name in `taken` is the same ignoring case, else `base1`, `base2`… */
export function uniqueName(taken: Iterable<string>, base: string): string {
  const set = new Set([...taken].map(lower))
  if (!set.has(lower(base))) return base
  let n = 1
  while (set.has(lower(`${base}${n}`))) n++
  return `${base}${n}`
}

/** The first `stem<n>` from 0 (Text0, Text1…) that no name in `taken` has, ignoring case. */
export function numberedName(taken: Iterable<string>, stem: string): string {
  const set = new Set([...taken].map(lower))
  let n = 0
  while (set.has(lower(`${stem}${n}`))) n++
  return `${stem}${n}`
}

/** An id not in `ids`: `ctl<n>` after the highest `ctl` number in use. */
export function nextId(ids: Iterable<string>): string {
  const set = new Set(ids)
  let n = 0
  for (const id of set) {
    const m = /^ctl(\d+)$/.exec(id)
    if (m) n = Math.max(n, Number(m[1]))
  }
  let id = `ctl${n + 1}`
  while (set.has(id)) id = `ctl${++n + 1}`
  return id
}

/**
 * `style` with `patch` merged in: a key set to undefined, or bold/italic set to false, is removed.
 * Undefined when nothing is left.
 */
export function mergeStyle(style: ControlStyle | undefined, patch: Partial<ControlStyle>): ControlStyle | undefined {
  const out: Record<string, unknown> = { ...style }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === false) delete out[k]
    else out[k] = v
  }
  return Object.keys(out).length === 0 ? undefined : (out as ControlStyle)
}

/** A control with its style replaced by `mergeStyle` (the SAME control when the style is unchanged). */
export function withStyle<C extends { style?: ControlStyle }>(c: C, patch: Partial<ControlStyle>): C {
  const style = mergeStyle(c.style, patch)
  if (JSON.stringify(style) === JSON.stringify(c.style)) return c
  const out: C = { ...c }
  if (style) out.style = style
  else delete out.style
  return out
}

/**
 * `c` with `patch` applied (keys set to undefined are removed; arrays copied), keeping only the keys
 * in `allowed` (a label has no Control Source, a text box no Caption…). The SAME control when
 * nothing changes.
 */
export function patchControl<C extends object>(c: C, patch: object, allowed: readonly string[]): C {
  const next = { ...c } as Record<string, unknown>
  for (const [k, v] of Object.entries(patch)) {
    if (!allowed.includes(k)) continue
    if (v === undefined) delete next[k]
    else next[k] = Array.isArray(v) ? [...v] : v
  }
  return JSON.stringify(next) === JSON.stringify(c) ? c : (next as C)
}
