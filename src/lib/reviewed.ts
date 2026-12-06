import { STORAGE_KEYS } from './types'

/** Max reviewed file URLs retained per student key. */
export const MAX_REVIEWED_URLS = 40

export function reviewedStorageKey(origin: string, cmid: string, studentKey: string): string {
  return `${origin}::${cmid || 'none'}::${studentKey}`
}

export async function loadReviewedUrls(key: string): Promise<Set<string>> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.reviewedFiles)
  const map =
    (result[STORAGE_KEYS.reviewedFiles] as Record<string, string[]> | undefined) ?? {}
  const urls = map[key]
  return new Set(Array.isArray(urls) ? urls.filter((u) => typeof u === 'string' && u) : [])
}

export async function setReviewed(key: string, url: string, reviewed: boolean): Promise<void> {
  if (!url) return
  const result = await chrome.storage.local.get(STORAGE_KEYS.reviewedFiles)
  const map = {
    ...((result[STORAGE_KEYS.reviewedFiles] as Record<string, string[]> | undefined) ?? {}),
  }
  const current = Array.isArray(map[key]) ? [...map[key]] : []
  const without = current.filter((u) => u !== url)
  if (reviewed) {
    without.push(url)
    // Cap: keep the most recently marked URLs.
    map[key] = without.slice(-MAX_REVIEWED_URLS)
  } else if (without.length === 0) {
    delete map[key]
  } else {
    map[key] = without
  }
  await chrome.storage.local.set({ [STORAGE_KEYS.reviewedFiles]: map })
}
