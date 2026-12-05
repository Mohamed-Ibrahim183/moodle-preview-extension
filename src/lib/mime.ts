import type { PreviewKind } from './types'

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'])
const PDF_EXT = new Set(['pdf'])
const CSV_EXT = new Set(['csv', 'tsv'])
const XLSX_EXT = new Set(['xlsx'])

export function extensionOf(filenameOrUrl: string): string {
  const cleaned = filenameOrUrl.split('?')[0]?.split('#')[0] ?? ''
  const base = cleaned.includes('/') ? (cleaned.split('/').pop() ?? cleaned) : cleaned
  const dot = base.lastIndexOf('.')
  if (dot < 0) return ''
  return base.slice(dot + 1).toLowerCase()
}

export function filenameFromUrl(url: string, fallback = 'submission'): string {
  try {
    const path = new URL(url).pathname
    const last = path.split('/').filter(Boolean).pop()
    if (last && last.includes('.')) return decodeURIComponent(last)
  } catch {
    // ignore
  }
  return fallback
}

export function detectPreviewKind(
  filename: string,
  contentType?: string | null,
): PreviewKind {
  const mime = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  const ext = extensionOf(filename)

  // Prefer MIME when it clearly conflicts with a dangerous mismatch (e.g. HTML labeled .pdf)
  if (mime === 'text/html' || mime === 'application/xhtml+xml' || mime === 'image/svg+xml') {
    return 'unsupported'
  }

  if (mime.startsWith('image/') && mime !== 'image/svg+xml') return 'image'
  if (mime === 'application/pdf') return 'pdf'
  if (mime === 'text/csv' || mime === 'text/tab-separated-values') return 'csv'
  if (mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
    return 'xlsx'
  }

  if (IMAGE_EXT.has(ext)) return 'image'
  if (PDF_EXT.has(ext)) return 'pdf'
  if (CSV_EXT.has(ext)) return 'csv'
  if (XLSX_EXT.has(ext)) return 'xlsx'

  return 'unsupported'
}

export function isLikelyPreviewableFilename(filename: string): boolean {
  return detectPreviewKind(filename) !== 'unsupported'
}

export function looksLikePdf(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false
  const head = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!, bytes[4]!)
  return head === '%PDF-'
}
