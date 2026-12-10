import { fetchToMemoryPreview } from './lib/fetchFile'
import { ensureHostPermission, getHostConfig } from './lib/host'
import { tryFetchStatus, type FetchStatusResult } from './lib/linkCheck'
import {
  abortOtherInflight,
  claimOrStatus,
  clearLegacyPreviewByteStorage,
  ensurePreviewFetch,
  getCacheStatus,
  makeCacheKey,
  setInflightProgress,
} from './lib/previewCache'
import { assertAllowedSubmissionUrl } from './lib/validateUrl'
import {
  MAX_PREFETCH_WINDOW,
  STORAGE_KEYS,
  type CacheStatusChangedMessage,
  type ExtensionMessage,
  type ExtensionResponse,
  type GradingRosterState,
  type GroupFilterStatus,
  type PendingPreview,
  type RosterGroup,
  type RosterStudent,
  type SubmissionFile,
  type SubmissionListState,
} from './lib/types'

const LINK_CHECK_TIMEOUT_MS = 5000
/** Soft ceiling for tracked cache-status keys (status broadcast), not a prefetch intake cap. */
const MAX_TRACKED_CACHE_KEYS = MAX_PREFETCH_WINDOW * 40 + 8

let lastStudentKey: string | undefined
let lastPreviewSeq = 0
let lastGradingTabId: number | undefined
let focusWindowId: number | undefined
const trackedCacheKeys = new Set<string>()

chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === focusWindowId) focusWindowId = undefined
})

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
  void clearLegacyPreviewByteStorage()
})

chrome.runtime.onStartup.addListener(() => {
  void clearLegacyPreviewByteStorage()
})

void clearLegacyPreviewByteStorage()

chrome.runtime.onMessage.addListener(
  (
    message: ExtensionMessage,
    sender,
    sendResponse: (response: ExtensionResponse) => void,
  ) => {
    void handleMessage(message, sender)
      .then(sendResponse)
      .catch((error: unknown) => {
        const text = error instanceof Error ? error.message : 'Unknown error'
        sendResponse({ ok: false, error: text })
      })
    return true
  },
)

