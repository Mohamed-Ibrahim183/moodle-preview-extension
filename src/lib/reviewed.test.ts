import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_REVIEWED_URLS,
  loadReviewedUrls,
  reviewedStorageKey,
  setReviewed,
} from './reviewed'
import { STORAGE_KEYS } from './types'

type Store = Record<string, unknown>

function installLocalStorageMock(): Store {
  const store: Store = {}
  const local = {
    get: vi.fn(async (key: string | string[] | null) => {
      if (key == null) return { ...store }
      const keys = Array.isArray(key) ? key : [key]
      const out: Store = {}
      for (const k of keys) {
        if (k in store) out[k] = store[k]
      }
      return out
    }),
    set: vi.fn(async (items: Store) => {
      Object.assign(store, items)
    }),
  }
  vi.stubGlobal('chrome', { storage: { local } })
  return store
}

describe('reviewedStorageKey', () => {
  it('joins origin, cmid, and student key', () => {
    expect(reviewedStorageKey('https://moodle.edu', '12', 'user:9')).toBe(
      'https://moodle.edu::12::user:9',
    )
  })

  it('uses none when cmid is empty', () => {
    expect(reviewedStorageKey('https://moodle.edu', '', 'user:9')).toBe(
      'https://moodle.edu::none::user:9',
    )
  })
})

describe('reviewed storage', () => {
  let store: Store

  beforeEach(() => {
    store = installLocalStorageMock()
  })

  it('loads an empty set when nothing is stored', async () => {
    const urls = await loadReviewedUrls('https://moodle.edu::1::user:2')
    expect([...urls]).toEqual([])
  })

  it('marks and unmarks a URL for a student key', async () => {
    const key = reviewedStorageKey('https://moodle.edu', '3', 'user:4')
    await setReviewed(key, 'https://moodle.edu/a.pdf', true)
    await setReviewed(key, 'https://moodle.edu/b.pdf', true)

    let urls = await loadReviewedUrls(key)
    expect(urls.has('https://moodle.edu/a.pdf')).toBe(true)
    expect(urls.has('https://moodle.edu/b.pdf')).toBe(true)

    await setReviewed(key, 'https://moodle.edu/a.pdf', false)
    urls = await loadReviewedUrls(key)
    expect(urls.has('https://moodle.edu/a.pdf')).toBe(false)
    expect(urls.has('https://moodle.edu/b.pdf')).toBe(true)

    const map = store[STORAGE_KEYS.reviewedFiles] as Record<string, string[]>
    expect(map[key]).toEqual(['https://moodle.edu/b.pdf'])
  })

  it('removes the key when the last URL is unmarked', async () => {
    const key = reviewedStorageKey('https://moodle.edu', '3', 'user:4')
    await setReviewed(key, 'https://moodle.edu/a.pdf', true)
    await setReviewed(key, 'https://moodle.edu/a.pdf', false)
    const map = store[STORAGE_KEYS.reviewedFiles] as Record<string, string[]>
    expect(map[key]).toBeUndefined()
  })

  it('caps the number of URLs per student key', async () => {
    const key = reviewedStorageKey('https://moodle.edu', '3', 'user:4')
    for (let i = 0; i < MAX_REVIEWED_URLS + 5; i++) {
      await setReviewed(key, `https://moodle.edu/f${i}.pdf`, true)
    }
    const urls = await loadReviewedUrls(key)
    expect(urls.size).toBe(MAX_REVIEWED_URLS)
    expect(urls.has('https://moodle.edu/f0.pdf')).toBe(false)
    expect(urls.has(`https://moodle.edu/f${MAX_REVIEWED_URLS + 4}.pdf`)).toBe(true)
  })

  it('keeps reviewed URLs isolated per student key when switching students', async () => {
    const studentA = reviewedStorageKey('https://moodle.edu', '3', 'user:4')
    const studentB = reviewedStorageKey('https://moodle.edu', '3', 'user:5')
    await setReviewed(studentA, 'https://moodle.edu/a.pdf', true)
    await setReviewed(studentB, 'https://moodle.edu/b.pdf', true)

    const urlsA = await loadReviewedUrls(studentA)
    const urlsB = await loadReviewedUrls(studentB)
    expect([...urlsA]).toEqual(['https://moodle.edu/a.pdf'])
    expect([...urlsB]).toEqual(['https://moodle.edu/b.pdf'])
  })

  it('ignores empty URLs', async () => {
    const key = reviewedStorageKey('https://moodle.edu', '3', 'user:4')
    await setReviewed(key, '', true)
    const urls = await loadReviewedUrls(key)
    expect([...urls]).toEqual([])
  })
})
