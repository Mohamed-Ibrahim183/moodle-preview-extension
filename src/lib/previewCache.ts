import { base64ToUint8, uint8ToBase64 } from './binary'
import type { ClaimablePreview, PreviewKind } from './types'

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

export async function claimMemoryPreview(
  cacheKey: string,
): Promise<ClaimablePreview | undefined> {
  const mem = memory.get(cacheKey)
  if (mem && mem.bytes.byteLength === mem.byteLength) {
    return toClaimable(mem)
  }

  const pending = inflight.get(cacheKey)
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
  const bytes = base64ToUint8(claimable.base64)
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
    base64: uint8ToBase64(preview.bytes),
  }
}

/** Remove leftover preview byte blobs from older builds that filled session quota. */
export async function clearLegacyPreviewByteStorage(): Promise<void> {
  const all = await chrome.storage.session.get(null)
  const keys = Object.keys(all).filter((key) => key.startsWith('previewBytes:'))
  if (keys.length > 0) {
    await chrome.storage.session.remove(keys)
  }
}
