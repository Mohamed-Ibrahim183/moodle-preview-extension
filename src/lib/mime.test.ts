import { describe, expect, it } from 'vitest'
import {
  detectPreviewKind,
  extensionOf,
  filenameFromUrl,
  isCodeFilename,
  looksLikePdf,
} from './mime'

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
    expect(detectPreviewKind('legacy.xls')).toBe('xlsx')
    expect(detectPreviewKind('essay.docx')).toBe('docx')
    expect(detectPreviewKind('notes.txt')).toBe('text')
    expect(detectPreviewKind('main.py')).toBe('text')
    expect(detectPreviewKind('slides.pptx')).toBe('pptx')
    expect(detectPreviewKind('pack.zip')).toBe('archive')
    expect(detectPreviewKind('bundle.rar')).toBe('archive')
    expect(detectPreviewKind('lab.ipynb')).toBe('ipynb')
    expect(detectPreviewKind('App.tsx')).toBe('text')
    expect(detectPreviewKind('Main.kt')).toBe('text')
    expect(detectPreviewKind('script.php')).toBe('text')
    expect(detectPreviewKind('query.pl')).toBe('text')
    expect(detectPreviewKind('Makefile')).toBe('text')
    expect(detectPreviewKind('Dockerfile')).toBe('text')
  })

  it('falls back to content-type', () => {
    expect(detectPreviewKind('download', 'application/pdf')).toBe('pdf')
    expect(detectPreviewKind('download', 'image/jpeg')).toBe('image')
    expect(detectPreviewKind('download', 'text/plain')).toBe('text')
    expect(detectPreviewKind('download', 'application/x-ipynb+json')).toBe('ipynb')
    expect(detectPreviewKind('download', 'application/typescript')).toBe('text')
  })

  it('rejects HTML/SVG even when named like a previewable file', () => {
    expect(detectPreviewKind('evil.pdf', 'text/html')).toBe('unsupported')
    expect(detectPreviewKind('pic.png', 'image/svg+xml')).toBe('unsupported')
    expect(detectPreviewKind('page.html')).toBe('text')
  })
})

describe('filenameFromUrl', () => {
  it('uses the last path segment when it looks like a file', () => {
    expect(filenameFromUrl('https://moodle.example/draft/foo/bar.xlsx')).toBe('bar.xlsx')
  })
})

describe('isCodeFilename', () => {
  it('flags programming sources for highlighting', () => {
    expect(isCodeFilename('main.py')).toBe(true)
    expect(isCodeFilename('App.tsx')).toBe(true)
    expect(isCodeFilename('notes.txt')).toBe(false)
    expect(isCodeFilename('Dockerfile')).toBe(true)
  })
})

describe('looksLikePdf', () => {
  it('detects %PDF- magic', () => {
    expect(looksLikePdf(new TextEncoder().encode('%PDF-1.7\n'))).toBe(true)
    expect(looksLikePdf(new TextEncoder().encode('<html>'))).toBe(false)
  })
})
