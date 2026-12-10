import { parseLinkSubmission } from './linkSubmission'
import { renderTextPreview } from './text'

const MAX_HTML_CHARS = 2_000_000

/** Removed with their content. */
const DROP_TAGS = new Set([
  'script',
  'style',
  'link',
  'meta',
  'base',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'select',
  'option',
  'textarea',
  'noscript',
  'template',
  'svg',
  'math',
  'canvas',
  'dialog',
  'portal',
])

/** Kept; any other element is unwrapped (children kept). */
const ALLOWED_TAGS = new Set([
  'a', 'abbr', 'article', 'b', 'big', 'blockquote', 'br', 'caption', 'center', 'cite',
  'code', 'col', 'colgroup', 'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt', 'em',
  'figcaption', 'figure', 'font', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img',
  'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q', 's', 'samp', 'section', 'small',
  'span', 'strike', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot',
  'th', 'thead', 'tr', 'tt', 'u', 'ul', 'var', 'audio', 'video', 'source',
])

const ALLOWED_ATTRS = new Set([
  'href', 'src', 'alt', 'title', 'width', 'height', 'colspan', 'rowspan', 'style',
  'align', 'valign', 'dir', 'lang', 'color', 'face', 'size', 'start', 'type', 'controls',
  'scope', 'headers',
])

const URL_ATTRS = new Set(['href', 'src'])

/** Locate the online text body in Moodle's viewpluginassignsubmission page. */
export function extractOnlineTextElement(doc: Document): HTMLElement | null {
  const candidates = [
    '.submissionfull',
    '[class*="full_assignsubmission_onlinetext_"]',
    '[class*="summary_assignsubmission_onlinetext_"]',
    '#region-main .no-overflow',
  ]
  for (const selector of candidates) {
    const found = doc.querySelector(selector)
    if (found instanceof HTMLElement) return found
  }
  return null
}

function safeUrl(raw: string, baseUrl: string | undefined, attr: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (attr === 'src' && /^data:image\/(?:png|jpe?g|gif|webp|bmp);/i.test(trimmed)) return trimmed
  try {
    const url = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed)
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.href
    if (attr === 'href' && url.protocol === 'mailto:') return url.href
  } catch {
    // fall through
  }
  return null
}

/**
 * Allowlist sanitizer for student-authored online text HTML. Returns a fragment
 * owned by `targetDoc` so it can be appended directly.
 */
export function sanitizeOnlineTextHtml(
  source: Element,
  targetDoc: Document,
  baseUrl?: string,
): DocumentFragment {
  const fragment = targetDoc.createDocumentFragment()

  const copyChildren = (from: Node, to: Node) => {
    for (const child of Array.from(from.childNodes)) {
      const copied = copyNode(child)
      if (copied) to.appendChild(copied)
    }
  }

  const copyNode = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return targetDoc.createTextNode(node.textContent ?? '')
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null
    const el = node as Element
    const tag = el.tagName.toLowerCase()
    if (DROP_TAGS.has(tag)) return null
    if (el.classList.contains('expandsummaryicon')) return null

    if (!ALLOWED_TAGS.has(tag)) {
      const unwrapped = targetDoc.createDocumentFragment()
      copyChildren(el, unwrapped)
      return unwrapped
    }

    const out = targetDoc.createElement(tag)
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      if (!ALLOWED_ATTRS.has(name)) continue
      if (URL_ATTRS.has(name)) {
        const value = safeUrl(attr.value, baseUrl, name)
        if (value) out.setAttribute(name, value)
        continue
      }
      out.setAttribute(name, attr.value)
    }
    if (tag === 'a') {
      out.setAttribute('target', '_blank')
      out.setAttribute('rel', 'noopener noreferrer')
    }
    if (tag === 'img') {
      out.setAttribute('loading', 'lazy')
      out.setAttribute('referrerpolicy', 'no-referrer')
    }
    if (tag === 'video' || tag === 'audio') {
      out.setAttribute('controls', '')
      out.setAttribute('preload', 'metadata')
    }
    copyChildren(el, out)
    return out
  }

  copyChildren(source, fragment)
  return fragment
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length
}

const BLOCK_SELECTOR =
  'p, div, br, li, tr, h1, h2, h3, h4, h5, h6, blockquote, pre, hr, dt, dd, figcaption, section, article'

/** Text with line breaks between block elements (detached nodes have no layout for innerText). */
export function plainTextOf(root: Element): string {
  const clone = root.cloneNode(true) as Element
  for (const block of Array.from(clone.querySelectorAll(BLOCK_SELECTOR))) {
    block.after(clone.ownerDocument.createTextNode('\n'))
  }
  for (const cell of Array.from(clone.querySelectorAll('td, th'))) {
    cell.after(clone.ownerDocument.createTextNode('\t'))
  }
  return (clone.textContent ?? '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function isMoodleLoginPage(doc: Document): boolean {
  return (
    doc.body?.id === 'page-login-index' ||
    Boolean(doc.querySelector('form#login, input[name="logintoken"]'))
  )
}

export async function renderOnlineTextPreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
  signal?: AbortSignal,
  sourceUrl?: string,
): Promise<() => void> {
  if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')
  container.replaceChildren()

  let html = await blob.text()
  if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')
  if (html.length > MAX_HTML_CHARS) html = html.slice(0, MAX_HTML_CHARS)

  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const source = extractOnlineTextElement(parsed)
  if (!source) {
    const error = document.createElement('div')
    error.className = 'msp-error'
    error.textContent = isMoodleLoginPage(parsed)
      ? 'Moodle session expired. Refresh the grading page and try again.'
      : 'Could not find the online text on the Moodle page. Use Open original to view it in Moodle.'
    container.appendChild(error)
    return () => undefined
  }

  const fragment = sanitizeOnlineTextHtml(source, document, sourceUrl)
  const body = document.createElement('article')
  body.className = 'msp-onlinetext-body'
  body.appendChild(fragment)
  const plainText = plainTextOf(body)

  // One-line URL submissions get the same link actions as text files.
  if (parseLinkSubmission(plainText) && !body.querySelector('img, video, audio')) {
    return renderTextPreview(
      container,
      new Blob([plainText], { type: 'text/plain' }),
      filename,
      signal,
    )
  }

  const wrap = document.createElement('div')
  wrap.className = 'msp-onlinetext'

  const bar = document.createElement('div')
  bar.className = 'msp-onlinetext-bar'
  const stats = document.createElement('span')
  stats.className = 'msp-muted'
  const words = countWords(plainText)
  stats.textContent = `Online text · ${words} word${words === 1 ? '' : 's'} · ${plainText.length} characters`

  const copyBtn = document.createElement('button')
  copyBtn.type = 'button'
  copyBtn.className = 'msp-icon-btn'
  copyBtn.textContent = 'Copy text'
  let copyTimer: number | undefined
  copyBtn.addEventListener('click', () => {
    void navigator.clipboard.writeText(plainText).then(() => {
      copyBtn.textContent = 'Copied'
      window.clearTimeout(copyTimer)
      copyTimer = window.setTimeout(() => {
        copyBtn.textContent = 'Copy text'
      }, 1200)
    })
  })
  bar.append(stats, copyBtn)

  if (!plainText && !body.querySelector('img, video, audio')) {
    const empty = document.createElement('p')
    empty.className = 'msp-empty'
    empty.textContent = 'This online text submission is empty.'
    body.replaceChildren(empty)
  }

  wrap.append(bar, body)
  container.appendChild(wrap)
  return () => {
    window.clearTimeout(copyTimer)
  }
}
