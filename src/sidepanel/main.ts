import '@meshesha/pptxjs/style.css'
import { displayStudentIdnumber, isValidQuickGradeValue } from '../content/gradingTable'
import {
  fetchSubmissionFile,
  memoryToFetched,
  type FetchedFile,
  type FetchProgress,
} from '../lib/fetchFile'
import { fillPresetComment, gradeFromPercent } from '../lib/gradePresets'
import { setSelectedGroupIds } from '../lib/groupFilterStore'
import { getHostConfig } from '../lib/host'
import { detectPreviewKindForFile, extensionOf, isOnlineTextUrl } from '../lib/mime'
import { loadScratchNote, noteStorageKey, saveScratchNote } from '../lib/notes'
import {
  getGradingModeForCmid,
  loadPendingGradesMap,
  pendingForAssignment,
  pendingGradeKey,
  removePendingGrades,
  setGradingModeForCmid,
  setPendingGrade,
} from '../lib/pendingGrades'
import {
  claimableToMemory,
  makeCacheKey,
  pendingDedupeKey,
  resolvePendingCacheKey,
} from '../lib/previewCache'
import { shouldApplyForSelectedStudent } from '../lib/previewStudentGuard'
import {
  loadReviewedUrls,
  reviewedStorageKey,
  setReviewed,
} from '../lib/reviewed'
import { submittedRosterStudents } from '../lib/rosterSubmitted'
import { applyTheme, getSettings, rememberPreferredKind, saveSettings } from '../lib/settings'
import {
  type CacheStatusChangedMessage,
  STORAGE_KEYS,
  type ExtensionMessage,
  type ExtensionResponse,
  type GradePreset,
  type GradingMode,
  type GradingRosterState,
  type GroupFilterStatus,
  type PendingGrade,
  type PendingPreview,
  type PreviewKind,
  type RosterGroup,
  type RosterStudent,
  type SubmissionFile,
  type SubmissionListState,
  type ThemePreference,
} from '../lib/types'
import { getViewMemory, setViewMemory } from '../lib/viewMemory'
import { renderPreview, type RenderResult } from '../preview/dispatch'

const statusLine = document.getElementById('statusLine') as HTMLParagraphElement
const studentLine = document.getElementById('studentLine') as HTMLParagraphElement
const studentIds = document.getElementById('studentIds') as HTMLParagraphElement
const studentAvatar = document.getElementById('studentAvatar') as HTMLImageElement
const setupBanner = document.getElementById('setupBanner') as HTMLElement
const rosterPanel = document.getElementById('rosterPanel') as HTMLElement
const rosterList = document.getElementById('rosterList') as HTMLElement
const rosterLabel = document.getElementById('rosterLabel') as HTMLElement
const groupFilterEl = document.getElementById('groupFilter') as HTMLDetailsElement
const groupFilterSummary = document.getElementById('groupFilterSummary') as HTMLElement
const groupFilterList = document.getElementById('groupFilterList') as HTMLElement
const groupFilterClearBtn = document.getElementById('groupFilterClear') as HTMLButtonElement
const groupFilterRefreshBtn = document.getElementById('groupFilterRefresh') as HTMLButtonElement
const groupFilterNote = document.getElementById('groupFilterNote') as HTMLParagraphElement
const gradePanel = document.getElementById('gradePanel') as HTMLElement
const gradeInput = document.getElementById('gradeInput') as HTMLInputElement
const gradeMaxLabel = document.getElementById('gradeMaxLabel') as HTMLElement
const saveGradeBtn = document.getElementById('saveGradeBtn') as HTMLButtonElement
const fullMarkNextBtn = document.getElementById('fullMarkNextBtn') as HTMLButtonElement
const fullMarkAllBtn = document.getElementById('fullMarkAllBtn') as HTMLButtonElement
const fullMarkAllModal = document.getElementById('fullMarkAllModal') as HTMLElement
const fullMarkAllModalSummary = document.getElementById('fullMarkAllModalSummary') as HTMLElement
const fullMarkAllCancelBtn = document.getElementById('fullMarkAllCancelBtn') as HTMLButtonElement
const fullMarkAllConfirmBtn = document.getElementById('fullMarkAllConfirmBtn') as HTMLButtonElement
const sendBulkBtn = document.getElementById('sendBulkBtn') as HTMLButtonElement
const gradePresetsEl = document.getElementById('gradePresets') as HTMLElement
const gradePresetsList = document.getElementById('gradePresetsList') as HTMLElement
const gradeHint = document.getElementById('gradeHint') as HTMLParagraphElement
const notesHint = document.getElementById('notesHint') as HTMLElement
const modeOneByOneBtn = document.getElementById('modeOneByOne') as HTMLButtonElement
const modeBulkLocalBtn = document.getElementById('modeBulkLocal') as HTMLButtonElement
const meta = document.getElementById('meta') as HTMLElement
const fileNameEl = document.getElementById('fileName') as HTMLElement
const fileKindEl = document.getElementById('fileKind') as HTMLElement
const previewRoot = document.getElementById('previewRoot') as HTMLElement
const previewRootSecondary = document.getElementById('previewRootSecondary') as HTMLElement
const previewPanes = document.getElementById('previewPanes') as HTMLElement
const toolbar = document.getElementById('toolbar') as HTMLElement
const themeToggle = document.getElementById('themeToggle') as HTMLButtonElement
const autoPreviewToggle = document.getElementById('autoPreviewToggle') as HTMLButtonElement
const prevStudentBtn = document.getElementById('prevStudent') as HTMLButtonElement
const nextStudentBtn = document.getElementById('nextStudent') as HTMLButtonElement
const splitToggle = document.getElementById('splitToggle') as HTMLButtonElement
const fileStrip = document.getElementById('fileStrip') as HTMLElement
const fileStripList = document.getElementById('fileStripList') as HTMLElement
const notesPanel = document.getElementById('notesPanel') as HTMLElement
const scratchNotes = document.getElementById('scratchNotes') as HTMLTextAreaElement
const focusTop = document.getElementById('focusTop') as HTMLElement
const focusStudentLine = document.getElementById('focusStudentLine') as HTMLParagraphElement
const focusStatusLine = document.getElementById('focusStatusLine') as HTMLParagraphElement
const focusAvatar = document.getElementById('focusAvatar') as HTMLImageElement
const focusCloseBtn = document.getElementById('focusCloseBtn') as HTMLButtonElement
const focusPrevBtn = document.getElementById('focusPrevBtn') as HTMLButtonElement
const focusNextBtn = document.getElementById('focusNextBtn') as HTMLButtonElement
const fullscreenBtn = document.getElementById('fullscreenBtn') as HTMLButtonElement
const fullScreenModeBtn = document.getElementById('fullScreenModeBtn') as HTMLButtonElement

let cleanupCurrent: (() => void) | undefined
let cleanupSecondary: (() => void) | undefined
let lastPreviewKey = ''
let currentUrl = ''
let currentCmid: string | undefined
let currentStudentKey: string | undefined
let currentStudentLabel: string | undefined
let currentUserid: string | undefined
let noMoreSubmissionsUserid: string | undefined
let currentOrigin = ''
let currentRender: RenderResult | undefined
let themePref: ThemePreference = 'system'
let autoPreviewEnabled = false
let dualPane = false
let showFileMetadata = false
let pdfMaxPages = 40
let submissionFiles: SubmissionFile[] = []
let secondaryUrl = ''
let currentFileMeta:
  | {
      kind: PreviewKind
      byteLength: number
      contentType: string | null
    }
  | undefined
const knownFileMetaByUrl = new Map<
  string,
  {
    kind: PreviewKind
    byteLength: number
    contentType: string | null
  }
