import { getHostConfig } from './lib/host'
import { assertAllowedSubmissionUrl } from './lib/validateUrl'
import {
  STORAGE_KEYS,
  type ExtensionMessage,
  type ExtensionResponse,
  type PendingPreview,
  type SubmissionFile,
} from './lib/types'

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
})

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
    case 'PREVIEW_FILE': {
      if (!message.file || typeof message.file.url !== 'string') {
        return { ok: false, error: 'Invalid preview payload.' }
      }

      const tabId = sender.tab?.id
      // Open before any await so the user gesture from the Preview click remains valid.
      openSidePanelSync(sender)

      await assertAllowedSubmissionUrl(message.file.url)

      const file: SubmissionFile = {
        url: message.file.url,
        filename:
          typeof message.file.filename === 'string' && message.file.filename
            ? message.file.filename
            : 'submission',
        sourceTabId: tabId,
      }
      await queuePreview(file)
      return { ok: true }
    }
    default: {
      const _exhaustive: never = message
      return { ok: false, error: `Unhandled message: ${JSON.stringify(_exhaustive)}` }
    }
  }
}

async function queuePreview(file: SubmissionFile): Promise<void> {
  const pending: PendingPreview = {
    file,
    updatedAt: Date.now(),
  }
  await chrome.storage.session.set({ [STORAGE_KEYS.pendingPreview]: pending })
}

function openSidePanelSync(sender: chrome.runtime.MessageSender): void {
  const tabId = sender.tab?.id
  if (typeof tabId === 'number') {
    void chrome.sidePanel.open({ tabId })
    return
  }
  void chrome.tabs.query({ active: true, currentWindow: true }).then(([active]) => {
    if (active?.id != null) void chrome.sidePanel.open({ tabId: active.id })
  })
}
