import {
  fetchSubmissionFile,
  memoryToFetched,
  type FetchedFile,
  type FetchProgress,
} from '../lib/fetchFile'
import { getHostConfig } from '../lib/host'
import { claimableToMemory } from '../lib/previewCache'
import { applyTheme, getSettings, saveSettings } from '../lib/settings'
import {
  STORAGE_KEYS,
  type ExtensionMessage,
  type ExtensionResponse,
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
const autoPreviewToggle = document.getElementById('autoPreviewToggle') as HTMLButtonElement

let cleanupCurrent: (() => void) | undefined
let lastPreviewKey = ''
let currentUrl = ''
let currentRender: RenderResult | undefined
let themePref: ThemePreference = 'system'
let autoPreviewEnabled = false
/** Bumps on every preview request so older in-flight loads cannot paint. */
let renderGeneration = 0
let renderAbort: AbortController | undefined

interface LoadingUi {
  root: HTMLElement
  fill: HTMLElement
  meta: HTMLElement
  title: HTMLElement
}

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
  autoPreviewToggle.addEventListener('click', () => {
    void toggleAutoPreview()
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
  autoPreviewEnabled = settings.autoPreview
  applyTheme(themePref)
  updateThemeButton()
  updateAutoPreviewButton()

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
        | { theme?: ThemePreference; autoPreview?: boolean }
        | undefined
      if (next?.theme) {
        themePref = next.theme
        applyTheme(themePref)
        updateThemeButton()
      }
      if (typeof next?.autoPreview === 'boolean') {
        autoPreviewEnabled = next.autoPreview
        updateAutoPreviewButton()
      }
    }
  })

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (themePref === 'system') applyTheme('system')
  })
}

async function toggleAutoPreview(): Promise<void> {
  autoPreviewEnabled = !autoPreviewEnabled
  updateAutoPreviewButton()
  await saveSettings({ autoPreview: autoPreviewEnabled })
  statusLine.textContent = autoPreviewEnabled
    ? 'Auto Preview on · keep this panel open'
    : 'Auto Preview off'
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
      themeToggle.textContent = 'System'
      break
    default: {
      const _exhaustive: never = themePref
      themeToggle.textContent = String(_exhaustive)
    }
  }
}

function updateAutoPreviewButton(): void {
  autoPreviewToggle.textContent = autoPreviewEnabled ? 'Auto Preview: On' : 'Auto Preview'
  autoPreviewToggle.classList.toggle('is-active', autoPreviewEnabled)
  autoPreviewToggle.setAttribute('aria-pressed', autoPreviewEnabled ? 'true' : 'false')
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
  const generation = ++renderGeneration
  renderAbort?.abort()
  renderAbort = new AbortController()
  const { signal } = renderAbort

  cleanupCurrent?.()
  cleanupCurrent = undefined
  currentRender = undefined
  currentUrl = url

  meta.hidden = false
  toolbar.hidden = true
  fileNameEl.textContent = filename
  fileKindEl.textContent = 'Loading…'
  statusLine.textContent = 'Downloading submission…'

  const loading = createLoadingUi(filename)
  previewRoot.replaceChildren(loading.root)

  try {
    const isCurrent = () => generation === renderGeneration && !signal.aborted
    const fetched = await obtainFile(
      url,
      filename,
      cacheKey,
      (progress) => {
        if (!isCurrent()) return
        updateLoadingUi(loading, progress)
      },
      isCurrent,
      signal,
    )
    if (!isCurrent()) return

    fileNameEl.textContent = fetched.filename
    fileKindEl.textContent = kindLabel(fetched.kind, fetched.byteLength)

    if (fetched.kind === 'unsupported') {
      showError(
        'This file type is not supported yet. Supported: images, PDF, Word (.docx), Excel, CSV, and text/code files.',
      )
      statusLine.textContent = 'Unsupported type'
      return
    }

    if (fetched.byteLength <= 0 || fetched.blob.size <= 0) {
      throw new Error('Downloaded file was empty.')
    }

    loading.title.textContent = 'Opening preview…'
    updateLoadingUi(loading, {
      loaded: fetched.byteLength,
      total: fetched.byteLength,
      ratio: 1,
    })

    previewRoot.replaceChildren()
    currentRender = await renderPreview(
      fetched.kind,
      previewRoot,
      fetched.blob,
      fetched.filename,
      signal,
    )
    if (!isCurrent()) {
      currentRender.cleanup()
      currentRender = undefined
      return
    }
    cleanupCurrent = currentRender.cleanup
    toolbar.hidden = false
    setImageButtonsEnabled(Boolean(currentRender.imageControls))
    statusLine.textContent = 'Preview ready · local only'
    void chrome.action.setBadgeText({ text: '' })
  } catch (error) {
    if (!isCurrentGeneration(generation) || signal.aborted) return
    if (error instanceof Error && error.message === 'Preview superseded') return
    if (error instanceof DOMException && error.name === 'AbortError') return
    const message = error instanceof Error ? error.message : 'Preview failed'
    showError(message)
    statusLine.textContent = 'Preview failed'
    fileKindEl.textContent = 'Error'
    toolbar.hidden = true
  }
}

