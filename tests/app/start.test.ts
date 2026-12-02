import { describe, expect, it } from 'vitest'
import { chooseStart } from '../../src/app/start'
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