async function handleMessage(
  message: ExtensionMessage,
  sender: chrome.runtime.MessageSender,
): Promise<ExtensionResponse> {
  switch (message.type) {
    case 'PING':
      return { ok: true }
    case 'GET_HOST_CONFIG':
      return { ok: true, hostConfig: (await getHostConfig()) ?? undefined }
    case 'GET_CACHE_STATUS': {
      const status = getCacheStatus(message.cacheKeys)
      return { ok: true, ready: status.ready, pendingKeys: status.pending }
    }
    case 'HOST_CONFIG_UPDATED':
      return { ok: true }
    case 'OPEN_SIDE_PANEL': {
      openSidePanelSync(sender)
      return { ok: true }
    }
    case 'OPEN_FOCUS_WINDOW': {
      return openFocusWindow()
    }
    case 'CLAIM_PREVIEW': {
      const result = claimOrStatus(message.cacheKey)
      switch (result.state) {
        case 'ready':
          void chrome.action.setBadgeText({ text: '' })
          return { ok: true, preview: result.preview }
        case 'pending':
          return { ok: true, pending: true, progress: result.progress }
        case 'miss':
          return { ok: false, error: 'Preview not ready yet.' }
        default: {
          const _exhaustive: never = result
          return {
            ok: false,
            error: `Unhandled claim state: ${JSON.stringify(_exhaustive)}`,
          }
        }
      }
    }
    case 'NAVIGATE_STUDENT':
    case 'SELECT_ROSTER_STUDENT':
    case 'REFRESH_GROUP_MEMBERS':
    case 'SAVE_QUICK_GRADE':
    case 'SAVE_QUICK_GRADES_BULK': {
      if (typeof lastGradingTabId !== 'number') {
        return { ok: false, error: 'No grading tab' }
      }
      try {
        const response = (await chrome.tabs.sendMessage(
          lastGradingTabId,
          message,
        )) as ExtensionResponse | undefined
        return response ?? { ok: false, error: 'No response from grading tab' }
      } catch (error) {
        const text = error instanceof Error ? error.message : 'Grading tab message failed'
        return { ok: false, error: text }
      }
    }
    case 'ROSTER_UPDATE': {
      rememberGradingTab(sender)
      openSidePanelSync(sender)
      const students = sanitizeRosterStudents(message.students)
      const selectedUserid =
        typeof message.selectedUserid === 'string' &&
        /^\d+$/.test(message.selectedUserid) &&
        students.some((s) => s.userid === message.selectedUserid)
          ? message.selectedUserid
          : students[0]?.userid
      await storeGradingRoster({
        cmid: message.cmid,
        students,
        selectedUserid,
        groups: sanitizeRosterGroups(message.groups),
        groupFilter: sanitizeGroupFilter(message.groupFilter),
        updatedAt: Date.now(),
      })
      return { ok: true }
    }
    case 'SUBMISSION_LIST': {
      rememberGradingTab(sender)
      const files = sanitizeFiles(message.files)
      await storeSubmissionList({
        files,
        activeUrl: message.activeUrl,
        studentKey: message.studentKey,
        studentLabel: message.studentLabel,
        userid: message.userid,
        cmid: message.cmid,
        updatedAt: Date.now(),
      })
      // Empty list for this student: clear matching pendingPreview only (do not
      // wipe another student's in-flight pending on a raced foreign empty publish).
      if (files.length === 0) {
        await clearPendingPreviewForStudent(message.studentKey, message.userid)
      }
      return { ok: true }
    }
    case 'PREFETCH_FILES': {
      rememberGradingTab(sender)
      if (message.studentKey && lastStudentKey && message.studentKey !== lastStudentKey) {
        return { ok: true }
      }
      // Accept the full requested set so multi-file students in the prefetch window
      // can all reach Cached; sanitizeFiles already dedupes/validates.
      const files = sanitizeFiles(message.files)
      for (const file of files) {
        try {
          await assertAllowedSubmissionUrl(file.url)
          if (message.studentKey && lastStudentKey && message.studentKey !== lastStudentKey) {
            break
          }
          const cacheKey = makeCacheKey(file.url)
          trackCacheKey(cacheKey)
          // ensurePreviewFetch registers inflight synchronously — broadcast after start.
          void ensurePreviewFetch(
            cacheKey,
            (signal) =>
              fetchToMemoryPreview(
                file.url,
                file.filename,
                (progress) => setInflightProgress(cacheKey, progress),
                signal,
              ),
            { abortOthers: false },
          )
            .finally(() => {
              void broadcastCacheStatus([cacheKey])
            })
            .catch(() => undefined)
          void broadcastCacheStatus([cacheKey])
        } catch {
          // skip invalid prefetch targets
        }
      }
      return { ok: true }
    }
    case 'PREVIEW_FILE': {
      rememberGradingTab(sender)
      if (!message.file || typeof message.file.url !== 'string') {
        return { ok: false, error: 'Invalid preview payload.' }
      }

      const seq = ++lastPreviewSeq
      const tabId = sender.tab?.id
      openSidePanelSync(sender)

      await assertAllowedSubmissionUrl(message.file.url)
      if (seq !== lastPreviewSeq) {
        return { ok: true }
      }

      const updatedAt = Date.now()
      const cacheKey = makeCacheKey(message.file.url)
      trackCacheKey(cacheKey)
      const file: SubmissionFile = {
        url: message.file.url,
        filename:
          typeof message.file.filename === 'string' && message.file.filename
            ? message.file.filename
            : 'submission',
        sourceTabId: tabId,
      }

      const studentKey = message.studentKey
      const studentLabel = message.studentLabel
      const userid = message.userid
      const studentChanged =
        Boolean(studentKey) && Boolean(lastStudentKey) && studentKey !== lastStudentKey
      if (studentChanged) {
        abortOtherInflight(cacheKey)
      }
      if (studentKey) lastStudentKey = studentKey

      // Same-student sibling switch: do not abort sibling prefetch.
      const abortOthers = studentChanged || !studentKey

      void ensurePreviewFetch(
        cacheKey,
        (signal) =>
          fetchToMemoryPreview(
            file.url,
            file.filename,
            (progress) => setInflightProgress(cacheKey, progress),
            signal,
          ),
        { abortOthers },
      )
        .finally(() => {
          void broadcastCacheStatus([cacheKey])
        })
        .catch(() => undefined)
      void broadcastCacheStatus([cacheKey])

      if (seq !== lastPreviewSeq) {
        return { ok: true }
      }

      if (message.files?.length) {
        await storeSubmissionList({
          files: sanitizeFiles(message.files),
          activeUrl: file.url,
          studentKey,
          studentLabel,
          userid,
          cmid: message.cmid,
          updatedAt,
        })
      } else {
        await patchSubmissionListActive(
          file.url,
          studentKey,
          message.cmid,
          studentLabel,
          userid,
        )
      }

      if (seq !== lastPreviewSeq) {
        return { ok: true }
      }

      await queuePreview(
        file,
        cacheKey,
        updatedAt,
        studentKey,
        message.cmid,
        studentLabel,
        userid,
      )
      void chrome.action.setBadgeBackgroundColor({ color: '#1f4b7a' })
      void chrome.action.setBadgeText({ text: '•' })
      return { ok: true }
    }
    case 'OPEN_URL_IN_GRADING_TAB':
      return openUrlInGradingTab(message.url)
    case 'CHECK_URL_REACHABLE':
      return checkUrlReachable(message.url)
    default: {
      const _exhaustive: never = message
      return { ok: false, error: `Unhandled message: ${JSON.stringify(_exhaustive)}` }
    }
  }
}

