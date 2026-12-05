import { describe, expect, it, beforeEach } from 'vitest'
import {
  _memorySizeForTests,
  _resetPreviewCacheForTests,
  ensurePreviewFetch,
  getMemoryPreview,
  makeCacheKey,
  putMemoryPreview,
  type MemoryPreview,
} from './previewCache'

function fakePreview(url: string, label: string): MemoryPreview {
  const bytes = new TextEncoder().encode(label)
  return {
    url,
    filename: `${label}.bin`,
    contentType: 'application/octet-stream',
    byteLength: bytes.byteLength,
    kind: 'unsupported',
    bytes,
  }
}

describe('previewCache', () => {
  beforeEach(() => {
    _resetPreviewCacheForTests()
  })

  it('uses the file URL as a stable cache key', () => {
    expect(makeCacheKey('https://moodle/a.pdf')).toBe('https://moodle/a.pdf')
  })

  it('keeps only the three most recent memory entries', () => {
    putMemoryPreview('a', fakePreview('a', 'a'))
    putMemoryPreview('b', fakePreview('b', 'b'))
    putMemoryPreview('c', fakePreview('c', 'c'))
    putMemoryPreview('d', fakePreview('d', 'd'))
    expect(_memorySizeForTests()).toBe(3)
    expect(getMemoryPreview('a')).toBeUndefined()
    expect(getMemoryPreview('d')?.filename).toBe('d.bin')
  })

  it('reuses cached bytes instead of starting another fetch', async () => {
    putMemoryPreview('https://moodle/a.pdf', fakePreview('https://moodle/a.pdf', 'cached'))
    let started = 0
    const result = await ensurePreviewFetch('https://moodle/a.pdf', async () => {
      started += 1
      return fakePreview('https://moodle/a.pdf', 'fresh')
    })
    expect(started).toBe(0)
    expect(result.filename).toBe('cached.bin')
  })

  it('aborts a previous inflight download when a different URL is requested', async () => {
    let firstAborted = false
    const first = ensurePreviewFetch('https://moodle/one.pdf', (signal) => {
      return new Promise<MemoryPreview>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          firstAborted = true
          reject(new DOMException('aborted', 'AbortError'))
        })
      })
    })

    const second = ensurePreviewFetch('https://moodle/two.pdf', async () =>
      fakePreview('https://moodle/two.pdf', 'two'),
    )

    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    await expect(second).resolves.toMatchObject({ filename: 'two.bin' })
    expect(firstAborted).toBe(true)
  })
})
