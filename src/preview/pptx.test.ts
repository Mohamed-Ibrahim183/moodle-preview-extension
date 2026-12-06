import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { detectPreviewKind } from '../lib/mime'
import { extractPptxApproximateSlides } from './pptx'

async function buildMinimalPptx(slideXml: string): Promise<Blob> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`,
  )
  zip.file('ppt/slides/slide1.xml', slideXml)
  const bytes = await zip.generateAsync({ type: 'uint8array' })
  return new Blob([bytes.slice()], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  })
}

describe('extractPptxApproximateSlides', () => {
  it('extracts text from a synthetic one-slide pptx ZIP', async () => {
    const blob = await buildMinimalPptx(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
       xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:txBody>
          <a:p><a:t>Hello Moodle</a:t></p>
          <a:p><a:t>Slide one</a:t></p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`)

    const slides = await extractPptxApproximateSlides(blob)
    expect(slides).toHaveLength(1)
    expect(slides[0]?.index).toBe(1)
    expect(slides[0]?.texts).toEqual(['Hello Moodle', 'Slide one'])
    expect(slides[0]?.html).toContain('Hello Moodle')
    expect(slides[0]?.html).toContain('Slide one')
  })

  it('returns empty when no slide parts exist', async () => {
    const zip = new JSZip()
    zip.file('ppt/presentation.xml', '<p:presentation/>')
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    const slides = await extractPptxApproximateSlides(new Blob([bytes.slice()]))
    expect(slides).toEqual([])
  })
})

describe('pptx mime detection (preview module)', () => {
  it('maps OOXML PowerPoint extensions and rejects legacy .ppt', () => {
    expect(detectPreviewKind('a.pptx')).toBe('pptx')
    expect(detectPreviewKind('b.pptm')).toBe('pptx')
    expect(detectPreviewKind('c.ppsx')).toBe('pptx')
    expect(detectPreviewKind('old.ppt')).toBe('unsupported')
  })
})
