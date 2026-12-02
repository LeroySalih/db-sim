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

  it('accepts ?start=library in development builds', () => {
    expect(chooseStart('?start=library', true)).toBe(starterLibrary)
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
  it('production builds always open the tasks, whatever the address says', () => {
    expect(opensTasks('', false)).toBe(true)
    expect(opensTasks('?start=library', false)).toBe(true)
    expect(opensTasks('?start=library-norelationships', false)).toBe(true)
  })
  it('a development build opens the tasks unless ?start= is given', () => {
    expect(opensTasks('', true)).toBe(true)
    expect(opensTasks('?tasks', true)).toBe(true)
    expect(opensTasks('?start=library', true)).toBe(false)
    expect(opensTasks('?start=library-norelationships', true)).toBe(false)
  })
})
