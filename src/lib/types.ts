export type PreviewKind = 'image' | 'pdf' | 'csv' | 'xlsx' | 'unsupported'

export type ThemePreference = 'light' | 'dark' | 'system'

export interface SubmissionFile {
  url: string
  filename: string
  sourceTabId?: number
}

export interface HostConfig {
  moodleOrigin: string
}

export interface UserSettings {
  autoPreview: boolean
  theme: ThemePreference
}

export interface PendingPreview {
  file: SubmissionFile
  updatedAt: number
  cacheKey: string
}

/** Stored in chrome.storage.session — base64 avoids broken ArrayBuffer messaging. */
export interface StoredPreviewBytes {
  cacheKey: string
  url: string
  filename: string
  contentType: string | null
  byteLength: number
  kind: PreviewKind
  base64: string
}

export const STORAGE_KEYS = {
  hostConfig: 'hostConfig',
  pendingPreview: 'pendingPreview',
  settings: 'settings',
  previewBytesPrefix: 'previewBytes:',
} as const

export const MAX_PREVIEW_BYTES = 25 * 1024 * 1024
/** Keep cached previews under session storage practical limits. */
export const MAX_CACHE_STORE_BYTES = 6 * 1024 * 1024

export type ExtensionMessage =
  | { type: 'PREVIEW_FILE'; file: SubmissionFile }
  | { type: 'OPEN_SIDE_PANEL' }
  | { type: 'HOST_CONFIG_UPDATED' }
  | { type: 'GET_HOST_CONFIG' }
  | { type: 'PING' }

export type ExtensionResponse =
  | {
      ok: true
      hostConfig?: HostConfig
    }
  | { ok: false; error: string }
