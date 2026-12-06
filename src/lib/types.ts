export type PreviewKind =
  | 'image'
  | 'pdf'
  | 'csv'
  | 'xlsx'
  | 'docx'
  | 'text'
  | 'archive'
  | 'pptx'
  | 'ipynb'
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
  studentLabel?: string
  userid?: string
  cmid?: string
}

export interface SubmissionListState {
  files: SubmissionFile[]
  activeUrl?: string
  studentKey?: string
  studentLabel?: string
  userid?: string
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

/** In-flight download progress shared by fetch + CLAIM_PREVIEW responses. */
export interface FetchProgress {
  loaded: number
  total: number | null
  ratio: number | null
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
  reviewedFiles: 'reviewedFiles',
} as const

export const MAX_PREVIEW_BYTES = 25 * 1024 * 1024
export const DEFAULT_PDF_MAX_PAGES = 40
export const MAX_PDF_MAX_PAGES = 150

export type ExtensionMessage =
  | {
      type: 'PREVIEW_FILE'
      file: SubmissionFile
      studentKey?: string
      studentLabel?: string
      userid?: string
      cmid?: string
      files?: SubmissionFile[]
    }
  | {
      type: 'SUBMISSION_LIST'
      files: SubmissionFile[]
      activeUrl?: string
      studentKey?: string
      studentLabel?: string
      userid?: string
      cmid?: string
    }
  | { type: 'PREFETCH_FILES'; files: SubmissionFile[]; studentKey?: string }
  | { type: 'NAVIGATE_STUDENT'; direction: 'next' | 'prev' }
  | { type: 'OPEN_SIDE_PANEL' }
  | { type: 'HOST_CONFIG_UPDATED' }
  | { type: 'GET_HOST_CONFIG' }
  | { type: 'CLAIM_PREVIEW'; cacheKey: string }
  | { type: 'PING' }
  | { type: 'OPEN_URL_IN_GRADING_TAB'; url: string }
  | { type: 'CHECK_URL_REACHABLE'; url: string }

export type ExtensionResponse =
  | {
      ok: true
      hostConfig?: HostConfig
      preview?: ClaimablePreview
      /** True when a download is in-flight but bytes are not ready yet. */
      pending?: true
      progress?: FetchProgress
      /** Present for CHECK_URL_REACHABLE after a completed probe attempt. */
      reachable?: boolean
      status?: number
      /** Soft note when ok:true but probe could not confirm reachability. */
      error?: string
    }
  | { ok: false; error: string }
