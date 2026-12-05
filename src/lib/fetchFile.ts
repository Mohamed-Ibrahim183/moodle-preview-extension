import { toStandaloneArrayBuffer } from './binary'
import { detectPreviewKind, extensionOf, filenameFromUrl } from './mime'
import type { MemoryPreview } from './previewCache'
import { MAX_PREVIEW_BYTES, type PreviewKind } from './types'
import { assertAllowedSubmissionUrl } from './validateUrl'

export interface FetchedFile {
  blob: Blob
  filename: string
  contentType: string | null
  kind: PreviewKind
  byteLength: number
}

export async function fetchSubmissionFile(
  url: string,
  preferredFilename?: string,
): Promise<FetchedFile> {
  const preview = await fetchToMemoryPreview(url, preferredFilename)
  return memoryToFetched(preview)
}

export async function fetchToMemoryPreview(
  url: string,
  preferredFilename?: string,
): Promise<MemoryPreview> {
  await assertAllowedSubmissionUrl(url)

  const response = await fetch(url, {
    credentials: 'include',
    redirect: 'follow',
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
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader)
    if (Number.isFinite(declared) && declared > MAX_PREVIEW_BYTES) {
      throw new Error(sizeLimitMessage())
    }
  }

  const bytes = await readBodyWithLimit(response, MAX_PREVIEW_BYTES)
  const contentType = response.headers.get('content-type')
  const disposition = response.headers.get('content-disposition')
  const filename =
    preferredFilename ||
    filenameFromContentDisposition(disposition) ||
    filenameFromUrl(url)
  const kind = detectPreviewKind(filename, contentType)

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
): Promise<Uint8Array> {
  if (!response.body) {
    const buffer = await response.arrayBuffer()
    if (buffer.byteLength > maxBytes) throw new Error(sizeLimitMessage())
    return new Uint8Array(buffer)
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new Error(sizeLimitMessage())
    }
    chunks.push(value)
  }

  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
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
      default:
        return 'image/png'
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
  return header || 'application/octet-stream'
}
