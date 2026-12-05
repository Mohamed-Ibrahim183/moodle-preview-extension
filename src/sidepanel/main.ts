import {
  fetchSubmissionFile,
  memoryToFetched,
  type FetchedFile,
  type FetchProgress,
} from '../lib/fetchFile'
import { getHostConfig } from '../lib/host'
import { detectPreviewKind, extensionOf } from '../lib/mime'
import { loadScratchNote, noteStorageKey, saveScratchNote } from '../lib/notes'
import {
  claimableToMemory,
  makeCacheKey,
  pendingDedupeKey,
  resolvePendingCacheKey,
} from '../lib/previewCache'
import { applyTheme, getSettings, rememberPreferredKind, saveSettings } from '../lib/settings'
import {
  STORAGE_KEYS,
  type ExtensionMessage,
  type ExtensionResponse,
  type PendingPreview,
  type PreviewKind,
  type SubmissionFile,
  type SubmissionListState,
  type ThemePreference,
} from '../lib/types'
import { getViewMemory, setViewMemory } from '../lib/viewMemory'
import { renderPreview, type RenderResult } from '../preview/dispatch'

const statusLine = document.getElementById('statusLine') as HTMLParagraphElement
const setupBanner = document.getElementById('setupBanner') as HTMLElement
const meta = document.getElementById('meta') as HTMLElement
const fileNameEl = document.getElementById('fileName') as HTMLElement
const fileKindEl = document.getElementById('fileKind') as HTMLElement
const previewRoot = document.getElementById('previewRoot') as HTMLElement
const previewRootSecondary = document.getElementById('previewRootSecondary') as HTMLElement
const previewPanes = document.getElementById('previewPanes') as HTMLElement
const toolbar = document.getElementById('toolbar') as HTMLElement
const themeToggle = document.getElementById('themeToggle') as HTMLButtonElement
const autoPreviewToggle = document.getElementById('autoPreviewToggle') as HTMLButtonElement
const splitToggle = document.getElementById('splitToggle') as HTMLButtonElement
const fileStrip = document.getElementById('fileStrip') as HTMLElement
const fileStripList = document.getElementById('fileStripList') as HTMLElement
const notesPanel = document.getElementById('notesPanel') as HTMLElement
const scratchNotes = document.getElementById('scratchNotes') as HTMLTextAreaElement

