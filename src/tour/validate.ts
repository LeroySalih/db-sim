// Shape check of a walkthrough written as JSON (a lesson's `walkthrough`, set through the authoring
// tools). Pure and browser-safe: shared by the app's content loader and the MCP server. Never throws,
// never mutates its input; returns a clean copy (strings trimmed, unknown keys refused) or every problem
// with the path of the value at fault. Step text is rendered as plain text with **bold** (src/tour/Tour.tsx),
// never as HTML, so it needs no sanitising: only lengths and a plain-text check.
import type { TourAdvance, TourCondition, TourStep, TourTarget } from './types'

export const TOUR_LIMITS = {
  steps: 40,
  id: 64,
  text: 300,
  typed: 100,
  name: 100,
  nth: 50,
  /** How deep `within` may nest. */
  within: 4,
} as const

/** Roles the engine can find: those the browser implies for an element (src/tour/targets.ts) and those the simulator writes. */
export const TOUR_ROLES: readonly string[] = [
  'alert', 'banner', 'button', 'cell', 'checkbox', 'columnheader', 'combobox', 'complementary', 'dialog', 'document', 'form',
  'grid', 'gridcell', 'group', 'img', 'link', 'list', 'listbox', 'listitem', 'main', 'menu', 'menuitem', 'navigation', 'note',
  'option', 'radio', 'region', 'row', 'rowheader', 'status', 'tab', 'table', 'tablist', 'tabpanel', 'textbox', 'toolbar',
]

/** Every `data-tour` value the simulator has. Prefer a role and name; add here only with the markup. */
export const TOUR_DATA_IDS: readonly string[] = ['new-record']

const ADVANCES = ['click', 'rightClick', 'doubleClick', 'input', 'when', 'next'] as const
const STATES = ['visible', 'hidden', 'enabled', 'selected', 'pressed', 'checked', 'unchecked'] as const
const MATCHES = ['exact', 'prefix', 'contains'] as const
const STEP_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/

export interface TourProblem { path: string; message: string }
export type TourResult = { ok: true; value: TourStep[] } | { ok: false; errors: TourProblem[] }

// Drafted wording (docs/superpowers/plans/ui-wording-for-review.md, "Walkthroughs in lessons").
const MSG = {
  list: 'Expected a list of steps ([ … ]).',
  tooMany: (n: number) => `A walkthrough can have at most ${TOUR_LIMITS.steps} steps (it has ${n}). Split the task, or leave out steps the pupil can see for themselves.`,
  notObject: 'Expected an object ({ … }).',
  missing: 'Required field is missing.',
  unknown: (key: string, allowed: readonly string[]) => `Unknown field "${key}": remove it. Allowed fields here: ${allowed.join(', ')}.`,
  notText: 'Expected text (a string).',
  length: (max: number, n: number) => `Must be 1–${max} characters after trimming spaces (it has ${n}).`,
  plain: 'Must be plain text: no HTML tags and no line breaks (**bold** is allowed).',
  stepId: (v: string) => `Must be letters a–z or A–Z, digits and hyphens, starting with a letter or digit, at most 64 characters (got "${v}").`,
  duplicate: (id: string) => `Duplicate step id "${id}": every step id in the walkthrough must be different.`,
  role: (role: string) => `Unknown role "${role}". Use one of: ${TOUR_ROLES.join(', ')}.`,
  dataId: (v: string) => `The simulator has no element with data-tour="${v}". Use a role and name instead${TOUR_DATA_IDS.length ? `, or one of: ${TOUR_DATA_IDS.join(', ')}` : ''}.`,
  roleOrTour: 'A target needs "role" (with an optional "name") or "tour", not both.',
  nth: `Expected a whole number from 0 to ${TOUR_LIMITS.nth}.`,
  oneOf: (values: readonly string[]) => `Must be one of ${values.map((v) => `"${v}"`).join(', ')}.`,
  tooDeep: `"within" is nested more than ${TOUR_LIMITS.within} levels deep.`,
  isValue: 'Expected one of the state words, or { "value": "text" }.',
  needsTarget: (on: string) => `A step that moves on by "${on}" needs a "target".`,
}

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const join = (path: string, key: string | number) => (typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key)

