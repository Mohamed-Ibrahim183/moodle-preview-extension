import { toStandaloneArrayBuffer } from './binary'
import type { ClaimablePreview, FetchProgress, PreviewKind } from './types'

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

export type ClaimOrStatusResult =
  | { state: 'ready'; preview: ClaimablePreview }
  | { state: 'pending'; progress: FetchProgress }
  | { state: 'miss' }

export interface CacheStatus {
  ready: string[]
  pending: string[]
}

const MAX_MEMORY_ENTRIES = 24
const DEFAULT_INFLIGHT_PROGRESS: FetchProgress = {
  loaded: 0,
  total: null,
  ratio: null,
}

const memory = new Map<string, MemoryPreview>()
const inflight = new Map<string, InflightEntry>()
const inflightProgress = new Map<string, FetchProgress>()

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

export function peekMemoryPreview(cacheKey: string): MemoryPreview | undefined {
  return memory.get(cacheKey)
}

export function getMemoryPreview(cacheKey: string): MemoryPreview | undefined {
  const mem = peekMemoryPreview(cacheKey)
  if (!mem) return undefined
  // Refresh LRU position (Map insertion order).
  memory.delete(cacheKey)
  memory.set(cacheKey, mem)
  return mem
}

export function peekMemoryReady(cacheKey: string): boolean {
  const mem = peekMemoryPreview(cacheKey)
  return Boolean(mem && mem.bytes.byteLength === mem.byteLength)
}

export function setInflightProgress(cacheKey: string, progress: FetchProgress): void {
  inflightProgress.set(cacheKey, progress)
}

export function getInflightProgress(cacheKey: string): FetchProgress | undefined {
  return inflightProgress.get(cacheKey)
}

function clearInflightProgress(cacheKey: string): void {
  inflightProgress.delete(cacheKey)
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
      if (current?.controller === controller) {
        inflight.delete(cacheKey)
        clearInflightProgress(cacheKey)
      }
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
    clearInflightProgress(key)
  }
}

/**
 * Non-blocking claim: returns ready preview from memory only.
 * Does not await in-flight fetches — use claimOrStatus for progress polling.
 */
export function claimMemoryPreview(cacheKey: string): ClaimablePreview | undefined {
  const result = claimOrStatus(cacheKey)
  return result.state === 'ready' ? result.preview : undefined
}

/**
 * Poll-friendly claim: ready / pending-with-progress / miss.
 * Never awaits an in-flight download.
 */
export function claimOrStatus(cacheKey: string): ClaimOrStatusResult {
  const mem = peekMemoryPreview(cacheKey)
  if (mem && mem.bytes.byteLength === mem.byteLength) {
    return { state: 'ready', preview: toClaimable(mem) }
  }

  if (inflight.has(cacheKey)) {
    return {
      state: 'pending',
      progress: getInflightProgress(cacheKey) ?? { ...DEFAULT_INFLIGHT_PROGRESS },
    }
  }

  return { state: 'miss' }
}

export function getCacheStatus(cacheKeys: string[]): CacheStatus {
  const ready: string[] = []
  const pending: string[] = []
  const seen = new Set<string>()

  for (const cacheKey of cacheKeys) {
    if (!cacheKey || seen.has(cacheKey)) continue
    seen.add(cacheKey)

    if (peekMemoryReady(cacheKey)) {
      ready.push(cacheKey)
      continue
    }

    if (inflight.has(cacheKey)) {
      pending.push(cacheKey)
    }
  }

  return { ready, pending }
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
  inflightProgress.clear()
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
