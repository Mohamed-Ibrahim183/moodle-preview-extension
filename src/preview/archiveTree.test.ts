import { describe, expect, it } from 'vitest'
import {
  buildArchiveTree,
  countTreeFiles,
  isUnsafeArchivePath,
  toArchiveEntryMeta,
} from './archiveTree'

describe('archiveTree', () => {
  it('rejects unsafe paths', () => {
    expect(isUnsafeArchivePath('../secret.txt')).toBe(true)
    expect(isUnsafeArchivePath('folder/../../x')).toBe(true)
    expect(isUnsafeArchivePath('src/main.py')).toBe(false)
  })

  it('builds nested directories and counts files', () => {
    const entries = [
      toArchiveEntryMeta('readme.txt', 10),
      toArchiveEntryMeta('src/app.py', 20),
      toArchiveEntryMeta('src/util/helpers.py', 30),
      toArchiveEntryMeta('assets/logo.png', 40),
    ]
    const tree = buildArchiveTree(entries)
    expect(countTreeFiles(tree)).toBe(4)
    const src = tree.find((node) => node.name === 'src')
    expect(src?.type).toBe('dir')
    expect(src?.children?.some((child) => child.name === 'app.py')).toBe(true)
    expect(
      src?.children?.find((child) => child.name === 'util')?.children?.some(
        (child) => child.name === 'helpers.py',
      ),
    ).toBe(true)
  })
})
