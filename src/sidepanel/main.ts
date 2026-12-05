import { fetchSubmissionFile, memoryToFetched, type FetchedFile } from '../lib/fetchFile'
import { getHostConfig } from '../lib/host'
import { readStoredPreview } from '../lib/previewCache'
import { applyTheme, getSettings, saveSettings } from '../lib/settings'
import {
  STORAGE_KEYS,
  type PendingPreview,
  type PreviewKind,
  type ThemePreference,
} from '../lib/types'
import { renderPreview, type RenderResult } from '../preview/dispatch'

const statusLine = document.getElementById('statusLine') as HTMLParagraphElement
const setupBanner = document.getElementById('setupBanner') as HTMLElement
const meta = document.getElementById('meta') as HTMLElement
const fileNameEl = document.getElementById('fileName') as HTMLElement
const fileKindEl = document.getElementById('fileKind') as HTMLElement
const previewRoot = document.getElementById('previewRoot') as HTMLElement
const toolbar = document.getElementById('toolbar') as HTMLElement
const themeToggle = document.getElementById('themeToggle') as HTMLButtonElement

let cleanupCurrent: (() => void) | undefined
let lastPreviewKey = ''
let currentUrl = ''
let currentRender: RenderResult | undefined
let themePref: ThemePreference = 'system'

async function boot(): Promise<void> {
  document.getElementById('openOptionsHeader')?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage()
  })
  document.getElementById('openOptionsBanner')?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage()
  })

  document.getElementById('zoomIn')?.addEventListener('click', () => {
    currentRender?.imageControls?.zoomIn()
  })
  document.getElementById('zoomOut')?.addEventListener('click', () => {
    currentRender?.imageControls?.zoomOut()
  })
  document.getElementById('zoomFit')?.addEventListener('click', () => {
    currentRender?.imageControls?.fit()
  })
  document.getElementById('fullscreenBtn')?.addEventListener('click', () => {
    void toggleFullscreen()
  })
  document.getElementById('openOriginal')?.addEventListener('click', () => {
    if (currentUrl) window.open(currentUrl, '_blank', 'noopener,noreferrer')
  })

  themeToggle.addEventListener('click', () => {
    void cycleTheme()
  })

  window.addEventListener('keydown', (event) => {
    if (event.key === 'f' || event.key === 'F') {
      if (isTypingTarget(event.target)) return
      event.preventDefault()
      void toggleFullscreen()
    }
    if (event.key === '+' || event.key === '=') currentRender?.imageControls?.zoomIn()
    if (event.key === '-' || event.key === '_') currentRender?.imageControls?.zoomOut()
    if (event.key === '0') currentRender?.imageControls?.fit()
  })

  const settings = await getSettings()
  themePref = settings.theme
  applyTheme(themePref)
  updateThemeButton()

  await refreshSetupState()
  await loadPendingPreview()

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes[STORAGE_KEYS.pendingPreview]) {
      void loadPendingPreview()
    }
    if (area === 'sync' && changes[STORAGE_KEYS.hostConfig]) {
      void refreshSetupState()
    }
    if (area === 'sync' && changes[STORAGE_KEYS.settings]) {
      const next = changes[STORAGE_KEYS.settings].newValue as
        | { theme?: ThemePreference }
        | undefined
      if (next?.theme) {
        themePref = next.theme
        applyTheme(themePref)
        updateThemeButton()
      }
    }
  })

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (themePref === 'system') applyTheme('system')
  })
}

async function cycleTheme(): Promise<void> {
  const order: ThemePreference[] = ['light', 'dark', 'system']
  const idx = order.indexOf(themePref)
  themePref = order[(idx + 1) % order.length] ?? 'system'
  applyTheme(themePref)
  updateThemeButton()
  await saveSettings({ theme: themePref })
}

function updateThemeButton(): void {
  switch (themePref) {
    case 'light':
      themeToggle.textContent = 'Light'
      break
    case 'dark':
      themeToggle.textContent = 'Dark'
      break
    case 'system':
      themeToggle.textContent = 'Auto'
      break
    default: {
      const _exhaustive: never = themePref
      themeToggle.textContent = String(_exhaustive)
    }
  }
}

