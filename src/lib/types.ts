export type PreviewKind =
  | 'image'
  | 'pdf'
  | 'csv'
  | 'xlsx'
  | 'docx'
  | 'text'
  | 'archive'
  | 'pptx'
  | 'unsupported'

export type ThemePreference = 'light' | 'dark' | 'system'

export interface SubmissionFile {
  url: string
  filename: string
  sourceTabId?: number
}

export interface HostProfile {
  id: string
  name: string
  moodleOrigin: string
}

/** Active Moodle host + optional named profiles (migrates from single-origin). */
export interface HostConfig {
  moodleOrigin: string
  profiles?: HostProfile[]
  activeProfileId?: string
}

export interface AssignmentPref {
  preferredKind?: PreviewKind
  skipText?: boolean
}

export interface UserSettings {
  autoPreview: boolean
  theme: ThemePreference
  prefetch: boolean
  pdfMaxPages: number
  dualPane: boolean
  assignmentPrefs: Record<string, AssignmentPref>
}

export interface PendingPreview {
  file: SubmissionFile
  updatedAt: number
  cacheKey: string
  studentKey?: string
  cmid?: string
}

export interface SubmissionListState {
  files: SubmissionFile[]
  activeUrl?: string
  studentKey?: string
  cmid?: string
  updatedAt: number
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

export interface ViewMemoryEntry {
  page?: number
  zoom?: number
  fit?: boolean
  rotation?: number
}

export const STORAGE_KEYS = {
  hostConfig: 'hostConfig',
  pendingPreview: 'pendingPreview',
  submissionList: 'submissionList',
  settings: 'settings',
  viewMemory: 'viewMemory',
  scratchNotes: 'scratchNotes',
} as const

export const MAX_PREVIEW_BYTES = 25 * 1024 * 1024
export const DEFAULT_PDF_MAX_PAGES = 40
export const MAX_PDF_MAX_PAGES = 150

export type ExtensionMessage =
  | {
      type: 'PREVIEW_FILE'
      file: SubmissionFile
      studentKey?: string
      cmid?: string
      files?: SubmissionFile[]
    }
  | {
      type: 'SUBMISSION_LIST'
      files: SubmissionFile[]
      activeUrl?: string
      studentKey?: string
      cmid?: string
    }
  | { type: 'PREFETCH_FILES'; files: SubmissionFile[]; studentKey?: string }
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
