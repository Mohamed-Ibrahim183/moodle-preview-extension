import { getHostConfig } from '../lib/host'
import { detectPreviewKind } from '../lib/mime'
import { getSettings } from '../lib/settings'
import type { ExtensionMessage, ExtensionResponse } from '../lib/types'
import {
  createAutoPreviewState,
  decideAutoPreview,
  type AutoPreviewState,
} from './autoPreview'
import {
  detectSubmissionLinks,
  submissionLinkPriority,
  type DetectedLink,
} from './linkDetect'

const BUTTON_ATTR = 'data-msp-preview'
const STYLE_ID = 'msp-preview-styles'
const DEBOUNCE_MS = 150

let decorateTimer: number | undefined
let autoPreviewState: AutoPreviewState = createAutoPreviewState()
let autoPreviewEnabled = false
let stopped = false

async function main(): Promise<void> {
  if (!isExtensionAlive()) return

  let config
  try {
    config = await getHostConfig()
  } catch {
    return
  }
  if (!config) return
  if (location.origin !== config.moodleOrigin) return

  try {
    const settings = await getSettings()
    autoPreviewEnabled = settings.autoPreview
  } catch {
    return
  }

  injectStyles()
  decorateLinks()
  maybeAutoPreview()

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (stopped || !isExtensionAlive()) return
      if (area !== 'sync' || !changes.settings) return
      const next = changes.settings.newValue as { autoPreview?: boolean } | undefined
      autoPreviewEnabled = Boolean(next?.autoPreview)
      if (autoPreviewEnabled) maybeAutoPreview()
    })
  } catch {
    return
  }

  const observer = new MutationObserver(() => {
    if (stopped || !isExtensionAlive()) {
      observer.disconnect()
      stopped = true
      return
    }
    window.clearTimeout(decorateTimer)
    decorateTimer = window.setTimeout(() => {
      if (!isExtensionAlive()) return
      decorateLinks()
      maybeAutoPreview()
    }, DEBOUNCE_MS)
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
}

function isExtensionAlive(): boolean {
  try {
    return Boolean(chrome.runtime?.id)
  } catch {
    return false
  }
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
  if (!isExtensionAlive()) return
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
  if (!autoPreviewEnabled || !isExtensionAlive()) return
  const primary = pickPrimarySubmission(detectSubmissionLinks(document))
  if (!primary) return

  const decision = decideAutoPreview(
    autoPreviewState,
    detectStudentKey(),
    primary.url,
  )
  autoPreviewState = decision.state
  if (!decision.preview) return
  void requestPreview(primary.url, primary.filename)
}

function pickPrimarySubmission(links: DetectedLink[]): DetectedLink | null {
  if (links.length === 0) return null
  const ranked = [...links].sort((a, b) => scoreLink(b) - scoreLink(a))
  return ranked[0] ?? null
}

function scoreLink(link: DetectedLink): number {
  const areaBoost = submissionLinkPriority(link.url)
  const kind = detectPreviewKind(link.filename)
  let kindScore = 0
  switch (kind) {
    case 'pdf':
      kindScore = 50
      break
    case 'docx':
      kindScore = 45
      break
    case 'xlsx':
      kindScore = 40
      break
    case 'image':
      kindScore = 35
      break
    case 'csv':
      kindScore = 30
      break
    case 'text':
      kindScore = 25
      break
    case 'unsupported':
      kindScore = 0
      break
    default: {
      const _exhaustive: never = kind
      kindScore = Number(_exhaustive)
    }
  }
  return areaBoost + kindScore
}

function detectStudentKey(): string {
  const userid = new URL(location.href).searchParams.get('userid')
  if (userid) return `user:${userid}`
  const heading =
    document.querySelector('.userpicture')?.getAttribute('title') ||
    document.querySelector('.tertiary-navigation .userpicture')?.getAttribute('alt') ||
    document.querySelector('.page-header-headings h1, h2')?.textContent ||
    ''
  return `dom:${heading.trim().slice(0, 80)}:${location.pathname}`
}

async function requestPreview(url: string, filename: string): Promise<void> {
  if (!isExtensionAlive()) return
  const message: ExtensionMessage = {
    type: 'PREVIEW_FILE',
    file: { url, filename },
  }
  try {
    const response = (await chrome.runtime.sendMessage(message)) as ExtensionResponse
    if (!response?.ok) {
      console.warn('[Moodle Submission Preview]', response?.error ?? 'Preview failed')
    }
  } catch (error) {
    // Happens after Reload on chrome://extensions while the Moodle tab stays open.
    if (isContextInvalidated(error)) {
      stopped = true
      return
    }
    console.warn('[Moodle Submission Preview]', error)
  }
}

function isContextInvalidated(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error)
  return /extension context invalidated/i.test(text)
}

void main()
