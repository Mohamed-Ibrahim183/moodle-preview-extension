import { toStandaloneArrayBuffer } from './binary'
import { detectPreviewKindForFile, extensionOf, filenameFromUrl } from './mime'
import type { MemoryPreview } from './previewCache'
import {
  MAX_PREVIEW_BYTES,
  type FetchProgress,
  type PreviewKind,
} from './types'
import { assertAllowedSubmissionUrl } from './validateUrl'

export type { FetchProgress }

export interface FetchedFile {
  blob: Blob
  filename: string
  contentType: string | null
  kind: PreviewKind
  byteLength: number
}

export type FetchProgressCallback = (progress: FetchProgress) => void

export async function fetchSubmissionFile(
  url: string,
  preferredFilename?: string,
  onProgress?: FetchProgressCallback,
  signal?: AbortSignal,
): Promise<FetchedFile> {
  const preview = await fetchToMemoryPreview(url, preferredFilename, onProgress, signal)
  return memoryToFetched(preview)
}

export async function fetchToMemoryPreview(
  url: string,
  preferredFilename?: string,
  onProgress?: FetchProgressCallback,
  signal?: AbortSignal,
): Promise<MemoryPreview> {
  await assertAllowedSubmissionUrl(url)
  assertNotAborted(signal)

  const response = await fetch(url, {
    credentials: 'include',
    redirect: 'follow',
    signal,
  })

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        'Moodle session expired or access denied. Refresh the grading page and try again.',
      )
    }
    throw new Error(`Could not fetch file (HTTP ${response.status}).`)
  }

  const contentLengthHeader = response.headers.get('content-length')
  let total: number | null = null
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader)
    if (Number.isFinite(declared) && declared > MAX_PREVIEW_BYTES) {
      throw new Error(sizeLimitMessage())
    }
    if (Number.isFinite(declared) && declared > 0) total = declared
  }

  onProgress?.({ loaded: 0, total, ratio: total ? 0 : null })

  const bytes = await readBodyWithLimit(
    response,
    MAX_PREVIEW_BYTES,
    total,
    onProgress,
    signal,
  )
  const contentType = response.headers.get('content-type')
  const disposition = response.headers.get('content-disposition')
  const filename =
    preferredFilename ||
    filenameFromContentDisposition(disposition) ||
    filenameFromUrl(url)
  const kind = detectPreviewKindForFile({ url, filename }, contentType)

  onProgress?.({
    loaded: bytes.byteLength,
    total: total ?? bytes.byteLength,
    ratio: 1,
  })

  return {
    url,
    filename,
    contentType,
    byteLength: bytes.byteLength,
    kind,
    bytes,
  }
}

export function memoryToFetched(preview: MemoryPreview): FetchedFile {
  if (preview.bytes.byteLength === 0 || preview.bytes.byteLength !== preview.byteLength) {
    throw new Error('Cached preview bytes are invalid.')
  }
  const mime = mimeForPreview(preview.kind, preview.contentType, preview.filename)
  const buffer = toStandaloneArrayBuffer(preview.bytes)
  const blob = new Blob([buffer], { type: mime })
  return {
    blob,
    filename: preview.filename,
    contentType: preview.contentType,
    kind: preview.kind,
    byteLength: blob.size,
  }
}

function sizeLimitMessage(): string {
  return `File is larger than ${Math.round(MAX_PREVIEW_BYTES / (1024 * 1024))} MB and cannot be previewed.`
}

async function readBodyWithLimit(
  response: Response,
  maxBytes: number,
  knownTotal: number | null,
  onProgress?: FetchProgressCallback,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (!response.body) {
    assertNotAborted(signal)
    const buffer = await response.arrayBuffer()
    if (buffer.byteLength > maxBytes) throw new Error(sizeLimitMessage())
    onProgress?.({
      loaded: buffer.byteLength,
      total: knownTotal ?? buffer.byteLength,
      ratio: 1,
    })
    return new Uint8Array(buffer)
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0

  try {
    while (true) {
      assertNotAborted(signal)
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      loaded += value.byteLength
      if (loaded > maxBytes) {
        await reader.cancel()
        throw new Error(sizeLimitMessage())
      }
      chunks.push(value)
      onProgress?.({
        loaded,
        total: knownTotal,
        ratio: knownTotal ? Math.min(1, loaded / knownTotal) : null,
      })
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined)
    throw error
  }

  const out = new Uint8Array(loaded)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Download aborted', 'AbortError')
  }
}

function filenameFromContentDisposition(header: string | null): string | null {
  if (!header) return null
  const utfMatch = /filename\*=UTF-8''([^;]+)/i.exec(header)
  if (utfMatch?.[1]) {
    try {
      return decodeURIComponent(utfMatch[1].trim().replace(/"/g, ''))
    } catch {
      // fall through
    }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(header)
  if (plainMatch?.[1]) return plainMatch[1].trim()
  return null
}

function mimeForPreview(
  kind: PreviewKind,
  contentType: string | null,
  filename: string,
): string {
  const header = contentType?.split(';')[0]?.trim().toLowerCase() ?? ''
  if (kind === 'image') {
    if (header.startsWith('image/') && header !== 'image/svg+xml') return header
    switch (extensionOf(filename)) {
      case 'png':
        return 'image/png'
      case 'jpg':
      case 'jpeg':
        return 'image/jpeg'
      case 'gif':
        return 'image/gif'
      case 'webp':
        return 'image/webp'
      case 'bmp':
        return 'image/bmp'
      case 'heic':
        return 'image/heic'
      case 'heif':
      case 'hif':
        return 'image/heif'
      default:
        return 'image/png'
    }
  }
  if (kind === 'video') {
    if (header.startsWith('video/')) return header
    switch (extensionOf(filename)) {
      case 'webm':
        return 'video/webm'
      case 'mov':
        return 'video/quicktime'
      case 'mp4':
      default:
        return 'video/mp4'
    }
  }
  if (kind === 'audio') {
    if (header.startsWith('audio/')) return header
    switch (extensionOf(filename)) {
      case 'wav':
        return 'audio/wav'
      case 'm4a':
        return 'audio/mp4'
      case 'mp3':
      default:
        return 'audio/mpeg'
    }
  }
  if (kind === 'pdf') return 'application/pdf'
  if (kind === 'csv') return header || 'text/csv'
  if (kind === 'xlsx') {
    return (
      header ||
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    )
  }
  if (kind === 'docx') {
    return (
      header ||
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
  }
  if (kind === 'sb3') {
    return header || 'application/x.scratch.sb3'
  }
  if (kind === 'pptx') {
    return (
      header ||
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    )
  }
  if (kind === 'archive') {
    if (header) return header
    const ext = extensionOf(filename)
    if (ext === 'rar') return 'application/vnd.rar'
    if (ext === '7z') return 'application/x-7z-compressed'
    return 'application/zip'
  }
  if (kind === 'text') return header || 'text/plain'
  if (kind === 'ipynb') return header || 'application/x-ipynb+json'
  if (kind === 'onlinetext') return 'text/html'
  return header || 'application/octet-stream'
}
