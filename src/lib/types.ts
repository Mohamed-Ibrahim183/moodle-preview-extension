export type PreviewKind =
  | 'image'
  | 'pdf'
  | 'csv'
  | 'xlsx'
  | 'docx'
  | 'text'
  | 'unsupported'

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

export interface ClaimablePreview {
  url: string
  filename: string
  contentType: string | null
  byteLength: number
  kind: PreviewKind
  /** Structured-clone transfer; avoids base64 encode/decode CPU and size bloat. */
  buffer: ArrayBuffer
}

export const STORAGE_KEYS = {
  hostConfig: 'hostConfig',
  pendingPreview: 'pendingPreview',
  settings: 'settings',
} as const

export const MAX_PREVIEW_BYTES = 25 * 1024 * 1024

export type ExtensionMessage =
  | { type: 'PREVIEW_FILE'; file: SubmissionFile }
  | { type: 'OPEN_SIDE_PANEL' }
  | { type: 'HOST_CONFIG_UPDATED' }
  | { type: 'GET_HOST_CONFIG' }
  | { type: 'CLAIM_PREVIEW'; cacheKey: string }
  | { type: 'PING' }

export type ExtensionResponse =
  | {
      ok: true
      hostConfig?: HostConfig
      preview?: ClaimablePreview
    }
  | { ok: false; error: string }
