import DOMPurify from 'dompurify'
import JSZip from 'jszip'

const MAX_SLIDES = 80
const MAX_IMAGES_PER_SLIDE = 8

interface SlideData {
  index: number
  html: string
}

export async function renderPptxPreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
  signal?: AbortSignal,
): Promise<() => void> {
  if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')

  const zip = await JSZip.loadAsync(blob)
  if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')

  const mediaUrls = await extractMediaUrls(zip)
  const slides = await extractSlides(zip, mediaUrls)
  if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')

  let index = 0
  const root = document.createElement('div')
  root.className = 'msp-pptx'

  const meta = document.createElement('p')
  meta.className = 'msp-muted'

  const nav = document.createElement('div')
  nav.className = 'msp-pptx-nav'

  const prev = document.createElement('button')
  prev.type = 'button'
  prev.className = 'msp-icon-btn'
  prev.textContent = 'Prev'

  const next = document.createElement('button')
  next.type = 'button'
  next.className = 'msp-icon-btn'
  next.textContent = 'Next'

  const pageLabel = document.createElement('span')
  pageLabel.className = 'msp-muted'

  const stage = document.createElement('article')
  stage.className = 'msp-pptx-slide'

  nav.append(prev, pageLabel, next)
  root.append(meta, nav, stage)
  container.replaceChildren(root)

  const paint = () => {
    const slide = slides[index]
    meta.textContent =
      slides.length === 0
        ? `${filename} · no slides found`
        : `${filename} · PowerPoint preview (text/images · approximate)`
    pageLabel.textContent =
      slides.length === 0 ? '0 / 0' : `Slide ${index + 1} / ${slides.length}`
    prev.disabled = index <= 0
    next.disabled = index >= slides.length - 1
    if (!slide) {
      stage.replaceChildren()
      const empty = document.createElement('p')
      empty.className = 'msp-muted'
      empty.textContent = 'No slide content could be extracted.'
      stage.appendChild(empty)
      return
    }
    stage.innerHTML = DOMPurify.sanitize(slide.html, {
      USE_PROFILES: { html: true },
      ADD_DATA_URI_TAGS: ['img'],
    })
  }

  prev.addEventListener('click', () => {
    if (index > 0) {
      index -= 1
      paint()
    }
  })
  next.addEventListener('click', () => {
    if (index < slides.length - 1) {
      index += 1
      paint()
    }
  })

  paint()

  return () => {
    for (const url of mediaUrls.values()) URL.revokeObjectURL(url)
  }
}

const MAX_MEDIA_FILES = 40
const MAX_MEDIA_BYTES = 12 * 1024 * 1024

async function extractMediaUrls(zip: JSZip): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const mediaFolder = zip.folder('ppt/media')
  if (!mediaFolder) return map

  const tasks: Promise<void>[] = []
  let count = 0
  let totalBytes = 0
  mediaFolder.forEach((relativePath, file) => {
    if (file.dir) return
    if (count >= MAX_MEDIA_FILES || totalBytes >= MAX_MEDIA_BYTES) return
    count += 1
    tasks.push(
      (async () => {
        const bytes = await file.async('uint8array')
        if (bytes.byteLength > MAX_MEDIA_BYTES) return
        totalBytes += bytes.byteLength
        if (totalBytes > MAX_MEDIA_BYTES) return
        const blob = new Blob([bytes.slice()])
        const url = URL.createObjectURL(blob)
        map.set(`ppt/media/${relativePath.replace(/^\//, '')}`, url)
        map.set(`../media/${relativePath.replace(/^\//, '')}`, url)
        map.set(relativePath.replace(/^\//, ''), url)
      })(),
    )
  })
  await Promise.all(tasks)
  return map
}

async function extractSlides(
  zip: JSZip,
  mediaUrls: Map<string, string>,
): Promise<SlideData[]> {
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => slideNumber(a) - slideNumber(b))
    .slice(0, MAX_SLIDES)

  const slides: SlideData[] = []
  for (let i = 0; i < slideFiles.length; i++) {
    const path = slideFiles[i]!
    const xml = await zip.file(path)?.async('string')
    if (!xml) continue
    const relsPath = path.replace('slides/slide', 'slides/_rels/slide') + '.rels'
    const relsXml = (await zip.file(relsPath)?.async('string')) ?? ''
    const relMap = parseRels(relsXml, mediaUrls)
    slides.push({
      index: i + 1,
      html: slideXmlToHtml(xml, relMap),
    })
  }
  return slides
}

function slideNumber(path: string): number {
  const match = path.match(/slide(\d+)\.xml/i)
  return match ? Number(match[1]) : 0
}

function parseRels(relsXml: string, mediaUrls: Map<string, string>): Map<string, string> {
  const map = new Map<string, string>()
  const re = /Id="(rId\d+)"[^>]*Target="([^"]+)"/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(relsXml))) {
    const id = match[1]!
    const target = match[2]!
    const normalized = target.replace(/^\.\.\//, 'ppt/').replace(/^\//, '')
    const url =
      mediaUrls.get(normalized) ||
      mediaUrls.get(target) ||
      mediaUrls.get(`ppt/${target.replace(/^\.\.\//, '')}`)
    if (url) map.set(id, url)
  }
  return map
}

function slideXmlToHtml(xml: string, relMap: Map<string, string>): string {
  const texts: string[] = []
  const textRe = /<a:t[^>]*>([^<]*)<\/a:t>/g
  let match: RegExpExecArray | null
  while ((match = textRe.exec(xml))) {
    const value = decodeXml(match[1] ?? '').trim()
    if (value) texts.push(value)
  }

  const images: string[] = []
  const embedRe = /r:embed="(rId\d+)"/g
  while ((match = embedRe.exec(xml))) {
    const url = relMap.get(match[1]!)
    if (url && images.length < MAX_IMAGES_PER_SLIDE) images.push(url)
  }

  const parts: string[] = []
  if (texts.length > 0) {
    parts.push(`<div class="msp-pptx-text">${texts.map((t) => `<p>${escapeHtml(t)}</p>`).join('')}</div>`)
  }
  for (const src of images) {
    parts.push(`<img class="msp-pptx-image" src="${src}" alt="" />`)
  }
  if (parts.length === 0) {
    return '<p class="msp-muted">(empty slide)</p>'
  }
  return parts.join('')
}

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
