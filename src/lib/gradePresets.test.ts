import { describe, expect, it } from 'vitest'
import { gradeFromPercent, normalizePresets } from './gradePresets'

describe('normalizePresets', () => {
  it('drops unnamed items and normalizes fields', () => {
    const presets = normalizePresets([
      { id: 'alpha', name: '  Full marks  ', percent: 100, comment: 'Nice work' },
      { id: 'alpha', name: 'Half', percent: 50.5, comment: null },
      { id: '', name: 'Zero', percent: Number.NaN, comment: undefined },
      { id: 'skip', name: '   ', percent: 25, comment: 'ignored' },
      null,
    ])

    expect(presets).toHaveLength(3)
    expect(presets[0]).toEqual({
      id: 'alpha',
      name: 'Full marks',
      percent: 100,
      comment: 'Nice work',
    })
    expect(presets[1]?.name).toBe('Half')
    expect(presets[1]?.percent).toBe(50.5)
    expect(presets[1]?.comment).toBe('')
    expect(presets[1]?.id).toMatch(/^preset_/)
    expect(presets[2]).toEqual({
      id: expect.stringMatching(/^preset_/),
      name: 'Zero',
      percent: 0,
      comment: '',
    })
  })

  it('returns an empty list for non-arrays', () => {
    expect(normalizePresets(undefined)).toEqual([])
  })

  it('treats whitespace-only comments as empty', () => {
    const presets = normalizePresets([
      { id: 'spaces', name: 'Blank comment', percent: 0, comment: '   \n\t  ' },
    ])
    expect(presets[0]?.comment).toBe('')
  })
})

describe('gradeFromPercent', () => {
  it('calculates common grade values', () => {
    expect(gradeFromPercent('100', 0)).toBe('0')
    expect(gradeFromPercent('100.00', 100)).toBe('100')
    expect(gradeFromPercent('10', 50)).toBe('5')
    expect(gradeFromPercent('7,5', 50)).toBe('3.75')
  })

  it('returns undefined for invalid inputs', () => {
    expect(gradeFromPercent(undefined, 50)).toBeUndefined()
    expect(gradeFromPercent('abc', 50)).toBeUndefined()
    expect(gradeFromPercent('10', Number.POSITIVE_INFINITY)).toBeUndefined()
  })
})
