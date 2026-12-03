import { describe, expect, it } from 'vitest'
import { capacityForClass, capacityForPupil, capacityLabels, capacityOf, guardianCapFor, hasCapacity, parseCaps, pupilClassIds, schoolAdminCapFor, teacherCapFor, type Capacity } from '../../src/auth/caps'

// Ms Noor (02-auth-and-tokens.md): teaches 7A in school A, admin of school B, mother of Sara (7A) and of Omar (9C).
const noor: Capacity[] = parseCaps([
  { r: 'teacher', school: 'A', classes: ['7A'] },
  { r: 'school_admin', school: 'B' },
  { r: 'guardian', pupils: ['sara', 'omar'] },
])

describe('capacities: one at a time, never merged', () => {
  it('parses each kind and keeps them as separate entries', () => {
    expect(noor.map((c) => c.r)).toEqual(['teacher', 'school_admin', 'guardian'])
    expect(parseCaps([{ r: 'group_admin' }, { r: 'pupil', school: 'A', classes: ['7A'] }])).toEqual([{ r: 'group_admin' }, { r: 'pupil', school: 'A', classes: ['7A'] }])
  })
  it('drops what it does not understand', () => {
    expect(parseCaps(null)).toEqual([])
    expect(parseCaps([{ r: 'teacher' }, { r: 'teacher', school: 'A', classes: [1] }, { r: 'guardian' }, { r: 'superuser' }, null])).toEqual([])
  })
  it('class: teacher of that class first, then school_admin of its school', () => {
    expect(capacityForClass(noor, { id: '7A', school: 'A' })).toBe('teacher:class:7A')
    expect(capacityForClass(noor, { id: '8X', school: 'B' })).toBe('school_admin:school:B')
    // Teaching in school A gives nothing for another class in A, and admin of B nothing in A.
    expect(capacityForClass(noor, { id: '9C', school: 'A' })).toBeNull()
  })
  it('a teacher in one school and admin of another does not add up to rights across both', () => {
    const caps = parseCaps([{ r: 'teacher', school: 'A', classes: '*' }, { r: 'school_admin', school: 'B' }])
    expect(teacherCapFor(caps, { id: 'x', school: 'A' })?.school).toBe('A') // '*' = every class in A
    expect(teacherCapFor(caps, { id: 'y', school: 'B' })).toBeNull() // '*' never reaches school B
    expect(schoolAdminCapFor(caps, 'A')).toBeNull()
  })
  it("a pupil's progress: teacher of one of their classes, else admin, else their guardian; one capacity named", () => {
    expect(capacityForPupil(noor, 'sara', [{ id: '7A', school: 'A' }])).toBe('teacher:class:7A')
    expect(capacityForPupil(noor, 'omar', [{ id: '9C', school: 'A' }])).toBe('guardian:pupil:omar')
    expect(capacityForPupil(noor, 'zaid', [{ id: '9C', school: 'A' }])).toBeNull()
    expect(capacityForPupil(noor, 'lina', [{ id: '9Z', school: 'B' }])).toBe('school_admin:school:B')
    expect(guardianCapFor(noor, 'sara')?.r).toBe('guardian')
  })
  it("a pupil's own classes come from the pupil capacity only, never a teacher one", () => {
    expect(pupilClassIds(noor)).toEqual([])
    const both = parseCaps([{ r: 'teacher', school: 'A', classes: ['7A'] }, { r: 'pupil', school: 'A', classes: ['12B'] }])
    expect(pupilClassIds(both)).toEqual(['12B'])
    expect(pupilClassIds(parseCaps([{ r: 'pupil', school: 'A', classes: '*' }]))).toEqual([])
  })
  it('finding a kind, and labels for display', () => {
    expect(capacityOf(noor, 'school_admin')).toEqual({ r: 'school_admin', school: 'B' })
    expect(hasCapacity(noor, 'group_admin')).toBe(false)
    expect(capacityLabels([...noor, { r: 'teacher', school: 'B', classes: [] }])).toEqual(['teacher', 'school_admin', 'guardian'])
  })
})