let cleanupCurrent: (() => void) | undefined
let cleanupSecondary: (() => void) | undefined
let lastPreviewKey = ''
let currentUrl = ''
let currentCmid: string | undefined
let currentStudentKey: string | undefined
let currentOrigin = ''
let currentRender: RenderResult | undefined
let themePref: ThemePreference = 'system'
let autoPreviewEnabled = false
let dualPane = false
let pdfMaxPages = 40
let submissionFiles: SubmissionFile[] = []
let secondaryUrl = ''
/** Bumps on every preview request so older in-flight loads cannot paint. */
let renderGeneration = 0
let secondaryGeneration = 0
let renderAbort: AbortController | undefined
let secondaryAbort: AbortController | undefined
let notesSaveTimer: number | undefined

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
  splitToggle.addEventListener('click', () => {
    void toggleSplit()
  })

  scratchNotes.addEventListener('input', () => {
    window.clearTimeout(notesSaveTimer)
    notesSaveTimer = window.setTimeout(() => {
      void persistNotes()
    }, 400)
  })

  window.addEventListener('keydown', (event) => {
    if (isTypingTarget(event.target)) return
    if (event.key === 'f' || event.key === 'F') {
      event.preventDefault()
      void toggleFullscreen()
    }
    if (event.key === '+' || event.key === '=') currentRender?.imageControls?.zoomIn()
    if (event.key === '-' || event.key === '_') currentRender?.imageControls?.zoomOut()
    if (event.key === '0') currentRender?.imageControls?.fit()
    if (event.key === 'ArrowLeft' || event.key === '[') {
      event.preventDefault()
      void navigateFile(-1)
    }
    if (event.key === 'ArrowRight' || event.key === ']') {
      event.preventDefault()
      void navigateFile(1)
    }
  })

  const settings = await getSettings()
  themePref = settings.theme
  autoPreviewEnabled = settings.autoPreview
  dualPane = settings.dualPane
  pdfMaxPages = settings.pdfMaxPages
  applyTheme(themePref)
  updateThemeButton()
  updateAutoPreviewButton()
  updateSplitUi()

  await refreshSetupState()
  await loadSubmissionList()
  await loadPendingPreview()

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes[STORAGE_KEYS.pendingPreview]) {
      void loadPendingPreview()
    }
    if (area === 'session' && changes[STORAGE_KEYS.submissionList]) {
      void loadSubmissionList()
    }
    if (area === 'sync' && changes[STORAGE_KEYS.hostConfig]) {
      void refreshSetupState()
    }
    if (area === 'sync' && changes[STORAGE_KEYS.settings]) {
      const next = changes[STORAGE_KEYS.settings].newValue as
        | {
            theme?: ThemePreference
            autoPreview?: boolean
            dualPane?: boolean
            pdfMaxPages?: number
          }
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
      if (typeof next?.dualPane === 'boolean') {
        dualPane = next.dualPane
        updateSplitUi()
      }
      if (typeof next?.pdfMaxPages === 'number') {
        pdfMaxPages = next.pdfMaxPages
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

async function toggleSplit(): Promise<void> {
  dualPane = !dualPane
  updateSplitUi()
  await saveSettings({ dualPane })
}

function updateSplitUi(): void {
  splitToggle.classList.toggle('is-active', dualPane)
  splitToggle.setAttribute('aria-pressed', dualPane ? 'true' : 'false')
  previewPanes.classList.toggle('is-split', dualPane)
  previewRootSecondary.hidden = !dualPane
  if (!dualPane) {
    cleanupSecondary?.()
    cleanupSecondary = undefined
    secondaryAbort?.abort()
    secondaryUrl = ''
  }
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
  currentOrigin = config?.moodleOrigin ?? ''
  if (!config?.moodleOrigin) {
    statusLine.textContent = 'Moodle host not configured'
  }
  await refreshNotesPanel()
}

async function loadSubmissionList(): Promise<void> {
  const result = await chrome.storage.session.get(STORAGE_KEYS.submissionList)
  const list = result[STORAGE_KEYS.submissionList] as SubmissionListState | undefined
  if (!list?.files) return
  submissionFiles = list.files
  if (list.studentKey) currentStudentKey = list.studentKey
  if (list.cmid) currentCmid = list.cmid
  renderFileStrip(list.activeUrl ?? currentUrl)
  await refreshNotesPanel()
}

function renderFileStrip(activeUrl: string): void {
  if (submissionFiles.length === 0) {
    fileStrip.hidden = true
    fileStripList.replaceChildren()
    return
  }
  fileStrip.hidden = false
  fileStripList.replaceChildren()
  for (const file of submissionFiles) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'msp-file-chip'
    btn.setAttribute('role', 'option')
    const kind = detectPreviewKind(file.filename)
    const ext = extensionOf(file.filename) || kind
    btn.innerHTML = `<span class="msp-file-chip-name">${escapeHtml(file.filename)}</span><span class="msp-file-chip-ext">${escapeHtml(ext)}</span>`
    btn.title = dualPane
      ? 'Click: primary pane · Alt+click: secondary pane'
      : file.filename
    const isActive = file.url === activeUrl
    const isSecondary = dualPane && file.url === secondaryUrl
    btn.classList.toggle('is-active', isActive)
    btn.classList.toggle('is-secondary', isSecondary)
    btn.addEventListener('click', (event) => {
      if (dualPane && event.altKey) {
        void renderFileInto(file.url, file.filename, makeCacheKey(file.url), 'secondary')
        return
      }
      void requestQueuePreview(file)
    })
    btn.addEventListener('contextmenu', (event) => {
      if (!dualPane) return
      event.preventDefault()
      void renderFileInto(file.url, file.filename, makeCacheKey(file.url), 'secondary')
    })
    fileStripList.appendChild(btn)
  }
}

async function navigateFile(delta: number): Promise<void> {
  if (submissionFiles.length === 0) return
  const index = submissionFiles.findIndex((file) => file.url === currentUrl)
  const start = index >= 0 ? index : 0
  const next = submissionFiles[(start + delta + submissionFiles.length) % submissionFiles.length]
  if (!next) return
  await requestQueuePreview(next)
}

async function requestQueuePreview(file: SubmissionFile): Promise<void> {
  const message: ExtensionMessage = {
    type: 'PREVIEW_FILE',
    file,
    files: submissionFiles,
    studentKey: currentStudentKey,
    cmid: currentCmid,
  }
  try {
    await chrome.runtime.sendMessage(message)
  } catch {
    await renderFile(file.url, file.filename, makeCacheKey(file.url))
  }
}

async function loadPendingPreview(): Promise<void> {
  const result = await chrome.storage.session.get(STORAGE_KEYS.pendingPreview)
  const pending = result[STORAGE_KEYS.pendingPreview] as PendingPreview | undefined
  if (!pending?.file?.url) return

  const previousStudentKey = currentStudentKey
  if (pending.studentKey) currentStudentKey = pending.studentKey
  if (pending.cmid) currentCmid = pending.cmid

  // cacheKey must match makeCacheKey(url); keep updatedAt only for storage-event dedupe.
  const cacheKey = resolvePendingCacheKey(pending.cacheKey, pending.file.url)
  const key = pendingDedupeKey(cacheKey, pending.updatedAt)
  if (key === lastPreviewKey) return

  const studentChanged =
    Boolean(pending.studentKey) &&
    Boolean(previousStudentKey) &&
    pending.studentKey !== previousStudentKey
  if (studentChanged && dualPane) {
    cleanupSecondary?.()
    cleanupSecondary = undefined
    secondaryAbort?.abort()
    secondaryUrl = ''
    previewRootSecondary.replaceChildren()
    const empty = document.createElement('p')
    empty.className = 'msp-empty'
    empty.textContent = 'Select another file from the strip for the second pane.'
    previewRootSecondary.appendChild(empty)
  }

  lastPreviewKey = key
  await renderFile(pending.file.url, pending.file.filename, cacheKey)
}

async function renderFile(url: string, filename: string, cacheKey?: string): Promise<void> {
  await renderFileInto(url, filename, cacheKey, 'primary')
}

async function renderFileInto(
  url: string,
  filename: string,
  cacheKey: string | undefined,
  pane: 'primary' | 'secondary',
): Promise<void> {
  const isPrimary = pane === 'primary'
  const generation = isPrimary ? ++renderGeneration : ++secondaryGeneration
  if (isPrimary) {
    renderAbort?.abort()
    renderAbort = new AbortController()
  } else {
    secondaryAbort?.abort()
    secondaryAbort = new AbortController()
  }
  const signal = (isPrimary ? renderAbort : secondaryAbort)!.signal
  const host = isPrimary ? previewRoot : previewRootSecondary

  if (isPrimary) {
    cleanupCurrent?.()
    cleanupCurrent = undefined
    currentRender = undefined
    currentUrl = url
  } else {
    cleanupSecondary?.()
    cleanupSecondary = undefined
    secondaryUrl = url
  }

  if (isPrimary) {
    meta.hidden = false
    toolbar.hidden = true
    fileNameEl.textContent = filename
    fileKindEl.textContent = 'Loading…'
    statusLine.textContent = 'Downloading submission…'
    renderFileStrip(url)
  } else {
    renderFileStrip(currentUrl)
  }

  const loading = createLoadingUi(filename)
  host.replaceChildren(loading.root)

  const isCurrent = () =>
    (isPrimary ? generation === renderGeneration : generation === secondaryGeneration) &&
    !signal.aborted

  try {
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

    if (isPrimary) {
      fileNameEl.textContent = fetched.filename
      fileKindEl.textContent = kindLabel(fetched.kind, fetched.byteLength)
    }

    if (fetched.kind === 'unsupported') {
      showUnsupported(host, url, fetched.filename, fetched.kind, fetched.byteLength)
      if (isPrimary) {
        statusLine.textContent = 'Unsupported type'
        toolbar.hidden = false
        setImageButtonsEnabled(false)
      }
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

    host.replaceChildren()
    const result = await renderPreview(
      fetched.kind,
      host,
      fetched.blob,
      fetched.filename,
      signal,
      { maxPdfPages: pdfMaxPages, sourceUrl: url },
    )
    if (!isCurrent()) {
      result.cleanup()
      return
    }

    if (isPrimary) {
      currentRender = result
      cleanupCurrent = result.cleanup
      toolbar.hidden = false
      setImageButtonsEnabled(Boolean(result.imageControls))
      statusLine.textContent = 'Preview ready · local only'
      void chrome.action.setBadgeText({ text: '' })
      void rememberPreferredKind(currentCmid, fetched.kind)
      if (result.imageControls) {
        const memory = await getViewMemory(url)
        if (memory?.fit) result.imageControls.fit()
        else if (typeof memory?.zoom === 'number' && memory.zoom > 0) {
          // Best-effort: apply zoom steps toward remembered scale.
          result.imageControls.fit()
        }
        const originalZoomIn = result.imageControls.zoomIn
        const originalZoomOut = result.imageControls.zoomOut
        const originalFit = result.imageControls.fit
        result.imageControls.zoomIn = () => {
          originalZoomIn()
          void setViewMemory(url, { zoom: result.imageControls?.getScale(), fit: false })
        }
        result.imageControls.zoomOut = () => {
          originalZoomOut()
          void setViewMemory(url, { zoom: result.imageControls?.getScale(), fit: false })
        }
        result.imageControls.fit = () => {
          originalFit()
          void setViewMemory(url, { fit: true, zoom: 1 })
        }
      }
    } else {
      cleanupSecondary = result.cleanup
    }
    await refreshNotesPanel()
  } catch (error) {
    if (!isCurrent()) return
    if (error instanceof Error && error.message === 'Preview superseded') return
    if (error instanceof DOMException && error.name === 'AbortError') return
    const message = error instanceof Error ? error.message : 'Preview failed'
    showError(host, message)
    if (isPrimary) {
      statusLine.textContent = 'Preview failed'
      fileKindEl.textContent = 'Error'
      toolbar.hidden = true
    }
  }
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

  const metaEl = document.createElement('p')
  metaEl.className = 'msp-progress-meta'
  metaEl.textContent = 'Starting download…'

  track.appendChild(fill)
  root.append(title, detail, track, metaEl)
  return { root, fill, meta: metaEl, title }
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

function showError(host: HTMLElement, message: string): void {
  host.replaceChildren()
  const el = document.createElement('div')
  el.className = 'msp-error'
  el.textContent = message
  host.appendChild(el)
}

function showUnsupported(
  host: HTMLElement,
  url: string,
  filename: string,
  kind: PreviewKind,
  bytes: number,
): void {
  host.replaceChildren()
  const wrap = document.createElement('div')
  wrap.className = 'msp-unsupported'

  const badge = document.createElement('div')
  badge.className = 'msp-kind-badge'
  badge.textContent = `${extensionOf(filename) || kind} · ${formatBytes(bytes)}`

  const title = document.createElement('h2')
  title.textContent = 'Preview not available for this file type'

  const body = document.createElement('p')
  body.className = 'msp-muted'
  body.textContent =
    'Supported: images, PDF, Word (.docx), PowerPoint (.pptx), Excel, CSV, ZIP/RAR archives, and text/code.'

  const openBtn = document.createElement('button')
  openBtn.type = 'button'
  openBtn.className = 'msp-button'
  openBtn.textContent = 'Open original in Moodle'
  openBtn.addEventListener('click', () => {
    window.open(url, '_blank', 'noopener,noreferrer')
  })

  wrap.append(badge, title, body, openBtn)
  host.appendChild(wrap)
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
    case 'pptx':
      return `PowerPoint · ${size}`
    case 'archive':
      return `Archive · ${size}`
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

async function refreshNotesPanel(): Promise<void> {
  if (!currentOrigin || !currentStudentKey) {
    notesPanel.hidden = true
    return
  }
  notesPanel.hidden = false
  const key = noteStorageKey(currentOrigin, currentCmid ?? '', currentStudentKey)
  scratchNotes.dataset.noteKey = key
  scratchNotes.value = await loadScratchNote(key)
}

async function persistNotes(): Promise<void> {
  const key = scratchNotes.dataset.noteKey
  if (!key) return
  await saveScratchNote(key, scratchNotes.value)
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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

void boot()