function isCurrentGeneration(generation: number): boolean {
  return generation === renderGeneration
}

async function obtainFile(
  url: string,
  filename: string,
  cacheKey: string | undefined,
  onProgress: (progress: FetchProgress) => void,
  isCurrent: () => boolean = () => true,
  signal?: AbortSignal,
): Promise<FetchedFile> {
  if (cacheKey) {
    onProgress({ loaded: 0, total: null, ratio: null })
    const cached = await waitForCachedPreview(cacheKey, onProgress, isCurrent)
    if (cached) {
      onProgress({
        loaded: cached.byteLength,
        total: cached.byteLength,
        ratio: 1,
      })
      return cached
    }
  }
  if (!isCurrent()) {
    throw new Error('Preview superseded')
  }
  return fetchSubmissionFile(url, filename, onProgress, signal)
}

async function waitForCachedPreview(
  cacheKey: string,
  onProgress: (progress: FetchProgress) => void,
  isCurrent: () => boolean = () => true,
): Promise<FetchedFile | null> {
  const started = Date.now()
  while (Date.now() - started < 4000) {
    if (!isCurrent()) return null
    const message: ExtensionMessage = { type: 'CLAIM_PREVIEW', cacheKey }
    try {
      const response = (await chrome.runtime.sendMessage(message)) as ExtensionResponse
      if (response?.ok && response.preview?.buffer) {
        const memory = claimableToMemory(response.preview)
        if (memory.bytes.byteLength !== memory.byteLength || memory.byteLength <= 0) {
          return null
        }
        return memoryToFetched(memory)
      }
    } catch {
      return null
    }
    onProgress({ loaded: 0, total: null, ratio: null })
    await sleep(80)
  }
  return null
}

function createLoadingUi(filename: string): LoadingUi {
  const root = document.createElement('div')
  root.className = 'msp-loading-card'

  const title = document.createElement('h2')
  title.textContent = 'Downloading submission…'

  const detail = document.createElement('p')
  detail.className = 'msp-progress-meta'
  detail.textContent = filename

  const track = document.createElement('div')
  track.className = 'msp-progress'
  track.setAttribute('role', 'progressbar')
  track.setAttribute('aria-valuemin', '0')
  track.setAttribute('aria-valuemax', '100')

  const fill = document.createElement('div')
  fill.className = 'msp-progress-fill is-indeterminate'

  const meta = document.createElement('p')
  meta.className = 'msp-progress-meta'
  meta.textContent = 'Starting download…'

  track.appendChild(fill)
  root.append(title, detail, track, meta)
  return { root, fill, meta, title }
}

function updateLoadingUi(ui: LoadingUi, progress: FetchProgress): void {
  if (progress.ratio == null) {
    ui.fill.classList.add('is-indeterminate')
    ui.fill.style.width = '40%'
    ui.meta.textContent =
      progress.loaded > 0
        ? `Downloaded ${formatBytes(progress.loaded)}…`
        : 'Waiting for Moodle file…'
    ui.fill.parentElement?.removeAttribute('aria-valuenow')
    return
  }

  const percent = Math.round(progress.ratio * 100)
  ui.fill.classList.remove('is-indeterminate')
  ui.fill.style.width = `${percent}%`
  ui.fill.parentElement?.setAttribute('aria-valuenow', String(percent))

  if (progress.total != null) {
    ui.meta.textContent = `${formatBytes(progress.loaded)} / ${formatBytes(progress.total)} · ${percent}%`
  } else {
    ui.meta.textContent = `${formatBytes(progress.loaded)} · ${percent}%`
  }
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
      return `Spreadsheet · ${size}`
    case 'docx':
      return `Word · ${size}`
    case 'text':
      return `Text · ${size}`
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

void boot()
