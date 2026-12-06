export interface ListPublishState {
  lastStudentKey: string
  lastUrlFingerprint: string
  suppressUntilUrlChange: string | null
}

export type ListPublishAction = 'publish' | 'clear-stale' | 'hold-stale'

export function createListPublishState(): ListPublishState {
  return {
    lastStudentKey: '',
    lastUrlFingerprint: '',
    suppressUntilUrlChange: null,
  }
}

/** Stable fingerprint for submission file URLs (sorted). */
export function fingerprintSubmissionUrls(fileUrls: string[]): string {
  return [...fileUrls].sort().join('\n')
}

/**
 * Decide whether SUBMISSION_LIST should publish ranked files or clear the
 * strip while Moodle's userid has already changed but DOM links are still stale.
 */
export function planSubmissionListPublish(
  state: ListPublishState,
  studentKey: string,
  fileUrls: string[],
): { action: ListPublishAction; state: ListPublishState } {
  const fingerprint = fingerprintSubmissionUrls(fileUrls)
  const next: ListPublishState = { ...state }

  if (
    state.suppressUntilUrlChange !== null &&
    fingerprint === state.suppressUntilUrlChange
  ) {
    return { action: 'hold-stale', state: next }
  }

  if (
    state.lastStudentKey !== '' &&
    studentKey !== state.lastStudentKey &&
    fingerprint !== '' &&
    fingerprint === state.lastUrlFingerprint
  ) {
    next.suppressUntilUrlChange = fingerprint
    next.lastStudentKey = studentKey
    return { action: 'clear-stale', state: next }
  }

  next.suppressUntilUrlChange = null
  next.lastStudentKey = studentKey
  next.lastUrlFingerprint = fingerprint
  return { action: 'publish', state: next }
}
