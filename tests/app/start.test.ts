import { describe, expect, it } from 'vitest'
import { chooseStart, opensTasks } from '../../src/app/start'
import { starterLibrary, starterLibraryNoRelationships } from '../../src/starter/library'

describe('chooseStart', () => {
  it('opens the starter library by default', () => {
    expect(chooseStart('', true)).toBe(starterLibrary)
    expect(chooseStart('', false)).toBe(starterLibrary)
  })

  it('accepts ?start=library-norelationships in development builds', () => {
    expect(chooseStart('?start=library-norelationships', true)).toBe(starterLibraryNoRelationships)
  })

  it('ignores ?start= in production builds', () => {
    expect(chooseStart('?start=library-norelationships', false)).toBe(starterLibrary)
  })

  it('ignores an unknown start name', () => {
    expect(chooseStart('?start=nonsense', true)).toBe(starterLibrary)
    expect(chooseStart('?start=toString', true)).toBe(starterLibrary)
  })
})

describe('opensTasks', () => {
  it('production builds always open the tasks', () => {
    expect(opensTasks('', false, false)).toBe(true)
    expect(opensTasks('?start=library', false, true)).toBe(true)
  })
  it('a development build opens the tasks unless ?start= is given', () => {
    expect(opensTasks('', true, false)).toBe(true)
    expect(opensTasks('?start=library', true, false)).toBe(false)
  })
  it('a development build under browser automation opens the plain workspace unless ?tasks is given', () => {
    expect(opensTasks('', true, true)).toBe(false)
    expect(opensTasks('?tasks', true, true)).toBe(true)
    expect(opensTasks('?tasks&start=library', true, true)).toBe(false)
  })
})
