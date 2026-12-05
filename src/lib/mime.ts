import type { PreviewKind } from './types'

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'avif'])
const PDF_EXT = new Set(['pdf'])
const CSV_EXT = new Set(['csv', 'tsv'])
const XLSX_EXT = new Set(['xlsx', 'xls', 'xlsm', 'ods'])
const DOCX_EXT = new Set(['docx'])
const ARCHIVE_EXT = new Set(['zip', 'rar', '7z'])
const PPTX_EXT = new Set(['pptx'])
const TEXT_EXT = new Set([
  'txt',
  'md',
  'markdown',
  'log',
  'json',
  'xml',
  'html',
  'htm',
  'css',
  'js',
  'ts',
  'py',
  'java',
  'c',
  'cpp',
  'h',
  'hpp',
  'cs',
  'rb',
  'go',
  'rs',
  'sql',
  'yaml',
  'yml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'r',
  'm',
  'swift',
  'kt',
  'sh',
  'bat',
  'ps1',
  'tex',
  'rtf',
])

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
  if (mime === 'image/svg+xml') {
    return 'unsupported'
  }
  // HTML/XHTML named as PDF/image must stay blocked; plain .html/.htm files use text preview.
  if (
    (mime === 'text/html' || mime === 'application/xhtml+xml') &&
    !TEXT_EXT.has(ext)
  ) {
    return 'unsupported'
  }

  if (mime.startsWith('image/') && mime !== 'image/svg+xml') return 'image'
  if (mime === 'application/pdf') return 'pdf'
  if (mime === 'text/csv' || mime === 'text/tab-separated-values') return 'csv'
  if (
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'application/vnd.oasis.opendocument.spreadsheet'
  ) {
    return 'xlsx'
  }
  if (
    mime ===
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx'
  }
  if (
    mime ===
      'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    mime === 'application/vnd.ms-powerpoint'
  ) {
    return 'pptx'
  }
  if (
    mime === 'application/zip' ||
    mime === 'application/x-zip-compressed' ||
    mime === 'multipart/x-zip' ||
    mime === 'application/vnd.rar' ||
    mime === 'application/x-rar-compressed' ||
    mime === 'application/x-7z-compressed'
  ) {
    return 'archive'
  }
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript'
  ) {
    return 'text'
  }

  if (IMAGE_EXT.has(ext)) return 'image'
  if (PDF_EXT.has(ext)) return 'pdf'
  if (CSV_EXT.has(ext)) return 'csv'
  if (XLSX_EXT.has(ext)) return 'xlsx'
  if (DOCX_EXT.has(ext)) return 'docx'
  if (PPTX_EXT.has(ext)) return 'pptx'
  if (ARCHIVE_EXT.has(ext)) return 'archive'
  if (TEXT_EXT.has(ext)) return 'text'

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

export function isCodeFilename(filename: string): boolean {
  const ext = extensionOf(filename)
  return [
    'js',
    'ts',
    'py',
    'java',
    'c',
    'cpp',
    'h',
    'hpp',
    'cs',
    'rb',
    'go',
    'rs',
    'sql',
    'css',
    'html',
    'htm',
    'xml',
    'json',
    'yaml',
    'yml',
    'toml',
    'sh',
    'bat',
    'ps1',
    'kt',
    'swift',
    'r',
    'm',
    'tex',
  ].includes(ext)
}
