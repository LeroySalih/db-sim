import { describe, expect, it } from 'vitest'
import { updatedLabel } from '../../src/site/buildDate'

describe('updatedLabel', () => {
  it('shows the build date as YYYY-MM-DD', () => {
    expect(updatedLabel('2026-12-08')).toBe('Updated 2026-12-08')
  })
  it('shows nothing without a date or with a malformed one', () => {
    expect(updatedLabel(undefined)).toBeNull()
    expect(updatedLabel('8/12/2026')).toBeNull()
  })
})
