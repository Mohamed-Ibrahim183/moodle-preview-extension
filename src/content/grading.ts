import { getHostConfig } from '../lib/host'
import {
  detectCmid,
  detectStudentKeyFromPage,
  detectStudentLabelFromPage,
  detectUserIdFromHref,
} from '../lib/moodleContext'
import { getAssignmentPref, getSettings } from '../lib/settings'
import type {
  ExtensionMessage,
  ExtensionResponse,
  SubmissionFile,
  UserSettings,
} from '../lib/types'
import {
  createAutoPreviewState,
  decideAutoPreview,
  type AutoPreviewState,
} from './autoPreview'
import {
  detectSubmissionLinks,
  type DetectedLink,
} from './linkDetect'
import { findNavigateControl } from './navigateStudent'
import { pickPrimarySubmission, rankSubmissionLinks } from './scoreLink'
import {
  createListPublishState,
  planSubmissionListPublish,
  type ListPublishState,
} from './submissionListPublish'

const BUTTON_ATTR = 'data-msp-preview'
const STYLE_ID = 'msp-preview-styles'
const DEBOUNCE_MS = 150

let decorateTimer: number | undefined
let autoPreviewState: AutoPreviewState = createAutoPreviewState()
let listPublishState: ListPublishState = createListPublishState()
let autoPreviewEnabled = false
let prefetchEnabled = true
let settingsCache: UserSettings | undefined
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
    settingsCache = await getSettings()
    autoPreviewEnabled = settingsCache.autoPreview
    prefetchEnabled = settingsCache.prefetch
  } catch {
    return
  }

  injectStyles()
  decorateLinks()
  maybeAutoPreview()
  void publishSubmissionList()

  try {
    chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
      if (stopped || !isExtensionAlive()) return
      if (message.type !== 'NAVIGATE_STUDENT') return
      void navigateStudent(message.direction)
        .then(sendResponse)
        .catch((error: unknown) => {
          const text = error instanceof Error ? error.message : 'Navigate failed'
          sendResponse({ ok: false, error: text })
        })
      return true
    })
  } catch {
    return
  }

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (stopped || !isExtensionAlive()) return
      if (area !== 'sync' || !changes.settings) return
      void getSettings().then((next) => {
        settingsCache = next
        autoPreviewEnabled = next.autoPreview
        prefetchEnabled = next.prefetch
        if (autoPreviewEnabled) maybeAutoPreview()
      })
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
      void publishSubmissionList()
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
  const links = detectSubmissionLinks(document)
  const pref = settingsCache ? getAssignmentPref(settingsCache, detectCmid()) : undefined
  const primary = pickPrimarySubmission(links, pref)
  if (!primary) return

  const decision = decideAutoPreview(
    autoPreviewState,
    detectStudentKeyFromPage(),
    primary.url,
  )
  autoPreviewState = decision.state
  if (!decision.preview) return
  void requestPreview(primary.url, primary.filename)
  maybePrefetchSiblings(links, primary.url)
}

function maybePrefetchSiblings(links: DetectedLink[], activeUrl: string): void {
  if (!prefetchEnabled || !isExtensionAlive()) return
  const pref = settingsCache ? getAssignmentPref(settingsCache, detectCmid()) : undefined
  const ranked = rankSubmissionLinks(links, pref)
    .filter((link) => link.url !== activeUrl)
    .slice(0, 3)
    .map((link) => ({ url: link.url, filename: link.filename }))
  if (ranked.length === 0) return
  const message: ExtensionMessage = {
    type: 'PREFETCH_FILES',
    files: ranked,
    studentKey: detectStudentKeyFromPage(),
  }
  void chrome.runtime.sendMessage(message).catch(() => undefined)
}

async function publishSubmissionList(activeUrl?: string): Promise<void> {
  if (!isExtensionAlive()) return
  const links = detectSubmissionLinks(document)
  const pref = settingsCache ? getAssignmentPref(settingsCache, detectCmid()) : undefined
  const ranked = rankSubmissionLinks(links, pref).map((link) => ({
    url: link.url,
    filename: link.filename,
  }))
  const studentKey = detectStudentKeyFromPage()
  const plan = planSubmissionListPublish(
    listPublishState,
    studentKey,
    ranked.map((file) => file.url),
  )
  listPublishState = plan.state

  let files: SubmissionFile[]
  switch (plan.action) {
    case 'clear-stale':
    case 'hold-stale':
      // Clear the strip rather than publish previous student's URLs under the new key.
      files = []
      break
    case 'publish':
      files = ranked
      break
    default: {
      const _exhaustive: never = plan.action
      return _exhaustive
    }
  }

  const message: ExtensionMessage = {
    type: 'SUBMISSION_LIST',
    files,
    activeUrl: plan.action === 'publish' ? activeUrl : undefined,
    studentKey,
    studentLabel: detectStudentLabelFromPage(),
    userid: detectUserIdFromHref(),
    cmid: detectCmid(),
  }
  try {
    await chrome.runtime.sendMessage(message)
  } catch (error) {
    if (isContextInvalidated(error)) stopped = true
  }
}

async function requestPreview(url: string, filename: string): Promise<void> {
  if (!isExtensionAlive()) return
  const links = detectSubmissionLinks(document)
  const pref = settingsCache ? getAssignmentPref(settingsCache, detectCmid()) : undefined
  const files: SubmissionFile[] = rankSubmissionLinks(links, pref).map((link) => ({
    url: link.url,
    filename: link.filename,
  }))
  const studentKey = detectStudentKeyFromPage()
  const studentLabel = detectStudentLabelFromPage()
  const userid = detectUserIdFromHref()
  const cmid = detectCmid()
  const message: ExtensionMessage = {
    type: 'PREVIEW_FILE',
    file: { url, filename },
    files,
    studentKey,
    studentLabel,
    userid,
    cmid,
  }
  try {
    const response = (await chrome.runtime.sendMessage(message)) as ExtensionResponse
    if (!response?.ok) {
      console.warn('[Moodle Submission Preview]', response?.error ?? 'Preview failed')
    }
    // Only prefetch if we are still on the same student after the round-trip.
    if (detectStudentKeyFromPage() === studentKey) {
      maybePrefetchSiblings(links, url)
    }
  } catch (error) {
    if (isContextInvalidated(error)) {
      stopped = true
      return
    }
    console.warn('[Moodle Submission Preview]', error)
  }
}

/**
 * Click Moodle's next/previous user control. Prefer explicit navigation
 * controls over arbitrary userid links so students are not skipped unsafely.
 */
export async function navigateStudent(
  direction: 'next' | 'prev',
): Promise<ExtensionResponse> {
  const control = findNavigateControl(document, direction, detectUserIdFromHref())
  if (!control) {
    return {
      ok: false,
      error: direction === 'next' ? 'Next student control not found' : 'Previous student control not found',
    }
  }
  control.click()
  return { ok: true }
}

function isContextInvalidated(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error)
  return /extension context invalidated/i.test(text)
}

void main()
