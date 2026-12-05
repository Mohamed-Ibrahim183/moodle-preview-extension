export type PreviewKind = 'image' | 'pdf' | 'csv' | 'xlsx' | 'unsupported'

export interface SubmissionFile {
  url: string
  filename: string
  sourceTabId?: number
}

export interface HostConfig {
  moodleOrigin: string
}

export interface PendingPreview {
  file: SubmissionFile
  updatedAt: number
}

export const STORAGE_KEYS = {
  hostConfig: 'hostConfig',
  pendingPreview: 'pendingPreview',
} as const

export const MAX_PREVIEW_BYTES = 25 * 1024 * 1024

export type ExtensionMessage =
  | { type: 'PREVIEW_FILE'; file: SubmissionFile }
  | { type: 'OPEN_SIDE_PANEL' }
  | { type: 'HOST_CONFIG_UPDATED' }
  | { type: 'GET_HOST_CONFIG' }
  | { type: 'PING' }

export type ExtensionResponse =
  | { ok: true; hostConfig?: HostConfig }
  | { ok: false; error: string }
