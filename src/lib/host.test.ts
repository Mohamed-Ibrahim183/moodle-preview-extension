import { describe, expect, it } from 'vitest'
import { normalizeMoodleOrigin, originPermissionPattern } from './host'

describe('normalizeMoodleOrigin', () => {
  it('normalizes host-only input to https origin', () => {
    expect(normalizeMoodleOrigin('moodle.example.edu')).toBe('https://moodle.example.edu')
  })

  it('strips paths', () => {
    expect(normalizeMoodleOrigin('https://moodle.example.edu/my/')).toBe(
      'https://moodle.example.edu',
    )
  })

  it('rejects empty input', () => {
    expect(() => normalizeMoodleOrigin('  ')).toThrow(/required/i)
  })
})

describe('originPermissionPattern', () => {
  it('builds a host permission pattern', () => {
    expect(originPermissionPattern('https://moodle.example.edu')).toBe(
      'https://moodle.example.edu/*',
    )
  })
})
