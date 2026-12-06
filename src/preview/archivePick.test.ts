import { describe, expect, it } from 'vitest'
import {
  buildArchiveTree,
  MAX_ARCHIVE_MEMBER_BYTES,
  toArchiveEntryMeta,
} from './archiveTree'
import { listArchiveFileEntries, pickBestArchiveEntry } from './archivePick'

describe('pickBestArchiveEntry', () => {
  it('returns null for empty or all-unsupported entries', () => {
    expect(pickBestArchiveEntry([])).toBeNull()
    expect(
      pickBestArchiveEntry([
        toArchiveEntryMeta('bin/app.exe', 100),
        toArchiveEntryMeta('data.bin', 50),
      ]),
    ).toBeNull()
  })

  it('auto-picks a single supported file', () => {
    const only = toArchiveEntryMeta('hw/main.py', 200)
    expect(pickBestArchiveEntry([only])?.path).toBe('hw/main.py')
  })

  it('prefers source over readme-like text', () => {
    const best = pickBestArchiveEntry([
      toArchiveEntryMeta('readme.txt', 40),
      toArchiveEntryMeta('src/main.py', 120),
      toArchiveEntryMeta('notes.md', 30),
    ])
    expect(best?.path).toBe('src/main.py')
  })

  it('skips unsafe paths and oversized members', () => {
    const best = pickBestArchiveEntry([
      toArchiveEntryMeta('../secret.py', 10),
      toArchiveEntryMeta('huge.pdf', MAX_ARCHIVE_MEMBER_BYTES + 1),
      toArchiveEntryMeta('report.pdf', 500),
    ])
    expect(best?.path).toBe('report.pdf')
  })

  it('never auto-picks nested archives (avoid recursive open)', () => {
    const withCode = pickBestArchiveEntry([
      toArchiveEntryMeta('pack.zip', 1000),
      toArchiveEntryMeta('solution.py', 80),
    ])
    expect(withCode?.path).toBe('solution.py')

    const onlyNested = pickBestArchiveEntry([
      toArchiveEntryMeta('inner.rar', 2000),
      toArchiveEntryMeta('junk.exe', 10),
    ])
    expect(onlyNested).toBeNull()
  })

  it('does not apply Moodle URL heuristics to archive paths', () => {
    const best = pickBestArchiveEntry([
      toArchiveEntryMeta('pluginfile.php/submission_files/readme.txt', 40),
      toArchiveEntryMeta('src/main.py', 80),
    ])
    expect(best?.path).toBe('src/main.py')
  })

  it('lists file metas from a built tree', () => {
    const entries = [
      toArchiveEntryMeta('a/b.py', 1),
      toArchiveEntryMeta('c.txt', 2),
    ]
    const listed = listArchiveFileEntries(buildArchiveTree(entries))
    expect(listed.map((e) => e.path).sort()).toEqual(['a/b.py', 'c.txt'])
  })
})