class Ctx {
  errors: TourProblem[] = []
  add(path: string, message: string) { this.errors.push({ path, message }) }
}

function shape(c: Ctx, path: string, x: unknown, required: readonly string[], optional: readonly string[]): x is Obj {
  if (!isObj(x)) { c.add(path, MSG.notObject); return false }
  const allowed = [...required, ...optional]
  for (const k of Object.keys(x)) if (!allowed.includes(k)) c.add(join(path, k), MSG.unknown(k, allowed))
  for (const k of required) if (x[k] === undefined) c.add(join(path, k), MSG.missing)
  return true
}

/** Plain text of 1..max characters: no tags (`<` followed by a letter, / or !) and no control characters. */
function words(c: Ctx, path: string, x: unknown, max: number): string | undefined {
  if (x === undefined) return undefined
  if (typeof x !== 'string') { c.add(path, MSG.notText); return undefined }
  const t = x.trim()
  if (t.length < 1 || t.length > max) { c.add(path, MSG.length(max, t.length)); return undefined }
  // oxlint-disable-next-line no-control-regex -- refusing control characters is the point
  if (/<[a-z/!?]/i.test(t) || /[\u0000-\u001f\u007f]/.test(t)) { c.add(path, MSG.plain); return undefined }
  return t
}

function target(c: Ctx, path: string, x: unknown, depth = 0): TourTarget | undefined {
  if (x === undefined) return undefined
  if (!isObj(x)) { c.add(path, MSG.notObject); return undefined }
  const byTour = 'tour' in x
  if (byTour === 'role' in x) { c.add(path, MSG.roleOrTour); return undefined }
  if (!shape(c, path, x, byTour ? ['tour'] : ['role'], byTour ? ['nth', 'within'] : ['name', 'match', 'nth', 'within'])) return undefined
  const before = c.errors.length
  const out: Obj = {}
  if (byTour) {
    const v = words(c, join(path, 'tour'), x.tour, TOUR_LIMITS.name)
    if (v !== undefined && !TOUR_DATA_IDS.includes(v)) c.add(join(path, 'tour'), MSG.dataId(v))
    out.tour = v
  } else {
    const role = words(c, join(path, 'role'), x.role, TOUR_LIMITS.name)
    if (role !== undefined && !TOUR_ROLES.includes(role)) c.add(join(path, 'role'), MSG.role(role))
    out.role = role
    if (x.name !== undefined) out.name = words(c, join(path, 'name'), x.name, TOUR_LIMITS.name)
    if (x.match !== undefined) {
      if (!MATCHES.includes(x.match as never)) c.add(join(path, 'match'), MSG.oneOf(MATCHES))
      out.match = x.match
    }
  }
  if (x.nth !== undefined) {
    if (typeof x.nth !== 'number' || !Number.isInteger(x.nth) || x.nth < 0 || x.nth > TOUR_LIMITS.nth) c.add(join(path, 'nth'), MSG.nth)
    out.nth = x.nth
  }
  if (x.within !== undefined) {
    if (depth + 1 > TOUR_LIMITS.within) c.add(join(path, 'within'), MSG.tooDeep)
    else out.within = target(c, join(path, 'within'), x.within, depth + 1)
  }
  return c.errors.length === before ? (out as TourTarget) : undefined
}

function condition(c: Ctx, path: string, x: unknown): TourCondition | undefined {
  if (x === undefined) return undefined
  if (!shape(c, path, x, ['target', 'is'], [])) return undefined
  const t = target(c, join(path, 'target'), x.target)
  let is: TourCondition['is'] | undefined
  if (typeof x.is === 'string') {
    if (STATES.includes(x.is as never)) is = x.is as TourCondition['is']
    else c.add(join(path, 'is'), MSG.oneOf(STATES))
  } else if (x.is !== undefined) {
    if (isObj(x.is) && Object.keys(x.is).length === 1 && typeof x.is.value === 'string') {
      const v = x.is.value.trim()
      if (v.length > TOUR_LIMITS.typed) c.add(join(join(path, 'is'), 'value'), MSG.length(TOUR_LIMITS.typed, v.length))
      else is = { value: v }
    } else c.add(join(path, 'is'), MSG.isValue)
  }
  return t && is !== undefined ? { target: t, is } : undefined
}