>()
/** Bumps on every preview request so older in-flight loads cannot paint. */
let renderGeneration = 0
let secondaryGeneration = 0
let renderAbort: AbortController | undefined
let secondaryAbort: AbortController | undefined
let notesSaveTimer: number | undefined
/** Last Moodle feedbackComment written into the notes textarea (dirty-draft guard). */
let lastLoadedMoodleComment: string | undefined
let reviewedUrls = new Set<string>()
let reviewedStorageKeyCurrent = ''
let rosterStudents: RosterStudent[] = []
let rosterSelectedUserid: string | undefined
let rosterGroups: RosterGroup[] = []
let rosterGroupFilter: GroupFilterStatus | undefined
let refreshingGroups = false
let savingGrade = false
let sendingBulk = false
let gradingMode: GradingMode = 'bulkLocal'
let gradePresets: GradePreset[] = []
let graderName = ''
/** Pending grades for the current origin+cmid, keyed by userid. */
let pendingByUserid = new Map<string, PendingGrade>()
let rosterReadyCacheKeys = new Set<string>()
let rosterPendingCacheKeys = new Set<string>()
let rosterPrefetchPollTimer: number | undefined
let rosterPrefetchPollIntervalMs = 0
let rosterCacheStatusRequestToken = 0
/** Bumps on every roster select so stale async SELECT completions cannot paint/clear the wrong student. */
let rosterSelectGeneration = 0
/** Grading focus chrome (file strip / nav / bottom grade dock). */
let gradeFocusMode = false
let focusReturnFocus: HTMLElement | null = null
/** True when this page is the dedicated browser fullscreen popup (`?focus=1`). */
const isFocusWindow = new URLSearchParams(location.search).get('focus') === '1'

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
  fullscreenBtn.addEventListener('click', () => {
    void toggleFullscreen()
  })
  fullScreenModeBtn.addEventListener('click', () => {
    void toggleFullscreen()
  })
  focusCloseBtn.addEventListener('click', () => {
    exitGradeFocus()
  })
  focusPrevBtn.addEventListener('click', () => {
    void navigateStudent('prev')
  })
  focusNextBtn.addEventListener('click', () => {
    void navigateStudent('next')
  })
  new MutationObserver(() => {
    if (!gradeFocusMode) return
    focusStatusLine.textContent = statusLine.textContent
  }).observe(statusLine, { childList: true, characterData: true, subtree: true })
  document.getElementById('openOriginal')?.addEventListener('click', () => {
    if (currentUrl) window.open(currentUrl, '_blank', 'noopener,noreferrer')
  })

  themeToggle.addEventListener('click', () => {
    void cycleTheme()
  })
  autoPreviewToggle.addEventListener('click', () => {
    void toggleAutoPreview()
  })
  prevStudentBtn.addEventListener('click', () => {
    void navigateStudent('prev')
  })
  nextStudentBtn.addEventListener('click', () => {
    void navigateStudent('next')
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

  saveGradeBtn.addEventListener('click', () => {
    void saveQuickGradeFromPanel()
  })
  fullMarkNextBtn.addEventListener('click', () => {
    void fullMarkAndNext()
  })
  fullMarkAllBtn.addEventListener('click', () => {
    openFullMarkAllModal()
  })
  fullMarkAllCancelBtn.addEventListener('click', () => {
    closeFullMarkAllModal()
  })
  fullMarkAllConfirmBtn.addEventListener('click', () => {
    void confirmFullMarkAllSubmitted()
  })
  fullMarkAllModal.addEventListener('click', (event) => {
    const target = event.target
    if (target instanceof HTMLElement && target.hasAttribute('data-full-mark-all-dismiss')) {
      closeFullMarkAllModal()
    }
  })
  sendBulkBtn.addEventListener('click', () => {
    void sendPendingGradesToMoodle()
  })
  modeOneByOneBtn.addEventListener('click', () => {
    void setGradingMode('oneByOne')
  })
  groupFilterClearBtn.addEventListener('click', () => {
    void saveGroupSelection([])
  })
  groupFilterRefreshBtn.addEventListener('click', () => {
    void refreshGroupMembers()
  })
  modeBulkLocalBtn.addEventListener('click', () => {
    void setGradingMode('bulkLocal')
  })
  gradeInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      void saveQuickGradeFromPanel()
    }
  })

  window.addEventListener('keydown', (event) => {
    if (!fullMarkAllModal.hidden) {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeFullMarkAllModal()
      } else if (event.key === 'Tab') {
        trapFullMarkAllModalFocus(event)
      }
      return
    }
    if (event.key === 'Escape' && gradeFocusMode) {
      event.preventDefault()
      exitGradeFocus()
      return
    }
    if (isTypingTarget(event.target)) return
    if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault()
      void navigateStudent(event.key === 'ArrowRight' ? 'next' : 'prev')
      return
    }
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
  showFileMetadata = settings.showFileMetadata
  pdfMaxPages = settings.pdfMaxPages
  gradePresets = settings.presets
  graderName = settings.graderName
  applyTheme(themePref)
  updateThemeButton()
  updateAutoPreviewButton()
  updateSplitUi()

  await refreshSetupState()
  await loadGradingRoster()
  await loadSubmissionList()
  await loadPendingPreview()
  await refreshPendingGrades()
  updateGradingModeUi()

  if (isFocusWindow) {
    enterGradeFocus()
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes[STORAGE_KEYS.pendingPreview]) {
      void loadPendingPreview()
    }
    if (area === 'session' && changes[STORAGE_KEYS.submissionList]) {
      void loadSubmissionList()
    }
    if (area === 'session' && changes[STORAGE_KEYS.gradingRoster]) {
      void loadGradingRoster()
    }
    if (area === 'local' && changes[STORAGE_KEYS.pendingGrades]) {
      void refreshPendingGrades()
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
            showFileMetadata?: boolean
            pdfMaxPages?: number
            presets?: GradePreset[]
            graderName?: string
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
      if (typeof next?.showFileMetadata === 'boolean') {
        showFileMetadata = next.showFileMetadata
        refreshDisplayedFileMeta()
        renderFileStrip(currentUrl)
      }
      if (typeof next?.pdfMaxPages === 'number') {
        pdfMaxPages = next.pdfMaxPages
      }
      if (Array.isArray(next?.presets)) {
        gradePresets = next.presets
        renderGradePresets(selectedRosterStudent())
      }
      if (typeof next?.graderName === 'string') {
        graderName = next.graderName
      }
    }
  })

  chrome.runtime.onMessage.addListener((message: unknown) => {
    if (!message || typeof message !== 'object') return
    const payload = message as Partial<CacheStatusChangedMessage>
    if (payload.type !== 'CACHE_STATUS_CHANGED') return
    if (rosterStudents.length === 0) return
    if (!Array.isArray(payload.ready) || !Array.isArray(payload.pending)) return
    applyPrefetchStatusFromPayload(payload.ready, payload.pending)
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
  if (isFilteredToNobody()) return

  if (
    noMoreSubmissionsUserid &&
    list.userid === noMoreSubmissionsUserid &&
    nextRosterUserid(noMoreSubmissionsUserid) == null
  ) {
    return
  }

  // Ignore stale publishes for a different student (common race while switching).
  const listForCurrentStudent = shouldApplyForSelectedStudent(
    { studentKey: currentStudentKey, userid: currentUserid },
    { studentKey: list.studentKey, userid: list.userid },
  )
  if (!listForCurrentStudent) return

  if (list.files.length === 0) {
    if (currentUrl) return
    const rosterFiles = selectedRosterStudent()?.files ?? []
    if (rosterFiles.length > 0) {
      // Prefer files already scraped into the roster over a transient empty publish.
      submissionFiles = rosterFiles
      const primary = rosterFiles[0]!
      renderFileStrip(primary.url)
      await renderFile(primary.url, primary.filename, makeCacheKey(primary.url))
      await refreshNotesPanel()
      return
    }
    clearPreviewForStudentSwitch('No submission for this student.')
    statusLine.textContent = 'No submission for this student'
    submissionFiles = []
    renderFileStrip('')
    await refreshNotesPanel()
    return
  }

  const previousStudentKey = currentStudentKey
  submissionFiles = list.files
  if (list.studentKey) currentStudentKey = list.studentKey
  if (list.cmid) currentCmid = list.cmid
  currentStudentLabel = list.studentLabel
  currentUserid = list.userid
  if (list.userid && rosterStudents.some((s) => s.userid === list.userid)) {
    rosterSelectedUserid = list.userid
    renderRosterList()
  }
  renderStudentLine()
  await refreshReviewed(previousStudentKey !== currentStudentKey)
  const activeUrl = list.activeUrl ?? currentUrl ?? list.files[0]?.url ?? ''
  renderFileStrip(activeUrl)

  // If a raced empty-list clear aborted preview, or storage events were missed,
  // restart from pendingPreview / active file so Next student does not stick on Loading.
  if (!currentUrl || currentUrl !== activeUrl) {
    await loadPendingPreview()
    if (!currentUrl && activeUrl) {
      const active = list.files.find((f) => f.url === activeUrl) ?? list.files[0]
      if (active) {
        await renderFile(active.url, active.filename, makeCacheKey(active.url))
      }
    }
  }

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
    const chip = document.createElement('div')
    chip.className = 'msp-file-chip'
    chip.setAttribute('role', 'option')
    const kind = detectPreviewKindForFile(file)
    const ext = kind === 'onlinetext' ? 'text' : extensionOf(file.filename) || kind
    const isActive = file.url === activeUrl
    const isSecondary = dualPane && file.url === secondaryUrl
    const isReviewed = reviewedUrls.has(file.url)
    chip.classList.toggle('is-active', isActive)
    chip.classList.toggle('is-secondary', isSecondary)
    chip.classList.toggle('is-reviewed', isReviewed)
    chip.setAttribute('aria-selected', isActive ? 'true' : 'false')

    const mainBtn = document.createElement('button')
    mainBtn.type = 'button'
    mainBtn.className = 'msp-file-chip-main'
    const metadataLabel = showFileMetadata ? metadataLabelForFile(file) : ''
    mainBtn.innerHTML =
      `<span class="msp-file-chip-name">${escapeHtml(file.filename)}</span>` +
      `<span class="msp-file-chip-ext">${escapeHtml(ext)}</span>` +
      (metadataLabel
        ? `<span class="msp-file-chip-ext">${escapeHtml(metadataLabel)}</span>`
        : '')
    mainBtn.title = dualPane
      ? 'Click: primary pane · Alt+click: secondary pane'
      : metadataLabel
        ? `${file.filename} · ${metadataLabel}`
        : file.filename
    mainBtn.addEventListener('click', (event) => {
      if (dualPane && event.altKey) {
        void renderFileInto(file.url, file.filename, makeCacheKey(file.url), 'secondary')
        return
      }
      void requestQueuePreview(file)
    })
    mainBtn.addEventListener('contextmenu', (event) => {
      if (!dualPane) return
      event.preventDefault()
      void renderFileInto(file.url, file.filename, makeCacheKey(file.url), 'secondary')
    })

    const reviewBtn = document.createElement('button')
    reviewBtn.type = 'button'
    reviewBtn.className = 'msp-file-chip-review'
    reviewBtn.textContent = '✓'
    reviewBtn.title = isReviewed ? 'Mark as not reviewed' : 'Mark as reviewed'
    reviewBtn.setAttribute('aria-label', isReviewed ? 'Mark as not reviewed' : 'Mark as reviewed')
    reviewBtn.setAttribute('aria-pressed', isReviewed ? 'true' : 'false')
    reviewBtn.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      void toggleReviewed(file.url)
    })

    chip.append(mainBtn, reviewBtn)
    fileStripList.appendChild(chip)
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
  noMoreSubmissionsUserid = undefined
  const message: ExtensionMessage = {
    type: 'PREVIEW_FILE',
    file,
    files: submissionFiles,
    studentKey: currentStudentKey,
    studentLabel: currentStudentLabel,
    userid: currentUserid,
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
  if (isFilteredToNobody()) return

  if (
    noMoreSubmissionsUserid &&
    pending.userid === noMoreSubmissionsUserid &&
    nextRosterUserid(noMoreSubmissionsUserid) == null
  ) {
    return
  }

  // Never paint the previous student's file after a roster switch.
  if (
    !shouldApplyForSelectedStudent(
      { studentKey: currentStudentKey, userid: currentUserid },
      { studentKey: pending.studentKey, userid: pending.userid },
    )
  ) {
    return
  }

  const previousStudentKey = currentStudentKey
  if (pending.studentKey) currentStudentKey = pending.studentKey
  if (pending.cmid) currentCmid = pending.cmid
  // On student switch, always apply label/userid (including undefined) so the
  // previous student's name does not linger in the header.
  if (pending.studentKey && pending.studentKey !== previousStudentKey) {
    currentStudentLabel = pending.studentLabel
    currentUserid = pending.userid
  } else {
    if (pending.studentLabel !== undefined) currentStudentLabel = pending.studentLabel
    if (pending.userid !== undefined) currentUserid = pending.userid
  }
  renderStudentLine()

  // cacheKey must match makeCacheKey(url); keep updatedAt only for storage-event dedupe.
  const cacheKey = resolvePendingCacheKey(pending.cacheKey, pending.file.url)
  const key = pendingDedupeKey(cacheKey, pending.updatedAt)
  // Allow retry when a raced clear aborted the preview (same pending key, no painted URL).
  if (key === lastPreviewKey && currentUrl) return
  if (key === lastPreviewKey && !currentUrl) {
    lastPreviewKey = ''
  }

  const studentChanged =
    Boolean(pending.studentKey) &&
    Boolean(previousStudentKey) &&
    pending.studentKey !== previousStudentKey
  await refreshReviewed(studentChanged)
  if (studentChanged) {
    renderFileStrip(pending.file.url)
  }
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
    currentFileMeta = undefined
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
      currentFileMeta = {
        kind: fetched.kind,
        byteLength: fetched.byteLength,
        contentType: fetched.contentType,
      }
      knownFileMetaByUrl.set(url, currentFileMeta)
      fileNameEl.textContent = fetched.filename
      refreshDisplayedFileMeta()
      renderFileStrip(url)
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
  // Poll while the SW reports pending — no hard timeout cutover to a second local fetch.
  // The service worker owns the in-flight download; we only fall back on explicit miss or dead SW.
  while (isCurrent()) {
    const message: ExtensionMessage = { type: 'CLAIM_PREVIEW', cacheKey }
    try {
      const response = (await chrome.runtime.sendMessage(message)) as ExtensionResponse
      if (!response?.ok) {
        // Miss: no cache and no in-flight fetch for this cacheKey.
        return null
      }
      if (response.preview?.buffer) {
        const memory = claimableToMemory(response.preview)
        if (memory.bytes.byteLength !== memory.byteLength || memory.byteLength <= 0) {
          return null
        }
        return memoryToFetched(memory)
      }
      if (response.pending) {
        onProgress(response.progress ?? { loaded: 0, total: null, ratio: null })
        await sleep(80)
        continue
      }
      // Unexpected ok:true without preview/pending — treat as miss so we can local-fetch.
      return null
    } catch {
      // Dead or unreachable service worker — do not loop forever.
      return null
    }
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
  if (isFocusWindow) {
    // Already in the browser-wide window — Esc / Exit closes it.
    window.close()
    return
  }

  statusLine.textContent = 'Opening full screen…'
  try {
    const response = (await chrome.runtime.sendMessage({
      type: 'OPEN_FOCUS_WINDOW',
    } satisfies ExtensionMessage)) as ExtensionResponse | undefined
    if (!response?.ok) {
      statusLine.textContent =
        response && 'error' in response && response.error
          ? response.error
          : 'Could not open full screen window'
      return
    }
    statusLine.textContent = 'Full screen opened'
  } catch (error) {
    statusLine.textContent =
      error instanceof Error ? error.message : 'Could not open full screen window'
  }
}

function syncFocusModeButton(button: HTMLButtonElement): void {
  button.setAttribute('aria-pressed', gradeFocusMode ? 'true' : 'false')
  button.classList.toggle('is-active', gradeFocusMode)
  button.textContent = gradeFocusMode ? 'Exit full screen' : 'Full screen'
  button.title = gradeFocusMode
    ? 'Exit full screen grading view (Esc)'
    : 'Full screen grading view (F)'
}

function syncFocusChrome(): void {
  focusTop.hidden = !gradeFocusMode
  focusPrevBtn.hidden = !gradeFocusMode
  focusNextBtn.hidden = !gradeFocusMode
  syncFocusModeButton(fullscreenBtn)
  syncFocusModeButton(fullScreenModeBtn)
  updateFocusNavButtons()
}

function updateFocusNavButtons(): void {
  if (!gradeFocusMode) return
  // No roster yet: still allow Moodle grader prev/next via navigateStudent fallback.
  if (rosterStudents.length === 0) {
    focusPrevBtn.disabled = false
    focusNextBtn.disabled = false
    return
  }
  const current = rosterSelectedUserid ?? currentUserid
  const index = rosterStudents.findIndex((s) => s.userid === current)
  if (index < 0) {
    focusPrevBtn.disabled = false
    focusNextBtn.disabled = false
    return
  }
  focusPrevBtn.disabled = index <= 0
  focusNextBtn.disabled = index >= rosterStudents.length - 1
}

function enterGradeFocus(): void {
  if (gradeFocusMode) return
  gradeFocusMode = true
  document.body.classList.add('msp-focus-mode')
  focusReturnFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : fullScreenModeBtn
  syncFocusChrome()
  syncFocusStudentHeader()
  if (!gradePanel.hidden) {
    gradeInput.focus()
  }
}

function exitGradeFocus(): void {
  if (isFocusWindow) {
    window.close()
    return
  }
  if (!gradeFocusMode) return
  gradeFocusMode = false
  document.body.classList.remove('msp-focus-mode')
  syncFocusChrome()
  const restore = focusReturnFocus
  focusReturnFocus = null
  if (restore?.isConnected) {
    restore.focus()
  } else {
    fullScreenModeBtn.focus()
  }
}

function syncFocusStudentHeader(): void {
  if (!gradeFocusMode) return
  focusStudentLine.textContent = studentLine.textContent
  focusStudentLine.classList.toggle('is-empty', studentLine.classList.contains('is-empty'))
  focusStatusLine.textContent = statusLine.textContent
  if (!studentAvatar.hidden && studentAvatar.src) {
    focusAvatar.hidden = false
    focusAvatar.src = studentAvatar.src
    focusAvatar.alt = studentAvatar.alt
  } else {
    focusAvatar.hidden = true
    focusAvatar.removeAttribute('src')
    focusAvatar.alt = ''
  }
  updateFocusNavButtons()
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
  const ext = extensionOf(filename)
  if (ext === 'doc') {
    body.textContent =
      'Legacy Word .doc is not supported (in-panel preview needs .docx). Open the file in Moodle, or ask the student to resubmit as .docx.'
  } else if (ext === 'ppt') {
    body.textContent =
      'Legacy PowerPoint .ppt is not supported (in-panel preview needs .pptx / .pptm / .ppsx). Open the file in Moodle, or ask the student to resubmit in a modern format.'
  } else {
    body.textContent =
      'Supported: images, video (.mp4/.webm/.mov), audio (.mp3/.wav/.m4a), PDF, Word (.docx), PowerPoint (.pptx/.pptm/.ppsx), Scratch (.sb3), Excel, CSV, ZIP/RAR archives, Jupyter notebooks (.ipynb), and text/code.'
  }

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
    case 'video':
      return `Video · ${size}`
    case 'audio':
      return `Audio · ${size}`
    case 'pdf':
      return `PDF · ${size}`
    case 'csv':
      return `CSV · ${size}`
    case 'xlsx':
      return `Spreadsheet · ${size}`
    case 'docx':
      return `Word · ${size}`
    case 'sb3':
      return `Scratch · ${size}`
    case 'pptx':
      return `PowerPoint · ${size}`
    case 'archive':
      return `Archive · ${size}`
    case 'ipynb':
      return `Notebook · ${size}`
    case 'onlinetext':
      return 'Online text'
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

function kindDisplayName(kind: PreviewKind): string {
  switch (kind) {
    case 'image':
      return 'Image'
    case 'video':
      return 'Video'
    case 'audio':
      return 'Audio'
    case 'pdf':
      return 'PDF'
    case 'csv':
      return 'CSV'
    case 'xlsx':
      return 'Spreadsheet'
    case 'docx':
      return 'Word'
    case 'sb3':
      return 'Scratch'
    case 'pptx':
      return 'PowerPoint'
    case 'archive':
      return 'Archive'
    case 'ipynb':
      return 'Notebook'
    case 'onlinetext':
      return 'Online text'
    case 'text':
      return 'Text'
    case 'unsupported':
      return 'Unsupported'
    default: {
      const _exhaustive: never = kind
      return String(_exhaustive)
    }
  }
}

function metadataLabelForFile(file: SubmissionFile): string {
  const known = knownFileMetaByUrl.get(file.url)
  if (!known) return ''
  return formatBytes(known.byteLength)
}

function fileMetaSummary(meta: {
  kind: PreviewKind
  byteLength: number
  contentType: string | null
}): string {
  const parts = [kindDisplayName(meta.kind), formatBytes(meta.byteLength)]
  const contentType = meta.contentType?.split(';')[0]?.trim()
  if (contentType) parts.push(contentType)
  return parts.join(' · ')
}

function refreshDisplayedFileMeta(): void {
  if (!currentUrl) return
  const metaForCurrent = currentFileMeta ?? knownFileMetaByUrl.get(currentUrl)
  if (!metaForCurrent) return
  fileKindEl.textContent = showFileMetadata
    ? fileMetaSummary(metaForCurrent)
    : kindLabel(metaForCurrent.kind, metaForCurrent.byteLength)
}

function selectedRosterStudent(): RosterStudent | undefined {
  const userid = rosterSelectedUserid ?? currentUserid
  if (!userid) return undefined
  return rosterStudents.find((s) => s.userid === userid)
}

function rosterDisplayName(student: Pick<RosterStudent, 'name' | 'idnumber'>): string {
  const idnumber = displayStudentIdnumber(student.idnumber)
  return idnumber ? `${idnumber} ${student.name}` : student.name
}

function renderStudentLine(): void {
  const rosterStudent = selectedRosterStudent()
  const userid = rosterStudent?.userid ?? currentUserid
  const idnumber = displayStudentIdnumber(rosterStudent?.idnumber)
  const label = rosterStudent
    ? rosterDisplayName(rosterStudent)
    : currentStudentLabel

  if (label) {
    studentLine.textContent = label
    studentLine.classList.remove('is-empty')
  } else if (userid) {
    studentLine.textContent = `User ${userid}`
    studentLine.classList.remove('is-empty')
  } else {
    studentLine.textContent = 'No student selected'
    studentLine.classList.add('is-empty')
  }

  // Institutional id is shown in the name line; Moodle userid stays hidden.
  if (idnumber && !rosterStudent) {
    studentIds.hidden = false
    studentIds.textContent = `ID ${idnumber}`
    studentIds.classList.remove('is-empty')
  } else {
    studentIds.hidden = true
    studentIds.textContent = ''
    studentIds.classList.add('is-empty')
  }

  const avatarUrl = rosterStudent?.profileImageUrl
  if (avatarUrl) {
    studentAvatar.hidden = false
    studentAvatar.src = avatarUrl
    studentAvatar.alt = label ? `Photo of ${label}` : ''
  } else {
    studentAvatar.hidden = true
    studentAvatar.removeAttribute('src')
    studentAvatar.alt = ''
  }

  syncFocusStudentHeader()
  renderGradePanel(rosterStudent)
}

function pendingOnCurrentRosterPage(): number {
  let count = 0
  for (const student of rosterStudents) {
    if (pendingByUserid.has(student.userid)) count += 1
  }
  return count
}

async function refreshPendingGrades(): Promise<void> {
  const map = await loadPendingGradesMap()
  pendingByUserid = pendingForAssignment(map, currentOrigin, currentCmid ?? '')
  renderRosterList()
  updateGradingModeUi()
}

function updateGradingModeUi(): void {
  const bulk = gradingMode === 'bulkLocal'
  modeOneByOneBtn.classList.toggle('is-active', !bulk)
  modeBulkLocalBtn.classList.toggle('is-active', bulk)
  modeOneByOneBtn.setAttribute('aria-pressed', bulk ? 'false' : 'true')
  modeBulkLocalBtn.setAttribute('aria-pressed', bulk ? 'true' : 'false')

  saveGradeBtn.textContent = bulk ? 'Save locally' : 'Save to Moodle'
  saveGradeBtn.disabled = savingGrade || sendingBulk
  updateFullMarkNextButton()
  updateFullMarkAllButton()
  if ((savingGrade || sendingBulk) && !fullMarkAllModal.hidden) {
    closeFullMarkAllModal()
  }

  const onPage = pendingOnCurrentRosterPage()
  sendBulkBtn.hidden = !bulk
  sendBulkBtn.textContent = `Send ${onPage} to Moodle`
  sendBulkBtn.disabled = savingGrade || sendingBulk || onPage === 0

  if (bulk) {
    gradeHint.textContent =
      'Saves grade and feedback locally. Use Send to Moodle to write them all via quick grading.'
    notesHint.textContent = 'Saved locally until you Send to Moodle'
  } else {
    gradeHint.textContent =
      'Writes grade and feedback comment to Moodle quick grading, then clicks Save.'
    notesHint.textContent = 'Saved to Moodle on Save'
  }
  renderGradePresets(selectedRosterStudent())
}

async function setGradingMode(mode: GradingMode): Promise<void> {
  if (mode === gradingMode) return
  if (gradingMode === 'bulkLocal' && mode === 'oneByOne' && pendingByUserid.size > 0) {
    const confirmed = window.confirm(
      `You have ${pendingByUserid.size} locally saved grades not sent to Moodle. Switch anyway?`,
    )
    if (!confirmed) return
  }
  gradingMode = mode
  await setGradingModeForCmid(currentCmid, mode)
  updateGradingModeUi()
  hydrateSelectedFromPending()
  renderGradePanel(selectedRosterStudent())
}

function hydrateSelectedFromPending(): void {
  if (gradingMode !== 'bulkLocal') return
  const userid = rosterSelectedUserid ?? currentUserid
  if (!userid) return
  const pending = pendingByUserid.get(userid)
  if (!pending) return
  if (document.activeElement !== gradeInput) {
    gradeInput.value = pending.grade
  }
  if (document.activeElement !== scratchNotes) {
    scratchNotes.value = pending.comment
    lastLoadedMoodleComment = pending.comment
  }
}

function renderGradePanel(student: RosterStudent | undefined): void {
  if (!student || rosterStudents.length === 0) {
    gradePanel.hidden = true
    renderGradePresets(undefined)
    return
  }
  gradePanel.hidden = false
  if (document.activeElement !== gradeInput) {
    const pending =
      gradingMode === 'bulkLocal' ? pendingByUserid.get(student.userid) : undefined
    gradeInput.value = pending?.grade ?? student.grade ?? ''
  }
  gradeMaxLabel.textContent = student.gradeMax ? `/ ${student.gradeMax}` : ''
  saveGradeBtn.disabled = savingGrade || sendingBulk
  updateFullMarkNextButton(student)
  updateFullMarkAllButton()
  const bulk = gradingMode === 'bulkLocal'
  const onPage = pendingOnCurrentRosterPage()
  sendBulkBtn.hidden = !bulk
  sendBulkBtn.disabled = savingGrade || sendingBulk || onPage === 0
  renderGradePresets(student)
}

function normalizeFullMark(gradeMax: string | undefined): string | undefined {
  if (!gradeMax) return undefined
  const trimmed = gradeMax.trim().replace(',', '.')
  if (!isValidQuickGradeValue(trimmed)) return undefined
  return trimmed
}

function nextRosterUserid(fromUserid: string): string | undefined {
  const index = rosterStudents.findIndex((s) => s.userid === fromUserid)
  if (index < 0) return undefined
  return rosterStudents[index + 1]?.userid
}

function updateFullMarkNextButton(student?: RosterStudent): void {
  const current = student ?? selectedRosterStudent()
  const full = normalizeFullMark(current?.gradeMax)
  fullMarkNextBtn.disabled = savingGrade || sendingBulk || !full
  fullMarkNextBtn.title = full
    ? `Set grade to ${full}, save, and go to the next student`
    : 'Full mark unavailable (no max grade on this row)'
}

function resolveFullMarkForRoster(): string | undefined {
  const selected = selectedRosterStudent()
  const fromSelected = normalizeFullMark(selected?.gradeMax)
  if (fromSelected) return fromSelected
  for (const student of rosterStudents) {
    const full = normalizeFullMark(student.gradeMax)
    if (full) return full
  }
  return undefined
}

function updateFullMarkAllButton(): void {
  const full = resolveFullMarkForRoster()
  const submittedCount = submittedRosterStudents(rosterStudents).length
  const ready = Boolean(full) && submittedCount > 0 && !savingGrade && !sendingBulk
  fullMarkAllBtn.disabled = !ready
  fullMarkAllBtn.title = !full
    ? 'Full mark unavailable (no max grade on this page)'
    : submittedCount === 0
      ? 'No submitted students on this page'
      : `Give full mark (${full}) to ${submittedCount} submitted student${submittedCount === 1 ? '' : 's'} on this page`
}

let fullMarkAllModalReturnFocus: HTMLElement | null = null

function fullMarkAllModalFocusables(): HTMLElement[] {
  return [fullMarkAllCancelBtn, fullMarkAllConfirmBtn].filter(
    (el) => !el.disabled && el.getClientRects().length > 0,
  )
}

function trapFullMarkAllModalFocus(event: KeyboardEvent): void {
  const focusables = fullMarkAllModalFocusables()
  if (focusables.length === 0) {
    event.preventDefault()
    return
  }
  const first = focusables[0]!
  const last = focusables[focusables.length - 1]!
  const active = document.activeElement
  if (event.shiftKey) {
    if (active === first || !fullMarkAllModal.contains(active)) {
      event.preventDefault()
      last.focus()
    }
    return
  }
  if (active === last || !fullMarkAllModal.contains(active)) {
    event.preventDefault()
    first.focus()
  }
}

function refreshFullMarkAllModalSummary(): void {
  if (fullMarkAllModal.hidden) return
  const full = resolveFullMarkForRoster()
  const submittedCount = submittedRosterStudents(rosterStudents).length
  if (!full || submittedCount === 0) {
    closeFullMarkAllModal()
    updateFullMarkAllButton()
    return
  }
  fullMarkAllModalSummary.textContent = `Will set grade ${full} for ${submittedCount} submitted student${submittedCount === 1 ? '' : 's'} on this page.`
}

function openFullMarkAllModal(): void {
  if (savingGrade || sendingBulk) return
  const full = resolveFullMarkForRoster()
  const submitted = submittedRosterStudents(rosterStudents)
  if (!full || submitted.length === 0) {
    updateFullMarkAllButton()
    statusLine.textContent =
      !full
        ? 'No max grade found on this page.'
        : 'No submitted students on this page.'
    return
  }

  fullMarkAllModalReturnFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : fullMarkAllBtn
  fullMarkAllModalSummary.textContent = `Will set grade ${full} for ${submitted.length} submitted student${submitted.length === 1 ? '' : 's'} on this page.`
  fullMarkAllConfirmBtn.disabled = false
  fullMarkAllModal.hidden = false
  fullMarkAllCancelBtn.focus()
}

function closeFullMarkAllModal(): void {
  if (fullMarkAllModal.hidden) return
  fullMarkAllModal.hidden = true
  const restore = fullMarkAllModalReturnFocus
  fullMarkAllModalReturnFocus = null
  if (restore && restore.isConnected && !restore.hasAttribute('disabled')) {
    restore.focus()
  } else if (!fullMarkAllBtn.disabled) {
    fullMarkAllBtn.focus()
  }
}

function renderGradePresets(student?: RosterStudent): void {
  const current = student ?? selectedRosterStudent()
  const canApply = !savingGrade && !sendingBulk && Boolean(normalizeFullMark(current?.gradeMax))
  const visible = !gradePanel.hidden && gradePresets.length > 0
  gradePresetsEl.hidden = !visible
  if (!visible) {
    gradePresetsList.replaceChildren()
    return
  }

  gradePresetsList.replaceChildren()
  for (const preset of gradePresets) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'msp-grade-preset-btn'
    button.textContent = preset.name
    button.disabled = !canApply
    button.title = preset.comment
      ? `${preset.percent}% · ${preset.comment}`
      : `${preset.percent}%`
    button.addEventListener('click', () => {
      void applyGradePreset(preset)
    })
    gradePresetsList.appendChild(button)
  }
}

function isGroupFilterActive(): boolean {
  return (rosterGroupFilter?.selected.length ?? 0) > 0 && rosterGroups.length > 0
}

/** Group filter leaves no visible students: never paint a (previous) student's file. */
function isFilteredToNobody(): boolean {
  return isGroupFilterActive() && rosterStudents.length === 0
}

function renderGroupFilter(): void {
  if (rosterGroups.length === 0) {
    groupFilterEl.hidden = true
    groupFilterNote.hidden = true
    rosterLabel.textContent = 'Students on this page'
    return
  }
  groupFilterEl.hidden = false
  const selected = new Set(rosterGroupFilter?.selected ?? [])
  const selectedNames = rosterGroups.filter((g) => selected.has(g.id)).map((g) => g.name)
  groupFilterSummary.textContent =
    selectedNames.length === 0
      ? 'Groups: All'
      : selectedNames.length === 1
        ? `Group: ${selectedNames[0]}`
        : `Groups: ${selectedNames.length} selected`
  groupFilterSummary.title = selectedNames.length ? selectedNames.join(', ') : 'Showing all groups'

  groupFilterList.replaceChildren()
  for (const group of rosterGroups) {
    const label = document.createElement('label')
    label.className = 'msp-group-filter-option'
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.value = group.id
    box.checked = selected.has(group.id)
    box.addEventListener('change', () => {
      const next = Array.from(
        groupFilterList.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked'),
      ).map((input) => input.value)
      void saveGroupSelection(next)
    })
    const text = document.createElement('span')
    text.textContent = group.name
    label.append(box, text)
    groupFilterList.appendChild(label)
  }
  groupFilterClearBtn.disabled = selected.size === 0
  groupFilterRefreshBtn.disabled = refreshingGroups

  const total = rosterGroupFilter?.totalOnPage ?? rosterStudents.length
  rosterLabel.textContent = isGroupFilterActive()
    ? `Students · ${rosterStudents.length} of ${total} on this page`
    : 'Students on this page'

  const notes: string[] = []
  if (rosterGroupFilter?.loading) notes.push('Loading group members from Moodle…')
  if (rosterGroupFilter?.error) notes.push(`Group filter not applied: ${rosterGroupFilter.error}`)
  if (rosterGroupFilter?.nativeGroupName && isGroupFilterActive()) {
    notes.push(
      `Moodle itself is showing only ${rosterGroupFilter.nativeGroupName}. Choose “All participants” in Moodle to filter across several groups.`,
    )
  }
  groupFilterNote.textContent = notes.join(' ')
  groupFilterNote.hidden = notes.length === 0
  groupFilterNote.classList.toggle('is-error', Boolean(rosterGroupFilter?.error))
}

async function saveGroupSelection(groupIds: string[]): Promise<void> {
  if (!currentOrigin || !currentCmid) {
    statusLine.textContent = 'Open the View all submissions page to filter by group.'
    return
  }
  rosterGroupFilter = {
    ...(rosterGroupFilter ?? { totalOnPage: rosterStudents.length }),
    selected: groupIds,
    loading: groupIds.length > 0,
    error: undefined,
  }
  renderGroupFilter()
  await setSelectedGroupIds(currentOrigin, currentCmid, groupIds)
}

async function refreshGroupMembers(): Promise<void> {
  if (refreshingGroups) return
  refreshingGroups = true
  renderGroupFilter()
  try {
    const response = (await chrome.runtime.sendMessage({
      type: 'REFRESH_GROUP_MEMBERS',
    } satisfies ExtensionMessage)) as ExtensionResponse | undefined
    statusLine.textContent = response?.ok
      ? 'Reloading group members from Moodle…'
      : response && 'error' in response && response.error
        ? response.error
        : 'Could not refresh group members'
  } finally {
    refreshingGroups = false
    renderGroupFilter()
  }
}

async function loadGradingRoster(): Promise<void> {
  const result = await chrome.storage.session.get(STORAGE_KEYS.gradingRoster)
  const roster = result[STORAGE_KEYS.gradingRoster] as GradingRosterState | undefined
  rosterGroups = roster?.groups ?? []
  rosterGroupFilter = roster?.groupFilter
  const filteredToNobody =
    Boolean(roster) && !roster?.students?.length && isGroupFilterActive()
  if (filteredToNobody) {
    if (roster?.cmid) currentCmid = roster.cmid
    rosterStudents = []
    rosterSelectedUserid = undefined
    currentUserid = undefined
    currentStudentKey = undefined
    currentStudentLabel = undefined
    gradePanel.hidden = true
    closeFullMarkAllModal()
    clearPreviewForStudentSwitch(
      rosterGroupFilter?.loading
        ? 'Loading students from the selected groups…'
        : 'No students from the selected groups on this page.',
    )
    renderRosterList()
    renderStudentLine()
    updateGradingModeUi()
    return
  }
  if (!roster?.students?.length) {
    rosterGroups = []
    rosterGroupFilter = undefined
    renderGroupFilter()
    rosterStudents = []
    rosterSelectedUserid = undefined
    rosterPanel.hidden = true
    gradePanel.hidden = true
    closeFullMarkAllModal()
    stopRosterPrefetchPolling()
    clearRosterPrefetchFlags()
    rosterList.replaceChildren()
    renderStudentLine()
    updateGradingModeUi()
    return
  }

  const shownUserid = rosterSelectedUserid ?? currentUserid
  rosterStudents = roster.students
  rosterSelectedUserid = roster.selectedUserid
  const adoptPageSelection = Boolean(
    shownUserid &&
      roster.selectedUserid &&
      roster.selectedUserid !== shownUserid &&
      !roster.students.some((s) => s.userid === shownUserid),
  )
  if (adoptPageSelection && roster.selectedUserid) {
    // The shown student left the roster (e.g. group filter): adopt the page's pick, drop old files.
    const next = roster.students.find((s) => s.userid === roster.selectedUserid)
    currentUserid = roster.selectedUserid
    currentStudentKey = `user:${roster.selectedUserid}`
    currentStudentLabel = next ? rosterDisplayName(next) : undefined
    noMoreSubmissionsUserid = undefined
    clearPreviewForStudentSwitch()
  }
  if (roster.cmid) currentCmid = roster.cmid
  gradingMode = await getGradingModeForCmid(roster.cmid)

  await refreshPendingGrades()
  renderRosterList()
  renderStudentLine()
  await refreshNotesPanel()
  hydrateSelectedFromPending()
  refreshFullMarkAllModalSummary()
  await refreshPrefetchFlags()
  if (adoptPageSelection) {
    // The new student's list/preview may have landed before this roster update.
    await loadSubmissionList()
    await loadPendingPreview()
  }
}

function getStudentCacheKeys(student: RosterStudent): string[] {
  const keys: string[] = []
  const seen = new Set<string>()
  for (const file of student.files) {
    if (!file?.url) continue
    const cacheKey = makeCacheKey(file.url)
    if (seen.has(cacheKey)) continue
    seen.add(cacheKey)
    keys.push(cacheKey)
  }
  return keys
}

function getRosterFileCacheKeys(students: RosterStudent[] = rosterStudents): string[] {
  const keys: string[] = []
  const seen = new Set<string>()
  for (const student of students) {
    for (const cacheKey of getStudentCacheKeys(student)) {
      if (seen.has(cacheKey)) continue
      seen.add(cacheKey)
      keys.push(cacheKey)
    }
  }
  return keys
}

function setsEqual(left: Set<string>, right: Set<string>): boolean {
  if (left.size !== right.size) return false
  for (const value of left) {
    if (!right.has(value)) return false
  }
  return true
}

function clearRosterPrefetchFlags(): void {
  rosterReadyCacheKeys = new Set()
  rosterPendingCacheKeys = new Set()
}

function updateRosterPrefetchFlags(ready: Set<string>, pending: Set<string>): void {
  let changed = !setsEqual(rosterReadyCacheKeys, ready)
  changed = !setsEqual(rosterPendingCacheKeys, pending) || changed
  rosterReadyCacheKeys = ready
  rosterPendingCacheKeys = pending
  if (changed) renderRosterList()
  else syncRosterPrefetchPolling()
}

/** Apply SW push without a round-trip; roster badges reflect all files on the current page. */
function applyPrefetchStatusFromPayload(readyKeys: string[], pendingKeys: string[]): void {
  const rosterKeys = new Set(getRosterFileCacheKeys())
  if (rosterKeys.size === 0) {
    stopRosterPrefetchPolling()
    updateRosterPrefetchFlags(new Set(), new Set())
    return
  }
  const ready = new Set(readyKeys.filter((key) => rosterKeys.has(key)))
  const pending = new Set(pendingKeys.filter((key) => rosterKeys.has(key)))
  for (const key of ready) pending.delete(key)
  updateRosterPrefetchFlags(ready, pending)
}

function stopRosterPrefetchPolling(): void {
  if (rosterPrefetchPollTimer == null) return
  window.clearInterval(rosterPrefetchPollTimer)
  rosterPrefetchPollTimer = undefined
  rosterPrefetchPollIntervalMs = 0
}

/**
 * While the roster is visible: poll every 1s only if something is still Caching;
 * otherwise a slow 5s poll catches LRU eviction clearing Cached badges.
 */
function syncRosterPrefetchPolling(): void {
  const rosterVisible = rosterStudents.length > 0 && !rosterPanel.hidden
  if (!rosterVisible || getRosterFileCacheKeys().length === 0) {
    stopRosterPrefetchPolling()
    return
  }
  const intervalMs = rosterPendingCacheKeys.size > 0 ? 1000 : 5000
  if (rosterPrefetchPollTimer != null && rosterPrefetchPollIntervalMs === intervalMs) {
    return
  }
  stopRosterPrefetchPolling()
  rosterPrefetchPollIntervalMs = intervalMs
  rosterPrefetchPollTimer = window.setInterval(() => {
    void refreshPrefetchFlags()
  }, intervalMs)
}

async function refreshPrefetchFlags(): Promise<void> {
  const cacheKeys = getRosterFileCacheKeys()
  if (cacheKeys.length === 0) {
    stopRosterPrefetchPolling()
    updateRosterPrefetchFlags(new Set(), new Set())
    return
  }

  syncRosterPrefetchPolling()
  const requestToken = ++rosterCacheStatusRequestToken
  const requestSignature = cacheKeys.join('\n')
  const rosterKeys = new Set(cacheKeys)

  try {
    const response = (await chrome.runtime.sendMessage({
      type: 'GET_CACHE_STATUS',
      cacheKeys,
    } satisfies ExtensionMessage)) as ExtensionResponse | undefined

    if (requestToken !== rosterCacheStatusRequestToken) return
    if (requestSignature !== getRosterFileCacheKeys().join('\n')) return
    if (!response?.ok) return

    const ready = new Set((response.ready ?? []).filter((key) => rosterKeys.has(key)))
    const pending = new Set((response.pendingKeys ?? []).filter((key) => rosterKeys.has(key)))
    for (const key of ready) pending.delete(key)
    updateRosterPrefetchFlags(ready, pending)
  } catch {
    // Ignore transient SW/message failures; polling or broadcast will retry.
  }
}

function renderRosterList(): void {
  if (rosterStudents.length === 0) {
    stopRosterPrefetchPolling()
    rosterList.replaceChildren()
    rosterPanel.hidden = !isGroupFilterActive()
    if (isGroupFilterActive()) {
      renderGroupFilter()
      const empty = document.createElement('p')
      empty.className = 'msp-empty msp-roster-empty'
      empty.textContent = rosterGroupFilter?.loading
        ? 'Loading group members…'
        : 'No students from the selected groups on this page.'
      rosterList.appendChild(empty)
    }
    updateFocusNavButtons()
    return
  }
  rosterPanel.hidden = false
  renderGroupFilter()
  syncRosterPrefetchPolling()
  rosterList.replaceChildren()
  const activeId = rosterSelectedUserid ?? currentUserid

  for (const student of rosterStudents) {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'msp-roster-row'
    row.setAttribute('role', 'option')
    const isActive = student.userid === activeId
    row.classList.toggle('is-active', isActive)
    row.setAttribute('aria-selected', isActive ? 'true' : 'false')
    const pending = pendingByUserid.get(student.userid)
    if (pending) row.classList.add('has-pending')

    if (student.profileImageUrl) {
      const img = document.createElement('img')
      img.className = 'msp-roster-row-avatar'
      img.src = student.profileImageUrl
      img.alt = ''
      img.width = 32
      img.height = 32
      row.appendChild(img)
    } else {
      const fallback = document.createElement('div')
      fallback.className = 'msp-roster-row-avatar is-fallback'
      fallback.textContent = initialsFor(student.name)
      row.appendChild(fallback)
    }

    const main = document.createElement('div')
    main.className = 'msp-roster-row-main'
    const name = document.createElement('div')
    name.className = 'msp-roster-row-name'
    const nameText = document.createElement('span')
    nameText.className = 'msp-roster-row-name-text'
    nameText.textContent = rosterDisplayName(student)
    name.appendChild(nameText)
    const studentCacheKeys = getStudentCacheKeys(student)
    if (studentCacheKeys.length > 0) {
      const allReady = studentCacheKeys.every((cacheKey) => rosterReadyCacheKeys.has(cacheKey))
      const anyPending = studentCacheKeys.some((cacheKey) => rosterPendingCacheKeys.has(cacheKey))
      if (allReady) {
        const badge = document.createElement('span')
        badge.className = 'msp-roster-row-prefetched'
        badge.textContent = 'Cached'
        badge.title = 'Prefetched'
        badge.setAttribute('aria-label', 'Prefetched')
        name.appendChild(badge)
      } else if (anyPending) {
        const badge = document.createElement('span')
        badge.className = 'msp-roster-row-prefetched msp-roster-row-prefetching'
        badge.textContent = 'Caching'
        badge.title = 'Prefetching'
        badge.setAttribute('aria-label', 'Prefetching')
        name.appendChild(badge)
      }
    }
    const metaLine = document.createElement('div')
    metaLine.className = 'msp-roster-row-meta'
    const bits = [
      student.grade != null && student.grade !== ''
        ? `grade ${student.grade}${student.gradeMax ? `/${student.gradeMax}` : ''}`
        : null,
    ].filter(Boolean)
    metaLine.textContent = bits.join(' · ')
    metaLine.hidden = bits.length === 0
    main.append(name, metaLine)

    const files = document.createElement('div')
    files.className = 'msp-roster-row-files'
    files.textContent = rosterFilesLabel(student.files)

    row.append(main, files)
    if (pending) {
      const badge = document.createElement('div')
      badge.className = 'msp-roster-row-pending'
      badge.textContent = `Pending ${pending.grade}`
      row.appendChild(badge)
    }
    row.addEventListener('click', () => {
      void selectRosterStudent(student.userid)
    })
    rosterList.appendChild(row)
  }
  updateFocusNavButtons()
}

function rosterFilesLabel(files: readonly SubmissionFile[]): string {
  const textCount = files.filter((file) => isOnlineTextUrl(file.url)).length
  const fileCount = files.length - textCount
  const fileLabel = fileCount === 1 ? '1 file' : `${fileCount} files`
  if (textCount === 0) return fileCount === 0 ? 'No files' : fileLabel
  return fileCount === 0 ? 'Online text' : `${fileLabel} + text`
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase()
}

function clearPreviewForStudentSwitch(
  message = 'Loading this student’s submission…',
): void {
  renderGeneration += 1
  secondaryGeneration += 1
  renderAbort?.abort()
  secondaryAbort?.abort()
  cleanupCurrent?.()
  cleanupCurrent = undefined
  cleanupSecondary?.()
  cleanupSecondary = undefined
  submissionFiles = []
  currentUrl = ''
  secondaryUrl = ''
  currentFileMeta = undefined
  lastPreviewKey = ''
  fileStrip.hidden = true
  fileStripList.replaceChildren()
  meta.hidden = true
  toolbar.hidden = true
  fileNameEl.textContent = ''
  fileKindEl.textContent = ''
  previewRoot.replaceChildren()
  const waiting = document.createElement('p')
  waiting.className = 'msp-empty'
  waiting.textContent = message
  previewRoot.appendChild(waiting)
  if (dualPane) {
    previewRootSecondary.replaceChildren()
    const empty = document.createElement('p')
    empty.className = 'msp-empty'
    empty.textContent = 'Select another file from the strip for the second pane.'
    previewRootSecondary.appendChild(empty)
  }
}

function showNoMoreSubmissions(): void {
  noMoreSubmissionsUserid = rosterSelectedUserid ?? currentUserid
  clearPreviewForStudentSwitch('No more submissions on this page.')
  statusLine.textContent = 'No more submissions on this page.'
}

async function selectRosterStudent(userid: string): Promise<void> {
  noMoreSubmissionsUserid = undefined
  const selectGen = ++rosterSelectGeneration
  const previousUserid = rosterSelectedUserid ?? currentUserid
  rosterSelectedUserid = userid
  currentUserid = userid
  const student = rosterStudents.find((s) => s.userid === userid)
  currentStudentKey = `user:${userid}`
  currentStudentLabel = student ? rosterDisplayName(student) : undefined
  if (previousUserid !== userid) {
    clearPreviewForStudentSwitch()
  }
  renderRosterList()
  renderStudentLine()
  await refreshNotesPanel()
  if (selectGen !== rosterSelectGeneration) return
  hydrateSelectedFromPending()
  statusLine.textContent = 'Loading student…'
  const message: ExtensionMessage = { type: 'SELECT_ROSTER_STUDENT', userid }
  try {
    const response = (await chrome.runtime.sendMessage(message)) as ExtensionResponse | undefined
    if (selectGen !== rosterSelectGeneration) return
    if (!response?.ok) {
      statusLine.textContent =
        response && 'error' in response && response.error
          ? response.error
          : 'Could not select student'
      // Always leave the Loading placeholder — fall back to roster scrape.
      await ensurePreviewFromRoster(student, selectGen)
      return
    }
    // Re-read session state after SELECT. Publish may still be in flight
    // (content returns before PREVIEW_FILE finishes); roster fallback covers that.
    await loadSubmissionList()
    if (selectGen !== rosterSelectGeneration) return
    await loadPendingPreview()
    if (selectGen !== rosterSelectGeneration) return
    if (!currentUrl) {
      await ensurePreviewFromRoster(student, selectGen)
    }
    if (selectGen !== rosterSelectGeneration) return
    statusLine.textContent = currentUrl
      ? 'Student selected'
      : student?.files?.length
        ? 'Student selected · opening submission…'
        : 'No submission for this student'
  } catch (error) {
    if (selectGen !== rosterSelectGeneration) return
    statusLine.textContent =
      error instanceof Error ? error.message : 'Could not select student'
    await ensurePreviewFromRoster(student, selectGen)
  }
}

/** Last-resort preview from roster scrape when content publish/preview was raced away. */
async function ensurePreviewFromRoster(
  student: RosterStudent | undefined,
  selectGen?: number,
): Promise<void> {
  if (selectGen != null && selectGen !== rosterSelectGeneration) return
  if (student && (rosterSelectedUserid ?? currentUserid) !== student.userid) return
  const files = student?.files ?? []
  if (files.length === 0) {
    clearPreviewForStudentSwitch('No submission for this student.')
    return
  }
  if (currentUrl && files.some((f) => f.url === currentUrl)) return
  submissionFiles = files.slice()
  const primary = files[0]!
  renderFileStrip(primary.url)
  await renderFile(primary.url, primary.filename, makeCacheKey(primary.url))
}

async function saveQuickGradeFromPanel(options?: {
  grade?: string
  comment?: string
  resumeUserid?: string
}): Promise<boolean> {
  const student = selectedRosterStudent()
  if (!student) {
    statusLine.textContent = 'Select a student first'
    return false
  }
  // Capture identity for this save; the user may switch roster students while Moodle responds.
  const savedUserid = student.userid
  const savedName = student.name
  const grade = (options?.grade ?? gradeInput.value).trim()
  const comment = options?.comment ?? scratchNotes.value

  if (gradingMode === 'bulkLocal') {
    if (!isValidQuickGradeValue(grade)) {
      statusLine.textContent = 'Enter a numeric grade before saving.'
      return false
    }
    savingGrade = true
    saveGradeBtn.disabled = true
    updateFullMarkNextButton(student)
    renderGradePresets(student)
    try {
      gradeInput.value = grade
      const key = pendingGradeKey(currentOrigin, currentCmid ?? '', savedUserid)
      const entry = await setPendingGrade(key, grade, comment)
      pendingByUserid.set(savedUserid, entry)
      const idx = rosterStudents.findIndex((s) => s.userid === savedUserid)
      if (idx >= 0) {
        rosterStudents[idx] = {
          ...rosterStudents[idx]!,
          grade,
          feedbackComment: comment,
        }
      }
      void persistNotes()
      renderRosterList()
      updateGradingModeUi()
      statusLine.textContent = 'Saved locally (pending Moodle sync)'
      renderStudentLine()
      const nextUserid = nextRosterUserid(savedUserid)
      savingGrade = false
      renderGradePanel(selectedRosterStudent())
      if (nextUserid) {
        // Advance after local save so bulk grading stays continuous.
        await selectRosterStudent(nextUserid)
      } else {
        showNoMoreSubmissions()
      }
      return true
    } catch (error) {
      statusLine.textContent =
        error instanceof Error ? error.message : 'Could not save grade locally'
      return false
    } finally {
      savingGrade = false
      renderGradePanel(selectedRosterStudent())
    }
  }

  if (!isValidQuickGradeValue(grade)) {
    statusLine.textContent = 'Enter a numeric grade before saving.'
    return false
  }

  savingGrade = true
  saveGradeBtn.disabled = true
  updateFullMarkNextButton(student)
  renderGradePresets(student)
  statusLine.textContent = 'Saving grade to Moodle…'
  gradeInput.value = grade
  const message: ExtensionMessage = {
    type: 'SAVE_QUICK_GRADE',
    userid: savedUserid,
    grade,
    comment,
    resumeUserid: options?.resumeUserid,
  }
  try {
    const response = (await chrome.runtime.sendMessage(message)) as ExtensionResponse | undefined
    if (!response?.ok) {
      statusLine.textContent =
        response && 'error' in response && response.error
          ? response.error
          : 'Could not save grade'
      return false
    }
    const idx = rosterStudents.findIndex((s) => s.userid === savedUserid)
    if (idx >= 0) {
      rosterStudents[idx] = { ...rosterStudents[idx]!, grade, feedbackComment: comment }
      renderRosterList()
    }

    const displayedUserid = rosterSelectedUserid ?? currentUserid
    if (displayedUserid === savedUserid) {
      statusLine.textContent = options?.resumeUserid
        ? 'Full mark saved — opening next student…'
        : 'Grade saved — returning to the grading table…'
      void persistNotes()
      renderStudentLine()
    } else {
      // Still record the save on the original student in the roster above; do not
      // treat the currently displayed student as the one that was just graded.
      statusLine.textContent = `Grade saved for ${savedName}`
    }
    return true
  } catch (error) {
    statusLine.textContent =
      error instanceof Error ? error.message : 'Could not save grade'
    return false
  } finally {
    savingGrade = false
    renderGradePanel(selectedRosterStudent())
  }
}

async function fullMarkAndNext(): Promise<void> {
  const student = selectedRosterStudent()
  if (!student) {
    statusLine.textContent = 'Select a student first'
    return
  }
  const full = normalizeFullMark(student.gradeMax)
  if (!full) {
    statusLine.textContent = 'No max grade found for this student.'
    return
  }
  if (savingGrade || sendingBulk) return

  const nextUserid = nextRosterUserid(student.userid)
  const saved = await saveQuickGradeFromPanel({
    grade: full,
    resumeUserid: gradingMode === 'oneByOne' ? nextUserid ?? student.userid : undefined,
  })
  if (!saved) return

  // Bulk mode: Save locally already advances to the next student.
  if (gradingMode === 'oneByOne' && !nextUserid) {
    showNoMoreSubmissions()
  }
}

async function confirmFullMarkAllSubmitted(): Promise<void> {
  if (savingGrade || sendingBulk) return

  // Latch immediately so a second confirm click cannot double-submit.
  sendingBulk = true
  fullMarkAllConfirmBtn.disabled = true
  updateGradingModeUi()
  renderGradePanel(selectedRosterStudent())

  const full = resolveFullMarkForRoster()
  const submitted = submittedRosterStudents(rosterStudents)
  if (!full || submitted.length === 0) {
    sendingBulk = false
    closeFullMarkAllModal()
    updateGradingModeUi()
    renderGradePanel(selectedRosterStudent())
    statusLine.textContent =
      !full
        ? 'No max grade found on this page.'
        : 'No submitted students on this page.'
    return
  }

  closeFullMarkAllModal()

  const items = submitted.map((student) => ({
    userid: student.userid,
    grade: full,
  }))
  const resumeUserid = rosterSelectedUserid ?? currentUserid
  const message: ExtensionMessage = {
    type: 'SAVE_QUICK_GRADES_BULK',
    items,
    resumeUserid,
  }

  try {
    const response = (await chrome.runtime.sendMessage(message)) as ExtensionResponse | undefined
    if (!response?.ok) {
      statusLine.textContent =
        response && 'error' in response && response.error
          ? response.error
          : 'Could not give full mark to submitted students'
      return
    }

    const submittedIds = new Set(items.map((item) => item.userid))
    const pendingKeys = items
      .filter((item) => pendingByUserid.has(item.userid))
      .map((item) => pendingGradeKey(currentOrigin, currentCmid ?? '', item.userid))
    if (pendingKeys.length > 0) {
      await removePendingGrades(pendingKeys)
      for (const item of items) pendingByUserid.delete(item.userid)
    }

    rosterStudents = rosterStudents.map((student) =>
      submittedIds.has(student.userid) ? { ...student, grade: full } : student,
    )
    renderRosterList()

    if (resumeUserid && submittedIds.has(resumeUserid) && document.activeElement !== gradeInput) {
      gradeInput.value = full
    }

    statusLine.textContent = `Giving full mark (${full}) to ${items.length} submitted student${items.length === 1 ? '' : 's'}…`
  } catch (error) {
    statusLine.textContent =
      error instanceof Error ? error.message : 'Could not give full mark to submitted students'
  } finally {
    sendingBulk = false
    updateGradingModeUi()
    renderGradePanel(selectedRosterStudent())
  }
}

async function applyGradePreset(preset: GradePreset): Promise<void> {
  if (savingGrade || sendingBulk) return

  const student = selectedRosterStudent()
  if (!student) {
    statusLine.textContent = 'Select a student first'
    return
  }

  const grade = gradeFromPercent(student.gradeMax, preset.percent)
  if (grade === undefined) {
    statusLine.textContent = 'No max grade found for this student.'
    return
  }

  const comment = fillPresetComment(preset.comment, graderName)
  gradeInput.value = grade
  scratchNotes.value = comment

  const nextUserid = nextRosterUserid(student.userid)
  const saved = await saveQuickGradeFromPanel({
    grade,
    comment,
    resumeUserid: gradingMode === 'oneByOne' ? nextUserid ?? student.userid : undefined,
  })
  if (!saved) return

  if (gradingMode === 'oneByOne') {
    if (nextUserid) {
      statusLine.textContent = 'Preset saved - opening next student...'
    } else {
      showNoMoreSubmissions()
    }
  }
}

async function sendPendingGradesToMoodle(): Promise<void> {
  if (sendingBulk || savingGrade) return
  const rosterIds = new Set(rosterStudents.map((s) => s.userid))
  const items: Array<{ userid: string; grade: string; comment?: string }> = []
  let orphanCount = 0
  for (const [userid, pending] of pendingByUserid) {
    if (rosterIds.has(userid)) {
      items.push({
        userid,
        grade: pending.grade,
        comment: pending.comment,
      })
    } else {
      orphanCount += 1
    }
  }

  if (items.length === 0) {
    statusLine.textContent =
      orphanCount > 0
        ? `No pending grades on this page (${orphanCount} saved for other pages).`
        : 'No locally saved grades to send.'
    return
  }

  sendingBulk = true
  updateGradingModeUi()
  renderGradePanel(selectedRosterStudent())
  const resumeUserid = rosterSelectedUserid ?? currentUserid
  const message: ExtensionMessage = {
    type: 'SAVE_QUICK_GRADES_BULK',
    items,
    resumeUserid,
  }
  try {
    const response = (await chrome.runtime.sendMessage(message)) as ExtensionResponse | undefined
    if (!response?.ok) {
      statusLine.textContent =
        response && 'error' in response && response.error
          ? response.error
          : 'Could not send grades to Moodle'
      return
    }
    // Clear sent pending immediately so a re-save before roster return is not wiped later.
    const keys = items.map((item) =>
      pendingGradeKey(currentOrigin, currentCmid ?? '', item.userid),
    )
    await removePendingGrades(keys)
    for (const item of items) pendingByUserid.delete(item.userid)
    renderRosterList()
    updateGradingModeUi()
    const orphanNote =
      orphanCount > 0
        ? ` (${orphanCount} pending grade${orphanCount === 1 ? '' : 's'} not on this page left local)`
        : ''
    statusLine.textContent = `Sending ${items.length} grades to Moodle…${orphanNote}`
  } catch (error) {
    statusLine.textContent =
      error instanceof Error ? error.message : 'Could not send grades to Moodle'
  } finally {
    sendingBulk = false
    updateGradingModeUi()
    renderGradePanel(selectedRosterStudent())
  }
}

async function navigateStudent(direction: 'next' | 'prev'): Promise<void> {
  if (rosterStudents.length > 0) {
    const current = rosterSelectedUserid ?? currentUserid
    const index = rosterStudents.findIndex((s) => s.userid === current)
    const start = index >= 0 ? index : 0
    const nextIndex =
      direction === 'next'
        ? Math.min(rosterStudents.length - 1, start + 1)
        : Math.max(0, start - 1)
    const next = rosterStudents[nextIndex]
    if (!next || next.userid === current) {
      statusLine.textContent =
        direction === 'next' ? 'Already on the last student' : 'Already on the first student'
      return
    }
    await selectRosterStudent(next.userid)
    return
  }

  const message: ExtensionMessage = { type: 'NAVIGATE_STUDENT', direction }
  try {
    const response = (await chrome.runtime.sendMessage(message)) as ExtensionResponse | undefined
    if (!response?.ok) {
      statusLine.textContent =
        response && 'error' in response && response.error
          ? response.error
          : direction === 'next'
            ? 'Next student control not found on Moodle page'
            : 'Previous student control not found on Moodle page'
      return
    }
    statusLine.textContent = 'Switching student…'
  } catch (error) {
    statusLine.textContent =
      error instanceof Error ? error.message : 'Could not navigate student'
  }
}

async function refreshReviewed(force = false): Promise<void> {
  if (!currentOrigin || !currentStudentKey) {
    reviewedUrls = new Set()
    reviewedStorageKeyCurrent = ''
    return
  }
  const key = reviewedStorageKey(currentOrigin, currentCmid ?? '', currentStudentKey)
  if (!force && key === reviewedStorageKeyCurrent) return
  reviewedStorageKeyCurrent = key
  reviewedUrls = await loadReviewedUrls(key)
}

async function toggleReviewed(url: string): Promise<void> {
  if (!url || !currentOrigin || !currentStudentKey) return
  const key = reviewedStorageKey(currentOrigin, currentCmid ?? '', currentStudentKey)
  reviewedStorageKeyCurrent = key
  const next = !reviewedUrls.has(url)
  if (next) reviewedUrls.add(url)
  else reviewedUrls.delete(url)
  renderFileStrip(currentUrl)
  try {
    await setReviewed(key, url, next)
  } catch {
    if (next) reviewedUrls.delete(url)
    else reviewedUrls.add(url)
    renderFileStrip(currentUrl)
    statusLine.textContent = 'Could not save reviewed state'
  }
}

async function refreshNotesPanel(): Promise<void> {
  if (!currentOrigin || !currentStudentKey) {
    notesPanel.hidden = true
    lastLoadedMoodleComment = undefined
    return
  }
  notesPanel.hidden = false
  const key = noteStorageKey(currentOrigin, currentCmid ?? '', currentStudentKey)
  const studentChanged = scratchNotes.dataset.noteKey !== key
  scratchNotes.dataset.noteKey = key
  // Don't clobber an in-progress edit.
  if (document.activeElement === scratchNotes) return

  const student = selectedRosterStudent()
  // Moodle roster value is source of truth on student select; on roster refresh,
  // only overwrite when the textarea still matches the last loaded Moodle value
  // (not a dirty local draft).
  if (student && typeof student.feedbackComment === 'string') {
    const moodleValue = student.feedbackComment
    if (studentChanged || scratchNotes.value === lastLoadedMoodleComment) {
      scratchNotes.value = moodleValue
      lastLoadedMoodleComment = moodleValue
    } else if (scratchNotes.value === moodleValue) {
      // Already matches Moodle (e.g. right after Save) — refresh dirty baseline.
      lastLoadedMoodleComment = moodleValue
    }
    return
  }
  lastLoadedMoodleComment = undefined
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
