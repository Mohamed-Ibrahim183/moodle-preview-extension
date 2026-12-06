import { describe, expect, it } from 'vitest'
import {
  countLines,
  findMatchOffsets,
  lineIndexAtOffset,
  rangeFromTextOffsets,
} from './textFind'

describe('findMatchOffsets', () => {
  it('returns empty for empty query', () => {
    expect(findMatchOffsets('hello', '')).toEqual([])
  })

  it('finds non-overlapping case-insensitive matches', () => {
    expect(findMatchOffsets('Foo foo FOO', 'foo')).toEqual([0, 4, 8])
  })

  it('respects case sensitivity', () => {
    expect(findMatchOffsets('Foo foo FOO', 'foo', true)).toEqual([4])
  })

  it('does not overlap advancing by needle length', () => {
    expect(findMatchOffsets('aaaa', 'aa')).toEqual([0, 2])
  })
})

describe('lineIndexAtOffset', () => {
  it('maps offsets to 0-based lines', () => {
    const text = 'one\ntwo\nthree'
    expect(lineIndexAtOffset(text, 0)).toBe(0)
    expect(lineIndexAtOffset(text, 4)).toBe(1)
    expect(lineIndexAtOffset(text, 8)).toBe(2)
  })
})

describe('countLines', () => {
  it('counts newline-separated lines', () => {
    expect(countLines('')).toBe(1)
    expect(countLines('a')).toBe(1)
    expect(countLines('a\nb')).toBe(2)
    expect(countLines('a\nb\n')).toBe(3)
  })
})

describe('rangeFromTextOffsets', () => {
  it('builds a range across text nodes', () => {
    const pre = document.createElement('pre')
    const span = document.createElement('span')
    span.textContent = 'ab'
    pre.append(span, document.createTextNode('cd'))
    // textContent = "abcd"; highlight "bc" => [1, 3)
    const range = rangeFromTextOffsets(pre, 1, 3)
    expect(range).not.toBeNull()
    expect(range!.toString()).toBe('bc')
  })
})
