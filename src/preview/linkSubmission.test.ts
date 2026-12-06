import { describe, expect, it } from 'vitest'
import { parseLinkSubmission, toMarkdownLink } from './linkSubmission'

describe('parseLinkSubmission', () => {
  it('accepts a single-line http URL', () => {
    expect(parseLinkSubmission('http://example.com/path')).toEqual({
      url: 'http://example.com/path',
    })
  })

  it('accepts a single-line https URL', () => {
    expect(parseLinkSubmission('https://example.com/a?b=1')).toEqual({
      url: 'https://example.com/a?b=1',
    })
  })

  it('accepts trailing blank lines', () => {
    expect(parseLinkSubmission('https://example.com/page\n\n\n')).toEqual({
      url: 'https://example.com/page',
    })
    expect(parseLinkSubmission('https://example.com/page\r\n\r\n')).toEqual({
      url: 'https://example.com/page',
    })
  })

  it('accepts leading blank lines around a single URL', () => {
    expect(parseLinkSubmission('\n\nhttps://example.com/only\n')).toEqual({
      url: 'https://example.com/only',
    })
  })

  it('trims surrounding whitespace', () => {
    expect(parseLinkSubmission('  https://example.com  \n')).toEqual({
      url: 'https://example.com',
    })
  })

  it('rejects empty content', () => {
    expect(parseLinkSubmission('')).toBeNull()
    expect(parseLinkSubmission('   \n\n')).toBeNull()
  })

  it('rejects multi-line body', () => {
    expect(parseLinkSubmission('https://a.com\nhttps://b.com')).toBeNull()
    expect(parseLinkSubmission('see\nhttps://example.com')).toBeNull()
    expect(parseLinkSubmission('https://a.com\nhttps://b.com\n\n')).toBeNull()
  })

  it('rejects relative paths', () => {
    expect(parseLinkSubmission('/relative/path')).toBeNull()
    expect(parseLinkSubmission('example.com/path')).toBeNull()
    expect(parseLinkSubmission('../up')).toBeNull()
    expect(parseLinkSubmission('./local')).toBeNull()
  })

  it('rejects javascript: and data: schemes', () => {
    expect(parseLinkSubmission('javascript:alert(1)')).toBeNull()
    expect(parseLinkSubmission('JAVASCRIPT:alert(1)')).toBeNull()
    expect(parseLinkSubmission('data:text/html,hi')).toBeNull()
  })

  it('rejects other non-http schemes', () => {
    expect(parseLinkSubmission('file:///tmp/x')).toBeNull()
    expect(parseLinkSubmission('blob:https://example.com/x')).toBeNull()
    expect(parseLinkSubmission('about:blank')).toBeNull()
    expect(parseLinkSubmission('ftp://example.com/file')).toBeNull()
  })
})

describe('toMarkdownLink', () => {
  it('formats [name](url) when filename is provided', () => {
    expect(toMarkdownLink('https://example.com', 'notes.txt')).toBe(
      '[notes.txt](https://example.com)',
    )
  })

  it('trims filename whitespace for the markdown label', () => {
    expect(toMarkdownLink('https://example.com', '  notes.txt  ')).toBe(
      '[notes.txt](https://example.com)',
    )
  })

  it('formats [url](url) when filename is omitted or blank', () => {
    expect(toMarkdownLink('https://example.com')).toBe(
      '[https://example.com](https://example.com)',
    )
    expect(toMarkdownLink('https://example.com', '  ')).toBe(
      '[https://example.com](https://example.com)',
    )
    expect(toMarkdownLink('https://example.com', undefined)).toBe(
      '[https://example.com](https://example.com)',
    )
  })
})