function advance(c: Ctx, path: string, x: unknown): TourAdvance | undefined {
  if (x === undefined) return undefined
  if (!isObj(x)) { c.add(path, MSG.notObject); return undefined }
  if (!ADVANCES.includes(x.on as never)) { c.add(join(path, 'on'), x.on === undefined ? MSG.missing : MSG.oneOf(ADVANCES)); return undefined }
  const on = x.on as TourAdvance['on']
  if (on === 'input') {
    if (!shape(c, path, x, ['on'], ['equals'])) return undefined
    if (x.equals === undefined) return { on }
    const equals = words(c, join(path, 'equals'), x.equals, TOUR_LIMITS.typed)
    return equals === undefined ? undefined : { on, equals }
  }
  if (on === 'when') {
    if (!shape(c, path, x, ['on', 'condition'], [])) return undefined
    const cond = condition(c, join(path, 'condition'), x.condition)
    return cond ? { on, condition: cond } : undefined
  }
  if (!shape(c, path, x, ['on'], [])) return undefined
  return { on } as TourAdvance
}

/**
 * Validates a walkthrough: a list of at most 40 steps, each exactly a TourStep (src/tour/types.ts) with a
 * unique slug id, plain text, a role the engine knows (or a data-tour value the simulator has) and an
 * advance that makes sense for it. `path` is prefixed to every problem's path.
 */
export function validateTourSteps(x: unknown, path = ''): TourResult {
  const c = new Ctx()
  if (!Array.isArray(x)) { c.add(path, MSG.list); return { ok: false, errors: c.errors } }
  if (x.length > TOUR_LIMITS.steps) { c.add(path, MSG.tooMany(x.length)); return { ok: false, errors: c.errors } }
  const seen = new Set<string>()
  const steps: TourStep[] = []
  x.forEach((raw, i) => {
    const p = join(path, i)
    if (!shape(c, p, raw, ['id', 'text'], ['target', 'typed', 'advance', 'skipIf', 'missing'])) return
    let id: string | undefined
    if (typeof raw.id !== 'string') { if (raw.id !== undefined) c.add(join(p, 'id'), MSG.notText) }
    else if (!STEP_ID_RE.test(raw.id.trim())) c.add(join(p, 'id'), MSG.stepId(raw.id.trim().slice(0, 80)))
    else if (seen.has(raw.id.trim())) c.add(join(p, 'id'), MSG.duplicate(raw.id.trim()))
    else { id = raw.id.trim(); seen.add(id) }
    // Built in the documented key order (id, target, text, …), which is the order the content file keeps.
    const step = { id: id ?? '' } as TourStep
    const t = target(c, join(p, 'target'), raw.target)
    if (t) step.target = t
    step.text = words(c, join(p, 'text'), raw.text, TOUR_LIMITS.text) ?? ''
    const typed = words(c, join(p, 'typed'), raw.typed, TOUR_LIMITS.typed)
    if (typed !== undefined) step.typed = typed
    const adv = advance(c, join(p, 'advance'), raw.advance)
    if (adv) {
      if (adv.on !== 'next' && adv.on !== 'when' && raw.target === undefined) c.add(join(p, 'target'), MSG.needsTarget(adv.on))
      step.advance = adv
    }
    const skip = condition(c, join(p, 'skipIf'), raw.skipIf)
    if (skip) step.skipIf = skip
    const missing = words(c, join(p, 'missing'), raw.missing, TOUR_LIMITS.text)
    if (missing !== undefined) step.missing = missing
    steps.push(step)
  })
  return c.errors.length ? { ok: false, errors: c.errors } : { ok: true, value: steps }
}
