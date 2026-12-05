import { describe, expect, it } from 'vitest'
import { detectPreviewKind, extensionOf, filenameFromUrl, looksLikePdf } from './mime'

describe('extensionOf', () => {
  it('reads extensions from filenames and URLs', () => {
    expect(extensionOf('report.PDF')).toBe('pdf')
    expect(extensionOf('https://moodle.example/pluginfile.php/1/file.csv?forcedownload=1')).toBe(
      'csv',
    )
  })
})

describe('detectPreviewKind', () => {
  it('classifies by extension', () => {
    expect(detectPreviewKind('photo.png')).toBe('image')
    expect(detectPreviewKind('brief.pdf')).toBe('pdf')
    expect(detectPreviewKind('data.csv')).toBe('csv')
    expect(detectPreviewKind('marks.xlsx')).toBe('xlsx')
    expect(detectPreviewKind('essay.docx')).toBe('unsupported')
    expect(detectPreviewKind('legacy.xls')).toBe('unsupported')
  })

  it('falls back to content-type', () => {
    expect(detectPreviewKind('download', 'application/pdf')).toBe('pdf')
    expect(detectPreviewKind('download', 'image/jpeg')).toBe('image')
  })

  it('rejects HTML/SVG even when named like a previewable file', () => {
    expect(detectPreviewKind('evil.pdf', 'text/html')).toBe('unsupported')
    expect(detectPreviewKind('pic.png', 'image/svg+xml')).toBe('unsupported')
  })
})

describe('filenameFromUrl', () => {
  it('uses the last path segment when it looks like a file', () => {
    expect(filenameFromUrl('https://moodle.example/draft/foo/bar.xlsx')).toBe('bar.xlsx')
  })
})

describe('looksLikePdf', () => {
  it('detects %PDF- magic', () => {
    expect(looksLikePdf(new TextEncoder().encode('%PDF-1.7\n'))).toBe(true)
    expect(looksLikePdf(new TextEncoder().encode('<html>'))).toBe(false)
  })
})
