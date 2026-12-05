import { detectPreviewKind, filenameFromUrl } from './mime'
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
  const mime = contentType?.split(';')[0]?.trim() || fallbackMime(kind)
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const blob = new Blob([copy], { type: mime })

  return {
    blob,
    filename,
    contentType,
    kind,
    byteLength: bytes.byteLength,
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

function fallbackMime(kind: PreviewKind): string {
  switch (kind) {
    case 'image':
      return 'application/octet-stream'
    case 'pdf':
      return 'application/pdf'
    case 'csv':
      return 'text/csv'
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    case 'unsupported':
      return 'application/octet-stream'
    default: {
      const _exhaustive: never = kind
      return String(_exhaustive)
    }
  }
}
