import { describe, expect, it, beforeEach } from 'vitest'
import {
  _memorySizeForTests,
  _resetPreviewCacheForTests,
  abortOtherInflight,
  claimMemoryPreview,
  claimOrStatus,
  ensurePreviewFetch,
  getCacheStatus,
  getInflightProgress,
  getMemoryPreview,
  makeCacheKey,
  pendingDedupeKey,
  peekMemoryPreview,
  peekMemoryReady,
  putMemoryPreview,
  resolvePendingCacheKey,
  setInflightProgress,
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

  it('keeps only the twenty-four most recent memory entries', () => {
    for (const key of 'abcdefghijklmnopqrstuvwxyz') {
      putMemoryPreview(key, fakePreview(key, key))
    }
    expect(_memorySizeForTests()).toBe(24)
    expect(getMemoryPreview('a')).toBeUndefined()
    expect(getMemoryPreview('c')?.filename).toBe('c.bin')
    expect(getMemoryPreview('z')?.filename).toBe('z.bin')
  })

  it('peek helpers do not bump LRU order', () => {
    for (const key of 'abcdefghijklmnopqrstuvwx') {
      putMemoryPreview(key, fakePreview(key, key))
    }

    expect(peekMemoryPreview('a')?.filename).toBe('a.bin')
    expect(peekMemoryReady('a')).toBe(true)

    putMemoryPreview('y', fakePreview('y', 'y'))
    expect(getMemoryPreview('a')).toBeUndefined()
    expect(getMemoryPreview('b')?.filename).toBe('b.bin')
  })

  it('getCacheStatus classifies ready and pending without touching misses', async () => {
    const readyKey = 'https://moodle/ready-status.pdf'
    const pendingKey = 'https://moodle/pending-status.pdf'
    const missKey = 'https://moodle/miss-status.pdf'

    putMemoryPreview(readyKey, fakePreview(readyKey, 'ready-status'))

    let resolveFetch!: (preview: MemoryPreview) => void
    const hang = ensurePreviewFetch(pendingKey, () => {
      return new Promise<MemoryPreview>((resolve) => {
        resolveFetch = resolve
      })
    })

    expect(getCacheStatus([readyKey, pendingKey, missKey, readyKey])).toEqual({
      ready: [readyKey],
      pending: [pendingKey],
    })

    resolveFetch(fakePreview(pendingKey, 'pending-status'))
    await hang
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

  it('dedupes concurrent ensurePreviewFetch calls for the same cacheKey', async () => {
    let started = 0
    let resolveFetch!: (preview: MemoryPreview) => void
    const start = () => {
      started += 1
      return new Promise<MemoryPreview>((resolve) => {
        resolveFetch = resolve
      })
    }

    const first = ensurePreviewFetch('https://moodle/same.pdf', start)
    const second = ensurePreviewFetch('https://moodle/same.pdf', start)
    expect(started).toBe(1)

    resolveFetch(fakePreview('https://moodle/same.pdf', 'same'))
    const [a, b] = await Promise.all([first, second])

    expect(a.filename).toBe('same.bin')
    expect(b.filename).toBe('same.bin')
  })

  it('claimOrStatus returns pending with progress while inflight', async () => {
    const cacheKey = 'https://moodle/progress.pdf'
    let resolveFetch!: (preview: MemoryPreview) => void
    const hang = ensurePreviewFetch(cacheKey, () => {
      return new Promise<MemoryPreview>((resolve) => {
        resolveFetch = resolve
      })
    })

    expect(claimOrStatus(cacheKey)).toEqual({
      state: 'pending',
      progress: { loaded: 0, total: null, ratio: null },
    })

    setInflightProgress(cacheKey, { loaded: 512, total: 2048, ratio: 0.25 })
    expect(claimOrStatus(cacheKey)).toEqual({
      state: 'pending',
      progress: { loaded: 512, total: 2048, ratio: 0.25 },
    })

    resolveFetch(fakePreview(cacheKey, 'done'))
    await hang
  })

  it('claimOrStatus returns ready after inflight resolves', async () => {
    const cacheKey = 'https://moodle/ready.pdf'
    await ensurePreviewFetch(cacheKey, async () => fakePreview(cacheKey, 'ready'))

    const status = claimOrStatus(cacheKey)
    expect(status.state).toBe('ready')
    if (status.state !== 'ready') return
    expect(status.preview.filename).toBe('ready.bin')
    expect(status.preview.byteLength).toBeGreaterThan(0)
  })

  it('claimOrStatus returns miss after abort and when nothing is tracked', async () => {
    expect(claimOrStatus('https://moodle/absent.pdf')).toEqual({ state: 'miss' })

    const cacheKey = 'https://moodle/abort.pdf'
    const hang = ensurePreviewFetch(cacheKey, (signal) => {
      return new Promise<MemoryPreview>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'))
        })
      })
    })

    setInflightProgress(cacheKey, { loaded: 10, total: 100, ratio: 0.1 })
    expect(claimOrStatus(cacheKey).state).toBe('pending')

    abortOtherInflight()
    await expect(hang).rejects.toMatchObject({ name: 'AbortError' })
    expect(claimOrStatus(cacheKey)).toEqual({ state: 'miss' })
  })

  it('claimOrStatus does not await the in-flight download', async () => {
    const cacheKey = 'https://moodle/nonblocking.pdf'
    let resolveFetch!: (preview: MemoryPreview) => void
    const hang = ensurePreviewFetch(cacheKey, () => {
      return new Promise<MemoryPreview>((resolve) => {
        resolveFetch = resolve
      })
    })

    const first = claimOrStatus(cacheKey)
    expect(first.state).toBe('pending')

    setInflightProgress(cacheKey, { loaded: 100, total: 400, ratio: 0.25 })
    const second = claimOrStatus(cacheKey)
    expect(second).toEqual({
      state: 'pending',
      progress: { loaded: 100, total: 400, ratio: 0.25 },
    })

    resolveFetch(fakePreview(cacheKey, 'done'))
    await hang

    expect(claimOrStatus(cacheKey).state).toBe('ready')
    expect(getInflightProgress(cacheKey)).toBeUndefined()
  })

  it('claimMemoryPreview stays undefined while pending and returns bytes when ready', async () => {
    const cacheKey = 'https://moodle/claim-memory.pdf'
    let resolveFetch!: (preview: MemoryPreview) => void
    const hang = ensurePreviewFetch(cacheKey, () => {
      return new Promise<MemoryPreview>((resolve) => {
        resolveFetch = resolve
      })
    })

    expect(claimMemoryPreview(cacheKey)).toBeUndefined()

    resolveFetch(fakePreview(cacheKey, 'mem'))
    await hang

    expect(claimMemoryPreview(cacheKey)?.filename).toBe('mem.bin')
  })

  it('prefetch-style ensurePreviewFetch does not abort sibling inflight downloads', async () => {
    let firstAborted = false
    const first = ensurePreviewFetch('https://moodle/keep.pdf', (signal) => {
      return new Promise<MemoryPreview>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          firstAborted = true
          reject(new DOMException('aborted', 'AbortError'))
        })
      })
    })

    const second = ensurePreviewFetch(
      'https://moodle/prefetch.pdf',
      async () => fakePreview('https://moodle/prefetch.pdf', 'prefetch'),
      { abortOthers: false },
    )

    await expect(second).resolves.toMatchObject({ filename: 'prefetch.bin' })
    expect(firstAborted).toBe(false)
    expect(claimOrStatus('https://moodle/keep.pdf').state).toBe('pending')

    abortOtherInflight()
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  })
})
