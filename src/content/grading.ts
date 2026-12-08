import { getHostConfig } from '../lib/host'
import {
  detectCmid,
  detectStudentKeyFromPage,
  detectStudentLabelFromPage,
  detectUserIdFromHref,
} from '../lib/moodleContext'
import { getAssignmentPref, getSettings } from '../lib/settings'
import {
  STORAGE_KEYS,
  type ExtensionMessage,
  type ExtensionResponse,
  type ResumeRosterState,
  type RosterStudent,
  type SubmissionFile,
  type UserSettings,
} from '../lib/types'
import {
  createAutoPreviewState,
  decideAutoPreview,
  type AutoPreviewState,
} from './autoPreview'
import {
  buildRosterPayload,
  clickContinueToGrading,
  detectRowUserId,
  filesForRosterStudent,
  findStudentRow,
  isGradingTablePage,
  isQuickGradingResultPage,
  aheadPrefetchFiles,
  displayStudentIdnumber,
  saveQuickGradesBulk,
  parseIdentityFromFullnameText,
  pickRowPrimaryFile,
  primaryFileForStudent,
  saveQuickGrade,
} from './gradingTable'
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
/** Selected Moodle userid while on the grading table (roster mode). */
let selectedRosterUserid: string | undefined
let lastRosterFingerprint = ''
let lastSelectedPublishKey = ''
/** Bumps on each roster select so stale async publishes cannot win. */
let rosterSelectSeq = 0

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

  // After Save, Moodle shows "grade changes were saved" + Continue — skip it.
  // Strict: never run on action=grading (that caused an infinite reload loop).
  if (!isGradingTablePage() && isQuickGradingResultPage()) {
    if (clickContinueToGrading(document)) return
  }

  injectStyles()
  decorateLinks()
  void syncPageState()

  try {
    chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
      if (stopped || !isExtensionAlive()) return
      if (message.type === 'NAVIGATE_STUDENT') {
        void navigateStudent(message.direction)
          .then(sendResponse)
          .catch((error: unknown) => {
            const text = error instanceof Error ? error.message : 'Navigate failed'
            sendResponse({ ok: false, error: text })
          })
        return true
      }
      if (message.type === 'SELECT_ROSTER_STUDENT') {
        void selectRosterStudent(message.userid)
          .then(sendResponse)
          .catch((error: unknown) => {
            const text = error instanceof Error ? error.message : 'Select failed'
            sendResponse({ ok: false, error: text })
          })
        return true
      }
      if (message.type === 'SAVE_QUICK_GRADE') {
        void (async () => {
          try {
            const resume =
              typeof message.resumeUserid === 'string' && /^\d+$/.test(message.resumeUserid)
                ? message.resumeUserid
                : message.userid
            await stashResumeRosterUserid(resume)
            sendResponse(
              saveQuickGrade(document, message.userid, message.grade, message.comment),
            )
          } catch (error: unknown) {
            const text = error instanceof Error ? error.message : 'Save failed'
            sendResponse({ ok: false, error: text })
          }
        })()
        return true
      }
      if (message.type === 'SAVE_QUICK_GRADES_BULK') {
        void (async () => {
          try {
            const resume =
              typeof message.resumeUserid === 'string' && /^\d+$/.test(message.resumeUserid)
                ? message.resumeUserid
                : message.items[0]?.userid
            if (resume) await stashResumeRosterUserid(resume)
            sendResponse(saveQuickGradesBulk(document, message.items))
          } catch (error: unknown) {
            const text = error instanceof Error ? error.message : 'Bulk save failed'
            sendResponse({ ok: false, error: text })
          }
        })()
        return true
      }
      return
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
      void syncPageState()
    }, DEBOUNCE_MS)
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
}

