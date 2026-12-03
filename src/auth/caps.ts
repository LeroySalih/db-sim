// Capacities from a UMS context token (`caps`), and the checks the app makes with them.
// LeroySalih/dino-ums docs/design/02-auth-and-tokens.md: one entry per capacity, NEVER merged. Every
// check looks at one capacity at a time and answers with the single capacity that allowed it (or
// null), so the caller can say which one it acted as. Nothing here adds up two capacities.
//
// This file has no imports on purpose: the sign-in server (server/, run by Node with type stripping)
// imports it directly.

export interface TeacherCap {
  r: 'teacher'
  school: string
  /** Class ids, or '*' when the person has too many to list ("ask the API"). */
  classes: string[] | '*'
}
export interface PupilCap {
  r: 'pupil'
  school: string
  classes: string[] | '*'
}
export interface SchoolAdminCap {
  r: 'school_admin'
  school: string
}
export interface GuardianCap {
  r: 'guardian'
  /** Person ids of the pupils this person is a guardian of. */
  pupils: string[]
}
export interface GroupAdminCap {
  r: 'group_admin'
}
export type Capacity = TeacherCap | PupilCap | SchoolAdminCap | GuardianCap | GroupAdminCap
export type CapacityRole = Capacity['r']

const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0
const strList = (x: unknown): string[] | null => (Array.isArray(x) && x.every(isStr) ? (x as string[]) : null)
const classList = (x: unknown): string[] | '*' | null => (x === '*' ? '*' : strList(x))

/**
 * The `caps` claim to typed capacities. Anything malformed or of a kind we do not know is dropped
 * (an unknown capacity grants nothing here), never guessed at or merged into another.
 */
export function parseCaps(raw: unknown): Capacity[] {
  if (!Array.isArray(raw)) return []
  const out: Capacity[] = []
  for (const c of raw) {
    if (typeof c !== 'object' || c === null) continue
    const o = c as Record<string, unknown>
    switch (o.r) {
      case 'teacher':
      case 'pupil': {
        const classes = classList(o.classes)
        if (isStr(o.school) && classes) out.push({ r: o.r, school: o.school, classes })
        break
      }
      case 'school_admin':
        if (isStr(o.school)) out.push({ r: 'school_admin', school: o.school })
        break
      case 'guardian': {
        const pupils = strList(o.pupils)
        if (pupils) out.push({ r: 'guardian', pupils })
        break
      }
      case 'group_admin':
        out.push({ r: 'group_admin' })
        break
    }
  }
  return out
}

/** The first capacity of this kind, or null. */
export function capacityOf<R extends CapacityRole>(caps: readonly Capacity[], r: R): Extract<Capacity, { r: R }> | null {
  return (caps.find((c) => c.r === r) as Extract<Capacity, { r: R }> | undefined) ?? null
}

export const hasCapacity = (caps: readonly Capacity[], r: CapacityRole): boolean => capacityOf(caps, r) !== null

/** A class, as far as the capacity checks need it. */
export interface ClassRef {
  id: string
  school: string
}

/** The teacher capacity that covers this class (by its class list, or '*' in the class's school), or null. */
export function teacherCapFor(caps: readonly Capacity[], cls: ClassRef): TeacherCap | null {
  for (const c of caps) {
    if (c.r !== 'teacher') continue
    if (c.classes === '*' ? c.school === cls.school : c.classes.includes(cls.id)) return c
  }
  return null
}

/** The school_admin capacity for this school, or null. */
export function schoolAdminCapFor(caps: readonly Capacity[], school: string): SchoolAdminCap | null {
  for (const c of caps) if (c.r === 'school_admin' && c.school === school) return c
  return null
}

/** The guardian capacity that lists this pupil, or null. */
export function guardianCapFor(caps: readonly Capacity[], pupilId: string): GuardianCap | null {
  for (const c of caps) if (c.r === 'guardian' && c.pupils.includes(pupilId)) return c
  return null
}

/**
 * May this person act for a class (see its work, its roster)? The same order UMS uses: teacher of
 * the class first, then school_admin of its school. Returns the ONE capacity that allowed it, as UMS
 * writes it to the audit log (`teacher:class:<id>`, `school_admin:school:<id>`), or null.
 */
export function capacityForClass(caps: readonly Capacity[], cls: ClassRef): string | null {
  if (teacherCapFor(caps, cls)) return `teacher:class:${cls.id}`
  if (schoolAdminCapFor(caps, cls.school)) return `school_admin:school:${cls.school}`
  return null
}

/**
 * May this person see a pupil's progress? Teacher of one of the pupil's classes, then school_admin
 * of one of their schools, then guardian of that pupil. One capacity, the first that allows it.
 */
export function capacityForPupil(caps: readonly Capacity[], pupilId: string, pupilClasses: readonly ClassRef[]): string | null {
  for (const cls of pupilClasses) if (teacherCapFor(caps, cls)) return `teacher:class:${cls.id}`
  for (const cls of pupilClasses) if (schoolAdminCapFor(caps, cls.school)) return `school_admin:school:${cls.school}`
  if (guardianCapFor(caps, pupilId)) return `guardian:pupil:${pupilId}`
  return null
}

/**
 * The person's own classes as a pupil: from the pupil capacity only (a teacher's classes are never
 * mixed in). Empty when they are not a pupil here, or when UMS said '*'.
 */
export function pupilClassIds(caps: readonly Capacity[]): string[] {
  const p = capacityOf(caps, 'pupil')
  return p && p.classes !== '*' ? [...p.classes] : []
}

/** The kinds of capacity, once each and in token order: for display only, never for a decision. */
export const capacityLabels = (caps: readonly Capacity[]): string[] => [...new Set(caps.map((c) => c.r))]
