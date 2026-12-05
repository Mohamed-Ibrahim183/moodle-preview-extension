import { toStandaloneArrayBuffer } from './binary'
import type { ClaimablePreview, PreviewKind } from './types'

export interface MemoryPreview {
  url: string
  filename: string
  contentType: string | null
  byteLength: number
  kind: PreviewKind
  bytes: Uint8Array
}

interface InflightEntry {
  promise: Promise<MemoryPreview>
  controller: AbortController
}

export interface EnsureFetchOptions {
  /** When true (default), abort other in-flight downloads. Prefetch uses false. */
  abortOthers?: boolean
}

const MAX_MEMORY_ENTRIES = 8

const memory = new Map<string, MemoryPreview>()
const inflight = new Map<string, InflightEntry>()

/** Stable key so the same Moodle file is fetched once and reused. */
export function makeCacheKey(url: string): string {
  return url
}

/** Prefer stored cacheKey; fall back to makeCacheKey so claim/dedupe stay aligned. */
export function resolvePendingCacheKey(
  cacheKey: string | undefined,
  url: string,
): string {
  return cacheKey || makeCacheKey(url)
}

/** Storage-event dedupe: same file + same updatedAt → skip; new updatedAt → re-render. */
export function pendingDedupeKey(cacheKey: string, updatedAt: number): string {
  return `${cacheKey}::${updatedAt}`
}

export function putMemoryPreview(cacheKey: string, preview: MemoryPreview): void {
  if (memory.has(cacheKey)) memory.delete(cacheKey)
  memory.set(cacheKey, preview)
  trimMemory()
}

export function getMemoryPreview(cacheKey: string): MemoryPreview | undefined {
  const mem = memory.get(cacheKey)
  if (!mem) return undefined
  // Refresh LRU position (Map insertion order).
  memory.delete(cacheKey)
  memory.set(cacheKey, mem)
  return mem
}

export function ensurePreviewFetch(
  cacheKey: string,
  start: (signal: AbortSignal) => Promise<MemoryPreview>,
  options: EnsureFetchOptions = {},
): Promise<MemoryPreview> {
  const cached = getMemoryPreview(cacheKey)
  if (cached) return Promise.resolve(cached)

  const existing = inflight.get(cacheKey)
  if (existing) return existing.promise

  if (options.abortOthers !== false) {
    abortOtherInflight(cacheKey)
  }

  const controller = new AbortController()
  const tracked = start(controller.signal)
    .then((preview) => {
      putMemoryPreview(cacheKey, preview)
      return preview
    })
    .finally(() => {
      const current = inflight.get(cacheKey)
      if (current?.controller === controller) inflight.delete(cacheKey)
    })

  inflight.set(cacheKey, { promise: tracked, controller })
  return tracked
}

export function getInflight(cacheKey: string): Promise<MemoryPreview> | undefined {
  return inflight.get(cacheKey)?.promise
}

export function abortOtherInflight(keepCacheKey?: string): void {
  for (const [key, entry] of inflight) {
    if (keepCacheKey && key === keepCacheKey) continue
    entry.controller.abort()
    inflight.delete(key)
  }
}

export async function claimMemoryPreview(
  cacheKey: string,
): Promise<ClaimablePreview | undefined> {
  const mem = getMemoryPreview(cacheKey)
  if (mem && mem.bytes.byteLength === mem.byteLength) {
    return toClaimable(mem)
  }

  const pending = inflight.get(cacheKey)?.promise
  if (!pending) return undefined

  try {
    const preview = await pending
    if (preview.bytes.byteLength !== preview.byteLength) return undefined
    return toClaimable(preview)
  } catch {
    return undefined
  }
}

export function claimableToMemory(claimable: ClaimablePreview): MemoryPreview {
  const bytes = new Uint8Array(claimable.buffer)
  return {
    url: claimable.url,
    filename: claimable.filename,
    contentType: claimable.contentType,
    byteLength: claimable.byteLength,
    kind: claimable.kind,
    bytes,
  }
}

function toClaimable(preview: MemoryPreview): ClaimablePreview {
  return {
    url: preview.url,
    filename: preview.filename,
    contentType: preview.contentType,
    byteLength: preview.byteLength,
    kind: preview.kind,
    buffer: toStandaloneArrayBuffer(preview.bytes),
  }
}

function trimMemory(): void {
  while (memory.size > MAX_MEMORY_ENTRIES) {
    const oldest = memory.keys().next().value
    if (oldest === undefined) break
    memory.delete(oldest)
  }
}

/** Test helpers */
export function _resetPreviewCacheForTests(): void {
  memory.clear()
  for (const entry of inflight.values()) entry.controller.abort()
  inflight.clear()
}

export function _memorySizeForTests(): number {
  return memory.size
}

export function _maxMemoryEntriesForTests(): number {
  return MAX_MEMORY_ENTRIES
}

/** Remove leftover preview byte blobs from older builds that filled session quota. */
export async function clearLegacyPreviewByteStorage(): Promise<void> {
  const all = await chrome.storage.session.get(null)
  const keys = Object.keys(all).filter((key) => key.startsWith('previewBytes:'))
  if (keys.length > 0) {
    await chrome.storage.session.remove(keys)
  }
}