/** Parse and allow only http(s) absolute URLs. */
function parseAllowedHttpUrl(
  urlString: string,
): { ok: true; url: URL } | { ok: false; error: string } {
  if (typeof urlString !== 'string' || !urlString.trim()) {
    return { ok: false, error: 'URL is required' }
  }
  let url: URL
  try {
    url = new URL(urlString.trim())
  } catch {
    return { ok: false, error: 'Invalid URL' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: 'Only http(s) URLs are allowed' }
  }
  return { ok: true, url }
}

async function ensureOriginPermissionForUrl(url: URL): Promise<ExtensionResponse | null> {
  const granted = await ensureHostPermission(url.origin)
  if (!granted) {
    return { ok: false, error: 'Host permission denied' }
  }
  return null
}

async function openUrlInGradingTab(urlString: string): Promise<ExtensionResponse> {
  const parsed = parseAllowedHttpUrl(urlString)
  if (!parsed.ok) return { ok: false, error: parsed.error }

  if (typeof lastGradingTabId !== 'number') {
    return { ok: false, error: 'No grading tab' }
  }

  const permissionError = await ensureOriginPermissionForUrl(parsed.url)
  if (permissionError) return permissionError

  try {
    await chrome.tabs.update(lastGradingTabId, { url: parsed.url.href })
    return { ok: true }
  } catch (error) {
    const text = error instanceof Error ? error.message : 'Failed to update grading tab'
    return { ok: false, error: text }
  }
}

async function checkUrlReachable(urlString: string): Promise<ExtensionResponse> {
  const parsed = parseAllowedHttpUrl(urlString)
  if (!parsed.ok) return { ok: false, error: parsed.error }

  const permissionError = await ensureOriginPermissionForUrl(parsed.url)
  if (permissionError) return permissionError

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), LINK_CHECK_TIMEOUT_MS)

  try {
    const headResult = await tryFetchStatus(parsed.url.href, 'HEAD', controller.signal)
    if (headResult.kind === 'response') {
      if (headResult.status === 405 || headResult.status === 501) {
        const getResult = await tryFetchStatus(parsed.url.href, 'GET', controller.signal)
        return finalizeReachability(getResult)
      }
      return { ok: true, reachable: true, status: headResult.status }
    }

    // Opaque / network failure on HEAD — fall back to GET before declaring unreachable.
    const getResult = await tryFetchStatus(parsed.url.href, 'GET', controller.signal)
    return finalizeReachability(getResult)
  } finally {
    clearTimeout(timer)
  }
}

function finalizeReachability(result: FetchStatusResult): ExtensionResponse {
  if (result.kind === 'response') {
    return { ok: true, reachable: true, status: result.status }
  }
  // Probe ran (permission granted) but could not get a status — soft failure.
  return { ok: true, reachable: false, error: result.error }
}

function rememberGradingTab(sender: chrome.runtime.MessageSender): void {
  if (typeof sender.tab?.id === 'number') {
    lastGradingTabId = sender.tab.id
  }
}

