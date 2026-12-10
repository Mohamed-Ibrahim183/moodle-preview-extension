export type PreviewKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'csv'
  | 'xlsx'
  | 'docx'
  | 'sb3'
  | 'text'
  | 'archive'
  | 'pptx'
  | 'ipynb'
  /** Moodle online text submission (assignsubmission_onlinetext). */
  | 'onlinetext'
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

export type GradingMode = 'oneByOne' | 'bulkLocal'

export interface GradePreset {
  id: string
  name: string
  percent: number
  comment: string
}

/** Locally staged grade awaiting a bulk Moodle Send. */
export interface PendingGrade {
  grade: string
  comment: string
  updatedAt: number
}

export interface UserSettings {
  autoPreview: boolean
  theme: ThemePreference
  prefetch: boolean
  /** How many students ahead to prefetch submission files (1–20). */
  prefetchWindow: number
  pdfMaxPages: number
  dualPane: boolean
  showFileMetadata: boolean
  /** Grader display name; replaces `{name}` in preset feedback comments. */
  graderName: string
  presets: GradePreset[]
  assignmentPrefs: Record<string, AssignmentPref>
}

export const DEFAULT_PREFETCH_WINDOW = 5
export const MAX_PREFETCH_WINDOW = 20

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

/** One student row from Moodle's View all submissions table (current page). */
export interface RosterStudent {
  userid: string
  name: string
  /** Institutional idnumber when shown before the name (e.g. 244279). */
  idnumber?: string
  profileImageUrl?: string
  grade?: string
  gradeMax?: string
  /** Moodle quickgrading Feedback comments text when the column is present. */
  feedbackComment?: string
  status?: string
  files: SubmissionFile[]
}

/** A Moodle course group available for the current assignment. */
export interface RosterGroup {
  id: string
  name: string
}

export interface GroupFilterStatus {
  /** Selected group ids (empty = no filter). */
  selected: string[]
  /** Students on the page before the group filter. */
  totalOnPage: number
  loading?: boolean
  error?: string
  /** Moodle's own group selector is narrowed to this group (not "All participants"). */
  nativeGroupName?: string
}

export interface GradingRosterState {
  cmid?: string
  students: RosterStudent[]
  selectedUserid?: string
  groups?: RosterGroup[]
  groupFilter?: GroupFilterStatus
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
  gradingRoster: 'gradingRoster',
  /** Remember selected userid across Moodle's post-save Continue redirect. */
  resumeRosterUserid: 'resumeRosterUserid',
  settings: 'settings',
  viewMemory: 'viewMemory',
  scratchNotes: 'scratchNotes',
  reviewedFiles: 'reviewedFiles',
  /** origin::cmid::userid → PendingGrade */
  pendingGrades: 'pendingGrades',
  /** cmid → GradingMode */
  gradingModeByCmid: 'gradingModeByCmid',
  /** origin::cmid → selected group ids for the roster filter */
  groupFilterByCmid: 'groupFilterByCmid',
  /** origin::cmid::groupid → cached member userids (session) */
  groupMembers: 'groupMembers',
} as const

export interface ResumeRosterState {
  userid: string
  cmid?: string
  updatedAt: number
}

export const MAX_PREVIEW_BYTES = 25 * 1024 * 1024
export const DEFAULT_PDF_MAX_PAGES = 40
export const MAX_PDF_MAX_PAGES = 150

export interface CacheStatusChangedMessage {
  type: 'CACHE_STATUS_CHANGED'
  ready: string[]
  pending: string[]
}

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
  /** Open the grading UI in a real browser fullscreen popup window. */
  | { type: 'OPEN_FOCUS_WINDOW' }
  | { type: 'HOST_CONFIG_UPDATED' }
  | { type: 'GET_HOST_CONFIG' }
  | { type: 'GET_CACHE_STATUS'; cacheKeys: string[] }
  | { type: 'CLAIM_PREVIEW'; cacheKey: string }
  | { type: 'PING' }
  | { type: 'OPEN_URL_IN_GRADING_TAB'; url: string }
  | { type: 'CHECK_URL_REACHABLE'; url: string }
  | {
      type: 'ROSTER_UPDATE'
      cmid?: string
      students: RosterStudent[]
      selectedUserid?: string
      groups?: RosterGroup[]
      groupFilter?: GroupFilterStatus
    }
  /** Drop cached group memberships and reload them from Moodle. */
  | { type: 'REFRESH_GROUP_MEMBERS' }
  | { type: 'SELECT_ROSTER_STUDENT'; userid: string }
  | {
      type: 'SAVE_QUICK_GRADE'
      userid: string
      grade: string
      comment?: string
      /** After Moodle Continue, restore this student (defaults to userid). */
      resumeUserid?: string
    }
  | {
      type: 'SAVE_QUICK_GRADES_BULK'
      items: Array<{ userid: string; grade: string; comment?: string }>
      /** Student to restore after Continue (usually current selection). */
      resumeUserid?: string
    }

type ExtensionOkResponse = {
  ok: true
  hostConfig?: HostConfig
  preview?: ClaimablePreview
  /** True when CLAIM_PREVIEW reports an in-flight download. */
  pending?: true
  progress?: FetchProgress
  /** Ready cache keys for GET_CACHE_STATUS. */
  ready?: string[]
  /** In-flight cache keys for GET_CACHE_STATUS (not CLAIM_PREVIEW). */
  pendingKeys?: string[]
  /** Present for CHECK_URL_REACHABLE after a completed probe attempt. */
  reachable?: boolean
  status?: number
  /** Soft note when ok:true but probe could not confirm reachability. */
  error?: string
}

export type ExtensionResponse =
  | ExtensionOkResponse
  | { ok: false; error: string }
