import { fetchSubmissionFile } from '../lib/fetchFile'
import { getHostConfig } from '../lib/host'
import { STORAGE_KEYS, type PendingPreview, type PreviewKind } from '../lib/types'
import { renderPreview } from '../preview/dispatch'

const statusLine = document.getElementById('statusLine') as HTMLParagraphElement
const setupBanner = document.getElementById('setupBanner') as HTMLElement
const meta = document.getElementById('meta') as HTMLElement
const fileNameEl = document.getElementById('fileName') as HTMLElement
const fileKindEl = document.getElementById('fileKind') as HTMLElement
const previewRoot = document.getElementById('previewRoot') as HTMLElement

let cleanupCurrent: (() => void) | undefined
let lastPreviewKey = ''

async function boot(): Promise<void> {
  document.getElementById('openOptionsHeader')?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage()
  })
  document.getElementById('openOptionsBanner')?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage()
  })

  await refreshSetupState()
  await loadPendingPreview()

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes[STORAGE_KEYS.pendingPreview]) {
      void loadPendingPreview()
    }
    if (area === 'sync' && changes[STORAGE_KEYS.hostConfig]) {
      void refreshSetupState()
    }
  })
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

  const key = `${pending.file.url}::${pending.updatedAt}`
  if (key === lastPreviewKey) return
  lastPreviewKey = key
  await renderFile(pending.file.url, pending.file.filename)
}

async function renderFile(url: string, filename: string): Promise<void> {
  cleanupCurrent?.()
  cleanupCurrent = undefined

  meta.hidden = false
  fileNameEl.textContent = filename
  fileKindEl.textContent = 'Loading…'
  statusLine.textContent = 'Fetching with your Moodle session…'
  previewRoot.replaceChildren()
  const loading = document.createElement('p')
  loading.className = 'msp-loading'
  loading.textContent = 'Loading preview…'
  previewRoot.appendChild(loading)

  try {
    const fetched = await fetchSubmissionFile(url, filename)
    fileNameEl.textContent = fetched.filename
    fileKindEl.textContent = kindLabel(fetched.kind, fetched.byteLength)

    if (fetched.kind === 'unsupported') {
      showError(
        'This file type is not supported in v1. Supported: images, PDF, CSV, Excel (.xlsx). Use Moodle’s download link for other types.',
      )
      statusLine.textContent = 'Unsupported type'
      return
    }

    previewRoot.replaceChildren()
    cleanupCurrent = await dispatchRenderer(fetched.kind, fetched.blob, fetched.filename)
    statusLine.textContent = 'Preview ready · local only'
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Preview failed'
    showError(message)
    statusLine.textContent = 'Preview failed'
    fileKindEl.textContent = 'Error'
  }
}

async function dispatchRenderer(
  kind: PreviewKind,
  blob: Blob,
  filename: string,
): Promise<() => void> {
  return renderPreview(kind, previewRoot, blob, filename)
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

void boot()