function trackCacheKey(cacheKey: string): void {
  if (!cacheKey) return
  trackedCacheKeys.delete(cacheKey)
  trackedCacheKeys.add(cacheKey)
  while (trackedCacheKeys.size > MAX_TRACKED_CACHE_KEYS) {
    const oldest = trackedCacheKeys.values().next().value
    if (oldest === undefined) break
    trackedCacheKeys.delete(oldest)
  }
}

async function broadcastCacheStatus(extraKeys: string[] = []): Promise<void> {
  for (const cacheKey of extraKeys) {
    trackCacheKey(cacheKey)
  }
  const cacheKeys = [...trackedCacheKeys]
  const payload: CacheStatusChangedMessage = {
    type: 'CACHE_STATUS_CHANGED',
    ...getCacheStatus(cacheKeys),
  }
  try {
    await chrome.runtime.sendMessage(payload)
  } catch {
    // No listener is normal when the side panel is closed.
  }
}

function sanitizeFiles(files: SubmissionFile[] | undefined): SubmissionFile[] {
  if (!Array.isArray(files)) return []
  const seen = new Set<string>()
  const out: SubmissionFile[] = []
  for (const file of files) {
    if (!file || typeof file.url !== 'string' || !file.url) continue
    if (seen.has(file.url)) continue
    seen.add(file.url)
    out.push({
      url: file.url,
      filename:
        typeof file.filename === 'string' && file.filename ? file.filename : 'submission',
    })
  }
  return out
}

function sanitizeRosterStudents(students: RosterStudent[] | undefined): RosterStudent[] {
  if (!Array.isArray(students)) return []
  const seen = new Set<string>()
  const out: RosterStudent[] = []
  for (const student of students) {
    if (!student || typeof student.userid !== 'string' || !/^\d+$/.test(student.userid)) {
      continue
    }
    if (seen.has(student.userid)) continue
    seen.add(student.userid)
    out.push({
      userid: student.userid,
      name:
        typeof student.name === 'string' && student.name.trim()
          ? student.name.trim()
          : `User ${student.userid}`,
      idnumber: (() => {
        if (typeof student.idnumber !== 'string' || !student.idnumber.trim()) return undefined
        const trimmed = student.idnumber.trim()
        const prefixed = trimmed.match(/^\d[A-Za-z](\d{4,})$/)
        return prefixed?.[1] ?? trimmed
      })(),
      profileImageUrl:
        typeof student.profileImageUrl === 'string' &&
        /^https?:\/\//i.test(student.profileImageUrl)
          ? student.profileImageUrl
          : undefined,
      grade:
        typeof student.grade === 'string' && student.grade.trim()
          ? student.grade.trim()
          : undefined,
      gradeMax:
        typeof student.gradeMax === 'string' && student.gradeMax.trim()
          ? student.gradeMax.trim()
          : undefined,
      feedbackComment:
        typeof student.feedbackComment === 'string' ? student.feedbackComment : undefined,
      status:
        typeof student.status === 'string' && student.status.trim()
          ? student.status.trim()
          : undefined,
      files: sanitizeFiles(student.files),
    })
  }
  return out
}

function sanitizeRosterGroups(groups: RosterGroup[] | undefined): RosterGroup[] | undefined {
  if (!Array.isArray(groups)) return undefined
  const seen = new Set<string>()
  const out: RosterGroup[] = []
  for (const group of groups) {
    if (!group || typeof group.id !== 'string' || !/^\d+$/.test(group.id)) continue
    if (typeof group.name !== 'string' || !group.name.trim() || seen.has(group.id)) continue
    seen.add(group.id)
    out.push({ id: group.id, name: group.name.trim().slice(0, 200) })
  }
  return out
}

function sanitizeGroupFilter(
  status: GroupFilterStatus | undefined,
): GroupFilterStatus | undefined {
  if (!status || typeof status !== 'object') return undefined
  return {
    selected: Array.isArray(status.selected)
      ? status.selected.filter((id) => typeof id === 'string' && /^\d+$/.test(id))
      : [],
    totalOnPage: Number.isFinite(status.totalOnPage) ? Math.max(0, status.totalOnPage) : 0,
    loading: status.loading === true || undefined,
    error: typeof status.error === 'string' && status.error ? status.error.slice(0, 300) : undefined,
    nativeGroupName:
      typeof status.nativeGroupName === 'string' && status.nativeGroupName
        ? status.nativeGroupName.slice(0, 200)
        : undefined,
  }
}