async function syncPageState(): Promise<void> {
  if (isGradingTablePage()) {
    await publishRosterAndSelection()
    return
  }
  if (lastRosterFingerprint !== '' || selectedRosterUserid) {
    selectedRosterUserid = undefined
    lastRosterFingerprint = ''
    lastSelectedPublishKey = ''
    try {
      await chrome.runtime.sendMessage({
        type: 'ROSTER_UPDATE',
        students: [],
      } satisfies ExtensionMessage)
    } catch (error) {
      if (isContextInvalidated(error)) stopped = true
    }
  }
  maybeAutoPreview()
  await publishSubmissionList()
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
  const tableMode = isGradingTablePage()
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
      if (tableMode) {
        void requestPreviewFromTableRow(link)
      } else {
        void requestPreview(link.url, link.filename)
      }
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

async function stashResumeRosterUserid(userid: string): Promise<void> {
  if (!/^\d+$/.test(userid)) return
  const state: ResumeRosterState = {
    userid,
    cmid: detectCmid(),
    updatedAt: Date.now(),
  }
  try {
    await chrome.storage.session.set({ [STORAGE_KEYS.resumeRosterUserid]: state })
  } catch {
    // session stash is best-effort
  }
}

async function consumeResumeRosterUserid(students: RosterStudent[]): Promise<string | undefined> {
  try {
    const result = await chrome.storage.session.get(STORAGE_KEYS.resumeRosterUserid)
    const stashed = result[STORAGE_KEYS.resumeRosterUserid] as ResumeRosterState | undefined
    await chrome.storage.session.remove(STORAGE_KEYS.resumeRosterUserid)
    if (!stashed?.userid || !/^\d+$/.test(stashed.userid)) return undefined
    if (stashed.cmid && detectCmid() && stashed.cmid !== detectCmid()) return undefined
    // Ignore stale resumes older than 2 minutes.
    if (Date.now() - stashed.updatedAt > 2 * 60 * 1000) return undefined
    if (!students.some((s) => s.userid === stashed.userid)) return undefined
    return stashed.userid
  } catch {
    return undefined
  }
}

async function publishRosterAndSelection(): Promise<void> {
  if (!isExtensionAlive()) return
  const payload = buildRosterPayload(document)
  const fingerprint = payload.students
    .map((s) => `${s.userid}:${s.files.map((f) => f.url).join(',')}:${s.grade ?? ''}`)
    .join('|')

  const resumed = await consumeResumeRosterUserid(payload.students)
  if (resumed) {
    selectedRosterUserid = resumed
    // Force republish/preview after Moodle's Continue redirect.
    lastSelectedPublishKey = ''
    lastRosterFingerprint = ''
  }

  if (!selectedRosterUserid || !payload.students.some((s) => s.userid === selectedRosterUserid)) {
    selectedRosterUserid =
      payload.students.find((s) => s.files.length > 0)?.userid ?? payload.students[0]?.userid
  }

  if (fingerprint !== lastRosterFingerprint) {
    lastRosterFingerprint = fingerprint
    const message: ExtensionMessage = {
      type: 'ROSTER_UPDATE',
      cmid: payload.cmid,
      students: payload.students,
      selectedUserid: selectedRosterUserid,
    }
    try {
      await chrome.runtime.sendMessage(message)
    } catch (error) {
      if (isContextInvalidated(error)) {
        stopped = true
        return
      }
    }
  }

  if (selectedRosterUserid) {
    const selectedKey = `${selectedRosterUserid}::${payload.students
      .find((s) => s.userid === selectedRosterUserid)
      ?.files.map((f) => f.url)
      .join(',') ?? ''}`
    if (selectedKey !== lastSelectedPublishKey) {
      lastSelectedPublishKey = selectedKey
      await publishSelectedRosterStudent(payload.students, selectedRosterUserid, {
        previewIfAuto: true,
      })
    }
  }
}

async function selectRosterStudent(userid: string): Promise<ExtensionResponse> {
  if (!isGradingTablePage()) {
    return { ok: false, error: 'Open the View all submissions page to use the roster.' }
  }
  const payload = buildRosterPayload(document)
  const student = payload.students.find((s) => s.userid === userid)
  if (!student) {
    return { ok: false, error: 'Student not found on this grading page.' }
  }
  const seq = ++rosterSelectSeq
  selectedRosterUserid = userid
  lastRosterFingerprint = ''
  lastSelectedPublishKey = `${userid}::${student.files.map((f) => f.url).join(',')}`
  const rosterMessage: ExtensionMessage = {
    type: 'ROSTER_UPDATE',
    cmid: payload.cmid,
    students: payload.students,
    selectedUserid: userid,
  }
  try {
    await chrome.runtime.sendMessage(rosterMessage)
  } catch (error) {
    if (isContextInvalidated(error)) {
      stopped = true
      return { ok: false, error: 'Extension context invalidated' }
    }
  }
  if (seq !== rosterSelectSeq) return { ok: true }
  // Do not await publish/preview here. Background is already awaiting this
  // SELECT response; nesting PREVIEW_FILE/SUBMISSION_LIST can stall the SW
  // round-trip and leave the side panel stuck on Loading.
  void publishSelectedRosterStudent(payload.students, userid, {
    previewIfAuto: true,
    forcePreview: true,
    seq,
  }).catch((error: unknown) => {
    if (isContextInvalidated(error)) stopped = true
  })
  return { ok: true }
}

async function publishSelectedRosterStudent(
  students: RosterStudent[],
  userid: string,
  options: { previewIfAuto?: boolean; forcePreview?: boolean; seq?: number } = {},
): Promise<void> {
  const student = students.find((s) => s.userid === userid)
  if (!student || !isExtensionAlive()) return
  if (options.seq != null && options.seq !== rosterSelectSeq) return
  if (selectedRosterUserid && selectedRosterUserid !== userid) return

  const files = filesForRosterStudent(student)
  const studentKey = `user:${userid}`
  const idnumber = displayStudentIdnumber(student.idnumber)
  const studentLabel = idnumber ? `${idnumber} ${student.name}` : student.name
  const cmid = detectCmid()
  const row = findStudentRow(document, userid)
  const primary =
    (row ? pickRowPrimaryFile(row) : undefined) ?? primaryFileForStudent(student)

  const fileUrls = files.map((file) => file.url)
  // Explicit roster clicks must always publish this row's files. clear-stale/hold-stale
  // is for grader URL/DOM lag; on the grading table it left the side panel stuck on Loading.
  let publishFiles: SubmissionFile[]
  let activeUrl: string | undefined
  if (options.forcePreview) {
    publishFiles = files
    activeUrl = primary?.url
    listPublishState = {
      lastStudentKey: studentKey,
      lastUrlFingerprint: fileUrls.slice().sort().join('\n'),
      suppressUntilUrlChange: null,
    }
  } else {
    const plan = planSubmissionListPublish(listPublishState, studentKey, fileUrls)
    listPublishState = plan.state
    switch (plan.action) {
      case 'clear-stale':
      case 'hold-stale':
        publishFiles = []
        activeUrl = undefined
        break
      case 'publish':
        publishFiles = files
        activeUrl = primary?.url
        break
      default: {
        const _exhaustive: never = plan.action
        return _exhaustive
      }
    }
  }

  if (options.seq != null && options.seq !== rosterSelectSeq) return

  const listMessage: ExtensionMessage = {
    type: 'SUBMISSION_LIST',
    files: publishFiles,
    activeUrl,
    studentKey,
    studentLabel,
    userid,
    cmid,
  }
  try {
    await chrome.runtime.sendMessage(listMessage)
  } catch (error) {
    if (isContextInvalidated(error)) {
      stopped = true
      return
    }
  }

  if (options.seq != null && options.seq !== rosterSelectSeq) return
  if (selectedRosterUserid && selectedRosterUserid !== userid) return

  const shouldPreview =
    Boolean(primary) &&
    (options.forcePreview || (options.previewIfAuto && autoPreviewEnabled))
  if (shouldPreview && primary) {
    const decision = decideAutoPreview(autoPreviewState, studentKey, primary.url)
    autoPreviewState = decision.state
    if (options.forcePreview || decision.preview) {
      await requestPreviewForStudent(primary, files, studentKey, studentLabel, userid, cmid)
    }
  } else if (files.length === 0) {
    // Ensure previous student's bytes do not linger when this student has no files.
    try {
      await chrome.runtime.sendMessage({
        type: 'SUBMISSION_LIST',
        files: [],
        studentKey,
        studentLabel,
        userid,
        cmid,
      } satisfies ExtensionMessage)
    } catch {
      // ignore
    }
  }

  if (options.seq != null && options.seq !== rosterSelectSeq) return

  if (prefetchEnabled && primary) {
    const siblingFiles = files.filter((f) => f.url !== primary.url).slice(0, 3)
    const windowSize = settingsCache?.prefetchWindow ?? 5
    const neighborFiles = aheadPrefetchFiles(students, userid, windowSize)
    const prefetch = [...siblingFiles, ...neighborFiles]
    if (prefetch.length > 0) {
      void chrome.runtime
        .sendMessage({
          type: 'PREFETCH_FILES',
          files: prefetch,
          studentKey,
        } satisfies ExtensionMessage)
        .catch(() => undefined)
    }
  }
}

async function requestPreviewFromTableRow(link: DetectedLink): Promise<void> {
  const row = link.anchor.closest('tr')
  if (!row) {
    await requestPreview(link.url, link.filename)
    return
  }
  const userid = detectRowUserId(row)
  if (!userid) {
    await requestPreview(link.url, link.filename)
    return
  }
  const payload = buildRosterPayload(document)
  const identity = parseIdentityFromFullnameText(
    row.querySelector('img.userpicture')?.getAttribute('title') ??
      row.querySelector('img.userpicture')?.getAttribute('alt') ??
      '',
  )
  const fallbackStudent: RosterStudent = {
    userid,
    name: identity.name || `User ${userid}`,
    idnumber: identity.idnumber,
    files: rankSubmissionLinks(detectSubmissionLinks(row)).map((l) => ({
      url: l.url,
      filename: l.filename,
    })),
  }
  const student = payload.students.find((s) => s.userid === userid) ?? fallbackStudent

  selectedRosterUserid = userid
  const seq = ++rosterSelectSeq
  lastSelectedPublishKey = `${userid}::${student.files.map((f) => f.url).join(',')}`
  await publishSelectedRosterStudent(payload.students.length ? payload.students : [student], userid, {
    forcePreview: true,
    seq,
  })
  // Prefer the clicked file once the student context is published.
  if (seq === rosterSelectSeq) {
    const clickedId = displayStudentIdnumber(student.idnumber)
    await requestPreviewForStudent(
      { url: link.url, filename: link.filename },
      student.files,
      `user:${userid}`,
      clickedId ? `${clickedId} ${student.name}` : student.name,
      userid,
      detectCmid(),
    )
  }
}

async function requestPreviewForStudent(
  file: SubmissionFile,
  files: SubmissionFile[],
  studentKey: string,
  studentLabel: string,
  userid: string,
  cmid: string | undefined,
): Promise<void> {
  const message: ExtensionMessage = {
    type: 'PREVIEW_FILE',
    file,
    files,
    studentKey,
    studentLabel,
    userid,
    cmid,
  }
  try {
    await chrome.runtime.sendMessage(message)
  } catch (error) {
    if (isContextInvalidated(error)) stopped = true
  }
}

/**
 * Click Moodle's next/previous user control. Prefer explicit navigation
 * controls over arbitrary userid links so students are not skipped unsafely.
 * On the grading table, move within the scraped roster instead.
 */
export async function navigateStudent(
  direction: 'next' | 'prev',
): Promise<ExtensionResponse> {
  if (isGradingTablePage()) {
    const students = buildRosterPayload(document).students
    if (students.length === 0) {
      return { ok: false, error: 'No students found on this grading page.' }
    }
    const current =
      selectedRosterUserid ??
      students.find((s) => s.files.length > 0)?.userid ??
      students[0]?.userid
    const index = students.findIndex((s) => s.userid === current)
    const nextIndex =
      direction === 'next'
        ? Math.min(students.length - 1, Math.max(0, index) + 1)
        : Math.max(0, (index < 0 ? 0 : index) - 1)
    const next = students[nextIndex]
    if (!next || next.userid === current) {
      return {
        ok: false,
        error: direction === 'next' ? 'Already on the last student' : 'Already on the first student',
      }
    }
    return selectRosterStudent(next.userid)
  }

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
