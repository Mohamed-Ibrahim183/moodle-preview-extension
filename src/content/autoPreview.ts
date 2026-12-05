export interface AutoPreviewState {
  lastStudentKey: string
  lastAutoKey: string
  lastPreviewedUrl: string
}

export function createAutoPreviewState(): AutoPreviewState {
  return {
    lastStudentKey: '',
    lastAutoKey: '',
    lastPreviewedUrl: '',
  }
}

/**
 * Decide whether Auto Preview should fetch a file.
 *
 * Moodle's grader often updates `userid` in the URL before swapping submission
 * links in the DOM. Without this guard, the previous student's file is
 * requested again under the new student key, then replaced a moment later.
 */
export function decideAutoPreview(
  state: AutoPreviewState,
  studentKey: string,
  fileUrl: string,
): { preview: boolean; state: AutoPreviewState } {
  const next: AutoPreviewState = { ...state }

  if (studentKey !== state.lastStudentKey) {
    next.lastStudentKey = studentKey
    // Same pluginfile URL as last preview ⇒ grader DOM is still stale.
    // Record this student+url pair so later MutationObserver ticks do not
    // re-request the previous student's file under the new userid.
    if (fileUrl === state.lastPreviewedUrl) {
      next.lastAutoKey = `${studentKey}::${fileUrl}`
      return { preview: false, state: next }
    }
  }

  const autoKey = `${studentKey}::${fileUrl}`
  if (autoKey === next.lastAutoKey) {
    return { preview: false, state: next }
  }

  next.lastAutoKey = autoKey
  next.lastPreviewedUrl = fileUrl
  return { preview: true, state: next }
}
