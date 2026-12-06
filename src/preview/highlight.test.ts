import { describe, expect, it } from 'vitest'
import {
  highlightCode,
  languageForExt,
  languageForNotebook,
  resolveLanguageModule,
} from './highlight'

describe('languageForExt', () => {
  it('maps common extensions to highlight.js language ids', () => {
    expect(languageForExt('py')).toBe('python')
    expect(languageForExt('tsx')).toBe('typescript')
    expect(languageForExt('mjs')).toBe('javascript')
    expect(languageForExt('yml')).toBe('yaml')
    expect(languageForExt('toml')).toBe('ini')
  })

  it('returns undefined for unknown extensions', () => {
    expect(languageForExt('xyz')).toBeUndefined()
  })
})

describe('languageForNotebook', () => {
  it('normalizes notebook kernel languages', () => {
    expect(languageForNotebook(undefined)).toBe('python')
    expect(languageForNotebook('Python 3')).toBe('python')
    expect(languageForNotebook('ts')).toBe('typescript')
    expect(languageForNotebook('js')).toBe('javascript')
    expect(languageForNotebook('ir')).toBe('r')
    expect(languageForNotebook('julia')).toBe('python')
    expect(languageForNotebook('scala')).toBe('java')
  })
})

describe('resolveLanguageModule', () => {
  it('returns a loader for known languages and undefined otherwise', () => {
    expect(resolveLanguageModule('python')).toBeTypeOf('function')
    expect(resolveLanguageModule('not-a-lang')).toBeUndefined()
  })
})

describe('highlightCode', () => {
  it('highlights python without loading every language', async () => {
    const html = await highlightCode('def hello():\n    return 1\n', 'python')
    expect(html).not.toBeNull()
    expect(html).toContain('<span')
  })

  it('returns null when language hint is missing or unknown', async () => {
    expect(await highlightCode('x = 1')).toBeNull()
    expect(await highlightCode('x = 1', 'not-a-lang')).toBeNull()
  })
})