async function refreshSetupState(): Promise<void> {
  const config = await getHostConfig()
  setupBanner.hidden = Boolean(config?.moodleOrigin)
  if (!config?.moodleOrigin) {
    statusLine.textContent = 'Moodle host not configured'
  }
}

async function loadPendingPreview(): Promise<void> {
  const result = await chrome.storage.session.get(STORAGE_KEYS.pendingPreview)
  const pending = result[STORAGE_KEYS.pendingPreview] as PendingPreview | undefined
  if (!pending?.file?.url) return

  const key = pending.cacheKey || `${pending.file.url}::${pending.updatedAt}`
  if (key === lastPreviewKey) return
  lastPreviewKey = key
  await renderFile(pending.file.url, pending.file.filename, pending.cacheKey)
}

async function renderFile(url: string, filename: string, cacheKey?: string): Promise<void> {
  cleanupCurrent?.()
  cleanupCurrent = undefined
  currentRender = undefined
  currentUrl = url

  meta.hidden = false
  toolbar.hidden = true
  fileNameEl.textContent = filename
  fileKindEl.textContent = 'Loading…'
  statusLine.textContent = 'Loading preview…'
  previewRoot.replaceChildren()
  const loading = document.createElement('p')
  loading.className = 'msp-loading'
  loading.textContent = 'Loading preview…'
  previewRoot.appendChild(loading)

  try {
    const fetched = await obtainFile(url, filename, cacheKey)
    fileNameEl.textContent = fetched.filename
    fileKindEl.textContent = kindLabel(fetched.kind, fetched.byteLength)

    if (fetched.kind === 'unsupported') {
      showError(
        'This file type is not supported yet. Supported: images, PDF, CSV, Excel (.xlsx).',
      )
      statusLine.textContent = 'Unsupported type'
      return
    }

    if (fetched.byteLength <= 0 || fetched.blob.size <= 0) {
      throw new Error('Downloaded file was empty.')
    }

    previewRoot.replaceChildren()
    currentRender = await renderPreview(fetched.kind, previewRoot, fetched.blob, fetched.filename)
    cleanupCurrent = currentRender.cleanup
    toolbar.hidden = false
    setImageButtonsEnabled(Boolean(currentRender.imageControls))
    statusLine.textContent = 'Preview ready · local only'
    void chrome.action.setBadgeText({ text: '' })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Preview failed'
    showError(message)
    statusLine.textContent = 'Preview failed'
    fileKindEl.textContent = 'Error'
    toolbar.hidden = true
  }
}

async function obtainFile(
  url: string,
  filename: string,
  cacheKey?: string,
): Promise<FetchedFile> {
  if (cacheKey) {
    try {
      const cached = await readStoredPreview(cacheKey)
      if (cached) return memoryToFetched(cached)
    } catch {
      // fall through to network fetch
    }
  }
  return fetchSubmissionFile(url, filename)
}

function setImageButtonsEnabled(enabled: boolean): void {
  for (const id of ['zoomIn', 'zoomOut', 'zoomFit']) {
    const btn = document.getElementById(id) as HTMLButtonElement | null
    if (!btn) continue
    btn.disabled = !enabled
    btn.hidden = !enabled
  }
}

async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement) {
    await document.exitFullscreen()
    return
  }
  await previewRoot.requestFullscreen()
}

function showError(message: string): void {
  previewRoot.replaceChildren()
  const el = document.createElement('div')
  el.className = 'msp-error'
  el.textContent = message
  previewRoot.appendChild(el)
}

function kindLabel(kind: PreviewKind, bytes: number): string {
  const size = formatBytes(bytes)
  switch (kind) {
    case 'image':
      return `Image · ${size}`
    case 'pdf':
      return `PDF · ${size}`
    case 'csv':
      return `CSV · ${size}`
    case 'xlsx':
      return `Excel · ${size}`
    case 'unsupported':
      return `Unsupported · ${size}`
    default: {
      const _exhaustive: never = kind
      return String(_exhaustive)
    }
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable
}

void boot()
