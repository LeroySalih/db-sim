// Finding what a step points at, and reading the screen for conditions. Pure DOM reads: this file
// never changes the page.
import type { NameMatch, TourCondition, TourTarget } from './types'

const IMPLICIT_SELECTORS: Record<string, string> = {
  button: 'button, input[type="button"], input[type="submit"]',
  link: 'a[href]',
  textbox: 'input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="number"], textarea',
  checkbox: 'input[type="checkbox"]',
  radio: 'input[type="radio"]',
  combobox: 'select:not([multiple])',
  listbox: 'select[multiple], ul',
  option: 'option',
  listitem: 'li',
  list: 'ul, ol',
  navigation: 'nav',
  complementary: 'aside',
  main: 'main',
  banner: 'header',
  region: 'section',
  group: 'fieldset',
  table: 'table',
  row: 'tr',
  columnheader: 'th',
  cell: 'td',
  form: 'form',
}

/** Escapes a value for a double-quoted attribute selector. */
const esc = (v: string) => v.replace(/[\\"]/g, '\\$&')

const normalise = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()

function impliedRole(el: Element): string | null {
  const tag = el.tagName.toLowerCase()
  const type = (el.getAttribute('type') ?? '').toLowerCase()
  switch (tag) {
    case 'button':
      return 'button'
    case 'a':
      return el.hasAttribute('href') ? 'link' : null
    case 'input':
      if (type === 'button' || type === 'submit') return 'button'
      if (type === 'checkbox') return 'checkbox'
      if (type === 'radio') return 'radio'
      if (el.getAttribute('list') !== null) return 'combobox'
      return ['', 'text', 'search', 'email', 'number'].includes(type) ? 'textbox' : null
    case 'textarea':
      return 'textbox'
    case 'select':
      return el.hasAttribute('multiple') || Number(el.getAttribute('size')) > 1 ? 'listbox' : 'combobox'
    case 'option':
      return 'option'
    case 'li':
      return 'listitem'
    case 'ul':
    case 'ol':
      return 'list'
    case 'nav':
      return 'navigation'
    case 'aside':
      return 'complementary'
    case 'main':
      return 'main'
    case 'header':
      return 'banner'
    case 'section':
      return el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby') ? 'region' : null
    case 'table':
      return 'table'
    case 'tr':
      return 'row'
    case 'th':
      return 'columnheader'
    case 'td':
      return 'cell'
    case 'form':
      return el.hasAttribute('aria-label') ? 'form' : null
    default:
      return null
  }
}

/** The role an element has: the one written on it, else the one its tag implies. */
export function roleOf(el: Element): string | null {
  const written = el.getAttribute('role')?.trim().split(/\s+/)[0]
  return written || impliedRole(el)
}

/** The accessible name: aria-labelledby, aria-label, a label, then the element's own text. */
export function nameOf(el: Element): string {
  const by = el.getAttribute('aria-labelledby')
  if (by) {
    const text = by
      .split(/\s+/)
      .map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '')
      .join(' ')
    if (normalise(text)) return normalise(text)
  }
  const label = el.getAttribute('aria-label')
  if (label && normalise(label)) return normalise(label)
  if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
    const labels = Array.from(el.labels ?? [])
      .map((l) => l.textContent ?? '')
      .join(' ')
    if (normalise(labels)) return normalise(labels)
    if (el instanceof HTMLInputElement && (el.type === 'button' || el.type === 'submit')) return normalise(el.value)
    return ''
  }
  const title = el.getAttribute('title')
  const own = normalise(el.textContent ?? '')
  return own || (title ? normalise(title) : '')
}

/**
 * True when the element is on screen and the pupil can use it: no hidden or inert ancestor, not
 * display: none or visibility: hidden. (A document tab that is not active is `hidden`.)
 */
