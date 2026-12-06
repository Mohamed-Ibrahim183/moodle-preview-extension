import { fetchToMemoryPreview } from './lib/fetchFile'
import { getHostConfig } from './lib/host'
import {
  abortOtherInflight,
  claimOrStatus,
  clearLegacyPreviewByteStorage,
  ensurePreviewFetch,
  makeCacheKey,
  setInflightProgress,
} from './lib/previewCache'
import { assertAllowedSubmissionUrl } from './lib/validateUrl'
import {
  STORAGE_KEYS,
  type ExtensionMessage,
  type ExtensionResponse,
  type PendingPreview,
  type SubmissionFile,
  type SubmissionListState,
} from './lib/types'

let lastStudentKey: string | undefined
let lastPreviewSeq = 0
let lastGradingTabId: number | undefined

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
    case 'HOST_CONFIG_UPDATED':
      return { ok: true }
    case 'OPEN_SIDE_PANEL': {
      openSidePanelSync(sender)
      return { ok: true }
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
    case 'NAVIGATE_STUDENT': {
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
        const text = error instanceof Error ? error.message : 'Navigate failed'
        return { ok: false, error: text }
      }
    }
    case 'SUBMISSION_LIST': {
      rememberGradingTab(sender)
      await storeSubmissionList({
        files: sanitizeFiles(message.files),
        activeUrl: message.activeUrl,
        studentKey: message.studentKey,
        studentLabel: message.studentLabel,
        userid: message.userid,
        cmid: message.cmid,
        updatedAt: Date.now(),
      })
      return { ok: true }
    }
    case 'PREFETCH_FILES': {
      rememberGradingTab(sender)
      if (message.studentKey && lastStudentKey && message.studentKey !== lastStudentKey) {
        return { ok: true }
      }
      const files = sanitizeFiles(message.files).slice(0, 4)
      for (const file of files) {
        try {
          await assertAllowedSubmissionUrl(file.url)
          if (message.studentKey && lastStudentKey && message.studentKey !== lastStudentKey) {
            break
          }
          const cacheKey = makeCacheKey(file.url)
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
          ).catch(() => undefined)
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
      ).catch(() => undefined)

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
    default: {
      const _exhaustive: never = message
      return { ok: false, error: `Unhandled message: ${JSON.stringify(_exhaustive)}` }
    }
  }
}

function rememberGradingTab(sender: chrome.runtime.MessageSender): void {
  if (typeof sender.tab?.id === 'number') {
    lastGradingTabId = sender.tab.id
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

async function storeSubmissionList(state: SubmissionListState): Promise<void> {
  await chrome.storage.session.set({ [STORAGE_KEYS.submissionList]: state })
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
