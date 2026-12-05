import { getHostConfig } from '../lib/host'
import { detectPreviewKind } from '../lib/mime'
import { getSettings } from '../lib/settings'
import type { ExtensionMessage, ExtensionResponse } from '../lib/types'
import { detectSubmissionLinks, type DetectedLink } from './linkDetect'

const BUTTON_ATTR = 'data-msp-preview'
const STYLE_ID = 'msp-preview-styles'
const DEBOUNCE_MS = 150

let decorateTimer: number | undefined
let lastAutoKey = ''
let autoPreviewEnabled = false

async function main(): Promise<void> {
  const config = await getHostConfig()
  if (!config) return
  if (location.origin !== config.moodleOrigin) return

  const settings = await getSettings()
  autoPreviewEnabled = settings.autoPreview

  injectStyles()
  decorateLinks()
  maybeAutoPreview()

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !changes.settings) return
    const next = changes.settings.newValue as { autoPreview?: boolean } | undefined
    autoPreviewEnabled = Boolean(next?.autoPreview)
    if (autoPreviewEnabled) maybeAutoPreview()
  })

  const observer = new MutationObserver(() => {
    window.clearTimeout(decorateTimer)
    decorateTimer = window.setTimeout(() => {
      decorateLinks()
      maybeAutoPreview()
    }, DEBOUNCE_MS)
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
}

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
    .msp-preview-btn {
      display: inline-flex;
      align-items: center;
      margin-left: 0.4rem;
      padding: 0.15rem 0.45rem;
      font-size: 0.75rem;
      line-height: 1.2;
      border: 1px solid #1f4b7a;
      border-radius: 3px;
      background: #f3f7fb;
      color: #1f4b7a;
      cursor: pointer;
      vertical-align: middle;
      white-space: nowrap;
    }
    .msp-preview-btn:hover {
      background: #e4eef8;
    }
    .msp-preview-btn:focus-visible {
      outline: 2px solid #1f4b7a;
      outline-offset: 1px;
    }
  `
  document.documentElement.appendChild(style)
}

function decorateLinks(): void {
  const links = detectSubmissionLinks(document)
  for (const link of links) {
    if (link.anchor.getAttribute(BUTTON_ATTR) === '1') continue
    const next = link.anchor.nextElementSibling
    if (
      next instanceof HTMLButtonElement &&
      next.getAttribute(BUTTON_ATTR) === '1'
    ) {
      link.anchor.setAttribute(BUTTON_ATTR, '1')
      continue
    }

    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'msp-preview-btn'
    button.setAttribute(BUTTON_ATTR, '1')
    button.textContent = 'Preview'
    button.title = 'Preview in Moodle Submission Preview side panel'
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      void requestPreview(link.url, link.filename)
    })

    link.anchor.insertAdjacentElement('afterend', button)
    link.anchor.setAttribute(BUTTON_ATTR, '1')
  }
}

function maybeAutoPreview(): void {
  if (!autoPreviewEnabled) return
  const primary = pickPrimarySubmission(detectSubmissionLinks(document))
  if (!primary) return

  const studentKey = detectStudentKey()
  const autoKey = `${studentKey}::${primary.url}`
  if (autoKey === lastAutoKey) return
  lastAutoKey = autoKey
  void requestPreview(primary.url, primary.filename)
}

function pickPrimarySubmission(links: DetectedLink[]): DetectedLink | null {
  if (links.length === 0) return null
  const ranked = [...links].sort((a, b) => scoreLink(b) - scoreLink(a))
  return ranked[0] ?? null
}

function scoreLink(link: DetectedLink): number {
  const kind = detectPreviewKind(link.filename)
  switch (kind) {
    case 'image':
      return 40
    case 'pdf':
      return 35
    case 'xlsx':
      return 25
    case 'csv':
      return 20
    case 'unsupported':
      return 0
    default: {
      const _exhaustive: never = kind
      return Number(_exhaustive)
    }
  }
}

function detectStudentKey(): string {
  const userid = new URL(location.href).searchParams.get('userid')
  if (userid) return `user:${userid}`
  const heading =
    document.querySelector('.userpicture')?.getAttribute('title') ||
    document.querySelector('.fullnameheader h2, .page-header-headings h1, h2')?.textContent ||
    ''
  return `dom:${heading.trim().slice(0, 80)}:${location.pathname}`
}

async function requestPreview(url: string, filename: string): Promise<void> {
  const message: ExtensionMessage = {
    type: 'PREVIEW_FILE',
    file: { url, filename },
  }
  const response = (await chrome.runtime.sendMessage(message)) as ExtensionResponse
  if (!response?.ok) {
    console.warn('[Moodle Submission Preview]', response?.error ?? 'Preview failed')
  }
}

void main()