export function isAvailable(el: Element): boolean {
  if (!el.isConnected) return false
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node.hasAttribute('hidden') || node.hasAttribute('inert')) return false
    const style = node.ownerDocument.defaultView?.getComputedStyle(node)
    if (style && (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse')) return false
  }
  return true
}

function nameMatches(actual: string, wanted: string, how: NameMatch): boolean {
  const w = normalise(wanted)
  return how === 'prefix' ? actual.startsWith(w) : how === 'contains' ? actual.includes(w) : actual === w
}

/** The element a target points at, or null when it is not on screen. */
export function resolveTarget(target: TourTarget, root: ParentNode = document): HTMLElement | null {
  let scope: ParentNode | null = root
  if (target.within) {
    scope = resolveTarget(target.within, root)
    if (!scope) return null
  }
  let found: Element[]
  if ('tour' in target) {
    found = Array.from(scope.querySelectorAll(`[data-tour="${esc(target.tour)}"]`))
  } else {
    const implied = IMPLICIT_SELECTORS[target.role]
    const selector = [`[role~="${esc(target.role)}"]`, implied].filter(Boolean).join(', ')
    const how = target.match ?? 'exact'
    found = Array.from(scope.querySelectorAll(selector)).filter(
      (el) => roleOf(el) === target.role && (target.name === undefined || nameMatches(nameOf(el), target.name, how)),
    )
  }
  const on = found.filter(isAvailable)
  return (on[target.nth ?? 0] as HTMLElement | undefined) ?? null
}

/**
 * The part of an element that can be seen: its box cut down by every ancestor that clips or scrolls
 * (a section bar wider than the design area, say), so the ring never reaches over other panes.
 */
export function visibleBox(el: Element): { top: number; left: number; width: number; height: number } {
  const own = el.getBoundingClientRect()
  let { top, left } = own
  let right = own.left + own.width
  let bottom = own.top + own.height
  for (let node = el.parentElement; node && node !== el.ownerDocument.body; node = node.parentElement) {
    const style = el.ownerDocument.defaultView?.getComputedStyle(node)
    const clips = (v: string | undefined) => v === 'auto' || v === 'scroll' || v === 'hidden' || v === 'clip'
    if (!style || !(clips(style.overflowX) || clips(style.overflowY) || clips(style.overflow))) continue
    const r = node.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) continue
    left = Math.max(left, r.left)
    top = Math.max(top, r.top)
    right = Math.min(right, r.left + r.width)
    bottom = Math.min(bottom, r.top + r.height)
  }
  return { top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}

function textOf(el: Element): string {
  // A list or drop-down: the words of the first chosen option (what the pupil reads), not its internal value.
  if (el instanceof HTMLSelectElement) return el.selectedOptions[0]?.textContent ?? el.value
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value
  return el.textContent ?? ''
}

/** Whether a control's text equals `wanted` (case and surrounding spaces ignored; an empty `wanted` means any text). */
export function valueMatches(actual: string, wanted: string | undefined): boolean {
  return wanted === undefined ? actual.trim() !== '' : normalise(actual) === normalise(wanted)
}

/** Reads the screen: is the condition true now? */
export function conditionMet(c: TourCondition, root: ParentNode = document): boolean {
  const el = resolveTarget(c.target, root)
  if (c.is === 'hidden') return el === null
  if (!el) return false
  if (c.is === 'visible') return true
  if (c.is === 'enabled') return !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true'
  if (c.is === 'selected') return el.getAttribute('aria-selected') === 'true'
  if (c.is === 'pressed') return el.getAttribute('aria-pressed') === 'true'
  if (c.is === 'checked') return el instanceof HTMLInputElement ? el.checked : el.getAttribute('aria-checked') === 'true'
  if (c.is === 'unchecked') return el instanceof HTMLInputElement ? !el.checked : el.getAttribute('aria-checked') !== 'true'
  return valueMatches(textOf(el), c.is.value) && c.is.value.trim() !== ''
}

/** What the pupil typed or chose in a control. */
export const controlText = textOf