async function storeGradingRoster(state: GradingRosterState): Promise<void> {
  await chrome.storage.session.set({ [STORAGE_KEYS.gradingRoster]: state })
}

async function storeSubmissionList(state: SubmissionListState): Promise<void> {
  await chrome.storage.session.set({ [STORAGE_KEYS.submissionList]: state })
}

async function clearPendingPreviewForStudent(
  studentKey?: string,
  userid?: string,
): Promise<void> {
  if (!studentKey && !userid) {
    await chrome.storage.session.remove(STORAGE_KEYS.pendingPreview)
    return
  }
  const result = await chrome.storage.session.get(STORAGE_KEYS.pendingPreview)
  const pending = result[STORAGE_KEYS.pendingPreview] as
    | { studentKey?: string; userid?: string }
    | undefined
  if (!pending) return
  const sameKey = Boolean(studentKey && pending.studentKey && pending.studentKey === studentKey)
  const sameUser = Boolean(userid && pending.userid && pending.userid === userid)
  const pendingAnonymous = !pending.studentKey && !pending.userid
  if (sameKey || sameUser || pendingAnonymous) {
    await chrome.storage.session.remove(STORAGE_KEYS.pendingPreview)
  }
}

async function patchSubmissionListActive(
  activeUrl: string,
  studentKey?: string,
  cmid?: string,
  studentLabel?: string,
  userid?: string,
): Promise<void> {
  const result = await chrome.storage.session.get(STORAGE_KEYS.submissionList)
  const prev = result[STORAGE_KEYS.submissionList] as SubmissionListState | undefined
  if (!prev?.files?.length) return
  await storeSubmissionList({
    ...prev,
    activeUrl,
    studentKey: studentKey ?? prev.studentKey,
    studentLabel: studentLabel ?? prev.studentLabel,
    userid: userid ?? prev.userid,
    cmid: cmid ?? prev.cmid,
    updatedAt: Date.now(),
  })
}

async function queuePreview(
  file: SubmissionFile,
  cacheKey: string,
  updatedAt: number,
  studentKey?: string,
  cmid?: string,
  studentLabel?: string,
  userid?: string,
): Promise<void> {
  const pending: PendingPreview = {
    file,
    updatedAt,
    cacheKey,
    studentKey,
    studentLabel,
    userid,
    cmid,
  }
  await chrome.storage.session.set({ [STORAGE_KEYS.pendingPreview]: pending })
}

async function openFocusWindow(): Promise<ExtensionResponse> {
  if (typeof focusWindowId === 'number') {
    try {
      await chrome.windows.update(focusWindowId, { focused: true, state: 'fullscreen' })
      return { ok: true }
    } catch {
      focusWindowId = undefined
    }
  }

  const url = `${chrome.runtime.getURL('src/sidepanel/index.html')}?focus=1`
  try {
    const win = await chrome.windows.create({
      url,
      type: 'popup',
      state: 'fullscreen',
    })
    focusWindowId = win?.id
    return { ok: true }
  } catch (error) {
    // Some platforms reject state:fullscreen on create — fall back to maximized popup.
    try {
      const win = await chrome.windows.create({
        url,
        type: 'popup',
        state: 'maximized',
      })
      focusWindowId = win?.id
      if (typeof focusWindowId === 'number') {
        try {
          await chrome.windows.update(focusWindowId, { state: 'fullscreen' })
        } catch {
          // Maximized popup is still browser-wide.
        }
      }
      return { ok: true }
    } catch (fallbackError) {
      const text =
        fallbackError instanceof Error
          ? fallbackError.message
          : error instanceof Error
            ? error.message
            : 'Could not open full screen window'
      return { ok: false, error: text }
    }
  }
}

function openSidePanelSync(sender: chrome.runtime.MessageSender): void {
  const tabId = sender.tab?.id
  if (typeof tabId === 'number') {
    void chrome.sidePanel.open({ tabId }).catch(() => undefined)
    return
  }
  void chrome.tabs.query({ active: true, currentWindow: true }).then(([active]) => {
    if (active?.id != null) {
      void chrome.sidePanel.open({ tabId: active.id }).catch(() => undefined)
    }
  })
}
