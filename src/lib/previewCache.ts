import { base64ToUint8, uint8ToBase64 } from './binary'
import {
  MAX_CACHE_STORE_BYTES,
  STORAGE_KEYS,
  type PreviewKind,
  type StoredPreviewBytes,
} from './types'

export interface MemoryPreview {
  url: string
  filename: string
  contentType: string | null
  byteLength: number
  kind: PreviewKind
  bytes: Uint8Array
}

const memory = new Map<string, MemoryPreview>()
const inflight = new Map<string, Promise<MemoryPreview>>()

export function makeCacheKey(url: string, updatedAt: number): string {
  return `${url}::${updatedAt}`
}

export function previewBytesStorageKey(cacheKey: string): string {
  return `${STORAGE_KEYS.previewBytesPrefix}${cacheKey}`
}

export function putMemoryPreview(cacheKey: string, preview: MemoryPreview): void {
  memory.set(cacheKey, preview)
}

export function getMemoryPreview(cacheKey: string): MemoryPreview | undefined {
  return memory.get(cacheKey)
}

export function setInflight(
  cacheKey: string,
  promise: Promise<MemoryPreview>,
): Promise<MemoryPreview> {
  const tracked = promise
    .then((preview) => {
      putMemoryPreview(cacheKey, preview)
      return preview
    })
    .finally(() => {
      inflight.delete(cacheKey)
    })
  inflight.set(cacheKey, tracked)
  return tracked
}

export function getInflight(cacheKey: string): Promise<MemoryPreview> | undefined {
  return inflight.get(cacheKey)
}

export async function persistPreview(
  cacheKey: string,
  preview: MemoryPreview,
): Promise<void> {
  if (preview.byteLength > MAX_CACHE_STORE_BYTES) return
  const stored: StoredPreviewBytes = {
    cacheKey,
    url: preview.url,
    filename: preview.filename,
    contentType: preview.contentType,
    byteLength: preview.byteLength,
    kind: preview.kind,
    base64: uint8ToBase64(preview.bytes),
  }
  await chrome.storage.session.set({ [previewBytesStorageKey(cacheKey)]: stored })
}

export async function readStoredPreview(
  cacheKey: string,
): Promise<MemoryPreview | undefined> {
  const mem = memory.get(cacheKey)
  if (mem && mem.bytes.byteLength === mem.byteLength) return mem

  const pending = inflight.get(cacheKey)
  if (pending) {
    try {
      return await pending
    } catch {
      // fall through to session storage / miss
    }
  }

  const key = previewBytesStorageKey(cacheKey)
  const result = await chrome.storage.session.get(key)
  const stored = result[key] as StoredPreviewBytes | undefined
  if (!stored?.base64 || stored.byteLength <= 0) return undefined

  const bytes = base64ToUint8(stored.base64)
  if (bytes.byteLength !== stored.byteLength) return undefined

  const preview: MemoryPreview = {
    url: stored.url,
    filename: stored.filename,
    contentType: stored.contentType,
    byteLength: stored.byteLength,
    kind: stored.kind,
    bytes,
  }
  memory.set(cacheKey, preview)
  return preview
}

export async function clearStoredPreview(cacheKey: string): Promise<void> {
  memory.delete(cacheKey)
  await chrome.storage.session.remove(previewBytesStorageKey(cacheKey))
}
