import { describe, expect, it, beforeEach } from 'vitest'
import {
  _memorySizeForTests,
  _resetPreviewCacheForTests,
  ensurePreviewFetch,
  getMemoryPreview,
  makeCacheKey,
  pendingDedupeKey,
  putMemoryPreview,
  resolvePendingCacheKey,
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

  it('resolves a missing pending cacheKey to makeCacheKey(url), not url::updatedAt', () => {
    const url = 'https://moodle/a.pdf'
    expect(resolvePendingCacheKey(undefined, url)).toBe(makeCacheKey(url))
    expect(resolvePendingCacheKey('', url)).toBe(makeCacheKey(url))
    expect(resolvePendingCacheKey(url, url)).toBe(url)
    expect(pendingDedupeKey(resolvePendingCacheKey(undefined, url), 42)).toBe(
      `${url}::42`,
    )
  })

  it('keeps only the eight most recent memory entries', () => {
    for (const key of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']) {
      putMemoryPreview(key, fakePreview(key, key))
    }
    expect(_memorySizeForTests()).toBe(8)
    expect(getMemoryPreview('a')).toBeUndefined()
    expect(getMemoryPreview('i')?.filename).toBe('i.bin')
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
